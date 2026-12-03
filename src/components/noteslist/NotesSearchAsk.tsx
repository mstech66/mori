"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Close, Search } from "@mui/icons-material";
import { NoteItem } from "@/store/Note";
import { modalActions } from "@/store/Modal";
import { useAppDispatch } from "@/store/Index";
import { useSession } from "@/lib/auth-client";
import {
  GEMINI_CONFIG_CHANGED_EVENT,
  getLocalGeminiConfig,
} from "@/lib/geminiClient";
import { MORI_FOCUS_NOTES_SEARCH_EVENT } from "@/lib/shortcuts";

const MOBILE_OR_TOUCH_QUERY = "(max-width: 639px), (pointer: coarse)";

const subscribeMobileOrTouch = (callback: () => void) => {
  if (typeof window === "undefined") return () => {};
  const mql = window.matchMedia(MOBILE_OR_TOUCH_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
};

const getMobileOrTouchSnapshot = () => {
  if (typeof window === "undefined") return false;
  return window.matchMedia(MOBILE_OR_TOUCH_QUERY).matches;
};

interface NotesSearchAskProps {
  query: string;
  onQueryChange: (value: string) => void;
  notes: NoteItem[];
  onOpenGeminiSettings: () => void;
}

interface AskState {
  answer: string;
  sourceNoteId: string | null;
  sourceNoteTitle: string | null;
}

const ASK_STOPWORDS = new Set([
  "the", "and", "for", "with", "what", "when", "where", "how", "who",
  "did", "was", "were", "are", "is", "my", "me", "in", "on", "at",
  "to", "of", "a", "an", "about", "from", "that", "this", "have",
]);

/**
 * Selects up to `limit` notes most relevant to the query so we don't send
 * all notes on every Ask call (cuts TPM significantly).
 */
function selectRelevantNotes(
  notes: NoteItem[],
  query: string,
  limit = 20
): NoteItem[] {
  if (notes.length <= limit) return notes;

  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9#_-]+/)
    .filter((t) => t.length >= 2 && !ASK_STOPWORDS.has(t));

  if (terms.length === 0) {
    return notes.slice(0, limit);
  }

  const scored = notes.map((note, index) => {
    const title = (note.title || "").toLowerCase();
    const tag = (note.tag || "").toLowerCase();
    const date = (note.date || "").toLowerCase();
    const content = (note.content || "").toLowerCase();

    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 3;
      if (tag.includes(term)) score += 2;
      if (date.includes(term)) score += 2;
      if (content.includes(term)) score += 1;
    }
    return { note, score, index };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, limit).map((item) => item.note);
}

/**
 * Renders inline **bold** segments from the AI answer without raw markdown syntax.
 */
function renderFormattedAnswer(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong
          key={idx}
          className="font-semibold text-stone-950 dark:text-white"
        >
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SparkleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 16 16"
    fill="currentColor"
    aria-hidden="true"
    className={className || "w-3.5 h-3.5"}
  >
    <path d="M8 0.5C8.35 4.4 11.6 7.65 15.5 8C11.6 8.35 8.35 11.6 8 15.5C7.65 11.6 4.4 8.35 0.5 8C4.4 7.65 7.65 4.4 8 0.5Z" />
  </svg>
);

const NotesSearchAsk: React.FC<NotesSearchAskProps> = ({
  query,
  onQueryChange,
  notes,
  onOpenGeminiSettings,
}) => {
  const dispatch = useAppDispatch();
  const { data: session } = useSession();
  const isSignedIn = Boolean(session?.user?.id);

  const [loading, setLoading] = useState(false);
  const [askResult, setAskResult] = useState<AskState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [disabled, setDisabled] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const askCacheRef = useRef<Map<string, AskState>>(new Map());

  useEffect(() => {
    const onConfigChanged = () => {
      askCacheRef.current.clear();
      setNeedsApiKey(false);
      setDisabled(false);
      setError(null);
    };
    window.addEventListener(GEMINI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => {
      window.removeEventListener(GEMINI_CONFIG_CHANGED_EVENT, onConfigChanged);
    };
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const handleFocusSearch = () => {
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    };
    window.addEventListener(MORI_FOCUS_NOTES_SEARCH_EVENT, handleFocusSearch);
    return () => {
      window.removeEventListener(
        MORI_FOCUS_NOTES_SEARCH_EVENT,
        handleFocusSearch
      );
    };
  }, []);

  const isMobileOrTouch = useSyncExternalStore(
    subscribeMobileOrTouch,
    getMobileOrTouchSnapshot,
    () => false
  );

  const clearAnswer = useCallback(() => {
    abortRef.current?.abort();
    setLoading(false);
    setAskResult(null);
    setError(null);
    setNeedsApiKey(false);
    setDisabled(false);
  }, []);

  const handleClearAll = () => {
    onQueryChange("");
    clearAnswer();
    inputRef.current?.focus();
  };

  const handleAsk = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      inputRef.current?.focus();
      return;
    }

    const localConfig = getLocalGeminiConfig();
    if (!isSignedIn && !localConfig.enabled) {
      setDisabled(true);
      setAskResult(null);
      setError(null);
      setNeedsApiKey(false);
      return;
    }

    const relevantNotes = selectRelevantNotes(notes, trimmed);
    const notesSignature = relevantNotes
      .map((n) => `${n.id}:${(n.title || "").length}:${(n.content || "").length}:${n.tag || ""}`)
      .join("|");
    const cacheKey = `${trimmed.toLowerCase()}|${notesSignature}`;
    const cached = askCacheRef.current.get(cacheKey);
    if (cached) {
      setAskResult(cached);
      setError(null);
      setNeedsApiKey(false);
      setDisabled(false);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setNeedsApiKey(false);
    setDisabled(false);

    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          query: trimmed,
          notes: relevantNotes.map((n) => ({
            id: String(n.id),
            title: n.title || "",
            content: n.content || "",
            tag: n.tag || "",
            date: n.date || "",
          })),
          guestApiKey: !isSignedIn ? localConfig.apiKey || null : null,
          guestModel: !isSignedIn ? localConfig.model : null,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (controller.signal.aborted) return;

      if (data.disabled) {
        setDisabled(true);
        setAskResult(null);
        setLoading(false);
        return;
      }

      if (data.needsApiKey || res.status === 422) {
        setNeedsApiKey(true);
        setAskResult(null);
        setLoading(false);
        return;
      }

      if (!res.ok) {
        setError(data.error || "Could not search your notes right now.");
        setNeedsApiKey(res.status === 401);
        setAskResult(null);
        setLoading(false);
        return;
      }

      const nextResult: AskState = {
        answer: data.answer || "",
        sourceNoteId: data.sourceNoteId ?? null,
        sourceNoteTitle: data.sourceNoteTitle ?? null,
      };
      if (askCacheRef.current.size >= 20) {
        const oldestKey = askCacheRef.current.keys().next().value;
        if (oldestKey !== undefined) {
          askCacheRef.current.delete(oldestKey);
        }
      }
      askCacheRef.current.set(cacheKey, nextResult);
      setAskResult(nextResult);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError("Network error while asking your notes.");
      setAskResult(null);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  const handleOpenSourceNote = () => {
    if (!askResult?.sourceNoteId) return;
    const matched = notes.find(
      (n) => String(n.id) === String(askResult.sourceNoteId)
    );
    if (!matched) return;

    dispatch(
      modalActions.showModal({
        data: {
          id: matched.id,
          title: matched.title,
          content: matched.content,
          color: matched.color || (matched.type === "photo" ? "#d4a373" : "#fbe89d"),
          type: matched.type || "text",
          photoHeight: matched.photoHeight,
          imageUrl: matched.imageUrl,
          images: matched.images,
          date: matched.date,
          time: matched.time,
          tag: matched.tag,
          createdAt: matched.createdAt,
          updatedAt: matched.updatedAt,
        },
      })
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (query.length > 0 || showCard) {
        onQueryChange("");
        clearAnswer();
      } else {
        inputRef.current?.blur();
      }
      return;
    }

    if (e.key !== "Enter") return;

    e.preventDefault();
    if (e.shiftKey) {
      void handleAsk();
    } else {
      // Normal Enter performs regular note search without triggering AI Ask
      onQueryChange(query.trim());
    }
  };

  const showCard =
    loading || Boolean(askResult) || Boolean(error) || needsApiKey || disabled;

  const matchedSourceNote = askResult?.sourceNoteId
    ? notes.find((n) => String(n.id) === String(askResult.sourceNoteId))
    : undefined;

  return (
    <div className="w-full max-w-[740px] mx-auto mb-5 sm:mb-6">
      {/* Search & Ask Pill Bar */}
      <form
        onSubmit={handleAsk}
        className="w-full rounded-full bg-white dark:bg-stone-900 border border-stone-200/75 dark:border-stone-800 shadow-[0_2px_10px_rgba(0,0,0,0.035)] dark:shadow-none flex items-center gap-2 pl-4 sm:pl-5 pr-1.5 py-1.5 transition-shadow focus-within:shadow-[0_4px_16px_rgba(0,0,0,0.06)] focus-within:border-stone-300 dark:focus-within:border-stone-700"
      >
        <Search className="!text-[20px] text-stone-400 dark:text-stone-500 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            const next = e.target.value;
            onQueryChange(next);
            if (!next.trim() && showCard) {
              clearAnswer();
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            isMobileOrTouch
              ? "Search notes or ask AI..."
              : "Search notes (Enter) or ask AI (Shift+Enter)..."
          }
          aria-label="Search notes or ask a question"
          className="flex-1 min-w-0 bg-transparent text-[14.5px] sm:text-[15px] text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
        />

        {query.length > 0 ? (
          <button
            type="button"
            onClick={handleClearAll}
            aria-label="Clear search"
            className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <Close className="!text-[17px]" />
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            title="Press / or Cmd/Ctrl+K to focus search"
            className="hidden sm:inline-flex items-center justify-center w-[22px] h-[22px] rounded-md border border-stone-200 dark:border-stone-700 bg-stone-100/80 dark:bg-stone-800/80 text-stone-400 dark:text-stone-500 select-none shrink-0"
          >
            <svg
              viewBox="0 0 12 12"
              fill="none"
              aria-hidden="true"
              className="w-3 h-3"
            >
              <path
                d="M7.5 2.25L4.5 9.75"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </svg>
          </kbd>
        )}

        <button
          type="submit"
          disabled={loading}
          className="rounded-full bg-[#18181b] hover:bg-[#27272a] dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 px-4 sm:px-5 py-2 sm:py-2.5 text-[13.5px] sm:text-[14px] font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer disabled:opacity-60"
        >
          <SparkleIcon className="w-3.5 h-3.5" />
          <span>{loading ? "Asking..." : "Ask"}</span>
        </button>
      </form>

      {/* Answer Summary Card */}
      {showCard && (
        <div
          role="region"
          aria-live="polite"
          aria-label="Answer from your notes"
          className="mt-3 rounded-[20px] bg-white dark:bg-stone-900 border border-stone-200/75 dark:border-stone-800 shadow-[0_2px_12px_rgba(0,0,0,0.035)] dark:shadow-none px-5 py-4 sm:px-6 sm:py-4.5 animate-mori-fade-up"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2 mb-1">
                <p className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
                  Answer from your notes
                </p>
                {!loading && !matchedSourceNote && (
                  <button
                    type="button"
                    onClick={clearAnswer}
                    aria-label="Dismiss answer"
                    className="p-0.5 rounded-full text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 transition-colors cursor-pointer"
                  >
                    <Close className="!text-[15px]" />
                  </button>
                )}
              </div>

              {loading && (
                <div className="space-y-2 py-1">
                  <div className="h-4 w-3/4 rounded-full bg-stone-200/80 dark:bg-stone-800 animate-pulse" />
                  <div className="h-4 w-1/2 rounded-full bg-stone-200/60 dark:bg-stone-800/70 animate-pulse" />
                </div>
              )}

              {!loading && disabled && (
                <p className="text-[14px] text-stone-600 dark:text-stone-300">
                  Gemini AI is currently disabled.{" "}
                  <button
                    type="button"
                    onClick={onOpenGeminiSettings}
                    className="font-medium underline text-stone-900 dark:text-stone-100 hover:opacity-80 cursor-pointer"
                  >
                    Enable in AI settings
                  </button>
                </p>
              )}

              {!loading && needsApiKey && (
                <p className="text-[14px] text-stone-600 dark:text-stone-300">
                  Add a Gemini API key to ask questions about your notes.{" "}
                  <button
                    type="button"
                    onClick={onOpenGeminiSettings}
                    className="font-medium underline text-stone-900 dark:text-stone-100 hover:opacity-80 cursor-pointer"
                  >
                    Configure Gemini
                  </button>
                </p>
              )}

              {!loading && error && !needsApiKey && !disabled && (
                <p className="text-[14px] text-rose-600 dark:text-rose-400">
                  {error}
                </p>
              )}

              {!loading && askResult && (
                <p className="text-[14.5px] sm:text-[15px] leading-relaxed text-stone-800 dark:text-stone-200">
                  {renderFormattedAnswer(askResult.answer)}
                </p>
              )}
            </div>

            {!loading && matchedSourceNote && askResult?.sourceNoteTitle && (
              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  onClick={handleOpenSourceNote}
                  className="rounded-full bg-[#f5e898] hover:bg-[#efe07e] dark:bg-amber-300/90 dark:hover:bg-amber-300 text-stone-900 px-4 py-2 text-[13.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <span className="truncate max-w-[180px]">
                    {askResult.sourceNoteTitle}
                  </span>
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotesSearchAsk;
