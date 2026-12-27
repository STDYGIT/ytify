import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Query, Request
from fastapi.middleware.cors import CORSMiddleware

logger = logging.getLogger(__name__)

from app.config import settings
from app.error_handlers import AppError, register_error_handlers
from app.llm_service import generate_chat_answer, generate_study_notes, get_gemini_pool
from app.models import (
    ChatRequest,
    ChatResponse,
    GeminiPoolStatus,
    HealthResponse,
    IndexedVideoSummary,
    IndexManualTranscriptRequest,
    IndexVideoRequest,
    IndexVideoResponse,
    LanguageTrack,
    RetrievedSource,
    SearchResponse,
    StudyNotes,
    SuggestResponse,
    TranscriptChunk,
    VideoMetadata,
)
from app.rag_store import content_tokens, get_rag_store
from app.transcript_service import chunk_transcript, fetch_transcript, parse_manual_transcript
from app.youtube_utils import (
    format_timestamp,
    get_playlist_videos,
    get_video_metadata,
    parse_youtube_input,
    search_youtube,
    suggest_youtube_queries,
)

SUMMARY_INTENT_WORDS = ("summarize", "summary", "core ideas", "overview", "main points", "key takeaways", "tl;dr", "tldr")
FULL_CONTEXT_CHAR_LIMIT = 45000


def _merge_note_matched_sources(
    question: str,
    study_notes: dict,
    all_chunks: list[TranscriptChunk],
    base_sources: list[RetrievedSource],
    max_total: int = 10,
) -> list[RetrievedSource]:
    """Boost cross-lingual recall (e.g. English query against Hindi transcript) using AI-generated notes timestamps."""
    q_tokens = set(content_tokens(question))
    if not q_tokens or not all_chunks:
        return base_sources

    matched_secs: list[float] = []
    for item in study_notes.get("key_takeaways", []):
        blob = f"{item.get('title', '')} {item.get('detail', '')}".lower()
        if any(t in blob for t in q_tokens):
            matched_secs.append(float(item.get("start_seconds", 0.0)))
    for ch in study_notes.get("chapters", []):
        blob = f"{ch.get('topic', '')} {ch.get('summary', '')}".lower()
        if any(t in blob for t in q_tokens):
            matched_secs.append(float(ch.get("start_seconds", 0.0)))

    seen = {s.chunk_id for s in base_sources}
    merged = list(base_sources)
    for sec in matched_secs:
        nearest = min(all_chunks, key=lambda c: abs(c.start_seconds - sec))
        if nearest.chunk_id not in seen:
            seen.add(nearest.chunk_id)
            merged.insert(
                0,
                RetrievedSource(
                    chunk_id=nearest.chunk_id,
                    start_seconds=nearest.start_seconds,
                    end_seconds=nearest.end_seconds,
                    timestamp_label=format_timestamp(nearest.start_seconds),
                    text=nearest.text,
                    score=0.85,
                ),
            )
    return merged[:max_total]


