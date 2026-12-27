"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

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
        elementId: string,
        config: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
      };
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
  const reactId = useId().replace(/:/g, "");
  const elementId = `yt-player-${reactId}`;
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const loadedVideoRef = useRef<string | null>(null);
  const timeCallbackRef = useRef(onTimeUpdate);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    timeCallbackRef.current = onTimeUpdate;
  }, [onTimeUpdate]);

  useEffect(() => {
    let cancelled = false;
    let pollTimer: number | null = null;

    const initPlayer = async () => {
      await loadYouTubeIframeAPI();
      if (cancelled || !window.YT?.Player) return;

      if (playerRef.current) {
        if (loadedVideoRef.current !== videoId) {
          loadedVideoRef.current = videoId;
          playerRef.current.cueVideoById(videoId);
        }
        return;
      }

      loadedVideoRef.current = videoId;
      playerRef.current = new window.YT.Player(elementId, {
        videoId,
        playerVars: {
          enablejsapi: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          origin: typeof window !== "undefined" ? window.location.origin : "",
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            readyRef.current = true;
            setIsReady(true);
            if (pendingSeekRef.current !== null) {
              const target = pendingSeekRef.current;
              pendingSeekRef.current = null;
              event.target.seekTo(target, true);
              event.target.playVideo();
            }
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
  }, [elementId, videoId]);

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
      {!isReady && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-zinc-950/90">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
            <span>Loading YouTube player...</span>
          </div>
        </div>
      )}
      <div id={elementId} className="h-full w-full" />
    </div>
  );
}
