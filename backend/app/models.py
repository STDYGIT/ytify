from typing import Literal

from pydantic import BaseModel, Field


class VideoMetadata(BaseModel):
    video_id: str
    title: str
    channel_title: str = "Unknown Channel"
    thumbnail_url: str = ""
    description: str = ""
    duration_seconds: int | None = None
    published_at: str | None = None
    view_count: int | None = None
    url: str = ""


class SearchResponse(BaseModel):
    query: str
    input_type: Literal["search", "video", "playlist"]
    videos: list[VideoMetadata] = Field(default_factory=list)
    playlist_id: str | None = None
    playlist_title: str | None = None
    source: Literal["youtube_data_api", "oembed"] = "youtube_data_api"


class SuggestResponse(BaseModel):
    query: str
    suggestions: list[str] = Field(default_factory=list)


class LanguageTrack(BaseModel):
    code: str
    name: str
    is_generated: bool = False
    is_translatable: bool = False


class TranscriptSegment(BaseModel):
    text: str
    start_seconds: float
    duration_seconds: float


class TranscriptChunk(BaseModel):
    chunk_id: str
    video_id: str
    chunk_index: int
    start_seconds: float
    end_seconds: float
    text: str
    language: str = "en"
    language_name: str = "English"
    is_generated: bool = False


class Citation(BaseModel):
    label: str
    start_seconds: float
    end_seconds: float | None = None
    excerpt: str = ""
    relevance_score: float | None = None


class StudyTakeaway(BaseModel):
    title: str
    detail: str
    timestamp_label: str
    start_seconds: float


class StudyChapter(BaseModel):
    label: str
    start_seconds: float
    topic: str
    summary: str


class StudyNotes(BaseModel):
    summary: str
    who_its_for: str = ""
    key_takeaways: list[StudyTakeaway] = Field(default_factory=list)
    action_items: list[str] = Field(default_factory=list)
    chapters: list[StudyChapter] = Field(default_factory=list)
    key_concepts: list[str] = Field(default_factory=list)
    suggested_questions: list[str] = Field(default_factory=list)
    generated_by: Literal["gemini", "openai", "extractive"] = "extractive"


class IndexVideoRequest(BaseModel):
    url_or_id: str = Field(..., min_length=1, description="YouTube URL or 11-character video ID")
    preferred_language: str | None = Field(default=None, description="Optional language code (e.g. en, hi)")
    force_reindex: bool = False


class IndexManualTranscriptRequest(BaseModel):
    url_or_id: str = Field(..., min_length=1, description="YouTube URL or 11-character video ID")
    transcript_text: str = Field(..., min_length=10, max_length=250000, description="Pasted transcript, SRT, or VTT")
    language_name: str = "Manual / Pasted"


class IndexedVideoSummary(BaseModel):
    video_id: str
    title: str
    channel_title: str
    thumbnail_url: str
    duration_seconds: int | None = None
    language: str
    language_name: str
    is_generated: bool
    chunk_count: int
    indexed_at: str


class IndexVideoResponse(BaseModel):
    video: VideoMetadata
    language: str
    language_name: str
    is_generated: bool
    available_languages: list[LanguageTrack] = Field(default_factory=list)
    chunk_count: int
    chunk_seconds: int
    chunk_overlap_seconds: int
    chunks: list[TranscriptChunk] = Field(default_factory=list)
    study_notes: StudyNotes
    from_cache: bool = False
    indexed_at: str


StudyMode = Literal["concise", "deep", "plan", "quiz", "eli5"]


class ChatMessageInput(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    video_id: str
    question: str = Field(..., min_length=1, max_length=2000)
    history: list[ChatMessageInput] = Field(default_factory=list)
    top_k: int = Field(default=6, ge=1, le=12)
    mode: StudyMode = "concise"


class RetrievedSource(BaseModel):
    chunk_id: str
    start_seconds: float
    end_seconds: float
    timestamp_label: str
    text: str
    score: float


class ChatResponse(BaseModel):
    video_id: str
    answer: str
    citations: list[Citation] = Field(default_factory=list)
    sources: list[RetrievedSource] = Field(default_factory=list)
    provider: Literal["gemini", "openai", "extractive"] = "extractive"
    mode: StudyMode = "concise"
    model_used: str | None = None
    key_slot_used: int | None = None
    latency_ms: int | None = None


class KeyPoolSlotStatus(BaseModel):
    slot: int
    status: Literal["healthy", "cooldown"]
    cooldown_remaining_s: int = 0
    calls: int = 0
    errors: int = 0
    last_error: str | None = None


class GeminiPoolStatus(BaseModel):
    total_keys: int = 0
    healthy_keys: int = 0
    cooling_down_keys: int = 0
    slots: list[KeyPoolSlotStatus] = Field(default_factory=list)


class HealthResponse(BaseModel):
    status: str = "ok"
    youtube_api_configured: bool
    llm_provider: Literal["gemini", "openai", "extractive"]
    llm_model: str | None = None
    gemini_pool: GeminiPoolStatus | None = None
    indexed_video_count: int
    chunk_seconds: int
    chunk_overlap_seconds: int
