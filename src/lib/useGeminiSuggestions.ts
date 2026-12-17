"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppSelector } from "@/store/Index";
import { DEFAULT_TAGS, normalizeTag } from "@/store/Note";
import { useSession } from "@/lib/auth-client";
import {
  GEMINI_CONFIG_CHANGED_EVENT,
  getLocalGeminiConfig,
  parseTagList,
} from "@/lib/geminiClient";

interface UseGeminiSuggestionsOptions {
  enabled: boolean;
  itemKey?: string | number;
  kind: "note" | "task";
  title: string;
  content?: string;
  section?: string;
  dueDisplay?: string;
  currentTagString: string;
  debounceMs?: number;
  minChars?: number;
}

import { TaskRecurrence } from "@/lib/dateTime";

export interface SuggestedTaskSuggestion {
  title: string;
  section: "today" | "this_week" | "later";
  dueDisplay: string;
  recurrence?: TaskRecurrence | null;
}

export interface GeminiSuggestionsState {
  suggestions: string[];
  suggestedTitle: string | null;
  suggestedTask: SuggestedTaskSuggestion | null;
  loading: boolean;
  error: string | null;
  needsApiKey: boolean;
  disabled: boolean;
  refresh: () => void;
  dismissTitle: () => void;
  dismissSuggestedTask: () => void;
}

