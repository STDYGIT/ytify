import type {
  ChatResponse,
  HealthResponse,
  IndexedVideoSummary,
  IndexVideoResponse,
  SearchResponse,
  StudyMode,
  SuggestResponse,
} from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

export class ApiError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;

  constructor(code: string, message: string, status: number, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options?.headers || {}),
      },
    });
  } catch {
    throw new ApiError(
      "BACKEND_UNREACHABLE",
      `Cannot connect to the FastAPI backend at ${API_BASE}. Make sure the backend server is running.`,
      0
    );
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data?.error;
    throw new ApiError(
      err?.code || "HTTP_ERROR",
      err?.message || `Request failed with status ${res.status}.`,
      res.status,
      err?.details || {}
    );
  }
  return data as T;
}

export const api = {
  health: () => request<HealthResponse>("/api/health"),

  search: (query: string, maxResults = 12) =>
    request<SearchResponse>(`/api/search?q=${encodeURIComponent(query)}&max_results=${maxResults}`),

  suggest: async (query: string, signal?: AbortSignal): Promise<string[]> => {
    try {
      const res = await fetch(
        `${API_BASE}/api/suggest?q=${encodeURIComponent(query)}&limit=8`,
        { signal }
      );
      if (!res.ok) return [];
      const data = (await res.json()) as SuggestResponse;
      return Array.isArray(data?.suggestions) ? data.suggestions : [];
    } catch {
      return [];
    }
  },

  getPlaylist: (playlistId: string, maxResults = 25) =>
    request<SearchResponse>(`/api/playlists/${encodeURIComponent(playlistId)}?max_results=${maxResults}`),

  listIndexedVideos: () => request<IndexedVideoSummary[]>("/api/videos"),

  getVideo: (videoId: string) => request<IndexVideoResponse>(`/api/videos/${encodeURIComponent(videoId)}`),

  deleteVideo: (videoId: string) =>
    request<{ deleted: boolean; video_id: string }>(`/api/videos/${encodeURIComponent(videoId)}`, {
      method: "DELETE",
    }),

  indexVideo: (urlOrId: string, options?: { preferredLanguage?: string; forceReindex?: boolean }) =>
    request<IndexVideoResponse>("/api/videos/index", {
      method: "POST",
      body: JSON.stringify({
        url_or_id: urlOrId,
        preferred_language: options?.preferredLanguage || null,
        force_reindex: Boolean(options?.forceReindex),
      }),
    }),

  indexManualTranscript: (urlOrId: string, transcriptText: string, languageName = "Manual / Pasted") =>
    request<IndexVideoResponse>("/api/videos/index-manual", {
      method: "POST",
      body: JSON.stringify({
        url_or_id: urlOrId,
        transcript_text: transcriptText,
        language_name: languageName,
      }),
    }),

  chat: (
    videoId: string,
    question: string,
    history: Array<{ role: "user" | "assistant"; content: string }> = [],
    topK = 6,
    mode: StudyMode = "concise"
  ) =>
    request<ChatResponse>("/api/chat", {
      method: "POST",
      body: JSON.stringify({
        video_id: videoId,
        question,
        history,
        top_k: topK,
        mode,
      }),
    }),
};
