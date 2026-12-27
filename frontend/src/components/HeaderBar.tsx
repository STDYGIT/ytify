"use client";

import { useState } from "react";
import {
  CheckCircle2,
  History,
  ListVideo,
  Settings2,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import type { HealthResponse, IndexedVideoSummary } from "@/lib/types";
import { SearchAutocompleteInput } from "./SearchAutocompleteInput";

interface HeaderBarProps {
  query: string;
  onQueryChange: (val: string) => void;
  onSubmitQuery: (raw: string) => void;
  isBusy: boolean;
  health: HealthResponse | null;
  history: IndexedVideoSummary[];
  activeVideoId?: string;
  hasPlaylist: boolean;
  onOpenPlaylist: () => void;
  onSelectHistory: (videoId: string) => void;
  onDeleteHistory: (videoId: string) => void;
  onResetHome: () => void;
}

export function HeaderBar({
  query,
  onQueryChange,
  onSubmitQuery,
  isBusy,
  health,
  history,
  activeVideoId,
  hasPlaylist,
  onOpenPlaylist,
  onSelectHistory,
  onDeleteHistory,
  onResetHome,
}: HeaderBarProps) {
  const [showHistory, setShowHistory] = useState(false);
  const [showStatus, setShowStatus] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#09090b]/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2 sm:h-14 sm:flex-nowrap sm:gap-3 sm:px-4 sm:py-0">
        {/* Brand */}
        <button
          type="button"
          onClick={onResetHome}
          className="order-1 flex items-center gap-2 shrink-0 cursor-pointer group"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-lg shadow-violet-900/30">
            <Sparkles className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-zinc-100 group-hover:text-white">
            YTify
          </span>
        </button>

        {/* Search / URL input — full-width second row on mobile, inline center on sm+ */}
        <div className="order-3 w-full sm:order-2 sm:flex-1 sm:max-w-2xl sm:min-w-0">
          <SearchAutocompleteInput
            value={query}
            onChange={onQueryChange}
            onSubmit={onSubmitQuery}
            onSelectVideo={onSelectHistory}
            history={history}
            isBusy={isBusy}
            variant="header"
            enableHotkey
            placeholder="Paste YouTube URL or search videos..."
          />
        </div>

        {/* Right actions */}
        <div className="order-2 ml-auto flex items-center gap-1.5 shrink-0 sm:order-3">
          {hasPlaylist && (
            <button
              type="button"
              onClick={onOpenPlaylist}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5 text-xs font-medium text-violet-300 transition hover:bg-violet-500/20 cursor-pointer"
            >
              <ListVideo className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Playlist</span>
            </button>
          )}

          {/* History dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowHistory((v) => !v);
                setShowStatus(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white cursor-pointer"
              title="Indexed video library"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Library</span>
              {history.length > 0 && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.2 font-mono text-[10px] text-zinc-300">
                  {history.length}
                </span>
              )}
            </button>

            {showHistory && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowHistory(false)} />
                <div className="absolute right-0 top-10 z-20 w-[calc(100vw-1.5rem)] max-w-80 overflow-hidden rounded-xl border border-zinc-800 bg-[#141418] shadow-2xl">
                  <div className="border-b border-zinc-800 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Indexed in ChromaDB ({history.length})
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-zinc-800/60">
                    {history.length === 0 ? (
                      <p className="p-4 text-center text-xs text-zinc-500">
                        No videos indexed yet.
                      </p>
                    ) : (
                      history.map((item) => (
                        <div
                          key={item.video_id}
                          className={`flex items-center gap-2.5 p-2.5 transition hover:bg-zinc-800/50 ${
                            item.video_id === activeVideoId ? "bg-violet-500/10" : ""
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setShowHistory(false);
                              onSelectHistory(item.video_id);
                            }}
                            className="flex flex-1 items-center gap-2.5 text-left min-w-0 cursor-pointer"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.thumbnail_url || `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`}
                              alt={item.title}
                              className="h-10 w-16 shrink-0 rounded object-cover bg-zinc-900"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-zinc-100">
                                {item.title}
                              </p>
                              <p className="truncate text-[10px] text-zinc-500">
                                {item.chunk_count} chunks · {item.language_name}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteHistory(item.video_id)}
                            title="Remove from ChromaDB"
                            className="rounded p-1 text-zinc-600 transition hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* System status */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowStatus((v) => !v);
                setShowHistory(false);
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 cursor-pointer"
              title="Backend & API status"
              aria-label="Backend & API status"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>

            {showStatus && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowStatus(false)} />
                <div className="absolute right-0 top-10 z-20 w-[calc(100vw-1.5rem)] max-w-72 rounded-xl border border-zinc-800 bg-[#141418] p-3.5 shadow-2xl space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Backend Status
                  </p>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">FastAPI + ChromaDB</span>
                      {health ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Online
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <XCircle className="h-3.5 w-3.5" /> Offline
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">YouTube Data API</span>
                      <span
                        className={
                          health?.youtube_api_configured ? "text-emerald-400" : "text-amber-400"
                        }
                      >
                        {health?.youtube_api_configured ? "Configured" : "oEmbed URL mode"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">LLM Synthesis</span>
                      <span
                        className={
                          health && health.llm_provider !== "extractive"
                            ? "text-emerald-400"
                            : "text-amber-400"
                        }
                      >
                        {health
                          ? health.llm_provider === "extractive"
                            ? "Local Extractive"
                            : `${health.llm_provider} (${health.llm_model})`
                          : "Unknown"}
                      </span>
                    </div>
                    {health?.gemini_pool && (
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-400">Gemini Key Pool</span>
                        <span
                          className={
                            health.gemini_pool.healthy_keys > 0
                              ? "font-mono text-emerald-400"
                              : "font-mono text-rose-400"
                          }
                        >
                          {health.gemini_pool.healthy_keys}/{health.gemini_pool.total_keys} healthy
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Chunking</span>
                      <span className="font-mono text-zinc-300">
                        {health ? `${health.chunk_seconds}s / ${health.chunk_overlap_seconds}s overlap` : "45s / 10s"}
                      </span>
                    </div>
                  </div>
                  <p className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2 text-[10px] leading-relaxed text-zinc-400">
                    Add up to 5 fallback keys (<code className="text-zinc-200">GEMINI_API_KEY</code>..
                    <code className="text-zinc-200">_5</code>) and{" "}
                    <code className="text-zinc-200">YOUTUBE_API_KEY</code> inside{" "}
                    <code className="text-violet-300">backend/.env</code>.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
