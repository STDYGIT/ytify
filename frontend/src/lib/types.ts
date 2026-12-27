export type LLMProvider = "gemini" | "openai" | "extractive";

export type StudyMode = "concise" | "deep" | "plan" | "quiz" | "eli5";

export interface VideoMetadata {
  video_id: string;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  description: string;
  duration_seconds: number | null;
  published_at: string | null;
  view_count: number | null;
  url: string;
}

export interface SearchResponse {
  query: string;
  input_type: "search" | "video" | "playlist";
  videos: VideoMetadata[];
  playlist_id: string | null;
  playlist_title: string | null;
  source: "youtube_data_api" | "oembed";
}

export interface SuggestResponse {
  query: string;
  suggestions: string[];
}

export interface LanguageTrack {
  code: string;
  name: string;
  is_generated: boolean;
  is_translatable: boolean;
}

export interface TranscriptChunk {
  chunk_id: string;
  video_id: string;
  chunk_index: number;
  start_seconds: number;
  end_seconds: number;
  text: string;
  language: string;
  language_name: string;
  is_generated: boolean;
}

export interface Citation {
  label: string;
  start_seconds: number;
  end_seconds: number | null;
  excerpt: string;
  relevance_score: number | null;
}

export interface StudyTakeaway {
  title: string;
  detail: string;
  timestamp_label: string;
  start_seconds: number;
}

export interface StudyChapter {
  label: string;
  start_seconds: number;
  topic: string;
  summary: string;
}

export interface StudyNotes {
  summary: string;
  who_its_for?: string;
  key_takeaways: StudyTakeaway[];
  action_items?: string[];
  chapters: StudyChapter[];
  key_concepts: string[];
  suggested_questions: string[];
  generated_by: LLMProvider;
}

export interface IndexedVideoSummary {
  video_id: string;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  duration_seconds: number | null;
  language: string;
  language_name: string;
  is_generated: boolean;
  chunk_count: number;
  indexed_at: string;
}

export interface IndexVideoResponse {
  video: VideoMetadata;
  language: string;
  language_name: string;
  is_generated: boolean;
  available_languages: LanguageTrack[];
  chunk_count: number;
  chunk_seconds: number;
  chunk_overlap_seconds: number;
  chunks: TranscriptChunk[];
  study_notes: StudyNotes;
  from_cache: boolean;
  indexed_at: string;
}

export interface RetrievedSource {
  chunk_id: string;
  start_seconds: number;
  end_seconds: number;
  timestamp_label: string;
  text: string;
  score: number;
}

export interface ChatResponse {
  video_id: string;
  answer: string;
  citations: Citation[];
  sources: RetrievedSource[];
  provider: LLMProvider;
  mode: StudyMode;
  model_used?: string | null;
  key_slot_used?: number | null;
  latency_ms?: number | null;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  sources?: RetrievedSource[];
  provider?: LLMProvider;
  mode?: StudyMode;
  modelUsed?: string | null;
  keySlotUsed?: number | null;
  latencyMs?: number | null;
  isError?: boolean;
  createdAt: number;
}

export interface GeminiPoolStatus {
  total_keys: number;
  healthy_keys: number;
  cooling_down_keys: number;
  slots: Array<{
    slot: number;
    status: "healthy" | "cooldown";
    cooldown_remaining_s: number;
    calls: number;
    errors: number;
    last_error: string | null;
  }>;
}

export interface HealthResponse {
  status: string;
  youtube_api_configured: boolean;
  llm_provider: LLMProvider;
  llm_model: string | null;
  gemini_pool?: GeminiPoolStatus | null;
  indexed_video_count: number;
  chunk_seconds: number;
  chunk_overlap_seconds: number;
}
