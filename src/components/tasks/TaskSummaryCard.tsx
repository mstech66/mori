"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Refresh,
  ScheduleOutlined,
  CheckCircleOutlineRounded,
  FormatListBulletedRounded,
  ErrorOutlineRounded,
} from "@mui/icons-material";
import { SuggestedTodo, TaskItem } from "@/store/Task";
import { useSession } from "@/lib/auth-client";
import {
  GEMINI_CONFIG_CHANGED_EVENT,
  getLocalGeminiConfig,
} from "@/lib/geminiClient";

interface AnimatedCountPillProps {
  count: number;
  label: string;
  icon: React.ReactNode;
  className: string;
  delayMs?: number;
  onClick?: () => void;
  title?: string;
  classNameWrapper?: string;
  size?: "sm" | "md";
  circleOnly?: boolean;
}

const AnimatedCountPill: React.FC<AnimatedCountPillProps> = ({
  count,
  label,
  icon,
  className,
  delayMs = 1700,
  onClick,
  title,
  classNameWrapper = "",
  size = "md",
  circleOnly = false,
}) => {
  const [countVisible, setCountVisible] = useState(true);
  const [hovered, setHovered] = useState(false);
  const timerRef = useRef<number | null>(null);

  const replay = useCallback(() => {
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setCountVisible(false);
      return;
    }
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setCountVisible(true);
    timerRef.current = window.setTimeout(() => {
      setCountVisible(false);
    }, delayMs);
  }, [delayMs]);

  useEffect(() => {
    replay();
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [replay, count]);

  const isSmall = size === "sm";
  const showLabel = !circleOnly && !countVisible;
  const showNumberInSlot = countVisible || hovered;

  return (
    <button
      type="button"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => {
        if (onClick) {
          onClick();
        } else {
          replay();
        }
      }}
      title={title ?? label}
      aria-label={label}
      className={`touch-manipulation inline-flex items-center justify-center shrink-0 ${
        isSmall ? "h-7 text-[11.5px]" : "h-8 text-[12px]"
      } rounded-full font-medium border cursor-pointer overflow-hidden transition-[padding,gap,filter,transform] duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none active:scale-[0.95] hover:brightness-[0.97] dark:hover:brightness-110 select-none ${
        circleOnly
          ? isSmall
            ? "w-7 px-0 gap-0"
            : "w-8 px-0 gap-0"
          : showLabel
          ? isSmall
            ? "px-2.5 gap-1.5"
            : "px-3 gap-1.5"
          : isSmall
          ? "px-[6px] gap-0"
          : "px-[7.5px] gap-0"
      } ${classNameWrapper} ${className}`}
    >
      <span
        className={`relative ${
          isSmall ? "w-[14px] h-[14px]" : "w-[18px] h-[18px]"
        } flex items-center justify-center shrink-0 overflow-hidden`}
      >
        <span
          className={`absolute inset-0 flex items-center justify-center ${
            isSmall ? "text-[11px]" : "text-[12.5px]"
          } font-bold tabular-nums transition-[transform,opacity] duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            showNumberInSlot ? "translate-y-0 opacity-100" : "-translate-y-full opacity-0"
          }`}
        >
          {count}
        </span>
        <span
          className={`absolute inset-0 flex items-center justify-center transition-[transform,opacity] duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            showNumberInSlot ? "translate-y-full opacity-0" : "translate-y-0 opacity-100"
          }`}
        >
          {icon}
        </span>
      </span>

      {!circleOnly && (
        <span
          className={`grid transition-[grid-template-columns,opacity] duration-[650ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            showLabel ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0"
          }`}
        >
          <span className="overflow-hidden whitespace-nowrap leading-normal py-0.5">
            {label}
          </span>
        </span>
      )}
    </button>
  );
};

interface TaskSummaryCardProps {
  tasks: TaskItem[];
  overdueCount: number;
  todayPendingCount: number;
  totalTodayCount?: number;
  completedCount: number;
  weekCompletedCount?: number;
  suggestedTodos: SuggestedTodo[];
  suggestedNoteTitle: string;
  onAcceptSuggestion: (id: string) => void;
  onOpenGeminiSettings: () => void;
  onNavigateTasks?: () => void;
  variant?: "card" | "banner";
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
  totalTodayCount = todayPendingCount,
  completedCount,
  weekCompletedCount = 0,
  suggestedTodos,
  suggestedNoteTitle,
  onAcceptSuggestion,
  onOpenGeminiSettings,
  onNavigateTasks,
  variant = "card",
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

