export const TIMESTAMP_PATTERN = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;

export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function parseTimestampToSeconds(label: string): number {
  const cleaned = label.trim().replace(/^\[|\]$/g, "");
  const parts = cleaned.split(":").map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

export function formatViewCount(views: number | null | undefined): string {
  if (views == null) return "";
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1)}M views`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1)}K views`;
  return `${views} views`;
}

export function looksLikeYouTubeUrl(input: string): boolean {
  const trimmed = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return true;
  return /youtube\.com|youtu\.be|music\.youtube\.com/i.test(trimmed);
}

export function looksLikePlaylistUrl(input: string): boolean {
  const trimmed = input.trim();
  return /youtube\.com\/playlist\?/i.test(trimmed) || (/[?&]list=/.test(trimmed) && !/[?&]v=/.test(trimmed));
}

/**
 * Replace `[MM:SS]` or `[H:MM:SS]` citations in markdown with custom `ts://` links
 * so ReactMarkdown renders them as interactive timestamp badge buttons safely.
 */
export function injectTimestampLinks(markdown: string): string {
  return markdown.replace(TIMESTAMP_PATTERN, (full, label: string) => {
    const secs = parseTimestampToSeconds(label);
    return `[${label}](#ts-${secs})`;
  });
}
