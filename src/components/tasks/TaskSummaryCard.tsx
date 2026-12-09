"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Refresh } from "@mui/icons-material";
import { SuggestedTodo, TaskItem } from "@/store/Task";
import { useSession } from "@/lib/auth-client";
import {
  GEMINI_CONFIG_CHANGED_EVENT,
  getLocalGeminiConfig,
} from "@/lib/geminiClient";

interface TaskSummaryCardProps {
  tasks: TaskItem[];
  overdueCount: number;
  todayPendingCount: number;
  completedCount: number;
  suggestedTodos: SuggestedTodo[];
  suggestedNoteTitle: string;
  onAcceptSuggestion: (id: string) => void;
  onOpenGeminiSettings: () => void;
}

interface SummaryData {
  headline: string;
  summary: string;
  focusItems: string[];
}

interface CachedSummary {
  signature: string;
  data: SummaryData;
}

function getSummaryCacheKey(userId?: string | null): string {
  return `mori:task-summary:${userId || "guest"}`;
}

function readCachedSummary(cacheKey: string): CachedSummary | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSummary>;
    if (
      typeof parsed.signature === "string" &&
      parsed.data &&
      typeof parsed.data.headline === "string"
    ) {
      return {
        signature: parsed.signature,
        data: {
          headline: parsed.data.headline,
          summary: typeof parsed.data.summary === "string" ? parsed.data.summary : "",
          focusItems: Array.isArray(parsed.data.focusItems)
            ? parsed.data.focusItems
            : [],
        },
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedSummary(
  cacheKey: string,
  signature: string,
  data: SummaryData
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(cacheKey, JSON.stringify({ signature, data }));
  } catch {
    // Ignore storage quota errors
  }
}

function clearCachedSummary(cacheKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(cacheKey);
  } catch {
    // Ignore storage errors
  }
}