  if (variant === "banner") {
    if (!hasTasks && suggestedTodos.length === 0) {
      return null;
    }

    const bannerHeadline =
      aiSummary && !needsApiKey && !disabled
        ? typedHeadline || aiSummary.headline
        : loading && !needsApiKey && !disabled
        ? "Summarizing tasks..."
        : pendingCount === 0
        ? "All tasks completed"
        : `${pendingCount} pending ${pendingCount === 1 ? "task" : "tasks"}`;

    return (
      <div className="w-full animate-mori-fade-up">
        <div
          className={`text-stone-900 dark:text-stone-100 lg:border-l lg:border-stone-300/60 dark:lg:border-stone-700/60 lg:pl-7 transition-opacity duration-300 ${
            loading ? "opacity-85" : "opacity-100"
          }`}
        >
          {/* Top Row: Headline + Refresh (mobile & desktop) + Pills (inline on desktop, clean strip on mobile) */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`text-[13px] leading-none text-amber-600 dark:text-amber-400 shrink-0 ${
                    loading ? "animate-pulse" : ""
                  }`}
                >
                  ✦
                </span>
                <h2 className="text-[15px] sm:text-[16px] font-display font-semibold tracking-tight text-stone-900 dark:text-stone-100 leading-snug">
                  {bannerHeadline}
                  {isTyping && activeLineIndex === 0 && TypingCursor}
                </h2>
              </div>

              {hasTasks && !needsApiKey && !disabled && (
                <button
                  type="button"
                  onClick={() => void fetchSummary(true)}
                  disabled={loading}
                  aria-label="Refresh task summary"
                  title={
                    isSummaryStale
                      ? "Tasks updated — click to refresh summary"
                      : "Refresh summary"
                  }
                  className={`lg:hidden shrink-0 flex items-center gap-1 rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                    isSummaryStale && !loading
                      ? "px-2.5 py-1 text-[11px] font-medium bg-black/[0.07] text-stone-800 hover:bg-black/15 dark:bg-white/10 dark:text-amber-100 dark:hover:bg-white/20"
                      : "p-1 text-stone-600 hover:text-stone-900 hover:bg-black/5 dark:text-amber-200/70 dark:hover:text-amber-100 dark:hover:bg-white/10"
                  }`}
                >
                  {isSummaryStale && !loading && <span>Updated</span>}
                  <Refresh className={`!text-[16px] ${loading ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {overdueCount > 0 && (
                <AnimatedCountPill
                  count={overdueCount}
                  label={`${overdueCount} overdue`}
                  delayMs={1800}
                  onClick={onNavigateTasks}
                  icon={<ErrorOutlineRounded className="!text-[15px] opacity-85" />}
                  classNameWrapper="w-full sm:w-auto"
                  className="bg-[#c85a32]/12 text-[#a94420] border-[#c85a32]/25 dark:bg-[#f87171]/15 dark:text-[#fca5a5] dark:border-[#f87171]/30"
                />
              )}
              <AnimatedCountPill
                count={todayPendingCount}
                label={
                  todayPendingCount === 0 && totalTodayCount > 0
                    ? "All caught up"
                    : todayPendingCount > 0
                    ? `${todayPendingCount} ${todayPendingCount === 1 ? "task" : "tasks"} left`
                    : "Clear day"
                }
                delayMs={2000}
                onClick={onNavigateTasks}
                icon={
                  todayPendingCount > 0 ? (
                    <ScheduleOutlined className="!text-[15px] opacity-85" />
                  ) : (
                    <CheckCircleOutlineRounded className="!text-[15px] opacity-85" />
                  )
                }
                classNameWrapper="w-full sm:w-auto"
                className={
                  todayPendingCount === 0 && totalTodayCount > 0
                    ? "bg-emerald-100/75 text-emerald-900 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/45"
                    : todayPendingCount > 0
                    ? "bg-[#cbe5fa]/75 text-stone-800 border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800/50"
                    : "bg-stone-200/60 text-stone-700 border-stone-300/60 dark:bg-stone-800/70 dark:text-stone-300 dark:border-stone-700/60"
                }
              />
              <AnimatedCountPill
                count={pendingCount}
                label={`${pendingCount} pending`}
                delayMs={2200}
                icon={<FormatListBulletedRounded className="!text-[15px] opacity-85" />}
                classNameWrapper="w-full sm:w-auto"
                className="bg-white/70 text-stone-800 border-stone-900/10 dark:bg-white/[0.08] dark:text-amber-100 dark:border-white/10"
              />
              {weekCompletedCount > 0 && (
                <AnimatedCountPill
                  count={weekCompletedCount}
                  label={`${weekCompletedCount} completed this week`}
                  delayMs={2400}
                  onClick={onNavigateTasks}
                  icon={<CheckCircleOutlineRounded className="!text-[15px] opacity-85" />}
                  classNameWrapper={`w-full sm:w-auto ${
                    overdueCount === 0 ? "col-span-2 sm:col-span-1" : ""
                  }`}
                  className="bg-[#e5f0da]/85 text-[#2f5222] border-emerald-300/60 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800/45"
                />
              )}

              {hasTasks && !needsApiKey && !disabled && (
                <button
                  type="button"
                  onClick={() => void fetchSummary(true)}
                  disabled={loading}
                  aria-label="Refresh task summary"
                  title={
                    isSummaryStale
                      ? "Tasks updated — click to refresh summary"
                      : "Refresh summary"
                  }
                  className={`hidden lg:flex items-center gap-1 rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                    isSummaryStale && !loading
                      ? "px-2.5 py-1 text-[11px] font-medium bg-black/[0.07] text-stone-800 hover:bg-black/15 dark:bg-white/10 dark:text-amber-100 dark:hover:bg-white/20"
                      : "p-1.5 text-stone-600 hover:text-stone-900 hover:bg-black/5 dark:text-amber-200/70 dark:hover:text-amber-100 dark:hover:bg-white/10"
                  }`}
                >
                  {isSummaryStale && !loading && <span>Updated</span>}
                  <Refresh className={`!text-[15px] ${loading ? "animate-spin" : ""}`} />
                </button>
              )}
            </div>
          </div>

          {/* Always-Expanded Summary */}
          <div className="mt-2">
            {loading && !aiSummary && !needsApiKey && !disabled ? (
              <div className="space-y-1.5 py-0.5" aria-busy="true">
                <div className="h-3 w-full rounded-full bg-black/[0.06] dark:bg-white/10 animate-pulse" />
                <div className="h-3 w-3/4 rounded-full bg-black/[0.06] dark:bg-white/10 animate-pulse" />
              </div>
            ) : aiSummary && !needsApiKey && !disabled ? (
              aiSummary.summary ? (
                <p className="text-[13px] sm:text-[13.5px] text-stone-600 dark:text-stone-400 leading-relaxed">
                  {typedSummary || aiSummary.summary}
                  {isTyping && activeLineIndex === 1 && TypingCursor}
                </p>
              ) : null
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-stone-700 dark:text-amber-200/80 leading-relaxed">
                  {error
                    ? error
                    : disabled
                    ? "Gemini AI is currently paused in your settings."
                    : needsApiKey
                    ? "Connect your personal Gemini API key to generate an AI summary of your tasks."
                    : "Your task overview updates automatically as you add or complete tasks."}
                </p>
                {(needsApiKey || error) && (
                  <button
                    type="button"
                    onClick={onOpenGeminiSettings}
                    className="bg-stone-900 hover:bg-stone-800 active:scale-95 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs font-semibold px-3.5 py-1.5 rounded-full transition-all shadow-sm cursor-pointer"
                  >
                    {needsApiKey ? "Add personal Gemini key" : "Check Gemini settings"}
                  </button>
                )}
              </div>
            )}

            {suggestedTodos.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-amber-900/10 dark:border-amber-200/10 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-stone-600 dark:text-amber-300 mr-1">
                  From “{suggestedNoteTitle || "Notes"}”:
                </span>
                {suggestedTodos.map((sugg) => (
                  <button
                    key={sugg.id}
                    type="button"
                    onClick={() => onAcceptSuggestion(sugg.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/[0.06] hover:bg-black/[0.12] dark:bg-white/10 dark:hover:bg-white/20 text-xs font-medium text-stone-900 dark:text-amber-100 transition-colors cursor-pointer"
                  >
                    <span>+ {sugg.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col">
      <div className="rounded-[24px] bg-[#efe9fb] border border-purple-950/[0.06] dark:bg-[#241f31] dark:border-purple-400/15 p-6 sm:p-7 shadow-[0_1px_4px_rgba(0,0,0,0.02)] text-stone-900 dark:text-purple-50">
        {/* Header badge + inline status circles & refresh */}
        <div className="flex items-center justify-between gap-2 mb-4 select-none">
          <div className="flex items-center gap-1.5 h-8 text-purple-950/80 dark:text-purple-200/90 min-w-0">
            <span className={`text-[13px] leading-none shrink-0 text-purple-700 dark:text-purple-300 ${loading ? "animate-pulse" : ""}`}>
              ✦
            </span>
            <span className="text-[13px] font-semibold tracking-tight leading-normal py-0.5 whitespace-nowrap truncate">
              {loading ? "Summarizing..." : "Task summary"}
            </span>
          </div>

          <div className="flex items-center justify-end gap-1.5 shrink-0">
            {hasTasks && (
              <>
                {overdueCount > 0 && (
                  <AnimatedCountPill
                    circleOnly
                    count={overdueCount}
                    label={`${overdueCount} overdue`}
                    delayMs={1200}
                    icon={<ErrorOutlineRounded className="!text-[16px]" />}
                    className="bg-[#fde2dc] text-[#b9381c] border-[#e07a62]/45 dark:bg-[#f87171]/20 dark:text-[#fca5a5] dark:border-[#f87171]/35"
                  />
                )}
                <AnimatedCountPill
                  circleOnly
                  count={todayPendingCount}
                  label={`${todayPendingCount} today`}
                  delayMs={1400}
                  icon={<ScheduleOutlined className="!text-[16px]" />}
                  className="bg-[#d6ecfc] text-[#155a96] border-[#60a5fa]/45 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-700/50"
                />
                <AnimatedCountPill
                  circleOnly
                  count={pendingCount}
                  label={`${pendingCount} pending`}
                  delayMs={1600}
                  icon={<FormatListBulletedRounded className="!text-[16px]" />}
                  className="bg-[#fcebb8] text-[#8a5b04] border-[#d4a11c]/45 dark:bg-amber-950/55 dark:text-amber-300 dark:border-amber-700/50"
                />
                {completedCount > 0 && (
                  <AnimatedCountPill
                    circleOnly
                    count={completedCount}
                    label={`${completedCount} done`}
                    delayMs={1800}
                    icon={<CheckCircleOutlineRounded className="!text-[16px]" />}
                    className="bg-[#d7f0d3] text-[#1e5c24] border-[#5ca856]/40 dark:bg-emerald-950/55 dark:text-emerald-300 dark:border-emerald-700/50"
                  />
                )}
              </>
            )}

            {hasTasks && !needsApiKey && !disabled && (
              <button
                type="button"
                onClick={() => void fetchSummary(true)}
                disabled={loading}
                aria-label="Refresh task summary"
                title={isSummaryStale ? "Tasks updated — click to refresh summary" : "Refresh summary"}
                className={`inline-flex items-center justify-center shrink-0 h-8 rounded-full border transition-all duration-150 cursor-pointer active:scale-[0.95] disabled:opacity-40 ${
                  isSummaryStale && !loading
                    ? "px-2.5 gap-1 text-[11.5px] font-semibold bg-stone-900 text-white border-stone-900 hover:bg-stone-800 dark:bg-purple-200 dark:text-stone-950 dark:border-purple-200"
                    : "w-8 bg-white/80 text-stone-800 border-stone-900/12 hover:bg-white dark:bg-white/10 dark:text-purple-100 dark:border-white/15 dark:hover:bg-white/20"
                }`}
              >
                {isSummaryStale && !loading && <span>Updated</span>}
                <Refresh className={`!text-[16px] ${loading ? "animate-spin" : ""}`} />
              </button>
            )}
          </div>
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
                <h2 className="font-display text-[20px] sm:text-[21px] font-bold text-stone-950 dark:text-stone-50 leading-[1.25] tracking-[-0.02em] mb-2 min-h-[1.3em]">
                  {typedHeadline}
                  {isTyping && activeLineIndex === 0 && TypingCursor}
                </h2>
                {aiSummary.summary && (typedSummary.length > 0 || activeLineIndex >= 1) && (
                  <p className="text-[13px] font-normal text-stone-700/90 dark:text-amber-100/80 leading-[1.58]">
                    {typedSummary}
                    {isTyping && activeLineIndex === 1 && TypingCursor}
                  </p>
                )}
                {aiSummary.focusItems.length > 0 &&
                  (typedFocusItems.some((item) => item.length > 0) ||
                    activeLineIndex >= focusOffset) && (
                    <ul className="mt-3.5 space-y-2 border-t border-black/10 dark:border-amber-200/15 pt-3.5">
                      {aiSummary.focusItems.map((_, idx) => {
                        const text = typedFocusItems[idx] || "";
                        const isLineActive =
                          isTyping && activeLineIndex === focusOffset + idx;
                        if (!text && !isLineActive) return null;
                        return (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-[12.5px] font-medium leading-snug text-stone-900 dark:text-amber-50"
                          >
                            <span className="mt-[6px] w-1.5 h-1.5 rounded-full bg-stone-800 dark:bg-amber-300 shrink-0" />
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
                <h2 className="font-display text-[20px] sm:text-[21px] font-bold text-stone-950 dark:text-stone-50 leading-[1.25] tracking-[-0.02em] mb-2">
                  {pendingCount === 0
                    ? "All tasks completed"
                    : `${pendingCount} pending ${pendingCount === 1 ? "task" : "tasks"}`}
                </h2>
                <p className="text-[13px] font-normal text-stone-700/90 dark:text-amber-200/80 leading-[1.58]">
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
