import asyncio
from types import SimpleNamespace

import httpx
import pytest

from app import config
from app.error_handlers import AppError
from app.gemini_pool import GeminiKeyPool
from app.llm_service import (
    STUDY_MODE_INSTRUCTIONS,
    _extract_interactions_text,
    _extractive_answer,
    _extractive_study_notes,
    _strip_json_fences,
    extract_citations,
)
from app.models import RetrievedSource, TranscriptChunk, TranscriptSegment, VideoMetadata
from app.rag_store import LocalHashEmbeddingFunction, RAGStore
from app.transcript_service import _select_best_transcript, chunk_transcript, parse_manual_transcript
from app.youtube_utils import (
    format_timestamp,
    parse_iso8601_duration,
    parse_timestamp_to_seconds,
    parse_youtube_input,
    parse_youtube_suggestions,
)


def test_parse_youtube_inputs():
    assert parse_youtube_input("dQw4w9WgXcQ") == ("video", "dQw4w9WgXcQ", None)
    assert parse_youtube_input("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s") == (
        "video",
        "dQw4w9WgXcQ",
        None,
    )
    assert parse_youtube_input("https://youtu.be/dQw4w9WgXcQ?list=PL12345") == (
        "video",
        "dQw4w9WgXcQ",
        "PL12345",
    )
    assert parse_youtube_input("https://www.youtube.com/shorts/dQw4w9WgXcQ") == (
        "video",
        "dQw4w9WgXcQ",
        None,
    )
    assert parse_youtube_input("https://www.youtube.com/playlist?list=PLabcdef123") == (
        "playlist",
        None,
        "PLabcdef123",
    )
    assert parse_youtube_input("system design podcast failure") == ("search", None, None)

    with pytest.raises(AppError) as exc:
        parse_youtube_input("   ")
    assert exc.value.code == "EMPTY_INPUT"


def test_timestamp_helpers_and_duration():
    assert format_timestamp(0) == "00:00"
    assert format_timestamp(862) == "14:22"
    assert format_timestamp(3725) == "1:02:05"
    assert parse_timestamp_to_seconds("[14:22]") == 862.0
    assert parse_timestamp_to_seconds("1:02:05") == 3725.0
    assert parse_iso8601_duration("PT1H2M10S") == 3730
    assert parse_iso8601_duration("PT45S") == 45


def test_chunk_transcript_45s_overlapping():
    segments = [
        TranscriptSegment(text=f"Segment {i} spoken content.", start_seconds=float(i * 15), duration_seconds=15.0)
        for i in range(8)  # 0s..120s
    ]
    chunks = chunk_transcript(
        video_id="vid12345678",
        segments=segments,
        window_seconds=45,
        overlap_seconds=10,
        language="en",
        language_name="English",
        is_generated=True,
    )
    assert len(chunks) >= 3
    # First chunk covers 0..45s
    assert chunks[0].start_seconds == 0.0
    assert "Segment 0" in chunks[0].text
    assert "Segment 2" in chunks[0].text
    # Second window starts at 35s, overlapping Segment 2 (30..45s)
    assert chunks[1].start_seconds == 30.0
    assert "Segment 2" in chunks[1].text
    assert chunks[1].video_id == "vid12345678"
    assert chunks[1].is_generated is True


def test_language_selection_prefers_english_and_hindi():
    tracks = [
        SimpleNamespace(language_code="es", language="Spanish", is_generated=False),
        SimpleNamespace(language_code="hi", language="Hindi", is_generated=True),
        SimpleNamespace(language_code="en", language="English", is_generated=True),
    ]
    assert _select_best_transcript(tracks, None).language_code == "en"
    assert _select_best_transcript(tracks, "hi").language_code == "hi"

    # Manual Hindi beats auto English
    tracks_manual_hi = [
        SimpleNamespace(language_code="en", language="English", is_generated=True),
        SimpleNamespace(language_code="hi", language="Hindi", is_generated=False),
    ]
    assert _select_best_transcript(tracks_manual_hi, None).language_code == "hi"


def test_citations_and_extractive_modes():
    sources = [
        RetrievedSource(
            chunk_id="v_0001",
            start_seconds=862.0,
            end_seconds=907.0,
            timestamp_label="14:22",
            text="The guest said failure is simply fast feedback. Every big breakthrough followed three failed experiments.",
            score=0.91,
        )
    ]
    answer = _extractive_answer("What did the guest say about failure?", sources)
    assert "[14:22]" in answer
    cits = extract_citations(answer, sources)
    assert len(cits) == 1
    assert cits[0].start_seconds == 862.0
    assert cits[0].label == "14:22"


