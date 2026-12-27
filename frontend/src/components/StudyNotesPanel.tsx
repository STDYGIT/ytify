"use client";

import { useState } from "react";
import {
  BookOpen,
  Check,
  Copy,
  Download,
  Lightbulb,
  ListTree,
  Sparkles,
  Tag,
} from "lucide-react";
import type { StudyNotes } from "@/lib/types";
import { TimestampBadge } from "./TimestampBadge";

interface StudyNotesPanelProps {
  notes: StudyNotes;
  videoTitle: string;
  onSeek: (seconds: number) => void;
  onAskQuestion: (question: string) => void;
}

function notesToMarkdown(title: string, notes: StudyNotes): string {
  const lines: string[] = [
    `# Study Notes: ${title}`,
    "",
    "## Summary",
    notes.summary,
    "",
  ];
  if (notes.key_concepts.length) {
    lines.push("## Key Concepts", notes.key_concepts.map((c) => `- ${c}`).join("\n"), "");
  }
  if (notes.key_takeaways.length) {
    lines.push("## Key Takeaways");
    for (const t of notes.key_takeaways) {
      lines.push(`- **[${t.timestamp_label}] ${t.title}:** ${t.detail}`);
    }
    lines.push("");
  }
  if (notes.chapters.length) {
    lines.push("## Chapters");
    for (const ch of notes.chapters) {
      lines.push(`- **[${ch.label}] ${ch.topic}** — ${ch.summary}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function StudyNotesPanel({
  notes,
  videoTitle,
  onSeek,
  onAskQuestion,
}: StudyNotesPanelProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(notesToMarkdown(videoTitle, notes));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const md = notesToMarkdown(videoTitle, notes);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${videoTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 50) || "study-notes"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const providerBadge =
    notes.generated_by === "gemini"
      ? { label: "Gemini AI", style: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" }
      : notes.generated_by === "openai"
        ? { label: "OpenAI", style: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" }
        : { label: "Local Extractive", style: "border-amber-500/30 bg-amber-500/10 text-amber-300" };

  return (
    <div className="space-y-5 p-4">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${providerBadge.style}`}
          >
            <Sparkles className="h-3 w-3" />
            {providerBadge.label}
          </span>
          <span className="text-xs text-zinc-500">
            Click any timestamp badge to jump the video
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            .md
          </button>
        </div>
      </div>

      {/* Overview */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <BookOpen className="h-3.5 w-3.5 text-violet-400" />
          Overview
        </div>
        <p className="text-sm leading-relaxed text-zinc-200">{notes.summary}</p>
        {notes.key_concepts.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Tag className="h-3 w-3 text-zinc-500 mr-0.5" />
            {notes.key_concepts.map((concept) => (
              <button
                key={concept}
                type="button"
                onClick={() => onAskQuestion(`Explain "${concept}" based on what is discussed in this video.`)}
                className="rounded-full border border-zinc-700/80 bg-zinc-800/60 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300 transition hover:border-violet-500/50 hover:bg-violet-500/15 hover:text-violet-200 cursor-pointer"
              >
                {concept}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Key Takeaways */}
      {notes.key_takeaways.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
            Key Takeaways
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {notes.key_takeaways.map((item, idx) => (
              <div
                key={`${item.timestamp_label}-${idx}`}
                className="group rounded-xl border border-zinc-800/80 bg-zinc-900/35 p-3.5 transition hover:border-zinc-700 hover:bg-zinc-900/70"
              >
                <div className="mb-1.5 flex items-start justify-between gap-2">
                  <h4 className="text-sm font-semibold text-zinc-100 leading-snug">
                    {item.title}
                  </h4>
                  <TimestampBadge
                    seconds={item.start_seconds}
                    label={item.timestamp_label}
                    onClick={onSeek}
                    size="xs"
                  />
                </div>
                <p className="text-xs leading-relaxed text-zinc-400">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Chapters */}
      {notes.chapters.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <ListTree className="h-3.5 w-3.5 text-cyan-400" />
            Timestamped Outline
          </div>
          <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800/80 bg-zinc-900/30">
            {notes.chapters.map((ch, idx) => (
              <div
                key={`${ch.label}-${idx}`}
                className="flex items-start gap-3 p-3 transition hover:bg-zinc-800/35"
              >
                <div className="pt-0.5 shrink-0">
                  <TimestampBadge
                    seconds={ch.start_seconds}
                    label={ch.label}
                    onClick={onSeek}
                    size="xs"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-zinc-200">{ch.topic}</p>
                  <p className="mt-0.5 text-xs text-zinc-400 leading-relaxed">{ch.summary}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
