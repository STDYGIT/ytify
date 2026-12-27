"use client";

import { Play } from "lucide-react";
import { formatTimestamp } from "@/lib/timestamps";

interface TimestampBadgeProps {
  seconds: number;
  label?: string;
  onClick: (seconds: number) => void;
  size?: "xs" | "sm";
  active?: boolean;
  title?: string;
}

export function TimestampBadge({
  seconds,
  label,
  onClick,
  size = "sm",
  active = false,
  title,
}: TimestampBadgeProps) {
  const display = label || formatTimestamp(seconds);
  const sizing =
    size === "xs"
      ? "px-1.5 py-0.5 text-[11px] gap-1"
      : "px-2 py-0.5 text-xs gap-1";

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick(seconds);
      }}
      title={title || `Jump player to ${display}`}
      className={`inline-flex items-center rounded-md border font-mono font-medium tabular-nums transition-all cursor-pointer align-baseline whitespace-nowrap ${sizing} ${
        active
          ? "border-violet-400/70 bg-violet-500/25 text-violet-100 shadow-[0_0_12px_rgba(139,92,246,0.3)]"
          : "border-violet-500/35 bg-violet-500/12 text-violet-300 hover:border-violet-400/60 hover:bg-violet-500/25 hover:text-violet-100 active:scale-95"
      }`}
    >
      <Play className="h-2.5 w-2.5 fill-current shrink-0" />
      <span>{display}</span>
    </button>
  );
}