def _select_summary_sources(chunks: list[TranscriptChunk], max_sources: int = 8) -> list[RetrievedSource]:
    if not chunks:
        return []
    step = max(1, len(chunks) // max_sources)
    picked = chunks[::step][:max_sources]
    if chunks[-1] not in picked and len(picked) < max_sources:
        picked.append(chunks[-1])
    return [
        RetrievedSource(
            chunk_id=c.chunk_id,
            start_seconds=c.start_seconds,
            end_seconds=c.end_seconds,
            timestamp_label=format_timestamp(c.start_seconds),
            text=c.text,
            score=1.0,
        )
        for c in picked
    ]

@asynccontextmanager
async def lifespan(_app: FastAPI):
    seed_dir = Path(__file__).resolve().parent.parent / "demo_seed"
    try:
        hydrated = get_rag_store().hydrate_demo_seed(seed_dir)
        if hydrated:
            logger.info("Hydrated %d demo seed videos into ChromaDB.", hydrated)
    except Exception as exc:
        logger.warning("Demo seed hydration skipped: %s", exc)
    yield


app = FastAPI(
    title="YouTube RAG Study & Podcast Assistant API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in settings.cors_origin_list if "*" not in o],
    allow_origin_regex=r"https://.*\.(vercel\.app|netlify\.app|fly\.dev)",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_error_handlers(app)


@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    t0 = time.monotonic()
    response = await call_next(request)
    elapsed_ms = int((time.monotonic() - t0) * 1000)
    response.headers["X-Process-Time-Ms"] = str(elapsed_ms)
    return response


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    store = get_rag_store()
    model = (
        settings.gemini_model
        if settings.llm_provider == "gemini"
        else settings.openai_model
        if settings.llm_provider == "openai"
        else None
    )
    pool_status = (
        GeminiPoolStatus(**get_gemini_pool().status_summary())
        if settings.llm_provider == "gemini"
        else None
    )
    return HealthResponse(
        status="ok",
        youtube_api_configured=settings.has_youtube_api_key,
        llm_provider=settings.llm_provider,
        llm_model=model,
        gemini_pool=pool_status,
        indexed_video_count=store.count_indexed_videos(),
        chunk_seconds=settings.chunk_seconds,
        chunk_overlap_seconds=settings.chunk_overlap_seconds,
    )


@app.get("/api/search", response_model=SearchResponse)
async def search(
    q: str = Query(..., min_length=1, description="YouTube search query, video URL, or playlist URL"),
    max_results: int = Query(12, ge=1, le=25),
) -> SearchResponse:
    return await search_youtube(q, max_results=max_results)


@app.get("/api/suggest", response_model=SuggestResponse)
async def suggest(
    q: str = Query("", description="Partial query for YouTube autocomplete suggestions"),
    limit: int = Query(8, ge=1, le=12),
) -> SuggestResponse:
    suggestions = await suggest_youtube_queries(q, limit=limit)
    return SuggestResponse(query=q, suggestions=suggestions)


@app.get("/api/playlists/{playlist_id}", response_model=SearchResponse)
async def playlist(playlist_id: str, max_results: int = Query(25, ge=1, le=50)) -> SearchResponse:
    title, videos = await get_playlist_videos(playlist_id, max_results=max_results)
    return SearchResponse(
        query=playlist_id,
        input_type="playlist",
        videos=videos,
        playlist_id=playlist_id,
        playlist_title=title,
        source="youtube_data_api",
    )


@app.get("/api/videos", response_model=list[IndexedVideoSummary])
async def list_videos() -> list[IndexedVideoSummary]:
    return get_rag_store().list_indexed_videos()


async def _upgrade_notes_if_needed(record: dict) -> dict:
    """If notes were previously cached in extractive mode and an LLM is now configured, regenerate them."""
    notes = record.get("study_notes", {})
    if notes.get("generated_by") == "extractive" and settings.llm_provider != "extractive":
        video = VideoMetadata(**record["video"])
        chunks = [TranscriptChunk(**c) for c in record.get("chunks", [])]
        if chunks:
            new_notes = await generate_study_notes(video, chunks)
            if new_notes.generated_by != "extractive":
                store = get_rag_store()
                lang = LanguageTrack(
                    code=record.get("language", "en"),
                    name=record.get("language_name", "English"),
                    is_generated=bool(record.get("is_generated", False)),
                )
                avail = [LanguageTrack(**t) for t in record.get("available_languages", [])]
                indexed_at = store.save_video_record(
                    video=video,
                    language=lang,
                    available_languages=avail,
                    chunks=chunks,
                    study_notes=new_notes,
                    chunk_seconds=int(record.get("chunk_seconds", settings.chunk_seconds)),
                    chunk_overlap_seconds=int(record.get("chunk_overlap_seconds", settings.chunk_overlap_seconds)),
                )
                record["study_notes"] = new_notes.model_dump()
                record["indexed_at"] = indexed_at
    return record


@app.get("/api/videos/{video_id}", response_model=IndexVideoResponse)
async def get_video(video_id: str) -> IndexVideoResponse:
    store = get_rag_store()
    record = store.load_video_record(video_id)
    if not record:
        raise AppError("VIDEO_NOT_INDEXED", "This video has not been indexed yet.", 404)
    record = await _upgrade_notes_if_needed(record)
    return _record_to_response(record, from_cache=True)


@app.delete("/api/videos/{video_id}")
async def delete_video(video_id: str) -> dict:
    removed = get_rag_store().delete_video(video_id)
    return {"deleted": removed, "video_id": video_id}


def _record_to_response(record: dict, from_cache: bool) -> IndexVideoResponse:
    chunks = [TranscriptChunk(**c) for c in record.get("chunks", [])]
    return IndexVideoResponse(
        video=VideoMetadata(**record["video"]),
        language=record.get("language", "en"),
        language_name=record.get("language_name", "English"),
        is_generated=bool(record.get("is_generated", False)),
        available_languages=[LanguageTrack(**t) for t in record.get("available_languages", [])],
        chunk_count=len(chunks),
        chunk_seconds=int(record.get("chunk_seconds", settings.chunk_seconds)),
        chunk_overlap_seconds=int(record.get("chunk_overlap_seconds", settings.chunk_overlap_seconds)),
        chunks=chunks,
        study_notes=StudyNotes(**record["study_notes"]),
        from_cache=from_cache,
        indexed_at=record.get("indexed_at", ""),
    )


@app.post("/api/videos/index", response_model=IndexVideoResponse)
async def index_video(payload: IndexVideoRequest) -> IndexVideoResponse:
    input_type, video_id, _playlist_id = parse_youtube_input(payload.url_or_id)
    if input_type != "video" or not video_id:
        raise AppError(
            "NOT_A_VIDEO",
            "Please provide a single YouTube video URL or 11-character video ID to index.",
            400,
        )

    store = get_rag_store()
    if not payload.force_reindex:
        cached = store.load_video_record(video_id)
        if cached:
            matches_lang = (
                not payload.preferred_language
                or cached.get("language", "").lower() == payload.preferred_language.strip().lower()
            )
            if matches_lang:
                cached = await _upgrade_notes_if_needed(cached)
                return _record_to_response(cached, from_cache=True)

    video = await get_video_metadata(video_id)
    segments, chosen_track, available_tracks = fetch_transcript(
        video_id,
        preferred_language=payload.preferred_language,
    )
    chunks = chunk_transcript(
        video_id=video_id,
        segments=segments,
        window_seconds=settings.chunk_seconds,
        overlap_seconds=settings.chunk_overlap_seconds,
        language=chosen_track.code,
        language_name=chosen_track.name,
        is_generated=chosen_track.is_generated,
    )
    store.index_chunks(video_id, chunks)
    study_notes = await generate_study_notes(video, chunks)
    indexed_at = store.save_video_record(
        video=video,
        language=chosen_track,
        available_languages=available_tracks,
        chunks=chunks,
        study_notes=study_notes,
        chunk_seconds=settings.chunk_seconds,
        chunk_overlap_seconds=settings.chunk_overlap_seconds,
    )

    return IndexVideoResponse(
        video=video,
        language=chosen_track.code,
        language_name=chosen_track.name,
        is_generated=chosen_track.is_generated,
        available_languages=available_tracks,
        chunk_count=len(chunks),
        chunk_seconds=settings.chunk_seconds,
        chunk_overlap_seconds=settings.chunk_overlap_seconds,
        chunks=chunks,
        study_notes=study_notes,
        from_cache=False,
        indexed_at=indexed_at,
    )


@app.post("/api/videos/index-manual", response_model=IndexVideoResponse)
async def index_video_manual(payload: IndexManualTranscriptRequest) -> IndexVideoResponse:
    """Index a user-pasted transcript, SRT, or VTT (useful when YouTube rate-limits cloud IPs)."""
    input_type, video_id, _playlist_id = parse_youtube_input(payload.url_or_id)
    if input_type != "video" or not video_id:
        raise AppError(
            "NOT_A_VIDEO",
            "Please provide a single YouTube video URL or 11-character video ID.",
            400,
        )

    store = get_rag_store()
    video = await get_video_metadata(video_id)
    segments = parse_manual_transcript(payload.transcript_text)
    track = LanguageTrack(
        code="manual",
        name=payload.language_name.strip() or "Manual / Pasted",
        is_generated=False,
        is_translatable=False,
    )
    chunks = chunk_transcript(
        video_id=video_id,
        segments=segments,
        window_seconds=settings.chunk_seconds,
        overlap_seconds=settings.chunk_overlap_seconds,
        language=track.code,
        language_name=track.name,
        is_generated=False,
    )
    store.index_chunks(video_id, chunks)
    study_notes = await generate_study_notes(video, chunks)
    indexed_at = store.save_video_record(
        video=video,
        language=track,
        available_languages=[track],
        chunks=chunks,
        study_notes=study_notes,
        chunk_seconds=settings.chunk_seconds,
        chunk_overlap_seconds=settings.chunk_overlap_seconds,
    )
    return IndexVideoResponse(
        video=video,
        language=track.code,
        language_name=track.name,
        is_generated=False,
        available_languages=[track],
        chunk_count=len(chunks),
        chunk_seconds=settings.chunk_seconds,
        chunk_overlap_seconds=settings.chunk_overlap_seconds,
        chunks=chunks,
        study_notes=study_notes,
        from_cache=False,
        indexed_at=indexed_at,
    )


@app.post("/api/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest) -> ChatResponse:
    store = get_rag_store()
    record = store.load_video_record(payload.video_id)
    if not record:
        raise AppError(
            "VIDEO_NOT_INDEXED",
            "Please index this video first before asking questions.",
            404,
        )

    video = VideoMetadata(**record["video"])
    all_chunks = [TranscriptChunk(**c) for c in record.get("chunks", [])]
    total_chars = sum(len(c.text) for c in all_chunks)

    q_lower = payload.question.lower()
    if any(kw in q_lower for kw in SUMMARY_INTENT_WORDS):
        sources = _select_summary_sources(all_chunks, max_sources=max(payload.top_k, 8))
    else:
        sources = store.query_chunks(
            video_id=payload.video_id,
            query=payload.question,
            top_k=payload.top_k,
        )
        sources = _merge_note_matched_sources(
            payload.question,
            record.get("study_notes", {}),
            all_chunks,
            sources,
            max_total=max(payload.top_k + 2, 8),
        )

    # For videos up to ~35 min (<= 45k chars), pass the full timestamped transcript to Gemini/OpenAI
    # so cross-lingual (Hindi/Hinglish <-> English) and nuanced questions never miss a segment.
    full_chunks_for_llm = (
        all_chunks if (settings.llm_provider != "extractive" and total_chars <= FULL_CONTEXT_CHAR_LIMIT) else None
    )

    t0 = time.monotonic()
    answer, citations, provider, model_used, key_slot_used = await generate_chat_answer(
        video=video,
        question=payload.question,
        sources=sources,
        history=payload.history,
        full_transcript_chunks=full_chunks_for_llm,
        mode=payload.mode,
    )
    latency_ms = int((time.monotonic() - t0) * 1000)
    return ChatResponse(
        video_id=payload.video_id,
        answer=answer,
        citations=citations,
        sources=sources,
        provider=provider,  # type: ignore[arg-type]
        mode=payload.mode,
        model_used=model_used,
        key_slot_used=key_slot_used,
        latency_ms=latency_ms,
    )
