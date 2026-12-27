"use client";

import { Clock, Eye, ListVideo, Play, X } from "lucide-react";
import type { SearchResponse, VideoMetadata } from "@/lib/types";
import { formatTimestamp, formatViewCount } from "@/lib/timestamps";

interface SearchResultsDrawerProps {
  results: SearchResponse;
  activeVideoId?: string;
  onSelectVideo: (video: VideoMetadata) => void;
  onClose: () => void;
}

export function SearchResultsDrawer({
  results,
  activeVideoId,
  onSelectVideo,
  onClose,
}: SearchResultsDrawerProps) {
  const isPlaylist = results.input_type === "playlist";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-2 pt-4 pb-4 sm:px-4 sm:pt-16 sm:pb-8 backdrop-blur-sm">
      <div className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#111114] shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {isPlaylist ? (
              <ListVideo className="h-4 w-4 text-violet-400 shrink-0" />
            ) : (
              <Play className="h-4 w-4 text-violet-400 shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-100 truncate">
                {isPlaylist
                  ? results.playlist_title || "YouTube Playlist"
                  : `Results for "${results.query}"`}
              </h3>
              <p className="text-xs text-zinc-500">
                {results.videos.length} video{results.videos.length === 1 ? "" : "s"} · Select one
                to extract captions &amp; index
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 cursor-pointer"
            aria-label="Close search results"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          {results.videos.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-500">
              No videos found. Try another search term or paste a direct YouTube URL.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {results.videos.map((video) => {
                const isActive = video.video_id === activeVideoId;
                return (
                  <button
                    key={video.video_id}
                    type="button"
                    onClick={() => onSelectVideo(video)}
                    className={`group flex flex-col overflow-hidden rounded-xl border text-left transition cursor-pointer ${
                      isActive
                        ? "border-violet-500/60 bg-violet-500/10"
                        : "border-zinc-800/80 bg-zinc-900/40 hover:border-violet-500/40 hover:bg-zinc-900/80"
                    }`}
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-zinc-950">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={video.thumbnail_url || `https://i.ytimg.com/vi/${video.video_id}/hqdefault.jpg`}
                        alt={video.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                      {video.duration_seconds != null && video.duration_seconds > 0 && (
                        <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white">
                          <Clock className="h-2.5 w-2.5" />
                          {formatTimestamp(video.duration_seconds)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col p-3">
                      <p className="line-clamp-2 text-xs font-semibold text-zinc-100 group-hover:text-violet-200 leading-snug">
                        {video.title}
                      </p>
                      <p className="mt-1 text-[11px] text-zinc-400 truncate">
                        {video.channel_title}
                      </p>
                      {video.view_count != null && (
                        <p className="mt-auto pt-1.5 inline-flex items-center gap-1 text-[10px] text-zinc-500">
                          <Eye className="h-2.5 w-2.5" />
                          {formatViewCount(video.view_count)}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
