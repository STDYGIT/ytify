import re
from typing import Literal
from urllib.parse import parse_qs, urlparse

import httpx

from app.config import settings
from app.error_handlers import AppError
from app.models import SearchResponse, VideoMetadata

YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")


def format_timestamp(seconds: float) -> str:
    total = max(0, int(seconds))
    hours, rem = divmod(total, 3600)
    minutes, secs = divmod(rem, 60)
    if hours > 0:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def parse_timestamp_to_seconds(label: str) -> float:
    cleaned = label.strip().strip("[]()")
    parts = cleaned.split(":")
    if not all(p.isdigit() for p in parts):
        return 0.0
    nums = [int(p) for p in parts]
    if len(nums) == 3:
        return float(nums[0] * 3600 + nums[1] * 60 + nums[2])
    if len(nums) == 2:
        return float(nums[0] * 60 + nums[1])
    if len(nums) == 1:
        return float(nums[0])
    return 0.0


def parse_iso8601_duration(duration: str | None) -> int | None:
    if not duration:
        return None
    match = ISO_DURATION_RE.match(duration)
    if not match:
        return None
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


def parse_youtube_input(raw: str) -> tuple[Literal["search", "video", "playlist"], str | None, str | None]:
    """Classify user input into ('video', video_id, playlist_id), ('playlist', None, playlist_id), or ('search', None, None)."""
    text = raw.strip()
    if not text:
        raise AppError("EMPTY_INPUT", "Please enter a YouTube URL, video ID, or search query.", 400)

    if VIDEO_ID_RE.match(text):
        return "video", text, None

    # Allow URLs pasted without protocol (e.g. youtube.com/watch?v=... or youtu.be/...)
    candidate = text
    if not re.match(r"^https?://", candidate, re.IGNORECASE) and (
        "youtube.com" in candidate.lower() or "youtu.be" in candidate.lower()
    ):
        candidate = f"https://{candidate}"

    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower().removeprefix("www.").removeprefix("m.")

    if host in {"youtube.com", "youtube-nocookie.com", "music.youtube.com"}:
        qs = parse_qs(parsed.query)
        playlist_id = qs.get("list", [None])[0]
        video_id = qs.get("v", [None])[0]

        if video_id and VIDEO_ID_RE.match(video_id):
            return "video", video_id, playlist_id

        path_parts = [p for p in parsed.path.split("/") if p]
        if len(path_parts) >= 2 and path_parts[0] in {"shorts", "embed", "live", "v"}:
            candidate_id = path_parts[1]
            if VIDEO_ID_RE.match(candidate_id):
                return "video", candidate_id, playlist_id

        if playlist_id:
            return "playlist", None, playlist_id

        raise AppError(
            "INVALID_URL",
            "Could not find a valid YouTube video or playlist ID in that URL.",
            400,
        )

    if host == "youtu.be":
        path_parts = [p for p in parsed.path.split("/") if p]
        qs = parse_qs(parsed.query)
        playlist_id = qs.get("list", [None])[0]
        if path_parts and VIDEO_ID_RE.match(path_parts[0]):
            return "video", path_parts[0], playlist_id
        raise AppError("INVALID_URL", "Could not find a valid YouTube video ID in that short URL.", 400)

    return "search", None, None


def _pick_thumbnail(thumbnails: dict | None, video_id: str) -> str:
    if thumbnails:
        for key in ("maxres", "standard", "high", "medium", "default"):
            item = thumbnails.get(key)
            if item and item.get("url"):
                return item["url"]
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"


