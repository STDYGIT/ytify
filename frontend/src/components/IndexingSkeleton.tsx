"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";

const STAGES = [
  "Fetching video metadata",
  "Extracting English / Hindi captions",
  "Chunking into 45s overlapping segments",
  "Indexing vectors in local ChromaDB",
  "Generating Key Takeaways & Study Notes",
];

export function IndexingSkeleton({ label }: { label?: string }) {
  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStageIndex((prev) => (prev < STAGES.length - 1 ? prev + 1 : prev));
    }, 1400);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
      {/* Left Panel Skeleton */}
      <div className="flex flex-col gap-4 lg:col-span-7">
        <div className="overflow-hidden rounded-2xl border border-zinc-800/80 bg-[#111114]">
          <div className="aspect-video w-full skeleton-shimmer relative flex flex-col items-center justify-center p-6">
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-700/70 bg-zinc-950/80 px-6 py-5 backdrop-blur-md">
              <div className="flex items-center gap-2.5 text-sm font-medium text-zinc-100">
                <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
                <span>Indexing {label ? `"${label}"` : "video"}...</span>
              </div>
              <div className="mt-1 space-y-1.5 w-64 sm:w-80">
                {STAGES.map((stage, i) => {
                  const done = i < stageIndex;
                  const active = i === stageIndex;
                  return (
                    <div
                      key={stage}
                      className={`flex items-center gap-2 text-xs transition-colors ${
                        done
                          ? "text-emerald-400"
                          : active
                            ? "text-violet-300 font-medium"
                            : "text-zinc-500"
                      }`}
                    >
                      {done ? (
                        <Check className="h-3.5 w-3.5 shrink-0" />
                      ) : active ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      ) : (
                        <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-zinc-700" />
                      )}
                      <span className="truncate">{stage}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="space-y-2.5 p-4">
            <div className="h-5 w-3/4 rounded-lg skeleton-shimmer" />
            <div className="h-3.5 w-1/3 rounded-md skeleton-shimmer" />
          </div>
        </div>

        {/* Study Notes Skeleton */}
        <div className="flex-1 space-y-4 rounded-2xl border border-zinc-800/80 bg-[#111114] p-5">
          <div className="flex gap-2">
            <div className="h-8 w-44 rounded-lg skeleton-shimmer" />
            <div className="h-8 w-28 rounded-lg skeleton-shimmer" />
          </div>
          <div className="space-y-2">
            <div className="h-4 w-full rounded skeleton-shimmer" />
            <div className="h-4 w-11/12 rounded skeleton-shimmer" />
            <div className="h-4 w-4/5 rounded skeleton-shimmer" />
          </div>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            {[0, 1, 2, 3].map((k) => (
              <div key={k} className="space-y-2 rounded-xl border border-zinc-800/60 bg-zinc-900/40 p-3.5">
                <div className="flex items-center justify-between">
                  <div className="h-3.5 w-1/2 rounded skeleton-shimmer" />
                  <div className="h-5 w-12 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-3 w-full rounded skeleton-shimmer" />
                <div className="h-3 w-4/5 rounded skeleton-shimmer" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Chat Panel Skeleton */}
      <div className="flex flex-col rounded-2xl border border-zinc-800/80 bg-[#111114] p-5 lg:col-span-5">
        <div className="flex items-center justify-between pb-4 border-b border-zinc-800/80">
          <div className="h-5 w-40 rounded skeleton-shimmer" />
          <div className="h-6 w-20 rounded-full skeleton-shimmer" />
        </div>
        <div className="flex-1 space-y-4 py-6">
          <div className="ml-auto h-10 w-3/4 rounded-2xl skeleton-shimmer" />
          <div className="space-y-2 rounded-2xl border border-zinc-800/60 bg-zinc-900/40 p-4 w-11/12">
            <div className="h-3.5 w-full rounded skeleton-shimmer" />
            <div className="h-3.5 w-5/6 rounded skeleton-shimmer" />
            <div className="h-3.5 w-2/3 rounded skeleton-shimmer" />
          </div>
          <div className="ml-auto h-10 w-2/3 rounded-2xl skeleton-shimmer" />
        </div>
        <div className="h-12 w-full rounded-xl skeleton-shimmer" />
      </div>
    </div>
  );
}
