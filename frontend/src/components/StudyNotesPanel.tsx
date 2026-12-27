"use client";

import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckSquare,
  Copy,
  Download,
  Lightbulb,
  ListTree,
  MessageSquareText,
  Sparkles,
  Square,
  Tag,
  Users,
} from "lucide-react";
import type { StudyMode, StudyNotes } from "@/lib/types";
import { TimestampBadge } from "./TimestampBadge";

interface StudyNotesPanelProps {
  notes: StudyNotes;
  videoTitle: string;
  onSeek: (seconds: number) => void;
  onAskQuestion: (question: string, mode?: StudyMode) => void;
}

function notesToMarkdown(title: string, notes: StudyNotes): string {
  const lines: string[] = [
    `# Study Notes: ${title}`,
    "",
    "## TL;DR Summary",
    notes.summary,
    "",
  ];
  if (notes.who_its_for) {
    lines.push(`**Best for:** ${notes.who_its_for}`, "");
  }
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
  if (notes.action_items && notes.action_items.length) {
    lines.push("## Action Checklist");
    for (const a of notes.action_items) {
      lines.push(`- [ ] ${a}`);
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
  const [checkedActions, setCheckedActions] = useState<Record<number, boolean>>({});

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

  const toggleAction = (idx: number) => {
    setCheckedActions((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const actionItems = notes.action_items || [];
  const completedCount = actionItems.filter((_, i) => checkedActions[i]).length;

  const providerBadge =
    notes.generated_by === "gemini"
      ? { label: "Gemini AI", style: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" }
      : notes.generated_by === "openai"
        ? { label: "OpenAI", style: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" }
        : { label: "Local Extractive", style: "border-amber-500/30 bg-amber-500/10 text-amber-300" };

  return (
    <div className="space-y-5 p-3 sm:p-4">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium shrink-0 ${providerBadge.style}`}
          >
            <Sparkles className="h-3 w-3" />
            {providerBadge.label}
          </span>
          <span className="text-[11px] sm:text-xs text-zinc-500">
            Tap any timestamp to jump the video
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-white cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            .md
          </button>
        </div>
      </div>

      {/* Overview / TL;DR */}
      <section className="rounded-xl border border-zinc-800/80 bg-gradient-to-br from-violet-950/20 via-zinc-900/50 to-zinc-900/40 p-3.5 sm:p-4">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-violet-300">
          <BookOpen className="h-3.5 w-3.5" />
          TL;DR Overview
        </div>
        <p className="text-sm leading-relaxed text-zinc-100 break-words">{notes.summary}</p>
        {notes.who_its_for && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/40 px-3 py-2 text-xs text-zinc-300">
            <Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="break-words">
              <strong className="text-zinc-200">Best for:</strong> {notes.who_its_for}
            </span>
          </div>
        )}
        {notes.key_concepts.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <Tag className="h-3 w-3 text-zinc-500 mr-0.5 shrink-0" />
            {notes.key_concepts.map((concept) => (
              <button
                key={concept}
                type="button"
                onClick={() =>
                  onAskQuestion(
                    `Explain "${concept}" clearly with examples from this video (and expand beyond the video if helpful).`,
                    "deep"
                  )
                }
                className="rounded-full border border-zinc-700/80 bg-zinc-800/70 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-violet-500/50 hover:bg-violet-500/15 hover:text-violet-100 cursor-pointer"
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
            Key Takeaways ({notes.key_takeaways.length})
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {notes.key_takeaways.map((item, idx) => (
              <div
                key={`${item.timestamp_label}-${idx}`}
                className="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3.5 transition hover:border-zinc-700 hover:bg-zinc-900/70"
              >
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-500/15 font-mono text-[10px] font-semibold text-amber-300">
                      {idx + 1}
                    </span>
                    <h4 className="text-[13px] font-semibold text-zinc-100 leading-snug break-words">
                      {item.title}
                    </h4>
                  </div>
                  <TimestampBadge
                    seconds={item.start_seconds}
                    label={item.timestamp_label}
                    onClick={onSeek}
                    size="xs"
                  />
                </div>
                <p className="text-xs leading-relaxed text-zinc-300/90 break-words flex-1">
                  {item.detail}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onAskQuestion(
                      `Go deeper on "${item.title}" around [${item.timestamp_label}]. Explain the key reasoning, examples, and practical steps.`,
                      "deep"
                    )
                  }
                  className="mt-2.5 inline-flex w-fit items-center gap-1 text-[11px] font-medium text-violet-300 transition hover:text-violet-200 cursor-pointer"
                >
                  <span>Explore deeper in AI Chat</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Interactive Action Checklist */}
      {actionItems.length > 0 && (
        <section className="rounded-xl border border-emerald-500/20 bg-emerald-950/15 p-3.5 sm:p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <CheckSquare className="h-3.5 w-3.5" />
              Action Checklist
            </div>
            <span className="font-mono text-[11px] text-emerald-300/80">
              {completedCount}/{actionItems.length} done
            </span>
          </div>
          <ul className="space-y-2">
            {actionItems.map((action, idx) => {
              const done = Boolean(checkedActions[idx]);
              return (
                <li key={idx}>
                  <button
                    type="button"
                    onClick={() => toggleAction(idx)}
                    className="flex w-full items-start gap-2.5 rounded-lg p-1.5 text-left transition hover:bg-emerald-500/10 cursor-pointer"
                  >
                    {done ? (
                      <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <Square className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500" />
                    )}
                    <span
                      className={`text-xs sm:text-[13px] leading-relaxed break-words ${
                        done ? "line-through text-zinc-500" : "text-zinc-200"
                      }`}
                    >
                      {action}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Smart Timestamped Outline */}
      {notes.chapters.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <ListTree className="h-3.5 w-3.5 text-cyan-400" />
            Smart Chapters ({notes.chapters.length})
          </div>
          <div className="relative divide-y divide-zinc-800/70 rounded-xl border border-zinc-800/80 bg-zinc-900/35">
            {notes.chapters.map((ch, idx) => (
              <div
                key={`${ch.label}-${idx}`}
                className="flex flex-col gap-1.5 p-3 sm:flex-row sm:items-start sm:gap-3 transition hover:bg-zinc-800/40"
              >
                <div className="flex items-center gap-2 shrink-0 sm:pt-0.5">
                  <TimestampBadge
                    seconds={ch.start_seconds}
                    label={ch.label}
                    onClick={onSeek}
                    size="xs"
                  />
                  <span className="text-xs font-semibold text-zinc-100 sm:hidden break-words">
                    {ch.topic}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="hidden sm:block text-[13px] font-semibold text-zinc-100 break-words">
                    {ch.topic}
                  </p>
                  <p className="text-xs text-zinc-400 leading-relaxed break-words sm:mt-0.5">
                    {ch.summary}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Quick Prompts */}
      {notes.suggested_questions.length > 0 && (
        <section>
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <MessageSquareText className="h-3.5 w-3.5 text-violet-400" />
            Ask AI Next
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {notes.suggested_questions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onAskQuestion(q, "concise")}
                className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/50 px-3 py-2.5 text-left text-xs text-zinc-200 transition hover:border-violet-500/50 hover:bg-violet-500/10 cursor-pointer"
              >
                <span className="break-words">{q}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-violet-400" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
