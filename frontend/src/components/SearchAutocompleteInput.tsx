"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowUpRight, History, Link2, ListVideo, Loader2, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import type { IndexedVideoSummary } from "@/lib/types";
import { looksLikePlaylistUrl, looksLikeYouTubeUrl } from "@/lib/timestamps";

// Shared client cache so backspacing or reopening feels instant
const suggestCache = new Map<string, string[]>();

interface SearchAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onSelectVideo?: (videoId: string) => void;
  history?: IndexedVideoSummary[];
  isBusy?: boolean;
  placeholder?: string;
  variant?: "header" | "hero";
  enableHotkey?: boolean;
  submitLabel?: string;
}

function renderHighlighted(suggestion: string, query: string) {
  const q = query.trim();
  if (!q) return suggestion;
  const idx = suggestion.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return suggestion;
  return (
    <>
      <span className="text-zinc-400">{suggestion.slice(0, idx)}</span>
      <span className="font-semibold text-zinc-50">{suggestion.slice(idx, idx + q.length)}</span>
      <span className="text-zinc-200">{suggestion.slice(idx + q.length)}</span>
    </>
  );
}

export function SearchAutocompleteInput({
  value,
  onChange,
  onSubmit,
  onSelectVideo,
  history = [],
  isBusy = false,
  placeholder,
  variant = "header",
  enableHotkey = false,
  submitLabel,
}: SearchAutocompleteInputProps) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  const mode = looksLikePlaylistUrl(value)
    ? "playlist"
    : looksLikeYouTubeUrl(value)
      ? "video"
      : "search";

  // Cmd/Ctrl+K hotkey for the header search bar
  useEffect(() => {
    if (!enableHotkey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enableHotkey]);

  // Close dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  // Debounced live YouTube autocomplete fetch
  useEffect(() => {
    const trimmed = value.trim();
    if (mode !== "search" || trimmed.length < 2) {
      return;
    }

    const cacheKey = trimmed.toLowerCase();
    const cached = suggestCache.get(cacheKey);
    if (cached) {
      let cancelled = false;
      Promise.resolve().then(() => {
        if (!cancelled) {
          setSuggestions(cached);
          setIsFetching(false);
          setActiveIndex(-1);
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsFetching(true);
      const list = await api.suggest(trimmed, controller.signal);
      if (controller.signal.aborted) return;
      suggestCache.set(cacheKey, list);
      if (suggestCache.size > 100) {
        const firstKey = suggestCache.keys().next().value;
        if (firstKey) suggestCache.delete(firstKey);
      }
      setSuggestions(list);
      setIsFetching(false);
      setActiveIndex(-1);
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value, mode]);

  const matchedHistory = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (mode !== "search" || !q || !onSelectVideo) return [];
    return history
      .filter(
        (h) =>
          h.title.toLowerCase().includes(q) || h.channel_title.toLowerCase().includes(q)
      )
      .slice(0, 3);
  }, [history, value, mode, onSelectVideo]);

  const visibleSuggestions = mode === "search" && value.trim().length >= 2 ? suggestions : [];
  const totalItems = visibleSuggestions.length + matchedHistory.length;
  const shouldShowDropdown = isOpen && mode === "search" && (totalItems > 0 || (isFetching && value.trim().length >= 2));

  const handleChooseSuggestion = (text: string) => {
    onChange(text);
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
    onSubmit(text);
  };

  const handleChooseHistory = (videoId: string) => {
    setIsOpen(false);
    setActiveIndex(-1);
    inputRef.current?.blur();
    onSelectVideo?.(videoId);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim() || isBusy) return;
    if (isOpen && activeIndex >= 0) {
      if (activeIndex < visibleSuggestions.length) {
        handleChooseSuggestion(visibleSuggestions[activeIndex]);
        return;
      }
      const histIdx = activeIndex - visibleSuggestions.length;
      if (matchedHistory[histIdx]) {
        handleChooseHistory(matchedHistory[histIdx].video_id);
        return;
      }
    }
    setIsOpen(false);
    setActiveIndex(-1);
    onSubmit(value.trim());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (!totalItems) return;
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev + 1) % totalItems);
    } else if (e.key === "ArrowUp") {
      if (!totalItems) return;
      e.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev <= 0 ? totalItems - 1 : prev - 1));
    } else if (e.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const isHero = variant === "hero";
  const resolvedLabel =
    submitLabel ||
    (mode === "playlist"
      ? isHero
        ? "Load Playlist"
        : "Playlist"
      : mode === "video"
        ? isHero
          ? "Analyze Video"
          : "Index"
        : "Search");

  return (
    <div ref={containerRef} className={isHero ? "relative w-full max-w-2xl" : "relative flex-1 max-w-2xl"}>
      <form onSubmit={handleFormSubmit}>
        <div
          className={`flex items-center transition ${
            isHero
              ? "rounded-2xl border border-zinc-700/80 bg-[#121217] p-2 shadow-2xl shadow-violet-950/20 focus-within:border-violet-500/70 focus-within:ring-2 focus-within:ring-violet-500/20"
              : "rounded-xl border border-zinc-800 bg-zinc-900/80 pr-1.5 focus-within:border-violet-500/60 focus-within:ring-1 focus-within:ring-violet-500/30"
          }`}
        >
          <div className={isHero ? "pl-2.5 pr-2 text-zinc-500" : "pl-3 pr-2 text-zinc-500"}>
            {mode === "playlist" ? (
              <ListVideo className={isHero ? "h-5 w-5 text-violet-400" : "h-4 w-4 text-violet-400"} />
            ) : mode === "video" ? (
              <Link2 className={isHero ? "h-5 w-5 text-emerald-400" : "h-4 w-4 text-emerald-400"} />
            ) : (
              <Search className={isHero ? "h-5 w-5" : "h-4 w-4"} />
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            value={value}
            autoComplete="off"
            spellCheck={false}
            onFocus={() => setIsOpen(true)}
            onChange={(e) => {
              onChange(e.target.value);
              setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            role="combobox"
            aria-controls={listboxId}
            aria-expanded={shouldShowDropdown}
            aria-autocomplete="list"
            className={
              isHero
                ? "flex-1 bg-transparent py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none min-w-0"
                : "w-full bg-transparent py-2 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none min-w-0"
            }
          />

          {value && (
            <button
              type="button"
              onClick={() => {
                onChange("");
                setSuggestions([]);
                setActiveIndex(-1);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="submit"
            disabled={!value.trim() || isBusy}
            className={
              isHero
                ? "ml-2 inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-xs sm:text-sm font-medium text-white transition hover:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-500 cursor-pointer shrink-0"
                : "ml-1 inline-flex h-7 items-center gap-1.5 rounded-lg bg-violet-600 px-3 text-xs font-medium text-white transition hover:bg-violet-500 disabled:bg-zinc-800 disabled:text-zinc-500 cursor-pointer shrink-0"
            }
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <span>{resolvedLabel}</span>
            )}
          </button>
        </div>
      </form>

      {/* Autocomplete Dropdown */}
      {shouldShowDropdown && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-zinc-800 bg-[#141419]/95 shadow-2xl backdrop-blur-xl"
        >
          {visibleSuggestions.length > 0 && (
            <ul className="py-1.5">
              {visibleSuggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li key={item}>
                    <div
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleChooseSuggestion(item)}
                      className={`flex cursor-pointer items-center gap-3 px-3.5 py-2 text-xs sm:text-[13px] transition ${
                        isActive ? "bg-violet-500/15 text-white" : "text-zinc-200 hover:bg-zinc-800/70"
                      }`}
                    >
                      <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span className="flex-1 truncate">{renderHighlighted(item, value)}</span>
                      <button
                        type="button"
                        title="Fill search bar"
                        onClick={(e) => {
                          e.stopPropagation();
                          onChange(item);
                          inputRef.current?.focus();
                        }}
                        className="rounded p-0.5 text-zinc-500 transition hover:bg-zinc-700/60 hover:text-zinc-200 cursor-pointer"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {isFetching && visibleSuggestions.length === 0 && (
            <div className="flex items-center gap-2 px-3.5 py-3 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
              <span>Finding YouTube suggestions...</span>
            </div>
          )}

          {matchedHistory.length > 0 && (
            <div className="border-t border-zinc-800/80 py-1.5">
              <p className="px-3.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                From your indexed library
              </p>
              {matchedHistory.map((item, hIdx) => {
                const combinedIdx = visibleSuggestions.length + hIdx;
                const isActive = combinedIdx === activeIndex;
                return (
                  <button
                    key={item.video_id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(combinedIdx)}
                    onClick={() => handleChooseHistory(item.video_id)}
                    className={`flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left transition ${
                      isActive ? "bg-violet-500/15" : "hover:bg-zinc-800/70"
                    }`}
                  >
                    <History className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.thumbnail_url || `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`}
                      alt={item.title}
                      className="h-7 w-12 shrink-0 rounded object-cover bg-zinc-900"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-zinc-100">{item.title}</p>
                      <p className="truncate text-[10px] text-zinc-500">
                        {item.channel_title} · {item.chunk_count} chunks
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