export function useGeminiSuggestions({
  enabled,
  itemKey = "default",
  kind,
  title,
  content = "",
  section,
  dueDisplay,
  currentTagString,
  debounceMs = 900,
  minChars = 8,
}: UseGeminiSuggestionsOptions): GeminiSuggestionsState {
  const { data: session } = useSession();
  const isSignedIn = Boolean(session?.user?.id);

  const notes = useAppSelector((state) => state.notes.notes);
  const tasks = useAppSelector((state) => state.tasks.tasks);

  const normalizedItemKey = `${kind}:${String(itemKey)}:${enabled ? "1" : "0"}`;

  const [resultState, setResultState] = useState<{
    itemKey: string;
    tags: string[];
    suggestedTitle: string | null;
    suggestedTask: SuggestedTaskSuggestion | null;
    error: string | null;
  }>({
    itemKey: "",
    tags: [],
    suggestedTitle: null,
    suggestedTask: null,
    error: null,
  });
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [configVersion, setConfigVersion] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<
    Map<
      string,
      {
        tags: string[];
        suggestedTitle: string | null;
        suggestedTask: SuggestedTaskSuggestion | null;
      }
    >
  >(new Map());

  const isCurrentItem = resultState.itemKey === normalizedItemKey;
  const rawTags = useMemo(
    () => (isCurrentItem ? resultState.tags : []),
    [isCurrentItem, resultState.tags]
  );
  const suggestedTitle = isCurrentItem ? resultState.suggestedTitle : null;
  const suggestedTask = isCurrentItem ? resultState.suggestedTask : null;
  const error = isCurrentItem ? resultState.error : null;
  const loading = loadingKey === normalizedItemKey;

  // Build this individual user's tag vocabulary from their own notes & tasks
  const userTags = useMemo(() => {
    const vocab = new Set<string>();
    DEFAULT_TAGS.forEach((t) => {
      if (t.toLowerCase() !== "all") vocab.add(`#${normalizeTag(t)}`);
    });
    notes.forEach((n) => {
      parseTagList(n.tag).forEach((t) => vocab.add(t));
    });
    tasks.forEach((task) => {
      (task.tags || []).forEach((t) => {
        const norm = normalizeTag(t);
        if (norm) vocab.add(`#${norm}`);
      });
    });
    return Array.from(vocab).slice(0, 40);
  }, [notes, tasks]);

  useEffect(() => {
    const onConfigChanged = () => {
      cacheRef.current.clear();
      setConfigVersion((v) => v + 1);
    };
    window.addEventListener(GEMINI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => {
      window.removeEventListener(GEMINI_CONFIG_CHANGED_EVENT, onConfigChanged);
    };
  }, []);

  const currentTags = useMemo(
    () => parseTagList(currentTagString),
    [currentTagString]
  );
  const hasExistingTags = currentTags.length > 0;

  // Filter out tags already applied to this note/task
  const suggestions = useMemo(() => {
    const applied = new Set(currentTags.map(normalizeTag));
    return rawTags.filter((tag) => !applied.has(normalizeTag(tag)));
  }, [rawTags, currentTags]);

  const fetchSuggestions = useCallback(
    async (force = false) => {
      const trimmedTitle = title.trim();
      const trimmedContent = content.trim();
      const totalChars = trimmedTitle.length + trimmedContent.length;

      if (!enabled || totalChars < minChars) {
        abortRef.current?.abort();
        setLoadingKey(null);
        return;
      }

      const localConfig = getLocalGeminiConfig();
      if (!isSignedIn && !localConfig.enabled) {
        setDisabled(true);
        setLoadingKey(null);
        return;
      }

      const queryKey = `${normalizedItemKey}|${trimmedTitle}|${trimmedContent}|${configVersion}`;
      if (!force) {
        const cached = cacheRef.current.get(queryKey);
        if (cached) {
          setResultState({
            itemKey: normalizedItemKey,
            tags: cached.tags,
            suggestedTitle: cached.suggestedTitle,
            suggestedTask: cached.suggestedTask,
            error: null,
          });
          return;
        }
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoadingKey(normalizedItemKey);
      setDisabled(false);

      try {
        const res = await fetch("/api/ai/suggest", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            kind,
            title: trimmedTitle,
            content: trimmedContent,
            section,
            dueDisplay,
            currentTags,
            userTags,
            guestApiKey: !isSignedIn ? localConfig.apiKey || null : null,
            guestModel: !isSignedIn ? localConfig.model : null,
          }),
        });

        const data = await res.json().catch(() => ({}));

        if (controller.signal.aborted) return;

        if (data.disabled) {
          setDisabled(true);
          setResultState({
            itemKey: normalizedItemKey,
            tags: [],
            suggestedTitle: null,
            suggestedTask: null,
            error: null,
          });
          setNeedsApiKey(false);
          setLoadingKey(null);
          return;
        }

        if (data.needsApiKey || res.status === 422) {
          setNeedsApiKey(true);
          setResultState({
            itemKey: normalizedItemKey,
            tags: [],
            suggestedTitle: null,
            suggestedTask: null,
            error: null,
          });
          setLoadingKey(null);
          return;
        }

        if (!res.ok) {
          setResultState((prev) => ({
            itemKey: normalizedItemKey,
            tags: prev.itemKey === normalizedItemKey ? prev.tags : [],
            suggestedTitle: null,
            suggestedTask: null,
            error: data.error || "Could not fetch suggestions",
          }));
          setNeedsApiKey(res.status === 401);
          setLoadingKey(null);
          return;
        }

        const nextTags = Array.isArray(data.tags) ? data.tags : [];
        const nextTitle =
          typeof data.suggestedTitle === "string" && data.suggestedTitle.trim()
            ? data.suggestedTitle.trim()
            : null;
        const nextTask: SuggestedTaskSuggestion | null =
          data.suggestedTask &&
          typeof data.suggestedTask.title === "string" &&
          data.suggestedTask.title.trim()
            ? {
                title: data.suggestedTask.title.trim(),
                section:
                  data.suggestedTask.section === "this_week" ||
                  data.suggestedTask.section === "later"
                    ? data.suggestedTask.section
                    : "today",
                dueDisplay:
                  typeof data.suggestedTask.dueDisplay === "string" &&
                  data.suggestedTask.dueDisplay.trim()
                    ? data.suggestedTask.dueDisplay.trim()
                    : "Today",
                recurrence: data.suggestedTask.recurrence ?? null,
              }
            : null;
        if (cacheRef.current.size >= 20) {
          const oldestKey = cacheRef.current.keys().next().value;
          if (oldestKey !== undefined) {
            cacheRef.current.delete(oldestKey);
          }
        }
        cacheRef.current.set(queryKey, {
          tags: nextTags,
          suggestedTitle: nextTitle,
          suggestedTask: nextTask,
        });
        setNeedsApiKey(false);
        setResultState({
          itemKey: normalizedItemKey,
          tags: nextTags,
          suggestedTitle: nextTitle,
          suggestedTask: nextTask,
          error: null,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setResultState((prev) => ({
          itemKey: normalizedItemKey,
          tags: prev.itemKey === normalizedItemKey ? prev.tags : [],
          suggestedTitle: null,
          suggestedTask: null,
          error: "Network error while contacting Gemini",
        }));
      } finally {
        if (!controller.signal.aborted) {
          setLoadingKey((curr) => (curr === normalizedItemKey ? null : curr));
        }
      }
    },
    [
      enabled,
      normalizedItemKey,
      kind,
      title,
      content,
      section,
      dueDisplay,
      currentTags,
      userTags,
      isSignedIn,
      minChars,
      configVersion,
    ]
  );

  // Debounced live suggestions while typing (for tasks, only auto-suggest when no tags yet; for notes, also detect actionable tasks)
  useEffect(() => {
    const totalChars = title.trim().length + content.trim().length;
    if (!enabled || (kind === "task" && hasExistingTags) || totalChars < minChars) {
      abortRef.current?.abort();
      return;
    }

    const timer = setTimeout(() => {
      void fetchSuggestions(false);
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [
    enabled,
    kind,
    hasExistingTags,
    title,
    content,
    debounceMs,
    minChars,
    fetchSuggestions,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const refresh = useCallback(() => {
    void fetchSuggestions(true);
  }, [fetchSuggestions]);

  const dismissTitle = useCallback(() => {
    setResultState((prev) => ({
      ...prev,
      suggestedTitle: null,
    }));
  }, []);

  const dismissSuggestedTask = useCallback(() => {
    setResultState((prev) => ({
      ...prev,
      suggestedTask: null,
    }));
  }, []);

  const hasEnoughText = enabled && title.trim().length + content.trim().length >= minChars;
  const shouldShow =
    hasEnoughText &&
    (!hasExistingTags || suggestions.length > 0 || Boolean(suggestedTask));

  return {
    suggestions: shouldShow ? suggestions : [],
    suggestedTitle: shouldShow ? suggestedTitle : null,
    suggestedTask: shouldShow ? suggestedTask : null,
    loading: shouldShow ? loading : false,
    error: shouldShow ? error : null,
    needsApiKey: shouldShow ? needsApiKey : false,
    disabled,
    refresh,
    dismissTitle,
    dismissSuggestedTask,
  };
}
