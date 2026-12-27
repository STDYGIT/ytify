"use client";

import { useState } from "react";
import {
  Clock,
  Database,
  Languages,
  Sparkles,
} from "lucide-react";
import type { IndexedVideoSummary } from "@/lib/types";
import { SearchAutocompleteInput } from "./SearchAutocompleteInput";

interface EmptyStateProps {
  onSubmit: (raw: string) => void;
  history: IndexedVideoSummary[];
  onSelectHistory: (videoId: string) => void;
  isBusy: boolean;
}

const FEATURES = [
  {
    icon: Languages,
    title: "English & Hindi / Hinglish",
    desc: "Auto-selects manual or auto-generated English, Hindi, and Hinglish captions with live language switching.",
  },
  {
    icon: Database,
    title: "45s Overlapping ChromaDB RAG",
    desc: "Chunks transcripts into 45-second overlapping windows stored locally with exact start timestamps.",
  },
  {
    icon: Clock,
    title: "Clickable Timestamp Citations",
    desc: "Every AI answer and study note links [MM:SS] badges directly to the embedded YouTube player.",
  },
];

export function EmptyState({
  onSubmit,
  history,
  onSelectHistory,
  isBusy,
}: EmptyStateProps) {
  const [value, setValue] = useState("");

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-3.5 py-8 sm:px-4 sm:py-12">
      <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-[11px] sm:text-xs font-medium text-violet-300">
        <Sparkles className="h-3.5 w-3.5 shrink-0" />
        YouTube RAG Study &amp; Podcast Assistant
      </div>

      <h1 className="text-center text-2xl font-bold tracking-tight text-zinc-50 sm:text-5xl leading-tight">
        Turn any YouTube video into an{" "}
        <span className="bg-gradient-to-r from-violet-400 via-indigo-400 to-cyan-400 bg-clip-text text-transparent">
          interactive study desk
        </span>
      </h1>

      <p className="mt-4 max-w-2xl text-center text-sm leading-relaxed text-zinc-400 sm:text-base">
        Paste a YouTube lecture or podcast URL, load a playlist, or search directly. Ask questions,
        generate structured takeaways, and jump straight to the exact second cited.
      </p>

      {/* Main CTA input with live YouTube autocomplete suggestions */}
      <div className="mt-8 w-full max-w-2xl">
        <SearchAutocompleteInput
          value={value}
          onChange={setValue}
          onSubmit={onSubmit}
          onSelectVideo={onSelectHistory}
          history={history}
          isBusy={isBusy}
          variant="hero"
          placeholder="Paste https://youtube.com/watch?v=... or search podcasts..."
        />
      </div>

      {/* Features */}
      <div className="mt-12 grid w-full grid-cols-1 gap-4 sm:grid-cols-3">
        {FEATURES.map((f) => {
          const Icon = f.icon;
          return (
            <div
              key={f.title}
              className="rounded-2xl border border-zinc-800/80 bg-[#111114] p-4"
            >
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-700/70 bg-zinc-900 text-violet-400">
                <Icon className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold text-zinc-100">{f.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">{f.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Recently indexed videos */}
      {history.length > 0 && (
        <div className="mt-10 w-full">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Resume from your local ChromaDB library
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {history.slice(0, 3).map((item) => (
              <button
                key={item.video_id}
                type="button"
                onClick={() => onSelectHistory(item.video_id)}
                className="group flex items-center gap-3 overflow-hidden rounded-xl border border-zinc-800/80 bg-[#111114] p-2.5 text-left transition hover:border-violet-500/40 hover:bg-zinc-900 cursor-pointer"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.thumbnail_url || `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`}
                  alt={item.title}
                  className="h-14 w-24 shrink-0 rounded-lg object-cover bg-zinc-900"
                />
                <div className="min-w-0">
                  <p className="line-clamp-2 text-xs font-medium text-zinc-100 group-hover:text-violet-200">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[10px] text-zinc-500">
                    {item.chunk_count} chunks · {item.language_name}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
