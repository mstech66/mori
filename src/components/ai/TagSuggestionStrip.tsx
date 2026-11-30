"use client";

import React from "react";
import { AutoAwesome, Refresh } from "@mui/icons-material";

interface TagSuggestionStripProps {
  suggestions: string[];
  suggestedTitle?: string | null;
  loading: boolean;
  error: string | null;
  needsApiKey: boolean;
  disabled: boolean;
  onSelectTag: (tag: string) => void;
  onSelectTitle?: (title: string) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  tone?: "light" | "dark" | "neutral";
  compact?: boolean;
}

const TagSuggestionStrip: React.FC<TagSuggestionStripProps> = ({
  suggestions,
  suggestedTitle,
  loading,
  error,
  needsApiKey,
  disabled,
  onSelectTag,
  onSelectTitle,
  onRefresh,
  onOpenSettings,
  tone = "neutral",
  compact = false,
}) => {
  if (disabled) return null;

  const hasContent =
    loading ||
    needsApiKey ||
    Boolean(error) ||
    suggestions.length > 0 ||
    Boolean(suggestedTitle);

  if (!hasContent) return null;

  const labelClass =
    tone === "dark"
      ? "text-white/65"
      : tone === "light"
      ? "text-stone-600"
      : "text-stone-500 dark:text-stone-400";

  const chipClass =
    tone === "dark"
      ? "bg-white/15 hover:bg-white/25 text-white border-white/20"
      : tone === "light"
      ? "bg-black/[0.06] hover:bg-black/[0.12] text-stone-800 border-black/10"
      : "bg-stone-100 hover:bg-stone-200 text-stone-700 border-stone-200/80 dark:bg-stone-800 dark:hover:bg-stone-700 dark:text-stone-200 dark:border-stone-700";

  const mutedBtnClass =
    tone === "dark"
      ? "text-white/60 hover:text-white hover:bg-white/10"
      : tone === "light"
      ? "text-stone-500 hover:text-stone-800 hover:bg-black/5"
      : "text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800";

  const skeletonClass =
    tone === "dark"
      ? "bg-white/15"
      : tone === "light"
      ? "bg-black/[0.08]"
      : "bg-stone-200/80 dark:bg-stone-700/70";

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 min-h-[26px] animate-mori-fade-up ${
        compact ? "pt-1.5" : "pt-2"
      }`}
    >
      <span
        className={`inline-flex items-center gap-1 text-[11px] font-medium select-none transition-opacity duration-200 ${labelClass}`}
      >
        <AutoAwesome
          className={`!text-[13px] transition-transform duration-300 ${
            loading ? "animate-pulse scale-110" : ""
          }`}
        />
        <span>{loading ? "Suggesting" : "Gemini:"}</span>
      </span>

      {loading && suggestions.length === 0 && !suggestedTitle && (
        <div className="inline-flex items-center gap-1.5" aria-busy="true">
          <span
            className={`h-[22px] w-14 rounded-full animate-pulse ${skeletonClass}`}
          />
          <span
            className={`h-[22px] w-16 rounded-full animate-pulse ${skeletonClass}`}
            style={{ animationDelay: "120ms" }}
          />
          <span
            className={`h-[22px] w-12 rounded-full animate-pulse ${skeletonClass}`}
            style={{ animationDelay: "240ms" }}
          />
        </div>
      )}

      {needsApiKey && !loading && (
        <button
          type="button"
          onClick={onOpenSettings}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-all duration-200 ease-out active:scale-95 cursor-pointer animate-mori-fade-up ${chipClass}`}
        >
          Add personal Gemini key for live tags
        </button>
      )}

      {!needsApiKey && error && !loading && (
        <button
          type="button"
          onClick={onOpenSettings}
          title={error}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-all duration-200 ease-out active:scale-95 cursor-pointer animate-mori-fade-up ${chipClass}`}
        >
          {error.length > 56 ? `${error.slice(0, 56)}...` : error}
        </button>
      )}

      {suggestedTitle && onSelectTitle && (
        <button
          type="button"
          onClick={() => onSelectTitle(suggestedTitle)}
          title="Use suggested title"
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-all duration-200 ease-out hover:-translate-y-[1px] active:scale-95 cursor-pointer animate-mori-fade-up ${
            loading ? "opacity-55" : "opacity-100"
          } ${chipClass}`}
        >
          Title: &ldquo;{suggestedTitle}&rdquo;
        </button>
      )}

      {suggestions.map((tag, idx) => (
        <button
          key={tag}
          type="button"
          onClick={() => onSelectTag(tag)}
          style={{ animationDelay: `${idx * 45}ms` }}
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border transition-all duration-200 ease-out hover:-translate-y-[1px] active:scale-95 cursor-pointer animate-mori-fade-up ${
            loading ? "opacity-55" : "opacity-100"
          } ${chipClass}`}
        >
          + {tag}
        </button>
      ))}

      {!needsApiKey && (suggestions.length > 0 || error) && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh Gemini tag suggestions"
          title="Refresh suggestions"
          className={`p-1 rounded-full transition-all duration-200 cursor-pointer disabled:opacity-40 ${mutedBtnClass}`}
        >
          <Refresh className={`!text-[13px] ${loading ? "animate-spin" : ""}`} />
        </button>
      )}
    </div>
  );
};

export default TagSuggestionStrip;
