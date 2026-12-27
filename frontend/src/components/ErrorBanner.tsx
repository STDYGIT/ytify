"use client";

import { useState } from "react";
import { AlertCircle, CaptionsOff, FileText, KeyRound, Loader2, ServerOff, X } from "lucide-react";

interface ErrorBannerProps {
  code?: string;
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
  onSubmitManualTranscript?: (text: string) => void;
  isSubmittingManual?: boolean;
  compact?: boolean;
}

export function ErrorBanner({
  code,
  message,
  onDismiss,
  onRetry,
  onSubmitManualTranscript,
  isSubmittingManual = false,
  compact = false,
}: ErrorBannerProps) {
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [manualText, setManualText] = useState("");

  const isNoCaptions =
    code === "NO_CAPTIONS" || code === "TRANSCRIPTS_DISABLED" || code === "VIDEO_RESTRICTED";
  const isRateLimited = code === "RATE_LIMITED";
  const isKeyMissing =
    code === "YOUTUBE_API_KEY_MISSING" || code === "YOUTUBE_API_KEY_INVALID";
  const isBackendDown = code === "BACKEND_UNREACHABLE";

  const canPasteTranscript = Boolean(onSubmitManualTranscript) && (isRateLimited || isNoCaptions);

  const Icon = isNoCaptions
    ? CaptionsOff
    : isKeyMissing
      ? KeyRound
      : isBackendDown
        ? ServerOff
        : AlertCircle;

  const title = isNoCaptions
    ? "Captions unavailable for this video"
    : isRateLimited
      ? "YouTube rate-limited this server IP"
      : isKeyMissing
        ? "YouTube Data API key required for search"
        : isBackendDown
          ? "Backend server unreachable"
          : code === "VIDEO_UNAVAILABLE"
            ? "Video unavailable"
            : "Something went wrong";

  const hint = isRateLimited
    ? "YouTube often throttles cloud datacenter IPs. You can open any pre-indexed demo from the Library, or copy the transcript from YouTube (Show transcript) and paste it below — YTify will still index it with timestamps and AI chat!"
    : isNoCaptions
      ? "Try another video with subtitles enabled, or paste a transcript / SRT / VTT file below."
      : isKeyMissing
        ? "You can still paste any direct YouTube video URL above to index it without an API key."
        : isBackendDown
          ? "Start FastAPI with: uvicorn app.main:app --reload --port 8000"
          : null;

  return (
    <div
      role="alert"
      className={`rounded-xl border border-rose-500/30 bg-rose-950/25 text-rose-100 ${
        compact ? "p-3" : "p-3.5 sm:p-4"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/15 text-rose-300">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-rose-100">{title}</p>
          <p className="mt-0.5 text-xs sm:text-sm leading-relaxed text-rose-200/85 break-words">
            {message}
          </p>
          {hint && <p className="mt-1.5 text-xs leading-relaxed text-rose-200/65">{hint}</p>}

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-100 transition hover:bg-rose-500/30 cursor-pointer"
              >
                Try again
              </button>
            )}
            {canPasteTranscript && (
              <button
                type="button"
                onClick={() => setShowPasteBox((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/40 bg-violet-600/80 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-violet-500 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                {showPasteBox ? "Hide paste box" : "Paste transcript manually"}
              </button>
            )}
          </div>

          {showPasteBox && onSubmitManualTranscript && (
            <div className="mt-3 space-y-2 rounded-xl border border-zinc-700/80 bg-zinc-950/75 p-3">
              <p className="text-[11px] text-zinc-400">
                Supports YouTube&apos;s copied transcript (<code className="text-zinc-200">0:15 text</code>), SRT, WebVTT, or plain text.
              </p>
              <textarea
                rows={5}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder={"0:00 Welcome to this video...\n0:45 Today we cover..."}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500/60 focus:outline-none"
              />
              <button
                type="button"
                disabled={manualText.trim().length < 15 || isSubmittingManual}
                onClick={() => onSubmitManualTranscript(manualText.trim())}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-500 cursor-pointer"
              >
                {isSubmittingManual && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Index pasted transcript
              </button>
            </div>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error"
            className="rounded-lg p-1 text-rose-300/70 transition hover:bg-rose-500/15 hover:text-rose-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
