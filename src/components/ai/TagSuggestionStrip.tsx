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
  inline?: boolean;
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
  inline = false,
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
      ? "bg-white/12 hover:bg-white/22 text-white/95 border-white/15 backdrop-blur-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
      : tone === "light"
      ? "bg-black/[0.055] hover:bg-black/[0.11] text-stone-800 border-black/[0.08] backdrop-blur-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]"
      : "bg-stone-100/90 hover:bg-stone-200/90 text-stone-700 border-stone-200/80 dark:bg-stone-800/90 dark:hover:bg-stone-700 dark:text-stone-200 dark:border-stone-700";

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
      className={`flex items-center animate-mori-fade-up ${
        inline
          ? "flex-nowrap gap-1.5 py-0.5 min-h-[26px] overflow-x-auto no-scrollbar max-w-[75%] shrink"
          : compact
          ? "flex-wrap gap-2 min-h-[28px] pt-0 pb-3.5"
          : "flex-wrap gap-2 min-h-[28px] pt-3 pb-2"
      }`}
    >
      <span
        className={`inline-flex items-center justify-center gap-1.5 text-[11px] font-medium select-none shrink-0 transition-opacity duration-200 ${labelClass}`}
      >
        <AutoAwesome
          className={`!text-[13px] transition-transform duration-300 ${
            loading ? "animate-pulse scale-110" : ""
          }`}
        />
        {!inline && <span>{loading ? "Suggesting" : "Suggested:"}</span>}
      </span>

      {loading && suggestions.length === 0 && !suggestedTitle && (
        <div className="inline-flex items-center gap-1.5 shrink-0" aria-busy="true">
          <span
            className={`${inline ? "h-[20px]" : "h-[22px]"} w-14 rounded-full animate-pulse ${skeletonClass}`}
          />
          <span
            className={`${inline ? "h-[20px]" : "h-[22px]"} w-16 rounded-full animate-pulse ${skeletonClass}`}
            style={{ animationDelay: "120ms" }}
          />
          <span
            className={`${inline ? "h-[20px]" : "h-[22px]"} w-12 rounded-full animate-pulse ${skeletonClass}`}
            style={{ animationDelay: "240ms" }}
          />
        </div>
      )}

      {needsApiKey && !loading && (
        <button
          type="button"
          onClick={onOpenSettings}
          className={`inline-flex items-center justify-center ${
            inline ? "h-[24px] px-2.5" : "px-2.5 py-0.5"
          } rounded-full text-[11px] font-medium leading-none border whitespace-nowrap shrink-0 transition-all duration-200 ease-out active:scale-95 cursor-pointer animate-mori-fade-up ${chipClass}`}
        >
          Add API key for live tags
        </button>
      )}

      {!needsApiKey && error && !loading && (
        <button
          type="button"
          onClick={onOpenSettings}
          title={error}
          className={`inline-flex items-center justify-center ${
            inline ? "h-[24px] px-2.5" : "px-2.5 py-0.5"
          } rounded-full text-[11px] font-medium leading-none border whitespace-nowrap shrink-0 transition-all duration-200 ease-out active:scale-95 cursor-pointer animate-mori-fade-up ${chipClass}`}
        >
          {error.length > 56 ? `${error.slice(0, 56)}...` : error}
        </button>
      )}

      {suggestedTitle && onSelectTitle && (
        <button
          type="button"
          onClick={() => onSelectTitle(suggestedTitle)}
          title="Use suggested title"
          className={`inline-flex items-center justify-center ${
            inline ? "h-[24px] px-2.5" : "px-2.5 py-0.5"
          } rounded-full text-[11px] font-medium leading-none border whitespace-nowrap shrink-0 transition-all duration-200 ease-out hover:-translate-y-[1px] active:scale-95 cursor-pointer animate-mori-fade-up ${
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
          className={`inline-flex items-center justify-center gap-1 ${
            inline ? "h-[24px] px-2.5" : "px-2.5 py-1"
          } rounded-full text-[11px] font-medium leading-none border whitespace-nowrap shrink-0 transition-all duration-200 ease-out hover:-translate-y-[1px] active:scale-95 cursor-pointer animate-mori-fade-up ${
            loading ? "opacity-55" : "opacity-100"
          } ${chipClass}`}
        >
          <svg
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            aria-hidden="true"
            className="w-2.5 h-2.5 shrink-0 opacity-70"
          >
            <path d="M6 2.25v7.5M2.25 6h7.5" />
          </svg>
          <span className="leading-none">{tag}</span>
        </button>
      ))}

      {!needsApiKey && (suggestions.length > 0 || error) && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh tag suggestions"
          title="Refresh suggestions"
          className={`${
            inline ? "w-[24px] h-[24px] flex items-center justify-center shrink-0" : "p-1"
          } rounded-full transition-all duration-200 cursor-pointer disabled:opacity-40 ${mutedBtnClass}`}
        >
          <Refresh className={`!text-[13px] ${loading ? "animate-spin" : ""}`} />
        </button>
      )}
    </div>
  );
};

export default TagSuggestionStrip;
