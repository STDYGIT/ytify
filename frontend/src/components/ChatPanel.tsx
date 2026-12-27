"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bot,
  BrainCircuit,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  User,
  Zap,
  BookOpenCheck,
} from "lucide-react";
import type { ChatMessage, LLMProvider, StudyMode } from "@/lib/types";
import { injectTimestampLinks } from "@/lib/timestamps";
import { TimestampBadge } from "./TimestampBadge";

const STUDY_MODES: Array<{
  id: StudyMode;
  label: string;
  hint: string;
  icon: typeof Zap;
}> = [
  { id: "concise", label: "Concise", hint: "Fast, crisp answer", icon: Zap },
  { id: "deep", label: "Deep Dive", hint: "Thorough breakdown with examples", icon: BrainCircuit },
  { id: "plan", label: "Action Plan", hint: "Step-by-step roadmap", icon: ClipboardCheck },
  { id: "quiz", label: "Quiz Me", hint: "MCQs + answer key", icon: BookOpenCheck },
  { id: "eli5", label: "ELI5", hint: "Simple analogies", icon: Lightbulb },
];

const MODE_LABEL: Record<StudyMode, string> = {
  concise: "Concise",
  deep: "Deep Dive",
  plan: "Action Plan",
  quiz: "Quiz",
  eli5: "ELI5",
};

interface ChatPanelProps {
  videoTitle: string;
  messages: ChatMessage[];
  suggestedQuestions: string[];
  llmProvider: LLMProvider;
  activeMode: StudyMode;
  onModeChange: (mode: StudyMode) => void;
  isLoading: boolean;
  onSend: (question: string, modeOverride?: StudyMode) => void;
  onSeek: (seconds: number) => void;
  onClear: () => void;
  onRetryLast?: () => void;
}

function chatToMarkdown(videoTitle: string, messages: ChatMessage[]): string {
  const lines = [`# YTify Q&A: ${videoTitle}`, ""];
  for (const m of messages) {
    lines.push(m.role === "user" ? `### Q: ${m.content}` : m.content, "");
  }
  return lines.join("\n");
}