def _handle_youtube_api_error(resp: httpx.Response) -> None:
    if resp.status_code < 400:
        return
    message = f"YouTube Data API returned HTTP {resp.status_code}."
    reason = ""
    try:
        payload = resp.json()
        err = payload.get("error", {})
        message = err.get("message", message)
        errors = err.get("errors", [])
        if errors:
            reason = errors[0].get("reason", "")
    except Exception:
        pass

    if reason in {"quotaExceeded", "dailyLimitExceeded"}:
        raise AppError(
            "YOUTUBE_QUOTA_EXCEEDED",
            "YouTube Data API quota exceeded. You can still paste any direct YouTube video URL to study it.",
            429,
        )
    if reason in {"keyInvalid", "accessNotConfigured", "ipRefererBlocked"}:
        raise AppError(
            "YOUTUBE_API_KEY_INVALID",
            f"YouTube Data API key error: {message}",
            401,
        )
    if resp.status_code == 403 or reason in {"forbidden", "PERMISSION_DENIED"}:
        raise AppError(
            "YOUTUBE_API_FORBIDDEN",
            "YouTube Data API v3 denied access (403). Enable 'YouTube Data API v3' in Google Cloud Console for this project and ensure your API key's restrictions allow it.",
            403,
            {"reason": reason},
        )
    raise AppError("YOUTUBE_API_ERROR", message, 502, {"reason": reason})


async def _fetch_video_details(client: httpx.AsyncClient, video_ids: list[str]) -> list[VideoMetadata]:
    if not video_ids:
        return []
    params = {
        "part": "snippet,contentDetails,statistics",
        "id": ",".join(video_ids[:50]),
        "key": settings.youtube_api_key.strip(),
    }
    resp = await client.get(f"{YOUTUBE_API_BASE}/videos", params=params)
    _handle_youtube_api_error(resp)
    data = resp.json()

    videos: list[VideoMetadata] = []
    for item in data.get("items", []):
        vid = item["id"]
        snippet = item.get("snippet", {})
        content = item.get("contentDetails", {})
        stats = item.get("statistics", {})
        view_raw = stats.get("viewCount")
        videos.append(
            VideoMetadata(
                video_id=vid,
                title=snippet.get("title", f"Video {vid}"),
                channel_title=snippet.get("channelTitle", "Unknown Channel"),
                thumbnail_url=_pick_thumbnail(snippet.get("thumbnails"), vid),
                description=(snippet.get("description") or "")[:600],
                duration_seconds=parse_iso8601_duration(content.get("duration")),
                published_at=snippet.get("publishedAt"),
                view_count=int(view_raw) if view_raw and str(view_raw).isdigit() else None,
                url=f"https://www.youtube.com/watch?v={vid}",
            )
        )
    return videos


async def fetch_oembed_metadata(video_id: str) -> VideoMetadata:
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                "https://www.youtube.com/oembed",
                params={"url": watch_url, "format": "json"},
            )
            if resp.status_code == 200:
                data = resp.json()
                return VideoMetadata(
                    video_id=video_id,
                    title=data.get("title", f"YouTube Video ({video_id})"),
                    channel_title=data.get("author_name", "YouTube Creator"),
                    thumbnail_url=data.get("thumbnail_url")
                    or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
                    url=watch_url,
                )
    except Exception:
        pass

    return VideoMetadata(
        video_id=video_id,
        title=f"YouTube Video ({video_id})",
        channel_title="YouTube Creator",
        thumbnail_url=f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg",
        url=watch_url,
    )


async def get_video_metadata(video_id: str) -> VideoMetadata:
    if settings.has_youtube_api_key:
        try:
            async with httpx.AsyncClient(timeout=12.0) as client:
                items = await _fetch_video_details(client, [video_id])
                if items:
                    return items[0]
        except AppError:
            # Fall back to oEmbed for direct URL metadata if API quota/key fails
            pass
    return await fetch_oembed_metadata(video_id)


