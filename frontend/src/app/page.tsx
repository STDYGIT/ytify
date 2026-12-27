"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Database,
  ExternalLink,
  FileText,
  Languages,
  MessageSquareText,
  RefreshCw,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type {
  ChatMessage,
  HealthResponse,
  IndexedVideoSummary,
  IndexVideoResponse,
  SearchResponse,
  StudyMode,
  VideoMetadata,
} from "@/lib/types";
import { looksLikePlaylistUrl, looksLikeYouTubeUrl } from "@/lib/timestamps";
import { HeaderBar } from "@/components/HeaderBar";
import { EmptyState } from "@/components/EmptyState";
import { IndexingSkeleton } from "@/components/IndexingSkeleton";
import { ErrorBanner } from "@/components/ErrorBanner";
import { SearchResultsDrawer } from "@/components/SearchResultsDrawer";
import { YouTubePlayer, type SeekRequest } from "@/components/YouTubePlayer";
import { StudyNotesPanel } from "@/components/StudyNotesPanel";
import { TranscriptPanel } from "@/components/TranscriptPanel";
import { ChatPanel } from "@/components/ChatPanel";

type LeftTab = "notes" | "transcript";
type MobilePane = "notes" | "transcript" | "chat";

export default function HomePage() {
  const [query, setQuery] = useState("");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [history, setHistory] = useState<IndexedVideoSummary[]>([]);

  const [activeVideo, setActiveVideo] = useState<IndexVideoResponse | null>(null);
  const [indexingLabel, setIndexingLabel] = useState<string | undefined>(undefined);
  const [isIndexing, setIsIndexing] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isSwitchingLang, setIsSwitchingLang] = useState(false);

  const [searchResults, setSearchResults] = useState<SearchResponse | null>(null);
  const [showResultsDrawer, setShowResultsDrawer] = useState(false);

  const [leftTab, setLeftTab] = useState<LeftTab>("notes");
  const [mobilePane, setMobilePane] = useState<MobilePane>("notes");
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const [currentTime, setCurrentTime] = useState(0);

  const [messagesByVideo, setMessagesByVideo] = useState<Record<string, ChatMessage[]>>({});
  const [studyMode, setStudyMode] = useState<StudyMode>("concise");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [lastQuestion, setLastQuestion] = useState<string>("");

  const [error, setError] = useState<{ code?: string; message: string; target?: string } | null>(null);

  const persistChats = useCallback((next: Record<string, ChatMessage[]>) => {
    try {
      window.localStorage.setItem("ytify_chats_v1", JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const [h, list] = await Promise.all([api.health(), api.listIndexedVideos()]);
      setHealth(h);
      setHistory(list);
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    try {
      const saved = window.localStorage.getItem("ytify_chats_v1");
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, ChatMessage[]>;
        if (parsed && typeof parsed === "object") {
          Promise.resolve().then(() => {
            if (!cancelled) setMessagesByVideo(parsed);
          });
        }
      }
    } catch {
      // Ignore corrupt localStorage
    }
    Promise.all([api.health(), api.listIndexedVideos()])
      .then(([h, list]) => {
        if (cancelled) return;
        setHealth(h);
        setHistory(list);
      })
      .catch(() => {
        if (!cancelled) setHealth(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSeek = useCallback((seconds: number) => {
    setSeekRequest({ seconds, nonce: Date.now() + Math.random() });
    setCurrentTime(seconds);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const indexVideoByIdOrUrl = useCallback(
    async (
      urlOrId: string,
      opts?: { label?: string; preferredLanguage?: string; forceReindex?: boolean }
    ) => {
      setError(null);
      setShowResultsDrawer(false);
      if (opts?.preferredLanguage) {
        setIsSwitchingLang(true);
      } else {
        setIsIndexing(true);
        setIndexingLabel(opts?.label);
      }
      try {
        const res = await api.indexVideo(urlOrId, {
          preferredLanguage: opts?.preferredLanguage,
          forceReindex: opts?.forceReindex,
        });
        setActiveVideo(res);
        setCurrentTime(0);
        setSeekRequest(null);
        setLeftTab("notes");
        setQuery(res.video.url || `https://www.youtube.com/watch?v=${res.video.video_id}`);
        await refreshMeta();
      } catch (err) {
        if (err instanceof ApiError) {
          setError({ code: err.code, message: err.message, target: urlOrId });
        } else {
          setError({ message: "Failed to index video transcript.", target: urlOrId });
        }
      } finally {
        setIsIndexing(false);
        setIsSwitchingLang(false);
        setIndexingLabel(undefined);
      }
    },
    [refreshMeta]
  );

  const handleSubmitQuery = useCallback(
    async (raw: string) => {
      setError(null);
      setQuery(raw);

      if (looksLikeYouTubeUrl(raw) && !looksLikePlaylistUrl(raw)) {
        await indexVideoByIdOrUrl(raw);
        return;
      }

      setIsSearching(true);
      try {
        const res = await api.search(raw);
        if (res.input_type === "video" && res.videos.length === 1) {
          await indexVideoByIdOrUrl(res.videos[0].video_id, { label: res.videos[0].title });
          return;
        }
        setSearchResults(res);
        setShowResultsDrawer(true);
      } catch (err) {
        if (err instanceof ApiError) {
          setError({ code: err.code, message: err.message });
        } else {
          setError({ message: "Search failed. Please try again." });
        }
      } finally {
        setIsSearching(false);
      }
    },
    [indexVideoByIdOrUrl]
  );

  const handleSelectVideo = useCallback(
    (video: VideoMetadata) => {
      indexVideoByIdOrUrl(video.video_id, { label: video.title });
    },
    [indexVideoByIdOrUrl]
  );

  const handleSelectHistory = useCallback(async (videoId: string) => {
    setError(null);
    setIsIndexing(true);
    try {
      const data = await api.getVideo(videoId);
      setActiveVideo(data);
      setCurrentTime(0);
      setSeekRequest(null);
      setQuery(data.video.url || `https://www.youtube.com/watch?v=${videoId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      }
    } finally {
      setIsIndexing(false);
    }
  }, []);

  const handleDeleteHistory = useCallback(
    async (videoId: string) => {
      try {
        await api.deleteVideo(videoId);
        if (activeVideo?.video.video_id === videoId) {
          setActiveVideo(null);
        }
        await refreshMeta();
      } catch {
        // Ignore delete failure
      }
    },
    [activeVideo, refreshMeta]
  );

  const handleSendChat = useCallback(
    async (question: string, modeOverride?: StudyMode) => {
      if (!activeVideo) return;
      const vid = activeVideo.video.video_id;
      const activeMode = modeOverride || studyMode;
      if (modeOverride) setStudyMode(modeOverride);
      // On phone viewports, switch to the AI Chat tab when asking a question from Study Notes
      setMobilePane("chat");
      setLastQuestion(question);

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: question,
        mode: activeMode,
        createdAt: Date.now(),
      };
      const existing = messagesByVideo[vid] || [];
      const withUser = { ...messagesByVideo, [vid]: [...existing, userMsg] };
      setMessagesByVideo(withUser);
      persistChats(withUser);
      setIsChatLoading(true);

      try {
        const apiHistory = existing
          .filter((m) => !m.isError)
          .slice(-6)
          .map((m) => ({ role: m.role, content: m.content }));
        const res = await api.chat(vid, question, apiHistory, 6, activeMode);
        const aiMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.answer,
          citations: res.citations,
          sources: res.sources,
          provider: res.provider,
          mode: res.mode,
          modelUsed: res.model_used,
          keySlotUsed: res.key_slot_used,
          latencyMs: res.latency_ms,
          createdAt: Date.now(),
        };
        setMessagesByVideo((prev) => {
          const next = { ...prev, [vid]: [...(prev[vid] || []), aiMsg] };
          persistChats(next);
          return next;
        });
      } catch (err) {
        const message =
          err instanceof ApiError
            ? err.message
            : "Could not get an answer from the backend.";
        const errMsg: ChatMessage = {
          id: `e-${Date.now()}`,
          role: "assistant",
          content: message,
          isError: true,
          createdAt: Date.now(),
        };
        setMessagesByVideo((prev) => {
          const next = { ...prev, [vid]: [...(prev[vid] || []), errMsg] };
          persistChats(next);
          return next;
        });
      } finally {
        setIsChatLoading(false);
        refreshMeta();
      }
    },
    [activeVideo, messagesByVideo, studyMode, persistChats, refreshMeta]
  );

  const handleManualTranscript = useCallback(
    async (transcriptText: string) => {
      const target = error?.target || query.trim();
      if (!target) return;
      setIsIndexing(true);
      setIndexingLabel("pasted transcript");
      try {
        const res = await api.indexManualTranscript(target, transcriptText);
        setActiveVideo(res);
        setError(null);
        setCurrentTime(0);
        setSeekRequest(null);
        setLeftTab("notes");
        setMobilePane("notes");
        setQuery(res.video.url || `https://www.youtube.com/watch?v=${res.video.video_id}`);
        await refreshMeta();
      } catch (err) {
        if (err instanceof ApiError) {
          setError({ code: err.code, message: err.message, target });
        } else {
          setError({ message: "Failed to index pasted transcript.", target });
        }
      } finally {
        setIsIndexing(false);
        setIndexingLabel(undefined);
      }
    },
    [error, query, refreshMeta]
  );

  const currentMessages = activeVideo ? messagesByVideo[activeVideo.video.video_id] || [] : [];

  return (
    <div className="flex min-h-screen flex-col bg-[#09090b] text-zinc-100">
      <HeaderBar
        query={query}
        onQueryChange={setQuery}
        onSubmitQuery={handleSubmitQuery}
        isBusy={isIndexing || isSearching}
        health={health}
        history={history}
        activeVideoId={activeVideo?.video.video_id}
        hasPlaylist={Boolean(searchResults && searchResults.videos.length > 1)}
        onOpenPlaylist={() => setShowResultsDrawer(true)}
        onSelectHistory={handleSelectHistory}
        onDeleteHistory={handleDeleteHistory}
        onResetHome={() => {
          setActiveVideo(null);
          setError(null);
          setQuery("");
        }}
      />

      {error && (
        <div className="mx-auto w-full max-w-[1600px] px-3 pt-3 sm:px-4 sm:pt-4">
          <ErrorBanner
            code={error.code}
            message={error.message}
            onDismiss={() => setError(null)}
            onRetry={
              error.target
                ? () => indexVideoByIdOrUrl(error.target!)
                : undefined
            }
            onSubmitManualTranscript={error.target ? handleManualTranscript : undefined}
            isSubmittingManual={isIndexing}
          />
        </div>
      )}

      {isIndexing ? (
        <IndexingSkeleton label={indexingLabel} />
      ) : !activeVideo ? (
        <EmptyState
          onSubmit={handleSubmitQuery}
          history={history}
          onSelectHistory={handleSelectHistory}
          isBusy={isIndexing || isSearching}
        />
      ) : (
        <main className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-3 p-2.5 sm:gap-4 sm:p-4 lg:grid-cols-12 lg:items-start">
          {/* LEFT PANEL: Video Player + Mobile Tab Switcher + Study Notes & Transcript */}
          <section className="flex flex-col gap-3 sm:gap-4 lg:col-span-7 min-w-0">
            {/* Player Card */}
            <div className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#111114] shadow-xl">
              <YouTubePlayer
                videoId={activeVideo.video.video_id}
                seekRequest={seekRequest}
                onTimeUpdate={setCurrentTime}
              />
              <div className="flex flex-wrap items-start justify-between gap-2.5 px-3 py-3 sm:px-4">
                <div className="min-w-0 flex-1">
                  <h1 className="text-sm sm:text-base font-semibold leading-snug text-zinc-100 break-words">
                    {activeVideo.video.title}
                  </h1>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-400">
                    <span className="font-medium text-zinc-300">
                      {activeVideo.video.channel_title}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      <Languages className="h-3 w-3 text-violet-400 shrink-0" />
                      {activeVideo.language_name}
                      {activeVideo.is_generated ? " (auto)" : ""}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                      <Database className="h-3 w-3 shrink-0" />
                      {activeVideo.chunk_count} chunks ({activeVideo.chunk_seconds}s)
                    </span>
                    {activeVideo.from_cache && (
                      <span className="text-[10px] text-zinc-500">Cached</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      indexVideoByIdOrUrl(activeVideo.video.video_id, {
                        label: activeVideo.video.title,
                        preferredLanguage: activeVideo.language,
                        forceReindex: true,
                      })
                    }
                    title="Re-index transcript & regenerate notes"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Re-index</span>
                  </button>
                  <a
                    href={`https://www.youtube.com/watch?v=${activeVideo.video.video_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">YouTube</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Mobile-only pane switcher (Notes | Transcript | AI Chat) */}
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/80 bg-[#111114] p-1 lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setMobilePane("notes");
                  setLeftTab("notes");
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                  mobilePane === "notes"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Notes</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobilePane("transcript");
                  setLeftTab("transcript");
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                  mobilePane === "transcript"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <FileText className="h-3.5 w-3.5 shrink-0" />
                <span>Transcript</span>
              </button>
              <button
                type="button"
                onClick={() => setMobilePane("chat")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition cursor-pointer ${
                  mobilePane === "chat"
                    ? "bg-violet-600 text-white"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
                <span>AI Chat</span>
                {currentMessages.length > 0 && (
                  <span className="rounded-full bg-black/25 px-1.5 font-mono text-[10px]">
                    {currentMessages.length}
                  </span>
                )}
              </button>
            </div>

            {/* Study Notes & Transcript Tabs (always visible on lg+, toggled on mobile) */}
            <div
              className={`rounded-2xl border border-zinc-800/80 bg-[#111114] ${
                mobilePane === "chat" ? "hidden lg:block" : "block"
              }`}
            >
              <div className="hidden lg:flex items-center gap-1 border-b border-zinc-800/80 px-3 pt-1">
                <button
                  type="button"
                  onClick={() => setLeftTab("notes")}
                  className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
                    leftTab === "notes"
                      ? "border-violet-500 text-violet-200"
                      : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <BookOpen className="h-4 w-4" />
                  Key Takeaways &amp; Study Notes
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab("transcript")}
                  className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
                    leftTab === "transcript"
                      ? "border-violet-500 text-violet-200"
                      : "border-transparent text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  Transcript ({activeVideo.chunk_count})
                </button>
              </div>

              {leftTab === "notes" ? (
                <StudyNotesPanel
                  notes={activeVideo.study_notes}
                  videoTitle={activeVideo.video.title}
                  onSeek={handleSeek}
                  onAskQuestion={handleSendChat}
                />
              ) : (
                <TranscriptPanel
                  chunks={activeVideo.chunks}
                  currentTime={currentTime}
                  language={activeVideo.language}
                  languageName={activeVideo.language_name}
                  isGenerated={activeVideo.is_generated}
                  availableLanguages={activeVideo.available_languages}
                  onSeek={handleSeek}
                  isSwitchingLanguage={isSwitchingLang}
                  onChangeLanguage={(lang) =>
                    indexVideoByIdOrUrl(activeVideo.video.video_id, {
                      preferredLanguage: lang,
                      forceReindex: true,
                    })
                  }
                />
              )}
            </div>
          </section>

          {/* RIGHT PANEL: Sticky Interactive AI Chat (always visible on lg+, tab-toggled on mobile) */}
          <aside
            className={`lg:col-span-5 lg:sticky lg:top-[72px] lg:h-[calc(100vh-88px)] min-w-0 ${
              mobilePane === "chat" ? "block" : "hidden lg:block"
            }`}
          >
            <ChatPanel
              videoTitle={activeVideo.video.title}
              messages={currentMessages}
              suggestedQuestions={activeVideo.study_notes.suggested_questions}
              llmProvider={health?.llm_provider || activeVideo.study_notes.generated_by}
              activeMode={studyMode}
              onModeChange={setStudyMode}
              isLoading={isChatLoading}
              onSend={handleSendChat}
              onSeek={handleSeek}
              onClear={() =>
                setMessagesByVideo((prev) => {
                  const next = { ...prev, [activeVideo.video.video_id]: [] };
                  persistChats(next);
                  return next;
                })
              }
              onRetryLast={lastQuestion ? () => handleSendChat(lastQuestion, studyMode) : undefined}
            />
          </aside>
        </main>
      )}

      {showResultsDrawer && searchResults && (
        <SearchResultsDrawer
          results={searchResults}
          activeVideoId={activeVideo?.video.video_id}
          onSelectVideo={handleSelectVideo}
          onClose={() => setShowResultsDrawer(false)}
        />
      )}
    </div>
  );
}
