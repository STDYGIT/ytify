"use client";

import { useMemo, useState } from "react";
import { Languages, Search, X } from "lucide-react";
import type { LanguageTrack, TranscriptChunk } from "@/lib/types";
import { formatTimestamp } from "@/lib/timestamps";
import { TimestampBadge } from "./TimestampBadge";

interface TranscriptPanelProps {
  chunks: TranscriptChunk[];
  currentTime: number;
  language: string;
  languageName: string;
  isGenerated: boolean;
  availableLanguages: LanguageTrack[];
  onSeek: (seconds: number) => void;
  onChangeLanguage: (languageCode: string) => void;
  isSwitchingLanguage?: boolean;
}

export function TranscriptPanel({
  chunks,
  currentTime,
  language,
  languageName,
  isGenerated,
  availableLanguages,
  onSeek,
  onChangeLanguage,
  isSwitchingLanguage = false,
}: TranscriptPanelProps) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chunks;
    return chunks.filter((c) => c.text.toLowerCase().includes(q));
  }, [chunks, query]);

  return (
    <div className="flex flex-col p-3 sm:p-4 space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative flex-1 min-w-0 sm:min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter 45s transcript segments..."
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5 pl-8 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500/60 focus:outline-none focus:ring-1 focus:ring-violet-500/30"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
              aria-label="Clear filter"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {availableLanguages.length > 1 ? (
          <label className="inline-flex w-full sm:w-auto items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-2 sm:py-1.5 text-xs text-zinc-300">
            <Languages className="h-3.5 w-3.5 text-violet-400 shrink-0" />
            <select
              value={language}
              disabled={isSwitchingLanguage}
              onChange={(e) => onChangeLanguage(e.target.value)}
              className="w-full sm:w-auto bg-transparent text-xs text-zinc-200 focus:outline-none cursor-pointer disabled:opacity-50"
            >
              {availableLanguages.map((track) => (
                <option key={`${track.code}-${track.is_generated}`} value={track.code} className="bg-zinc-900">
                  {track.name} {track.is_generated ? "(auto)" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-400">
            <Languages className="h-3.5 w-3.5 text-violet-400" />
            {languageName} {isGenerated ? "(auto)" : ""}
          </span>
        )}
      </div>

      <p className="text-[11px] text-zinc-500">
        Showing {filtered.length} of {chunks.length} overlapping 45s ChromaDB segments
      </p>

      {/* Segments list */}
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/70 bg-zinc-900/30 p-6 text-center text-xs text-zinc-500">
            No transcript segments matched &ldquo;{query}&rdquo;.
          </div>
        ) : (
          filtered.map((chunk) => {
            const isActive =
              currentTime >= chunk.start_seconds && currentTime <= chunk.end_seconds;
            return (
              <div
                key={chunk.chunk_id}
                onClick={() => onSeek(chunk.start_seconds)}
                className={`group cursor-pointer rounded-xl border p-3 transition ${
                  isActive
                    ? "border-violet-500/50 bg-violet-500/10"
                    : "border-zinc-800/70 bg-zinc-900/30 hover:border-zinc-700 hover:bg-zinc-900/65"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <TimestampBadge
                    seconds={chunk.start_seconds}
                    label={formatTimestamp(chunk.start_seconds)}
                    onClick={onSeek}
                    size="xs"
                    active={isActive}
                  />
                  <span className="font-mono text-[10px] text-zinc-500">
                    {formatTimestamp(chunk.start_seconds)} – {formatTimestamp(chunk.end_seconds)}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-zinc-300 group-hover:text-zinc-100">
                  {chunk.text}
                </p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