export function ChatPanel({
  videoTitle,
  messages,
  suggestedQuestions,
  llmProvider,
  activeMode,
  onModeChange,
  isLoading,
  onSend,
  onSeek,
  onClear,
  onRetryLast,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevCountRef = useRef<number>(messages.length);
  const prevLoadingRef = useRef<boolean>(isLoading);

  useEffect(() => {
    const addedMessage = messages.length > prevCountRef.current;
    const startedLoading = isLoading && !prevLoadingRef.current;
    prevCountRef.current = messages.length;
    prevLoadingRef.current = isLoading;

    if ((addedMessage || startedLoading) && messagesContainerRef.current) {
      const el = messagesContainerRef.current;
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages.length, isLoading]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setInput("");
    onSend(trimmed, activeMode);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const toggleSources = (id: string) => {
    setExpandedSources((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopyMsg = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleExportChat = () => {
    const md = chatToMarkdown(videoTitle, messages);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${videoTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48) || "chat"}-qa.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const providerLabel =
    llmProvider === "gemini"
      ? "Gemini Pool"
      : llmProvider === "openai"
        ? "OpenAI"
        : "Extractive";

  return (
    <div className="flex h-[68vh] min-h-[420px] sm:min-h-[540px] lg:h-full lg:min-h-0 flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#111114]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-2.5 sm:px-4 sm:py-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-violet-500/30 bg-violet-500/15 text-violet-300">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-zinc-100 truncate">AI Study Assistant</h2>
            <p className="text-[11px] text-zinc-500 truncate">
              Full cross-lingual transcript reading · Clickable citations
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`hidden sm:inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${
              llmProvider === "extractive"
                ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            }`}
          >
            {providerLabel}
          </span>
          {messages.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportChat}
                title="Export chat as Markdown"
                className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onClear}
                title="Clear chat history"
                className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Messages area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 py-3 sm:px-4 sm:py-4 space-y-4"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center py-6 px-2">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-500/30 bg-violet-500/10 text-violet-300">
              <Bot className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Learn faster with {MODE_LABEL[activeMode]} mode
            </h3>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
              Ask in English, Hindi, or Hinglish. Switch modes below to get a quick answer, deep
              breakdown, step-by-step plan, or practice quiz with{" "}
              <span className="font-mono text-violet-300">[MM:SS]</span> jumps.
            </p>

            {/* Quick one-click action cards */}
            <div className="mt-4 grid w-full max-w-md grid-cols-3 gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => onSend("Create a step-by-step action and study plan based on this video.", "plan")}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2 sm:p-2.5 text-left transition hover:border-violet-500/50 hover:bg-violet-500/10 cursor-pointer"
              >
                <ClipboardCheck className="h-3.5 w-3.5 text-violet-400 mb-1" />
                <p className="text-[11px] font-semibold text-zinc-100 leading-tight">Action Plan</p>
                <p className="text-[10px] text-zinc-500 hidden sm:block">Step-by-step</p>
              </button>
              <button
                type="button"
                onClick={() => onSend("Give me an in-depth breakdown of the core ideas and nuances in this video.", "deep")}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2 sm:p-2.5 text-left transition hover:border-violet-500/50 hover:bg-violet-500/10 cursor-pointer"
              >
                <BrainCircuit className="h-3.5 w-3.5 text-cyan-400 mb-1" />
                <p className="text-[11px] font-semibold text-zinc-100 leading-tight">Deep Dive</p>
                <p className="text-[10px] text-zinc-500 hidden sm:block">Full insights</p>
              </button>
              <button
                type="button"
                onClick={() => onSend("Quiz me with 4 practice questions from this video to test my understanding.", "quiz")}
                className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-2 sm:p-2.5 text-left transition hover:border-violet-500/50 hover:bg-violet-500/10 cursor-pointer"
              >
                <BookOpenCheck className="h-3.5 w-3.5 text-emerald-400 mb-1" />
                <p className="text-[11px] font-semibold text-zinc-100 leading-tight">Quiz Me</p>
                <p className="text-[10px] text-zinc-500 hidden sm:block">Active recall</p>
              </button>
            </div>

            {suggestedQuestions.length > 0 && (
              <div className="mt-4 flex w-full max-w-md flex-col gap-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Suggested from this video
                </p>
                {suggestedQuestions.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onSend(q, activeMode)}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-left text-xs text-zinc-300 transition hover:border-violet-500/40 hover:bg-violet-500/10 hover:text-violet-100 cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
            >
              {msg.role === "assistant" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-violet-300">
                  <Bot className="h-3.5 w-3.5" />
                </div>
              )}

              <div
                className={`min-w-0 max-w-[92%] sm:max-w-[88%] space-y-2 ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`rounded-2xl px-3 py-2 sm:px-3.5 sm:py-2.5 text-sm leading-relaxed break-words [overflow-wrap:anywhere] ${
                    msg.role === "user"
                      ? "bg-violet-600 text-white rounded-br-md"
                      : msg.isError
                        ? "border border-rose-500/35 bg-rose-950/30 text-rose-100 rounded-bl-md"
                        : "border border-zinc-800/80 bg-zinc-900/70 text-zinc-200 rounded-bl-md"
                  }`}
                >
                  {msg.role === "user" ? (
                    <p className="whitespace-pre-wrap text-[13px]">{msg.content}</p>
                  ) : (
                    <div className="prose prose-invert prose-sm max-w-none text-[13px] leading-relaxed [&>p]:my-1.5 [&>ul]:my-1.5 [&>ul]:pl-4 [&>ol]:my-1.5 [&>ol]:pl-4 [&_li]:my-1 [&_code]:rounded [&_code]:bg-zinc-800 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[11px] [&_strong]:text-zinc-50 [&_h1]:text-sm [&_h2]:text-sm [&_h3]:text-[13px]">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          a: ({ href, children }) => {
                            if (href && href.startsWith("#ts-")) {
                              const secs = Number.parseFloat(href.slice(4));
                              const label = String(children);
                              return (
                                <span className="inline-block mx-0.5 align-baseline">
                                  <TimestampBadge
                                    seconds={Number.isFinite(secs) ? secs : 0}
                                    label={label}
                                    onClick={onSeek}
                                    size="xs"
                                  />
                                </span>
                              );
                            }
                            return (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-violet-300 underline hover:text-violet-200"
                              >
                                {children}
                              </a>
                            );
                          },
                        }}
                      >
                        {injectTimestampLinks(msg.content)}
                      </ReactMarkdown>
                    </div>
                  )}

                  {msg.isError && onRetryLast && (
                    <button
                      type="button"
                      onClick={onRetryLast}
                      className="mt-2 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/30 cursor-pointer"
                    >
                      Retry question
                    </button>
                  )}
                </div>

                {/* Quick citations, telemetry & copy */}
                {msg.role === "assistant" && !msg.isError && (
                  <div className="space-y-1.5">
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 px-0.5">
                        <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                          Jump to:
                        </span>
                        {msg.citations.map((cit) => (
                          <TimestampBadge
                            key={cit.label}
                            seconds={cit.start_seconds}
                            label={cit.label}
                            onClick={onSeek}
                            size="xs"
                            title={cit.excerpt || `Jump to ${cit.label}`}
                          />
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 px-0.5">
                      {msg.sources && msg.sources.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleSources(msg.id)}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 transition hover:bg-zinc-800/70 hover:text-zinc-300 cursor-pointer"
                        >
                          <Database className="h-3 w-3" />
                          <span>{msg.sources.length} chunks</span>
                          {expandedSources[msg.id] ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyMsg(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-zinc-500 transition hover:bg-zinc-800/70 hover:text-zinc-300 cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedId === msg.id ? "Copied" : "Copy"}
                      </button>

                      <span className="font-mono text-[10px] text-zinc-600">
                        {[
                          msg.mode ? MODE_LABEL[msg.mode] : null,
                          msg.keySlotUsed ? `Key #${msg.keySlotUsed}` : null,
                          msg.latencyMs ? `${(msg.latencyMs / 1000).toFixed(1)}s` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>

                    {expandedSources[msg.id] && msg.sources && (
                      <div className="mt-1 space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                        {msg.sources.map((src) => (
                          <div
                            key={src.chunk_id}
                            className="rounded-lg border border-zinc-800/60 bg-zinc-900/50 p-2.5"
                          >
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <TimestampBadge
                                seconds={src.start_seconds}
                                label={src.timestamp_label}
                                onClick={onSeek}
                                size="xs"
                              />
                              <span className="font-mono text-[10px] text-zinc-500">
                                score {src.score.toFixed(2)}
                              </span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-zinc-400">
                              {src.text}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {msg.role === "user" && (
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-violet-500/40 bg-violet-500/20 text-violet-200">
                  <User className="h-3.5 w-3.5" />
                </div>
              )}
            </div>
          ))
        )}

        {isLoading && (
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-violet-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            </div>
            <div className="rounded-2xl rounded-bl-md border border-zinc-800/80 bg-zinc-900/70 px-4 py-3 text-xs text-zinc-400 flex items-center gap-2">
              <span className="inline-flex gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-bounce [animation-delay:-0.2s]" />
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-bounce [animation-delay:-0.1s]" />
                <span className="h-1.5 w-1.5 rounded-full bg-violet-400 animate-bounce" />
              </span>
              Reading transcript ({MODE_LABEL[activeMode]} mode)...
            </div>
          </div>
        )}
      </div>

      {/* Mode pills + Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-zinc-800/80 bg-zinc-950/50 p-3 shrink-0 space-y-2"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {STUDY_MODES.map((m) => {
            const Icon = m.icon;
            const selected = m.id === activeMode;
            return (
              <button
                key={m.id}
                type="button"
                title={m.hint}
                onClick={() => onModeChange(m.id)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                  selected
                    ? "border-violet-500/60 bg-violet-500/20 text-violet-200"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-end gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 p-2 focus-within:border-violet-500/60 focus-within:ring-1 focus-within:ring-violet-500/30 transition">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
            }}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            placeholder={`Ask in ${MODE_LABEL[activeMode]} mode (Enter to send)...`}
            className="flex-1 resize-none bg-transparent px-1.5 py-1 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none max-h-[120px]"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Send question"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white transition hover:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-600 cursor-pointer disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