def test_rag_store_scoped_retrieval_and_hinglish(tmp_path):
    orig_chroma = config.settings.chroma_dir
    orig_notes = config.settings.notes_cache_dir
    config.settings.chroma_dir = str(tmp_path / "chroma")
    config.settings.notes_cache_dir = str(tmp_path / "notes")
    try:
        store = RAGStore()
        segs_a = [
            TranscriptSegment(text="Welcome everyone to this podcast on startups and failure.", start_seconds=0.0, duration_seconds=20.0),
            TranscriptSegment(text="Failure ke baare mein guest ne kaha ki mistakes se jaldi seekhna zaroori hai.", start_seconds=60.0, duration_seconds=25.0),
        ]
        chunks_a = chunk_transcript("vidA1234567", segs_a, window_seconds=45, overlap_seconds=10, language="hi-Latn", language_name="Hinglish", is_generated=True)
        chunks_b = chunk_transcript(
            "vidB1234567",
            [TranscriptSegment(text="This other video is only about cooking pasta recipes.", start_seconds=10.0, duration_seconds=20.0)],
            window_seconds=45,
            overlap_seconds=10,
        )
        store.index_chunks("vidA1234567", chunks_a)
        store.index_chunks("vidB1234567", chunks_b)

        results = store.query_chunks("vidA1234567", "failure ke baare mein kya kaha", top_k=2)
        assert len(results) >= 1
        assert results[0].start_seconds == 60.0
        assert all("pasta" not in r.text.lower() for r in results)

        notes = _extractive_study_notes(
            VideoMetadata(video_id="vidA1234567", title="Founder Podcast"),
            chunks_a,
        )
        assert len(notes.key_takeaways) >= 1
        assert notes.generated_by == "extractive"
    finally:
        config.settings.chroma_dir = orig_chroma
        config.settings.notes_cache_dir = orig_notes


def test_gemini_interactions_response_parser():
    sample = {
        "status": "completed",
        "steps": [
            {"type": "thought", "signature": "abc"},
            {"type": "model_output", "content": [{"type": "text", "text": "Failure is fast feedback [14:22]."}]},
        ],
    }
    assert _extract_interactions_text(sample) == "Failure is fast feedback [14:22]."
    assert _strip_json_fences('```json\n{"summary": "ok"}\n```') == '{"summary": "ok"}'


def test_embedding_function_config_roundtrip():
    ef = LocalHashEmbeddingFunction(dims=384)
    cfg = ef.get_config()
    assert cfg == {"dims": 384}
    rebuilt = LocalHashEmbeddingFunction.build_from_config(cfg)
    assert rebuilt.dims == 384


def test_study_modes_and_full_chunk_citation_fallback():
    assert set(STUDY_MODE_INSTRUCTIONS.keys()) == {"concise", "deep", "plan", "quiz", "eli5"}
    all_chunks = [
        TranscriptChunk(
            chunk_id="v_0010",
            video_id="v1234567890",
            chunk_index=10,
            start_seconds=591.0,
            end_seconds=636.0,
            text="Previous year papers reveal your true percentile before investing time.",
        )
    ]
    cits = extract_citations("Check your percentile with past papers [09:51].", sources=[], all_chunks=all_chunks)
    assert len(cits) == 1
    assert cits[0].label == "09:51"
    assert "percentile" in cits[0].excerpt


def test_gemini_five_key_pool_failover_on_429(monkeypatch):
    pool = GeminiKeyPool(keys=["k1", "k2", "k3", "k4", "k5", "k6_extra"], cooldown_seconds=60)
    assert pool.total_keys == 5

    calls: list[str] = []

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None):
            key = headers["x-goog-api-key"]
            calls.append(key)
            req = httpx.Request("POST", url)
            if key == "k1":
                return httpx.Response(429, json={"error": "rate_limit"}, request=req)
            return httpx.Response(
                200,
                json={"steps": [{"type": "model_output", "content": [{"type": "text", "text": "ok [01:00]"}]}]},
                request=req,
            )

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    data, slot = asyncio.run(pool.post_interaction("gemini-3.5-flash-lite", "test"))
    assert _extract_interactions_text(data) == "ok [01:00]"
    assert calls == ["k1", "k2"]
    assert slot == 2
    status = pool.status_summary()
    assert status["total_keys"] == 5
    assert status["cooling_down_keys"] == 1
    assert status["healthy_keys"] == 4


def test_parse_youtube_suggestions():
    raw = ["system design", ["system design interview", "System Design Interview", "system design basics", ""], [], {}]
    assert parse_youtube_suggestions(raw, limit=8) == [
        "system design interview",
        "system design basics",
    ]
    assert parse_youtube_suggestions({}, limit=8) == []


def test_hydrate_demo_seed(tmp_path):
    from pathlib import Path

    orig_chroma = config.settings.chroma_dir
    orig_notes = config.settings.notes_cache_dir
    config.settings.chroma_dir = str(tmp_path / "chroma")
    config.settings.notes_cache_dir = str(tmp_path / "notes")
    try:
        seed_dir = Path(__file__).resolve().parent.parent / "demo_seed"
        store = RAGStore()
        hydrated = store.hydrate_demo_seed(seed_dir)
        assert hydrated == 5
        assert store.count_indexed_videos() == 5
        # Idempotent on second startup
        assert store.hydrate_demo_seed(seed_dir) == 0
    finally:
        config.settings.chroma_dir = orig_chroma
        config.settings.notes_cache_dir = orig_notes


def test_parse_manual_transcript_formats():
    srt = "1\n00:00:10,000 --> 00:00:15,000\nHello world from SRT\n\n2\n00:01:05,000 --> 00:01:12,000\nSecond cue here"
    segs_srt = parse_manual_transcript(srt)
    assert len(segs_srt) == 2
    assert segs_srt[1].start_seconds == 65.0

    yt_copy = "0:00\nWelcome everyone\n1:30\nNow let us discuss scaling systems"
    segs_yt = parse_manual_transcript(yt_copy)
    assert len(segs_yt) == 2
    assert segs_yt[1].start_seconds == 90.0

    plain = "This is a plain pasted transcript without timestamps covering machine learning pipelines and vector retrieval."
    segs_plain = parse_manual_transcript(plain)
    assert len(segs_plain) >= 1