async def get_playlist_videos(playlist_id: str, max_results: int = 25) -> tuple[str | None, list[VideoMetadata]]:
    if not settings.has_youtube_api_key:
        raise AppError(
            "YOUTUBE_API_KEY_MISSING",
            "Loading playlists requires a YOUTUBE_API_KEY in backend/.env. Paste an individual video URL to index it immediately.",
            400,
        )
    async with httpx.AsyncClient(timeout=15.0) as client:
        pl_resp = await client.get(
            f"{YOUTUBE_API_BASE}/playlists",
            params={
                "part": "snippet",
                "id": playlist_id,
                "key": settings.youtube_api_key.strip(),
            },
        )
        _handle_youtube_api_error(pl_resp)
        pl_items = pl_resp.json().get("items", [])
        if not pl_items:
            raise AppError("PLAYLIST_NOT_FOUND", "Playlist not found or is private.", 404)
        playlist_title = pl_items[0].get("snippet", {}).get("title")

        items_resp = await client.get(
            f"{YOUTUBE_API_BASE}/playlistItems",
            params={
                "part": "contentDetails,snippet",
                "playlistId": playlist_id,
                "maxResults": min(max(1, max_results), 50),
                "key": settings.youtube_api_key.strip(),
            },
        )
        _handle_youtube_api_error(items_resp)
        raw_items = items_resp.json().get("items", [])
        video_ids = [
            it.get("contentDetails", {}).get("videoId")
            for it in raw_items
            if it.get("contentDetails", {}).get("videoId")
        ]
        if not video_ids:
            return playlist_title, []
        videos = await _fetch_video_details(client, video_ids)
        # Preserve playlist ordering
        order_map = {vid: idx for idx, vid in enumerate(video_ids)}
        videos.sort(key=lambda v: order_map.get(v.video_id, 999))
        return playlist_title, videos


async def search_youtube(query: str, max_results: int = 12) -> SearchResponse:
    input_type, video_id, playlist_id = parse_youtube_input(query)

    if input_type == "video" and video_id:
        video = await get_video_metadata(video_id)
        return SearchResponse(
            query=query,
            input_type="video",
            videos=[video],
            playlist_id=playlist_id,
            source="youtube_data_api" if settings.has_youtube_api_key else "oembed",
        )

    if input_type == "playlist" and playlist_id:
        title, videos = await get_playlist_videos(playlist_id, max_results=max(max_results, 25))
        return SearchResponse(
            query=query,
            input_type="playlist",
            videos=videos,
            playlist_id=playlist_id,
            playlist_title=title,
            source="youtube_data_api",
        )

    if not settings.has_youtube_api_key:
        raise AppError(
            "YOUTUBE_API_KEY_MISSING",
            "Keyword search uses the YouTube Data API v3. Add YOUTUBE_API_KEY to backend/.env, or paste any direct YouTube video URL right now.",
            400,
        )

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            f"{YOUTUBE_API_BASE}/search",
            params={
                "part": "snippet",
                "q": query.strip(),
                "type": "video",
                "maxResults": min(max(1, max_results), 25),
                "relevanceLanguage": "en",
                "key": settings.youtube_api_key.strip(),
            },
        )
        _handle_youtube_api_error(resp)
        items = resp.json().get("items", [])
        video_ids = [it.get("id", {}).get("videoId") for it in items if it.get("id", {}).get("videoId")]
        videos = await _fetch_video_details(client, video_ids)
        order_map = {vid: idx for idx, vid in enumerate(video_ids)}
        videos.sort(key=lambda v: order_map.get(v.video_id, 999))
        return SearchResponse(
            query=query,
            input_type="search",
            videos=videos,
            source="youtube_data_api",
        )


def parse_youtube_suggestions(payload: object, limit: int = 8) -> list[str]:
    """Parse YouTube autocomplete response ([query, [suggestions...]])."""
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for item in payload[1]:
        text = str(item).strip()
        key = text.lower()
        if text and key not in seen:
            seen.add(key)
            cleaned.append(text)
            if len(cleaned) >= limit:
                break
    return cleaned


async def suggest_youtube_queries(query: str, limit: int = 8) -> list[str]:
    """Fetch live YouTube-style search autocomplete suggestions."""
    text = query.strip()
    if len(text) < 2:
        return []
    # Skip autocomplete for direct YouTube URLs or raw 11-char video IDs
    if VIDEO_ID_RE.match(text) or "youtube.com" in text.lower() or "youtu.be" in text.lower():
        return []

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            resp = await client.get(
                "https://suggestqueries.google.com/complete/search",
                params={"client": "firefox", "ds": "yt", "q": text},
                headers={"User-Agent": "Mozilla/5.0"},
            )
            if resp.status_code != 200:
                return []
            return parse_youtube_suggestions(resp.json(), limit=limit)
    except Exception:
        return []
