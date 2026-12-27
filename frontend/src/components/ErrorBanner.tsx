"use client";

import { AlertCircle, CaptionsOff, KeyRound, ServerOff, X } from "lucide-react";

interface ErrorBannerProps {
  code?: string;
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
  compact?: boolean;
}

export function ErrorBanner({
  code,
  message,
  onDismiss,
  onRetry,
  compact = false,
}: ErrorBannerProps) {
  const isNoCaptions =
    code === "NO_CAPTIONS" || code === "TRANSCRIPTS_DISABLED" || code === "VIDEO_RESTRICTED";
  const isKeyMissing =
    code === "YOUTUBE_API_KEY_MISSING" || code === "YOUTUBE_API_KEY_INVALID";
  const isBackendDown = code === "BACKEND_UNREACHABLE";

  const Icon = isNoCaptions
    ? CaptionsOff
    : isKeyMissing
      ? KeyRound
      : isBackendDown
        ? ServerOff
        : AlertCircle;

  const title = isNoCaptions
    ? "Captions unavailable for this video"
    : isKeyMissing
      ? "YouTube Data API key required for search"
      : isBackendDown
        ? "Backend server unreachable"
        : code === "VIDEO_UNAVAILABLE"
          ? "Video unavailable"
          : code === "RATE_LIMITED"
            ? "Temporarily rate limited"
            : "Something went wrong";

  const hint = isNoCaptions
    ? "Try another video with English, Hindi, or auto-generated subtitles enabled."
    : isKeyMissing
      ? "You can still paste any direct YouTube video URL above to index it without an API key."
      : isBackendDown
        ? "Start FastAPI with: uvicorn app.main:app --reload --port 8000"
        : null;

  return (
    <div
      role="alert"
      className={`rounded-xl border border-rose-500/30 bg-rose-950/25 text-rose-100 ${
        compact ? "p-3" : "p-4"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/15 text-rose-300">
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-rose-100">{title}</p>
          <p className="mt-0.5 text-sm leading-relaxed text-rose-200/85">{message}</p>
          {hint && <p className="mt-1.5 text-xs text-rose-200/65">{hint}</p>}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-2.5 inline-flex items-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-medium text-rose-100 transition hover:bg-rose-500/30 cursor-pointer"
            >
              Try again
            </button>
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
