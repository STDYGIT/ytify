import re
from typing import Any

from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api import _errors as yta_errors

from app.error_handlers import AppError
from app.models import LanguageTrack, TranscriptChunk, TranscriptSegment

# Language priority tailored for English & Hindi/Hinglish podcasts and lectures.
LANGUAGE_PRIORITY = [
    "en",
    "en-IN",
    "en-US",
    "en-GB",
    "en-CA",
    "en-AU",
    "hi",
    "hi-IN",
    "hi-Latn",
    "en-hi",
]

WHITESPACE_RE = re.compile(r"\s+")


def _clean_caption_text(raw: str) -> str:
    text = raw.replace("\n", " ").replace("\r", " ")
    text = text.replace(">>", " ")
    return WHITESPACE_RE.sub(" ", text).strip()


def _list_transcripts_compat(video_id: str) -> Any:
    """Support both youtube-transcript-api v1.x (instance API) and v0.x (class API)."""
    if hasattr(YouTubeTranscriptApi, "list_transcripts"):
        return YouTubeTranscriptApi.list_transcripts(video_id)
    api = YouTubeTranscriptApi()
    return api.list(video_id)


def _select_best_transcript(transcript_list: Any, preferred_language: str | None) -> Any:
    tracks = list(transcript_list)
    if not tracks:
        raise AppError(
            "NO_CAPTIONS",
            "This video does not have any captions or transcripts available.",
            422,
        )

    if preferred_language:
        pref_lower = preferred_language.strip().lower()
        # Exact match (manual preferred over auto-generated)
        exact = [t for t in tracks if (getattr(t, "language_code", "") or "").lower() == pref_lower]
        if exact:
            exact.sort(key=lambda t: bool(getattr(t, "is_generated", False)))
            return exact[0]
        # Prefix match (e.g., "hi" matches "hi-IN", "en" matches "en-US")
        prefix = [
            t
            for t in tracks
            if (getattr(t, "language_code", "") or "").lower().startswith(f"{pref_lower}-")
        ]
        if prefix:
            prefix.sort(key=lambda t: bool(getattr(t, "is_generated", False)))
            return prefix[0]

    def score_track(track: Any) -> tuple[int, int]:
        code = (getattr(track, "language_code", "") or "")
        code_lower = code.lower()
        is_gen = 1 if getattr(track, "is_generated", False) else 0

        # Prioritize manual English/Hindi/Hinglish, then auto-generated English/Hindi/Hinglish
        for idx, lang in enumerate(LANGUAGE_PRIORITY):
            if code_lower == lang.lower():
                return (is_gen, idx)
        if code_lower.startswith("en"):
            return (is_gen, len(LANGUAGE_PRIORITY) + 1)
        if code_lower.startswith("hi"):
            return (is_gen, len(LANGUAGE_PRIORITY) + 2)
        return (is_gen + 2, len(LANGUAGE_PRIORITY) + 10)

    tracks.sort(key=score_track)
    return tracks[0]


def _normalize_raw_segments(fetched: Any) -> list[TranscriptSegment]:
    raw_list = fetched.to_raw_data() if hasattr(fetched, "to_raw_data") else list(fetched)
    segments: list[TranscriptSegment] = []
    for item in raw_list:
        if isinstance(item, dict):
            text = _clean_caption_text(str(item.get("text", "")))
            start = float(item.get("start", 0.0))
            duration = float(item.get("duration", 0.0))
        else:
            text = _clean_caption_text(str(getattr(item, "text", "")))
            start = float(getattr(item, "start", 0.0))
            duration = float(getattr(item, "duration", 0.0))
        if not text:
            continue
        segments.append(
            TranscriptSegment(
                text=text,
                start_seconds=round(max(0.0, start), 2),
                duration_seconds=round(max(0.0, duration), 2),
            )
        )
    segments.sort(key=lambda s: s.start_seconds)
    return segments


