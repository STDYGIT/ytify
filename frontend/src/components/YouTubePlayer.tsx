"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, Loader2 } from "lucide-react";

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  cueVideoById: (videoId: string) => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo: () => void;
  getCurrentTime: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          host?: string;
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      resolve();
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return ytApiPromise;
}

const EMBED_ERROR_MESSAGES: Record<number, string> = {
  2: "Invalid YouTube video ID.",
  5: "This video cannot be played in the embedded HTML5 player.",
  100: "This video was removed or is private.",
  101: "The video creator disabled embedded playback.",
  150: "The video creator disabled embedded playback.",
};

export interface SeekRequest {
  seconds: number;
  nonce: number;
}

interface YouTubePlayerProps {
  videoId: string;
  seekRequest: SeekRequest | null;
  onTimeUpdate?: (seconds: number) => void;
}

export function YouTubePlayer({ videoId, seekRequest, onTimeUpdate }: YouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const loadedVideoRef = useRef<string | null>(null);
  const timeCallbackRef = useRef(onTimeUpdate);
  const [isReady, setIsReady] = useState(false);
  const [embedError, setEmbedError] = useState<string | null>(null);

  useEffect(() => {
    timeCallbackRef.current = onTimeUpdate;
  }, [onTimeUpdate]);

  useEffect(() => {
    let cancelled = false;
    let pollTimer: number | null = null;

    const initPlayer = async () => {
      await loadYouTubeIframeAPI();
      if (cancelled || !window.YT?.Player || !containerRef.current) return;

      if (playerRef.current && readyRef.current) {
        if (loadedVideoRef.current !== videoId) {
          loadedVideoRef.current = videoId;
          setEmbedError(null);
          playerRef.current.cueVideoById(videoId);
        }
        return;
      }

      // Mount inside a fresh imperative node so React reconciliation never clashes with YT's iframe swap
      containerRef.current.innerHTML = "";
      const mountNode = document.createElement("div");
      mountNode.className = "h-full w-full";
      containerRef.current.appendChild(mountNode);

      loadedVideoRef.current = videoId;
      const origin = typeof window !== "undefined" ? window.location.origin : "";

      playerRef.current = new window.YT.Player(mountNode, {
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        videoId,
        playerVars: {
          enablejsapi: 1,
          rel: 0,
          playsinline: 1,
          ...(origin ? { origin, widget_referrer: origin } : {}),
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            readyRef.current = true;
            setIsReady(true);
            setEmbedError(null);
            if (pendingSeekRef.current !== null) {
              const target = pendingSeekRef.current;
              pendingSeekRef.current = null;
              event.target.seekTo(target, true);
              event.target.playVideo();
            }
          },
          onError: (event) => {
            if (cancelled) return;
            setIsReady(true);
            setEmbedError(
              EMBED_ERROR_MESSAGES[event.data] ||
                "Embedded playback is unavailable for this video."
            );
          },
        },
      });

      pollTimer = window.setInterval(() => {
        if (!readyRef.current || !playerRef.current || !timeCallbackRef.current) return;
        try {
          const state = playerRef.current.getPlayerState?.();
          if (state === 1) {
            const current = playerRef.current.getCurrentTime?.() ?? 0;
            timeCallbackRef.current(current);
          }
        } catch {
          // Player may be transitioning videos
        }
      }, 600);
    };

    initPlayer();

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
    };
  }, [videoId]);

  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore teardown errors
        }
        playerRef.current = null;
        readyRef.current = false;
        loadedVideoRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!seekRequest) return;
    const secs = Math.max(0, seekRequest.seconds);
    if (readyRef.current && playerRef.current) {
      try {
        playerRef.current.seekTo(secs, true);
        playerRef.current.playVideo();
        timeCallbackRef.current?.(secs);
      } catch {
        pendingSeekRef.current = secs;
      }
    } else {
      pendingSeekRef.current = secs;
    }
  }, [seekRequest]);

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-black">
      {!isReady && !embedError && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-zinc-950/90">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
            <span>Loading YouTube player...</span>
          </div>
        </div>
      )}

      {embedError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-zinc-950/95 p-4 text-center">
          <AlertTriangle className="h-7 w-7 text-amber-400" />
          <p className="max-w-sm text-xs sm:text-sm text-zinc-200">{embedError}</p>
          <a
            href={`https://www.youtube.com/watch?v=${videoId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-violet-500"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Watch on YouTube
          </a>
        </div>
      )}

      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
