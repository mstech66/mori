"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@mui/material";
import {
  AutoAwesomeOutlined,
  BookmarkAddOutlined,
  Check,
  Close,
  DeleteOutline,
  EditOutlined,
  Flag,
  FlagOutlined,
  MenuBookOutlined,
  NightsStayOutlined,
  ScheduleOutlined,
  WbSunnyOutlined,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { TaskItem, TaskSection } from "@/store/Task";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import { triggerHaptic } from "@/lib/haptics";
import { playPencilScribbleSound } from "@/lib/sounds";
import {
  DailyRitualState,
  RITUAL_MOODS,
  RitualMood,
  getDailyPrompt,
  getRecentRitualDays,
} from "@/lib/dailyRitual";

export type RitualMode = "morning" | "evening";

interface DailyRitualDialogProps {
  open: boolean;
  initialMode: RitualMode;
  ritualState: DailyRitualState | null;
  overdueTasks: TaskItem[];
  todayTasks: TaskItem[];
  completedTodayTasks: TaskItem[];
  notesCapturedTodayCount: number;
  onClose: () => void;
  onMoveTask: (taskId: string, section: TaskSection, dueDisplay: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (task: TaskItem) => void;
  onSaveRitual: (kind: RitualMode, content: string, markDone: boolean) => void;
  onSaveAsNote: (kind: RitualMode, content: string) => void;
  onUpdateMood: (kind: RitualMode, mood: RitualMood | null) => void;
  onSelectAnchorTask: (task: TaskItem | null) => void;
  onOpenJournal: () => void;
}

const WEEKDAY_SHORT = ["S", "M", "T", "W", "T", "F", "S"];

function formatEditorialDate(mode: RitualMode, date: Date): string {
  const weekday = date.toLocaleDateString(undefined, { weekday: "long" });
  const monthDay = date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return `${weekday} ${mode === "morning" ? "morning" : "evening"} · ${monthDay}`;
}

function getDayInitialFromKey(dateKey: string): string {
  const parts = dateKey.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return "";
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return WEEKDAY_SHORT[d.getDay()] ?? "";
}

const DailyRitualDialog: React.FC<DailyRitualDialogProps> = ({
  open,
  initialMode,
  ritualState,
  overdueTasks,
  todayTasks,
  completedTodayTasks,
  notesCapturedTodayCount,
  onClose,
  onMoveTask,
  onToggleTask,
  onDeleteTask,
  onSaveRitual,
  onSaveAsNote,
  onUpdateMood,
  onSelectAnchorTask,
  onOpenJournal,
}) => {
  const morningDone = Boolean(ritualState?.morningDone);
  const eveningDone = Boolean(ritualState?.eveningDone);
  const savedMorningIntention = ritualState?.morningIntention ?? "";
  const savedEveningReflection = ritualState?.eveningReflection ?? "";
  const morningMood = ritualState?.morningMood;
  const eveningMood = ritualState?.eveningMood;
  const focusTaskId = ritualState?.focusTaskId;
  const focusTaskTitle = ritualState?.focusTaskTitle;

  const [mode, setMode] = useState<RitualMode>(initialMode);
  const [hasSwitched, setHasSwitched] = useState(false);
  const [intentionInput, setIntentionInput] = useState(savedMorningIntention);
  const [reflectionInput, setReflectionInput] = useState(savedEveningReflection);
  const [editingMorning, setEditingMorning] = useState(
    !morningDone || !savedMorningIntention
  );
  const [editingEvening, setEditingEvening] = useState(
    !eveningDone || !savedEveningReflection
  );
  const [promotedKind, setPromotedKind] = useState<RitualMode | null>(null);

  const [portalMounted, setPortalMounted] = useState(false);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const morningBtnRef = useRef<HTMLButtonElement | null>(null);
  const eveningBtnRef = useRef<HTMLButtonElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);

  const contentOuterRef = useRef<HTMLDivElement | null>(null);
  const contentInnerRef = useRef<HTMLDivElement | null>(null);

  const today = useMemo(() => new Date(), []);
  const morningPrompt = useMemo(() => getDailyPrompt("morning", today), [today]);
  const eveningPrompt = useMemo(() => getDailyPrompt("evening", today), [today]);
  const recentDays = useMemo(() => {
    if (!open) return [];
    const days = getRecentRitualDays(7, today);
    if (ritualState && days.length > 0 && days[days.length - 1].dateKey === ritualState.dateKey) {
      days[days.length - 1] = ritualState;
    }
    return days;
  }, [open, today, ritualState]);

  const handleTabsRef = (node: HTMLDivElement | null) => {
    tabsRef.current = node;
    if (node && !portalMounted) {
      setPortalMounted(true);
    }
  };

  // Smoothly glide the segmented pill indicator between tabs once portal mounts
  useLayoutEffect(() => {
    const container = tabsRef.current;
    const activeBtn = mode === "morning" ? morningBtnRef.current : eveningBtnRef.current;
    const indicator = indicatorRef.current;
    if (!container || !activeBtn || !indicator) return;

    const updateIndicator = () => {
      const offsetX = activeBtn.offsetLeft - 4; // account for left-1 (4px)
      indicator.style.width = `${activeBtn.offsetWidth}px`;
      indicator.style.transform = `translate3d(${offsetX}px, 0, 0)`;
    };

    updateIndicator();
    const rafId = window.requestAnimationFrame(updateIndicator);

    const observer = new ResizeObserver(updateIndicator);
    observer.observe(activeBtn);
    observer.observe(container);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [portalMounted, mode, morningDone, eveningDone]);

  // Smoothly morph dialog content height when switching modes or triaging tasks
  useEffect(() => {
    const outer = contentOuterRef.current;
    const inner = contentInnerRef.current;
    if (!outer || !inner) return;

    const syncHeight = () => {
      outer.style.height = `${inner.offsetHeight}px`;
    };

    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [portalMounted, mode, editingMorning, editingEvening]);

  const handleSwitchMode = (nextMode: RitualMode) => {
    if (nextMode === mode) return;
    triggerHaptic("light");
    setHasSwitched(true);
    setMode(nextMode);
  };

  const pendingTodayTasks = useMemo(
    () => todayTasks.filter((t) => !t.completed),
    [todayTasks]
  );

  const remainingForEvening = useMemo(
    () => [...overdueTasks, ...pendingTodayTasks],
    [overdueTasks, pendingTodayTasks]
  );

  const handleMoveAllOverdueToToday = () => {
    triggerHaptic("light");
    overdueTasks.forEach((task) => {
      onMoveTask(task.id, "today", "Today");
    });
  };

  const handleRollAllToTomorrow = () => {
    triggerHaptic("light");
    remainingForEvening.forEach((task) => {
      onMoveTask(task.id, "this_week", "Tomorrow");
    });
  };

  const handleFinishMorning = () => {
    const trimmed = intentionInput.trim();
    if (editingMorning) {
      onSaveRitual("morning", trimmed, true);
      if (trimmed) {
        setEditingMorning(false);
      }
    } else if (!morningDone) {
      onSaveRitual("morning", savedMorningIntention, true);
    }
    triggerHaptic("success");
    onClose();
  };

  const handleFinishEvening = () => {
    const trimmed = reflectionInput.trim();
    if (editingEvening) {
      onSaveRitual("evening", trimmed, true);
      if (trimmed) {
        setEditingEvening(false);
      }
    } else if (!eveningDone) {
      onSaveRitual("evening", savedEveningReflection, true);
    }
    triggerHaptic("success");
    onClose();
  };

  const handlePromoteToNote = (kind: RitualMode, content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    triggerHaptic("light");
    onSaveAsNote(kind, trimmed);
    setPromotedKind(kind);
    window.setTimeout(() => {
      setPromotedKind((prev) => (prev === kind ? null : prev));
    }, 2200);
  };

  const isQuietDay =
    completedTodayTasks.length === 0 && notesCapturedTodayCount === 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      TransitionComponent={DialogTransition}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        className: `!rounded-[28px] sm:!rounded-[30px] !border !shadow-2xl !m-3 sm:!m-4 !w-[calc(100%-24px)] sm:!w-full overflow-hidden transition-colors duration-500 ${
          mode === "morning"
            ? "!bg-[#fcf9f2] dark:!bg-[#201d19] !border-amber-900/[0.08] dark:!border-amber-200/[0.09]"
            : "!bg-[#f6f4f9] dark:!bg-[#1b1922] !border-indigo-950/[0.08] dark:!border-indigo-200/[0.09]"
        }`,
      }}
    >
      {/* Ambient time-of-day glow */}
      <div className="relative p-4 sm:p-6 text-[#2c241d] dark:text-stone-100 max-h-[88vh] overflow-y-auto">
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-44 transition-opacity duration-500 ${
            mode === "morning"
              ? "bg-[radial-gradient(75%_90%_at_18%_-10%,rgba(251,191,36,0.22)_0%,rgba(251,191,36,0)_72%)] dark:bg-[radial-gradient(75%_90%_at_18%_-10%,rgba(245,158,11,0.16)_0%,rgba(245,158,11,0)_72%)]"
              : "bg-[radial-gradient(75%_90%_at_82%_-10%,rgba(129,140,248,0.20)_0%,rgba(129,140,248,0)_72%)] dark:bg-[radial-gradient(75%_90%_at_82%_-10%,rgba(129,140,248,0.16)_0%,rgba(129,140,248,0)_72%)]"
          }`}
        />

        {/* Header + Mode Switcher */}
        <div className="relative flex items-center justify-between gap-2 sm:gap-3 mb-4 sm:mb-5">
          <div
            ref={handleTabsRef}
            className="relative inline-flex items-center h-9 sm:h-10 p-1 rounded-full bg-stone-900/[0.05] dark:bg-white/[0.07] border border-stone-900/[0.05] dark:border-white/[0.07] min-w-0"
          >
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className="absolute top-1 bottom-1 left-1 rounded-full bg-white/95 dark:bg-white/[0.14] shadow-[0_1px_4px_rgba(44,36,29,0.08)] transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none pointer-events-none"
            />
            <button
              ref={morningBtnRef}
              type="button"
              onClick={() => handleSwitchMode("morning")}
              className={`relative z-10 inline-flex items-center h-full gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 rounded-full text-[12px] sm:text-[13px] font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer ${
                mode === "morning"
                  ? "text-[#2c241d] dark:text-amber-50"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              <WbSunnyOutlined className="!text-[14px] sm:!text-[15px] text-amber-500 dark:text-amber-300 shrink-0 block" />
              <span className="sm:hidden leading-none">Morning</span>
              <span className="hidden sm:inline leading-none">Morning check-in</span>
              {morningDone && (
                <Check className="!text-[12px] sm:!text-[13px] text-emerald-600 dark:text-emerald-400 shrink-0 block" />
              )}
            </button>

            <button
              ref={eveningBtnRef}
              type="button"
              onClick={() => handleSwitchMode("evening")}
              className={`relative z-10 inline-flex items-center h-full gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 rounded-full text-[12px] sm:text-[13px] font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer ${
                mode === "evening"
                  ? "text-[#262038] dark:text-indigo-50"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              <NightsStayOutlined className="!text-[14px] sm:!text-[15px] text-indigo-500 dark:text-indigo-300 shrink-0 block" />
              <span className="sm:hidden leading-none">Evening</span>
              <span className="hidden sm:inline leading-none">Evening wind-down</span>
              {eveningDone && (
                <Check className="!text-[12px] sm:!text-[13px] text-emerald-600 dark:text-emerald-400 shrink-0 block" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onOpenJournal();
              }}
              aria-label="Open daily log"
              title="Open daily log"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-stone-900/[0.04] border border-stone-900/[0.05] text-stone-600 hover:text-stone-900 hover:bg-stone-900/[0.08] dark:bg-white/[0.06] dark:border-white/[0.07] dark:text-stone-300 dark:hover:text-white dark:hover:bg-white/[0.12] transition-colors cursor-pointer shrink-0"
            >
              <MenuBookOutlined className="!text-[17px] sm:!text-[18px] block" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close daily ritual"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-stone-900/[0.04] border border-stone-900/[0.05] text-stone-600 hover:text-stone-900 hover:bg-stone-900/[0.08] dark:bg-white/[0.06] dark:border-white/[0.07] dark:text-stone-300 dark:hover:text-white dark:hover:bg-white/[0.12] transition-colors cursor-pointer shrink-0"
            >
              <Close className="!text-[17px] sm:!text-[18px] block" />
            </button>
          </div>
        </div>

        {/* Date stamp + gentle 7-day rhythm dots */}
        <div className="relative flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-2">
          <p
            className={`text-[13px] font-medium tracking-[0.01em] whitespace-nowrap ${
              mode === "morning"
                ? "text-amber-800/80 dark:text-amber-200/75"
                : "text-indigo-800/75 dark:text-indigo-200/75"
            }`}
          >
            {formatEditorialDate(mode, today)}
          </p>

          {recentDays.length > 0 && (
            <div
              className="flex items-center gap-1 sm:gap-1.5 shrink-0"
              title="Your last 7 days of check-ins"
              aria-label="Last 7 days rhythm"
            >
              {recentDays.map((day, idx) => {
                const isTodayDot = idx === recentDays.length - 1;
                const bothDone = day.morningDone && day.eveningDone;
                const anyDone = day.morningDone || day.eveningDone;
                return (
                  <span
                    key={day.dateKey}
                    title={`${day.dateKey}${
                      bothDone
                        ? " · Morning & evening"
                        : day.morningDone
                        ? " · Morning"
                        : day.eveningDone
                        ? " · Evening"
                        : ""
                    }`}
                    className={`flex items-center justify-center w-5 h-5 p-0 leading-none rounded-full text-[10px] font-semibold transition-colors ${
                      bothDone
                        ? mode === "morning"
                          ? "bg-amber-500/80 text-white dark:bg-amber-400/75 dark:text-[#201d19]"
                          : "bg-indigo-500/80 text-white dark:bg-indigo-400/75 dark:text-[#1b1922]"
                        : anyDone
                        ? mode === "morning"
                          ? "bg-amber-500/25 text-amber-900 dark:bg-amber-300/25 dark:text-amber-100"
                          : "bg-indigo-500/25 text-indigo-900 dark:bg-indigo-300/25 dark:text-indigo-100"
                        : isTodayDot
                        ? "border border-stone-400/60 dark:border-stone-500/60 text-stone-600 dark:text-stone-300"
                        : "text-stone-400/75 dark:text-stone-500/75"
                    }`}
                  >
                    <span className="block leading-none">
                      {getDayInitialFromKey(day.dateKey)}
                    </span>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div
          ref={contentOuterRef}
          className="relative -mx-1.5 -my-1 overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        >
          <div
            ref={contentInnerRef}
            key={mode}
            className={`px-1.5 py-1 ${
              hasSwitched
                ? mode === "evening"
                  ? "animate-mori-slide-from-right motion-reduce:animate-none"
                  : "animate-mori-slide-from-left motion-reduce:animate-none"
                : ""
            }`}
          >
            {mode === "morning" ? (
              <div className="space-y-5">
                <div>
                  <h2 className="text-[24px] sm:text-[26px] font-display font-medium tracking-[-0.025em] leading-tight text-[#2c241d] dark:text-amber-50">
                    Set your day up calmly
                  </h2>
                  <p className="text-[15px] leading-relaxed text-[#6b5d50] dark:text-stone-300/80 mt-1.5">
                    {overdueTasks.length > 0
                      ? `You have ${overdueTasks.length} ${
                          overdueTasks.length === 1 ? "task" : "tasks"
                        } carried over. Decide what deserves today.`
                      : pendingTodayTasks.length > 0
                      ? `No overdue tasks — ${pendingTodayTasks.length} lined up for today.`
                      : "Your slate is wide open today. Take a breath, set an intention, or begin whenever you're ready."}
                  </p>
                </div>

                {/* Overdue Triage */}
                {overdueTasks.length > 0 && (
                  <div className="rounded-2xl bg-amber-500/[0.08] dark:bg-amber-400/[0.08] border border-amber-700/10 dark:border-amber-300/15 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[13px] font-semibold text-amber-900 dark:text-amber-200">
                        Carried over ({overdueTasks.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleMoveAllOverdueToToday}
                        className="text-[12px] font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                      >
                        Move all to Today
                      </button>
                    </div>

                    <div className="space-y-2 max-h-[210px] overflow-y-auto pr-0.5">
                      {overdueTasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-white/80 dark:bg-white/[0.06] border border-amber-900/[0.06] dark:border-white/[0.08] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-medium text-[#2c241d] dark:text-stone-100 truncate">
                              {task.title}
                            </p>
                            {task.dueDisplay && (
                              <p className="text-[12px] text-[#c85a32] dark:text-[#f87171]">
                                Was due {task.dueDisplay}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("light");
                                onMoveTask(task.id, "today", "Today");
                              }}
                              className="px-2.5 py-1 rounded-full text-[12px] font-semibold bg-[#3a2a1d] text-[#fdf8f0] hover:bg-[#4c3827] dark:bg-amber-200 dark:text-[#201d19] dark:hover:bg-amber-100 transition-colors cursor-pointer"
                            >
                              Today
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("light");
                                onMoveTask(task.id, "this_week", "Tomorrow");
                              }}
                              className="px-2.5 py-1 rounded-full text-[12px] font-medium bg-stone-900/[0.05] hover:bg-stone-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-stone-700 dark:text-stone-200 transition-colors cursor-pointer"
                            >
                              Tomorrow
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("light");
                                onMoveTask(task.id, "later", "");
                              }}
                              className="px-2.5 py-1 rounded-full text-[12px] font-medium bg-stone-900/[0.05] hover:bg-stone-900/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-stone-700 dark:text-stone-200 transition-colors cursor-pointer"
                            >
                              Later
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("light");
                                onDeleteTask(task);
                              }}
                              aria-label={`Drop "${task.title}"`}
                              title="Drop task"
                              className="w-7 h-7 rounded-full flex items-center justify-center text-stone-400 hover:text-red-600 hover:bg-red-500/10 dark:hover:text-red-400 transition-colors cursor-pointer"
                            >
                              <DeleteOutline className="!text-[16px]" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Today's Lineup with Anchor Task Picker */}
                {pendingTodayTasks.length > 0 && (
                  <div className="rounded-2xl bg-white/60 dark:bg-white/[0.045] border border-amber-900/[0.07] dark:border-white/[0.08] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mb-2">
                      <p className="text-[13px] font-semibold text-[#5e4e3f] dark:text-stone-300">
                        On your plate today ({pendingTodayTasks.length})
                      </p>
                      <span className="text-[12px] text-[#8d7f70] dark:text-stone-400">
                        Tap flag to anchor 1
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
                      {pendingTodayTasks.map((task) => {
                        const isAnchor = focusTaskId === task.id;
                        return (
                          <div
                            key={task.id}
                            className={`flex items-center gap-2.5 py-1 px-2 -mx-2 rounded-xl transition-colors ${
                              isAnchor
                                ? "bg-amber-500/[0.12] dark:bg-amber-300/[0.1]"
                                : ""
                            }`}
                          >
                            <TaskCheckbox
                              checked={task.completed}
                              onToggle={() => {
                                if (!task.completed) {
                                  triggerHaptic("success");
                                  playPencilScribbleSound();
                                } else {
                                  triggerHaptic("light");
                                }
                                onToggleTask(task.id);
                              }}
                              ariaLabel={`Toggle "${task.title}"`}
                            />
                            <span className="text-[14px] min-w-0 flex-1 truncate">
                              <ScribbleText
                                struck={task.completed}
                                onClick={() => onToggleTask(task.id)}
                                className="cursor-pointer text-[#2c241d] dark:text-stone-100"
                              >
                                {task.title}
                              </ScribbleText>
                            </span>
                            {task.dueDisplay && task.dueDisplay !== "Today" && (
                              <span className="text-[12px] text-stone-500 dark:text-stone-400 shrink-0">
                                {task.dueDisplay}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("light");
                                onSelectAnchorTask(isAnchor ? null : task);
                              }}
                              aria-label={
                                isAnchor
                                  ? `Unset "${task.title}" as today's anchor`
                                  : `Anchor "${task.title}" as today's main win`
                              }
                              title={isAnchor ? "Anchored for today" : "Set as today's anchor"}
                              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                                isAnchor
                                  ? "text-amber-700 bg-amber-500/20 dark:text-amber-200 dark:bg-amber-300/20"
                                  : "text-stone-400 hover:text-amber-700 hover:bg-amber-500/10 dark:hover:text-amber-200"
                              }`}
                            >
                              {isAnchor ? (
                                <Flag className="!text-[15px] block" />
                              ) : (
                                <FlagOutlined className="!text-[15px] block" />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Morning Mood Check-in */}
                <div>
                  <p className="text-[13px] font-medium text-[#6b5d50] dark:text-stone-300/85 mb-2">
                    How are you starting today?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {RITUAL_MOODS.map((option) => {
                      const active = morningMood === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            onUpdateMood("morning", active ? null : option.id);
                          }}
                          className={`px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors cursor-pointer leading-none ${
                            active
                              ? "bg-[#3a2a1d] border-[#3a2a1d] text-white dark:bg-amber-200 dark:border-amber-200 dark:text-[#201d19]"
                              : "bg-white/70 border-amber-900/[0.1] text-[#5e4e3f] hover:bg-white dark:bg-white/[0.05] dark:border-white/[0.09] dark:text-stone-300 dark:hover:bg-white/[0.1]"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Morning Intention — Keepsake or Notebook Input */}
                {morningDone && savedMorningIntention && !editingMorning ? (
                  <div className="rounded-2xl bg-amber-100/55 dark:bg-amber-300/[0.07] border border-amber-900/[0.08] dark:border-amber-200/[0.12] px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 mb-1.5">
                      <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-amber-900/65 dark:text-amber-200/70">
                        Today&apos;s intention
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handlePromoteToNote("morning", savedMorningIntention)
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-900/70 hover:text-amber-950 dark:text-amber-200/70 dark:hover:text-amber-100 transition-colors cursor-pointer"
                        >
                          {promotedKind === "morning" ? (
                            <>
                              <Check className="!text-[13px] text-emerald-600 dark:text-emerald-400" />
                              <span className="text-emerald-700 dark:text-emerald-300">
                                Saved to Notes
                              </span>
                            </>
                          ) : (
                            <>
                              <BookmarkAddOutlined className="!text-[13px]" />
                              <span>Save as note</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIntentionInput(savedMorningIntention);
                            setEditingMorning(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-900/70 hover:text-amber-950 dark:text-amber-200/70 dark:hover:text-amber-100 transition-colors cursor-pointer"
                        >
                          <EditOutlined className="!text-[13px]" />
                          <span>Edit</span>
                        </button>
                      </div>
                    </div>
                    <p className="text-[15px] leading-relaxed italic text-[#3a2a1d] dark:text-amber-50/95 border-l-2 border-amber-500/45 pl-3 whitespace-pre-wrap">
                      {savedMorningIntention}
                    </p>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-baseline justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="mori-morning-intention"
                        className="text-[13px] font-medium text-[#6b5d50] dark:text-stone-300/85"
                      >
                        Today&apos;s intention
                      </label>
                      <span className="text-[12px] text-[#8d7f70] dark:text-stone-400">
                        Optional
                      </span>
                    </div>
                    <textarea
                      id="mori-morning-intention"
                      rows={2}
                      value={intentionInput}
                      onChange={(e) => setIntentionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          handleFinishMorning();
                        }
                      }}
                      placeholder={morningPrompt}
                      className="w-full px-4 py-3 rounded-2xl bg-white/75 dark:bg-white/[0.055] border border-amber-900/[0.1] dark:border-amber-100/[0.1] text-[15px] leading-relaxed text-[#2c241d] dark:text-amber-50 placeholder:text-[#a69888] dark:placeholder:text-stone-500 resize-none focus:outline-none focus:bg-white dark:focus:bg-white/[0.08] focus:border-amber-500/50 focus:ring-2 focus:ring-amber-400/15 transition-colors"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleFinishMorning}
                  className="w-full py-3 px-4 rounded-full bg-[#3a2a1d] hover:bg-[#4c3827] dark:bg-amber-200 dark:hover:bg-amber-100 text-white dark:text-[#201d19] text-[15px] font-medium subpixel-antialiased tracking-[0.005em] inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer"
                >
                  <WbSunnyOutlined className="!text-[17px] shrink-0 block -mt-[1px]" />
                  <span className="leading-none">
                    {morningDone && !editingMorning
                      ? "All set for today"
                      : morningDone
                      ? "Save intention"
                      : "Start my day"}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                <div>
                  <h2 className="text-[24px] sm:text-[26px] font-display font-medium tracking-[-0.025em] leading-tight text-[#262038] dark:text-indigo-50">
                    Wind down &amp; close the day
                  </h2>
                  <p className="text-[15px] leading-relaxed text-[#625b73] dark:text-indigo-100/70 mt-1.5">
                    Notice what moved forward today, and leave the rest cleanly for tomorrow.
                  </p>
                </div>

                {/* Morning Anchor + Intention Echo */}
                {(savedMorningIntention || focusTaskTitle) && (
                  <div className="rounded-2xl bg-amber-100/45 dark:bg-amber-300/[0.06] border border-amber-800/[0.08] dark:border-amber-200/[0.1] px-4 py-3 space-y-1.5">
                    {focusTaskTitle && (
                      <div className="inline-flex items-center gap-1.5 text-[13px] text-[#5e4e3f] dark:text-amber-100/90">
                        <Flag className="!text-[14px] block text-amber-600 dark:text-amber-300 shrink-0 -mt-[1px]" />
                        <span className="leading-snug">
                          Today&apos;s anchor:{" "}
                          <span className="font-medium text-[#3a2a1d] dark:text-amber-50">
                            {focusTaskTitle}
                          </span>
                        </span>
                      </div>
                    )}
                    {savedMorningIntention && (
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-amber-900/65 dark:text-amber-200/70 mb-0.5">
                          This morning you set out to
                        </p>
                        <p className="text-[14px] italic text-[#4a3a2c] dark:text-amber-50/90 leading-relaxed">
                          &ldquo;{savedMorningIntention}&rdquo;
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Warm Day Summary */}
                {isQuietDay ? (
                  <div className="rounded-2xl bg-white/60 dark:bg-white/[0.045] border border-indigo-950/[0.07] dark:border-indigo-200/[0.08] px-4 py-3.5 text-center">
                    <p className="text-[15px] font-medium text-[#4f4763] dark:text-indigo-100/85">
                      A quiet day so far — rest counts too.
                    </p>
                    <p className="text-[13px] text-[#7b748f] dark:text-indigo-200/55 mt-0.5">
                      Even one small thought below is enough to close the day.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-baseline gap-2 rounded-2xl bg-emerald-500/[0.08] dark:bg-emerald-400/[0.1] border border-emerald-700/10 dark:border-emerald-300/15 px-3.5 py-2">
                      <span className="text-[18px] font-display font-bold text-emerald-800 dark:text-emerald-300 leading-none">
                        {completedTodayTasks.length}
                      </span>
                      <span className="text-[13px] text-emerald-950/75 dark:text-emerald-100/80">
                        {completedTodayTasks.length === 1
                          ? "task finished"
                          : "tasks finished"}
                      </span>
                    </div>
                    <div className="inline-flex items-baseline gap-2 rounded-2xl bg-indigo-500/[0.08] dark:bg-indigo-400/[0.1] border border-indigo-700/10 dark:border-indigo-300/15 px-3.5 py-2">
                      <span className="text-[18px] font-display font-bold text-indigo-800 dark:text-indigo-300 leading-none">
                        {notesCapturedTodayCount}
                      </span>
                      <span className="text-[13px] text-indigo-950/75 dark:text-indigo-100/80">
                        {notesCapturedTodayCount === 1
                          ? "note captured"
                          : "notes captured"}
                      </span>
                    </div>
                  </div>
                )}

                {/* Completed Today List */}
                {completedTodayTasks.length > 0 && (
                  <div className="rounded-2xl bg-white/60 dark:bg-white/[0.045] border border-indigo-950/[0.06] dark:border-white/[0.08] p-3.5">
                    <p className="text-[12px] font-semibold text-[#4f4763] dark:text-stone-300 mb-2 inline-flex items-center gap-1.5">
                      <AutoAwesomeOutlined className="!text-[14px] text-emerald-600 dark:text-emerald-400" />
                      <span>Completed today</span>
                    </p>
                    <div className="space-y-1 max-h-[120px] overflow-y-auto">
                      {completedTodayTasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex items-center gap-2 text-[13px] text-stone-600 dark:text-stone-300"
                        >
                          <Check className="!text-[14px] text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">{task.title}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Roll Remaining to Tomorrow */}
                {remainingForEvening.length > 0 && (
                  <div className="rounded-2xl bg-indigo-500/[0.07] dark:bg-indigo-400/[0.08] border border-indigo-800/10 dark:border-indigo-300/15 p-3.5">
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <span className="text-[12px] font-semibold text-indigo-950 dark:text-indigo-200">
                        Still open ({remainingForEvening.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleRollAllToTomorrow}
                        className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                      >
                        <ScheduleOutlined className="!text-[13.5px]" />
                        <span>Roll all to tomorrow</span>
                      </button>
                    </div>

                    <div className="space-y-1.5 max-h-[150px] overflow-y-auto">
                      {remainingForEvening.map((task) => (
                        <div
                          key={task.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-white/80 dark:bg-white/[0.06] border border-indigo-950/[0.06] dark:border-white/[0.08] px-3 py-1.5"
                        >
                          <span className="text-[13px] text-[#262038] dark:text-stone-100 truncate min-w-0 flex-1">
                            {task.title}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("success");
                                playPencilScribbleSound();
                                onToggleTask(task.id);
                              }}
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                            >
                              Done
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic("light");
                                onMoveTask(task.id, "this_week", "Tomorrow");
                              }}
                              className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-900/[0.06] dark:bg-white/[0.09] text-stone-700 dark:text-stone-200 hover:bg-stone-900/[0.12] dark:hover:bg-white/[0.16] transition-colors cursor-pointer"
                            >
                              Tomorrow
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Evening Mood Check-in */}
                <div>
                  <p className="text-[13px] font-medium text-[#625b73] dark:text-indigo-100/80 mb-2">
                    How are you feeling tonight?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {RITUAL_MOODS.map((option) => {
                      const active = eveningMood === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            onUpdateMood("evening", active ? null : option.id);
                          }}
                          className={`px-3 py-1.5 rounded-full text-[13px] font-medium border transition-colors cursor-pointer leading-none ${
                            active
                              ? "bg-[#2d2740] border-[#2d2740] text-white dark:bg-indigo-200 dark:border-indigo-200 dark:text-[#1b1922]"
                              : "bg-white/70 border-indigo-950/[0.1] text-[#554e68] hover:bg-white dark:bg-white/[0.05] dark:border-white/[0.09] dark:text-indigo-100/80 dark:hover:bg-white/[0.1]"
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Evening Reflection — Keepsake or Notebook Input */}
                {eveningDone && savedEveningReflection && !editingEvening ? (
                  <div className="rounded-2xl bg-indigo-100/50 dark:bg-indigo-300/[0.07] border border-indigo-900/[0.08] dark:border-indigo-200/[0.12] px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 mb-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-indigo-900/65 dark:text-indigo-200/70">
                        Evening reflection
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handlePromoteToNote("evening", savedEveningReflection)
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-900/70 hover:text-indigo-950 dark:text-indigo-200/70 dark:hover:text-indigo-100 transition-colors cursor-pointer"
                        >
                          {promotedKind === "evening" ? (
                            <>
                              <Check className="!text-[13px] text-emerald-600 dark:text-emerald-400" />
                              <span className="text-emerald-700 dark:text-emerald-300">
                                Saved to Notes
                              </span>
                            </>
                          ) : (
                            <>
                              <BookmarkAddOutlined className="!text-[13px]" />
                              <span>Save as note</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReflectionInput(savedEveningReflection);
                            setEditingEvening(true);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-900/70 hover:text-indigo-950 dark:text-indigo-200/70 dark:hover:text-indigo-100 transition-colors cursor-pointer"
                        >
                          <EditOutlined className="!text-[13px]" />
                          <span>Edit</span>
                        </button>
                      </div>
                    </div>
                    <p className="text-[15px] leading-relaxed italic text-[#2d2740] dark:text-indigo-50/95 border-l-2 border-indigo-400/50 pl-3 whitespace-pre-wrap">
                      {savedEveningReflection}
                    </p>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-baseline justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="mori-evening-reflection"
                        className="text-[13px] font-medium text-[#625b73] dark:text-indigo-100/80"
                      >
                        One win or thought
                      </label>
                      <span className="text-[12px] text-[#847c96] dark:text-indigo-200/55">
                        Optional
                      </span>
                    </div>
                    <textarea
                      id="mori-evening-reflection"
                      rows={2}
                      value={reflectionInput}
                      onChange={(e) => setReflectionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          handleFinishEvening();
                        }
                      }}
                      placeholder={eveningPrompt}
                      className="w-full px-4 py-3 rounded-2xl bg-white/75 dark:bg-white/[0.055] border border-indigo-950/[0.1] dark:border-indigo-100/[0.1] text-[15px] leading-relaxed text-[#262038] dark:text-indigo-50 placeholder:text-[#968fa8] dark:placeholder:text-stone-500 resize-none focus:outline-none focus:bg-white dark:focus:bg-white/[0.08] focus:border-indigo-400/55 focus:ring-2 focus:ring-indigo-400/15 transition-colors"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleFinishEvening}
                  className="w-full py-3 px-4 rounded-full bg-[#2d2740] hover:bg-[#3a3252] dark:bg-indigo-200 dark:hover:bg-indigo-100 text-white dark:text-[#1b1922] text-[15px] font-medium subpixel-antialiased tracking-[0.005em] inline-flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer"
                >
                  <NightsStayOutlined className="!text-[17px] shrink-0 block -mt-[1px]" />
                  <span className="leading-none">
                    {eveningDone && !editingEvening
                      ? "Rest well tonight"
                      : eveningDone
                      ? "Save reflection"
                      : "Close the day"}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
};

export default DailyRitualDialog;