def _map_transcript_error(exc: Exception, video_id: str) -> AppError:
    name = exc.__class__.__name__
    msg = str(exc)

    if isinstance(exc, AppError):
        return exc

    if hasattr(yta_errors, "TranscriptsDisabled") and isinstance(exc, yta_errors.TranscriptsDisabled):
        return AppError(
            "TRANSCRIPTS_DISABLED",
            "Subtitles/captions are disabled by the creator for this video.",
            422,
            {"video_id": video_id},
        )
    if hasattr(yta_errors, "NoTranscriptFound") and isinstance(exc, yta_errors.NoTranscriptFound):
        return AppError(
            "NO_CAPTIONS",
            "No English, Hindi, or compatible captions were found for this video.",
            422,
            {"video_id": video_id},
        )
    if hasattr(yta_errors, "VideoUnavailable") and isinstance(exc, yta_errors.VideoUnavailable):
        return AppError(
            "VIDEO_UNAVAILABLE",
            "This YouTube video is unavailable, private, or has been removed.",
            404,
            {"video_id": video_id},
        )
    if name in {"AgeRestricted", "VideoUnplayable"}:
        return AppError(
            "VIDEO_RESTRICTED",
            "This video is restricted and its transcript cannot be fetched automatically.",
            422,
            {"video_id": video_id},
        )
    if name in {"RequestBlocked", "IpBlocked", "TooManyRequests"}:
        return AppError(
            "RATE_LIMITED",
            "YouTube temporarily rate-limited transcript requests from this IP. Please try again shortly.",
            429,
            {"video_id": video_id},
        )
    if "no element found" in msg.lower() or "transcript" in name.lower():
        return AppError(
            "NO_CAPTIONS",
            "Could not extract captions for this video. It may not have subtitles enabled yet.",
            422,
            {"video_id": video_id},
        )
    return AppError(
        "TRANSCRIPT_FETCH_ERROR",
        f"Failed to fetch transcript for video {video_id}: {msg}",
        502,
        {"video_id": video_id},
    )


def fetch_transcript(
    video_id: str,
    preferred_language: str | None = None,
) -> tuple[list[TranscriptSegment], LanguageTrack, list[LanguageTrack]]:
    """Fetch transcript segments plus chosen language track and all available tracks."""
    try:
        transcript_list = _list_transcripts_compat(video_id)
        tracks = list(transcript_list)
        available = [
            LanguageTrack(
                code=str(getattr(t, "language_code", "unknown")),
                name=str(getattr(t, "language", getattr(t, "language_code", "Unknown"))),
                is_generated=bool(getattr(t, "is_generated", False)),
                is_translatable=bool(getattr(t, "is_translatable", False)),
            )
            for t in tracks
        ]
        chosen = _select_best_transcript(tracks, preferred_language)
        fetched = chosen.fetch()
        segments = _normalize_raw_segments(fetched)
        if not segments:
            raise AppError(
                "NO_CAPTIONS",
                "This video's caption track is empty. Try selecting another language track if available.",
                422,
                {"video_id": video_id},
            )
        chosen_track = LanguageTrack(
            code=str(getattr(chosen, "language_code", "unknown")),
            name=str(getattr(chosen, "language", getattr(chosen, "language_code", "Unknown"))),
            is_generated=bool(getattr(chosen, "is_generated", False)),
            is_translatable=bool(getattr(chosen, "is_translatable", False)),
        )
        return segments, chosen_track, available
    except AppError:
        raise
    except Exception as exc:
        raise _map_transcript_error(exc, video_id) from exc


def chunk_transcript(
    video_id: str,
    segments: list[TranscriptSegment],
    window_seconds: int = 45,
    overlap_seconds: int = 10,
    language: str = "en",
    language_name: str = "English",
    is_generated: bool = False,
) -> list[TranscriptChunk]:
    """Group caption cues into overlapping time windows (default 45s window, 10s overlap)."""
    if not segments:
        return []

    window = max(15, int(window_seconds))
    overlap = max(0, min(int(overlap_seconds), window - 5))
    step = window - overlap

    first_start = segments[0].start_seconds
    last_end = max(s.start_seconds + max(s.duration_seconds, 1.0) for s in segments)

    chunks: list[TranscriptChunk] = []
    seen_segment_spans: set[tuple[int, int]] = set()

    w_start = first_start
    chunk_index = 0

    while w_start < last_end:
        w_end = w_start + window
        included_indices: list[int] = []
        included_segments: list[TranscriptSegment] = []

        for idx, seg in enumerate(segments):
            seg_start = seg.start_seconds
            seg_end = seg.start_seconds + max(seg.duration_seconds, 0.5)
            # Include any cue that overlaps [w_start, w_end)
            if seg_start < w_end and seg_end > w_start:
                included_indices.append(idx)
                included_segments.append(seg)
            elif seg_start >= w_end:
                break

        if included_segments:
            span = (included_indices[0], included_indices[-1])
            if span not in seen_segment_spans:
                seen_segment_spans.add(span)
                combined_text = WHITESPACE_RE.sub(
                    " ", " ".join(s.text for s in included_segments)
                ).strip()
                if combined_text:
                    exact_start = included_segments[0].start_seconds
                    exact_end = max(
                        s.start_seconds + max(s.duration_seconds, 1.0)
                        for s in included_segments
                    )
                    chunks.append(
                        TranscriptChunk(
                            chunk_id=f"{video_id}_{chunk_index:04d}",
                            video_id=video_id,
                            chunk_index=chunk_index,
                            start_seconds=round(exact_start, 2),
                            end_seconds=round(exact_end, 2),
                            text=combined_text,
                            language=language,
                            language_name=language_name,
                            is_generated=is_generated,
                        )
                    )
                    chunk_index += 1

        if w_end >= last_end:
            break
        w_start += step

    return chunks