function useTypewriterSequence(lines: string[], triggerKey: number) {
  const totalChars = useMemo(
    () => lines.reduce((sum, line) => sum + line.length, 0),
    [lines]
  );

  const [progress, setProgress] = useState({ key: 0, chars: 0 });
  const activeChars = progress.key === triggerKey ? progress.chars : 0;

  useEffect(() => {
    if (triggerKey === 0 || totalChars === 0) return;

    // Speed scales gently so short summaries type 1 char/tick and longer ones stay snappy (~1.5s)
    const step = totalChars > 220 ? 3 : totalChars > 110 ? 2 : 1;
    const intervalMs = 16;

    const timer = setInterval(() => {
      setProgress((prev) => {
        const current = prev.key === triggerKey ? prev.chars : 0;
        if (current >= totalChars) {
          clearInterval(timer);
          return prev;
        }
        const next = Math.min(totalChars, current + step);
        return { key: triggerKey, chars: next };
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [triggerKey, totalChars]);

  const isTyping = triggerKey > 0 && activeChars < totalChars;

  const { typedLines, activeLineIndex } = useMemo(() => {
    let remaining = activeChars;
    let activeIdx = -1;
    const result: string[] = [];

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (remaining <= 0) {
        result.push("");
        continue;
      }
      if (remaining < line.length) {
        if (activeIdx === -1) activeIdx = idx;
        result.push(line.slice(0, remaining));
        remaining = 0;
        continue;
      }
      remaining -= line.length;
      if (remaining === 0 && isTyping && activeIdx === -1) {
        activeIdx = idx;
      }
      result.push(line);
    }

    return { typedLines: result, activeLineIndex: activeIdx };
  }, [lines, activeChars, isTyping]);

  return { typedLines, activeLineIndex, isTyping };
}

const TaskSummaryCard: React.FC<TaskSummaryCardProps> = ({
  tasks,
  overdueCount,
  todayPendingCount,
  completedCount,
  suggestedTodos,
  suggestedNoteTitle,
  onAcceptSuggestion,
  onOpenGeminiSettings,
}) => {
  const { data: session } = useSession();
  const isSignedIn = Boolean(session?.user?.id);
  const summaryCacheKey = getSummaryCacheKey(session?.user?.id);

  const [aiSummary, setAiSummary] = useState<SummaryData | null>(null);
  const [cachedSignature, setCachedSignature] = useState<string | null>(null);
  const [summaryVersion, setSummaryVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsApiKey, setNeedsApiKey] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [configVersion, setConfigVersion] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const lastAttemptedSignatureRef = useRef<string | null>(null);

  const pendingCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const taskSignature = useMemo(
    () =>
      tasks
        .map(
          (t) =>
            `${t.id}:${t.completed ? 1 : 0}:${t.section}:${t.title}:${t.dueDisplay}:${(
              t.tags || []
            ).join(",")}`
        )
        .join("|"),
    [tasks]
  );

  useEffect(() => {
    const onConfigChanged = () => {
      clearCachedSummary(summaryCacheKey);
      setCachedSignature(null);
      setAiSummary(null);
      setConfigVersion((v) => v + 1);
    };
    window.addEventListener(GEMINI_CONFIG_CHANGED_EVENT, onConfigChanged);
    return () => {
      window.removeEventListener(GEMINI_CONFIG_CHANGED_EVENT, onConfigChanged);
    };
  }, [summaryCacheKey]);

  // Hydrate cached summary from localStorage so page refreshes don't re-hit Gemini
  useEffect(() => {
    if (tasks.length === 0 || aiSummary) return;
    const cached = readCachedSummary(summaryCacheKey);
    if (cached) {
      setAiSummary(cached.data);
      setCachedSignature(cached.signature);
      setSummaryVersion((v) => v + 1);
    }
  }, [tasks.length, aiSummary, summaryCacheKey]);

  const fetchSummary = useCallback(
    async (force = false) => {
      if (tasks.length === 0) {
        abortRef.current?.abort();
        setLoading(false);
        return;
      }

      const localConfig = getLocalGeminiConfig();
      if (!isSignedIn && !localConfig.enabled) {
        setDisabled(true);
        setLoading(false);
        return;
      }

      if (!force && cachedSignature === taskSignature) {
        return;
      }

      lastAttemptedSignatureRef.current = taskSignature;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      setDisabled(false);

      try {
        const res = await fetch("/api/ai/task-summary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            tasks: tasks.map((t) => ({
              title: t.title,
              completed: t.completed,
              section: t.section,
              dueDisplay: t.dueDisplay,
              tags: t.tags,
            })),
            guestApiKey: !isSignedIn ? localConfig.apiKey || null : null,
            guestModel: !isSignedIn ? localConfig.model : null,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;

        if (data.disabled) {
          setDisabled(true);
          setNeedsApiKey(false);
          setLoading(false);
          return;
        }

        if (data.needsApiKey || res.status === 422) {
          setNeedsApiKey(true);
          setLoading(false);
          return;
        }

        if (!res.ok) {
          setError(data.error || "Could not generate task summary");
          setNeedsApiKey(res.status === 401);
          setLoading(false);
          return;
        }

        const nextSummary: SummaryData = {
          headline: data.headline || "Your task summary",
          summary: data.summary || "",
          focusItems: Array.isArray(data.focusItems) ? data.focusItems : [],
        };
        writeCachedSummary(summaryCacheKey, taskSignature, nextSummary);
        setCachedSignature(taskSignature);
        setNeedsApiKey(false);
        setAiSummary(nextSummary);
        setSummaryVersion((v) => v + 1);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        setError("Network error while generating summary");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [tasks, taskSignature, cachedSignature, isSignedIn, summaryCacheKey]
  );

  // Auto-generate on initial load or when tasks change (debounced)
  useEffect(() => {
    if (tasks.length === 0) {
      abortRef.current?.abort();
      return;
    }

    if (disabled || needsApiKey) {
      return;
    }

    const cached = readCachedSummary(summaryCacheKey);
    if (cached && cached.signature === taskSignature) {
      return;
    }

    if (cachedSignature === taskSignature) {
      return;
    }

    // Avoid auto-retrying the exact same task snapshot if a request already failed
    if (error && lastAttemptedSignatureRef.current === taskSignature) {
      return;
    }

    const delayMs = aiSummary ? 1200 : 800;
    const timer = setTimeout(() => {
      void fetchSummary(false);
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [
    tasks.length,
    aiSummary,
    cachedSignature,
    taskSignature,
    summaryCacheKey,
    configVersion,
    disabled,
    needsApiKey,
    error,
    fetchSummary,
  ]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const hasTasks = tasks.length > 0;
  const isSummaryStale = Boolean(
    hasTasks && aiSummary && cachedSignature && cachedSignature !== taskSignature
  );

  const sequenceLines = useMemo(() => {
    if (!aiSummary) return [];
    return [
      aiSummary.headline,
      ...(aiSummary.summary ? [aiSummary.summary] : []),
      ...aiSummary.focusItems,
    ];
  }, [aiSummary]);

  const { typedLines, activeLineIndex, isTyping } = useTypewriterSequence(
    sequenceLines,
    summaryVersion
  );

  const typedHeadline = typedLines[0] ?? "";
  const hasSummaryText = Boolean(aiSummary?.summary);
  const typedSummary = hasSummaryText ? typedLines[1] ?? "" : "";
  const focusOffset = hasSummaryText ? 2 : 1;
  const typedFocusItems = aiSummary
    ? aiSummary.focusItems.map((_, idx) => typedLines[focusOffset + idx] ?? "")
    : [];

  const TypingCursor = (
    <span
      aria-hidden="true"
      className="inline-block w-[2px] h-[0.95em] ml-0.5 align-middle bg-stone-800 dark:bg-amber-300 animate-pulse rounded-full"
    />
  );

  return (
    <div className="w-full lg:w-[440px] shrink-0 flex flex-col">
      <div className="rounded-[24px] bg-[#f7ebb2] dark:bg-[#2e2714] dark:border dark:border-amber-900/40 p-6 sm:p-7 shadow-[0_1px_4px_rgba(0,0,0,0.02)] text-stone-900 dark:text-amber-50">
        {/* Header badge */}
        <div className="flex items-center justify-between gap-2 mb-3 select-none">
          <div className="flex items-center gap-1.5 text-stone-700 dark:text-amber-300">
            <span className={`text-[13px] leading-none ${loading ? "animate-pulse" : ""}`}>
              ✦
            </span>
            <span className="text-[12px] font-semibold">
              {loading ? "Summarizing tasks..." : "Task summary"}
            </span>
          </div>

          {hasTasks && !needsApiKey && !disabled && (
            <button
              type="button"
              onClick={() => void fetchSummary(true)}
              disabled={loading}
              aria-label="Refresh task summary"
              title={isSummaryStale ? "Tasks updated — click to refresh summary" : "Refresh summary"}
              className={`flex items-center gap-1 rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                isSummaryStale && !loading
                  ? "px-2 py-0.5 text-[11px] font-medium bg-black/[0.07] text-stone-800 hover:bg-black/15 dark:bg-white/10 dark:text-amber-100 dark:hover:bg-white/20"
                  : "p-1 text-stone-600 hover:text-stone-900 hover:bg-black/5 dark:text-amber-200/70 dark:hover:text-amber-100 dark:hover:bg-white/10"
              }`}
            >
              {isSummaryStale && !loading && <span>Updated</span>}
              <Refresh className={`!text-[15px] ${loading ? "animate-spin" : ""}`} />
            </button>
          )}
        </div>

        {/* Main Task Summary Body */}
        {!hasTasks ? (
          <>
            <h2 className="text-lg sm:text-[19px] font-bold text-stone-900 dark:text-stone-100 leading-snug tracking-tight mb-2">
              No tasks added yet
            </h2>
            <p className="text-xs text-stone-600 dark:text-amber-200/80 leading-relaxed">
              Add tasks on the left and Gemini will summarize your priorities, deadlines, and progress here.
            </p>
          </>
        ) : (
          <>
            {/* Quick status pills */}
            <div className="flex flex-wrap items-center gap-1.5 mb-3.5">
              {overdueCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#c85a32]/15 text-[#a94420] dark:bg-[#f87171]/20 dark:text-[#fca5a5]">
                  {overdueCount} overdue
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-black/[0.07] text-stone-800 dark:bg-white/10 dark:text-amber-100">
                {todayPendingCount} today
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-black/[0.07] text-stone-800 dark:bg-white/10 dark:text-amber-100">
                {pendingCount} pending
              </span>
              {completedCount > 0 && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-900/10 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200">
                  {completedCount} done
                </span>
              )}
            </div>

            {loading && !aiSummary && !needsApiKey && !disabled ? (
              <div className="space-y-3 py-1 animate-mori-fade-up" aria-busy="true">
                <div className="h-5 w-3/4 rounded-full bg-black/10 dark:bg-amber-200/15 animate-pulse" />
                <div className="space-y-1.5">
                  <div className="h-3 w-full rounded-full bg-black/[0.07] dark:bg-amber-200/10 animate-pulse" />
                  <div className="h-3 w-5/6 rounded-full bg-black/[0.07] dark:bg-amber-200/10 animate-pulse" />
                </div>
                <div className="pt-2 space-y-2 border-t border-black/10 dark:border-amber-200/15">
                  <div className="h-2.5 w-2/3 rounded-full bg-black/[0.07] dark:bg-amber-200/10 animate-pulse" />
                  <div className="h-2.5 w-1/2 rounded-full bg-black/[0.07] dark:bg-amber-200/10 animate-pulse" />
                </div>
              </div>
            ) : aiSummary && !needsApiKey && !disabled ? (
              <div
                className={`transition-opacity duration-200 ${
                  loading ? "opacity-55" : "opacity-100"
                }`}
              >
                <h2 className="text-lg sm:text-[19px] font-bold text-stone-900 dark:text-stone-100 leading-snug tracking-tight mb-2 min-h-[1.4em]">
                  {typedHeadline}
                  {isTyping && activeLineIndex === 0 && TypingCursor}
                </h2>
                {aiSummary.summary && (typedSummary.length > 0 || activeLineIndex >= 1) && (
                  <p className="text-[12.5px] text-stone-700 dark:text-amber-100/85 leading-relaxed">
                    {typedSummary}
                    {isTyping && activeLineIndex === 1 && TypingCursor}
                  </p>
                )}
                {aiSummary.focusItems.length > 0 &&
                  (typedFocusItems.some((item) => item.length > 0) ||
                    activeLineIndex >= focusOffset) && (
                    <ul className="mt-3 space-y-1.5 border-t border-black/10 dark:border-amber-200/15 pt-3">
                      {aiSummary.focusItems.map((_, idx) => {
                        const text = typedFocusItems[idx] || "";
                        const isLineActive =
                          isTyping && activeLineIndex === focusOffset + idx;
                        if (!text && !isLineActive) return null;
                        return (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-xs font-medium text-stone-800 dark:text-amber-100"
                          >
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-stone-800 dark:bg-amber-300 shrink-0" />
                            <span>
                              {text}
                              {isLineActive && TypingCursor}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
              </div>
            ) : (
              <>
                <h2 className="text-lg sm:text-[19px] font-bold text-stone-900 dark:text-stone-100 leading-snug tracking-tight mb-2">
                  {pendingCount === 0
                    ? "All tasks completed"
                    : `${pendingCount} pending ${pendingCount === 1 ? "task" : "tasks"}`}
                </h2>
                <p className="text-xs text-stone-700 dark:text-amber-200/80 leading-relaxed">
                  {error
                    ? error
                    : disabled
                    ? "Gemini AI is currently paused in your settings."
                    : needsApiKey
                    ? "Connect your personal Gemini API key to generate an AI summary of your tasks."
                    : loading
                    ? "Analyzing your tasks and priorities..."
                    : "Your task overview updates automatically as you add or complete tasks."}
                </p>
                {(needsApiKey || error) && (
                  <button
                    type="button"
                    onClick={onOpenGeminiSettings}
                    className="mt-3 bg-stone-900 hover:bg-stone-800 active:scale-95 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs font-semibold px-3.5 py-1.5 rounded-full transition-all shadow-sm cursor-pointer"
                  >
                    {needsApiKey ? "Add personal Gemini key" : "Check Gemini settings"}
                  </button>
                )}
              </>
            )}
          </>
        )}

        {/* Action items found in notes (if any) */}
        {suggestedTodos.length > 0 && (
          <div className="mt-5 pt-4 border-t border-black/10 dark:border-amber-200/15">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-600 dark:text-amber-300 mb-2.5">
              From “{suggestedNoteTitle || "Notes"}”
            </div>
            <div className="flex flex-col gap-3">
              {suggestedTodos.map((sugg) => (
                <div
                  key={sugg.id}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="text-[13px] font-medium text-stone-900 dark:text-stone-200 leading-snug">
                    {sugg.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => onAcceptSuggestion(sugg.id)}
                    className="shrink-0 bg-stone-900 hover:bg-stone-800 active:scale-95 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs font-semibold px-3.5 py-1 rounded-full transition-all shadow-sm cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TaskSummaryCard;
