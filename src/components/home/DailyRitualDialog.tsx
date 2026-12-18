"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "@mui/material";
import {
  AutoAwesomeOutlined,
  Check,
  Close,
  DeleteOutline,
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

export type RitualMode = "morning" | "evening";

interface DailyRitualDialogProps {
  open: boolean;
  initialMode: RitualMode;
  morningDone: boolean;
  eveningDone: boolean;
  overdueTasks: TaskItem[];
  todayTasks: TaskItem[];
  completedTodayTasks: TaskItem[];
  notesCapturedTodayCount: number;
  onClose: () => void;
  onMoveTask: (taskId: string, section: TaskSection, dueDisplay: string) => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (task: TaskItem) => void;
  onSaveReflectionNote: (kind: RitualMode, content: string) => void;
  onCompleteRitual: (kind: RitualMode) => void;
}

const DailyRitualDialog: React.FC<DailyRitualDialogProps> = ({
  open,
  initialMode,
  morningDone,
  eveningDone,
  overdueTasks,
  todayTasks,
  completedTodayTasks,
  notesCapturedTodayCount,
  onClose,
  onMoveTask,
  onToggleTask,
  onDeleteTask,
  onSaveReflectionNote,
  onCompleteRitual,
}) => {
  const [mode, setMode] = useState<RitualMode>(initialMode);
  const [hasSwitched, setHasSwitched] = useState(false);
  const [intentionInput, setIntentionInput] = useState("");
  const [reflectionInput, setReflectionInput] = useState("");

  const [portalMounted, setPortalMounted] = useState(false);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const morningBtnRef = useRef<HTMLButtonElement | null>(null);
  const eveningBtnRef = useRef<HTMLButtonElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);

  const contentOuterRef = useRef<HTMLDivElement | null>(null);
  const contentInnerRef = useRef<HTMLDivElement | null>(null);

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
  }, [portalMounted, mode]);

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
    if (trimmed) {
      onSaveReflectionNote("morning", trimmed);
    }
    triggerHaptic("success");
    onCompleteRitual("morning");
    onClose();
  };

  const handleFinishEvening = () => {
    const trimmed = reflectionInput.trim();
    if (trimmed) {
      onSaveReflectionNote("evening", trimmed);
    }
    triggerHaptic("success");
    onCompleteRitual("evening");
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      TransitionComponent={DialogTransition}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        className:
          "!rounded-[26px] sm:!rounded-[28px] !bg-white/95 dark:!bg-[#1c1c1e]/95 !backdrop-blur-2xl !border !border-stone-900/10 dark:!border-white/12 !shadow-2xl !m-3 sm:!m-4 !w-[calc(100%-24px)] sm:!w-full overflow-hidden",
      }}
    >
      <div className="p-4 sm:p-6 text-stone-900 dark:text-stone-100 max-h-[88vh] overflow-y-auto">
        {/* Header + Mode Switcher */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 mb-4 sm:mb-5">
          <div
            ref={handleTabsRef}
            className="relative inline-flex items-center p-1 rounded-full bg-stone-900/[0.05] dark:bg-white/[0.07] border border-stone-900/[0.06] dark:border-white/[0.08] min-w-0"
          >
            <span
              ref={indicatorRef}
              aria-hidden="true"
              className="absolute top-1 bottom-1 left-1 rounded-full bg-white dark:bg-stone-800 shadow-sm transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none pointer-events-none"
            />
            <button
              ref={morningBtnRef}
              type="button"
              onClick={() => handleSwitchMode("morning")}
              className={`relative z-10 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[12px] sm:text-[12.5px] font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer ${
                mode === "morning"
                  ? "text-stone-950 dark:text-white"
                  : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
              }`}
            >
              <WbSunnyOutlined className="!text-[15px] text-amber-500 shrink-0" />
              <span className="sm:hidden">Kickoff</span>
              <span className="hidden sm:inline">Morning kickoff</span>
              {morningDone && (
                <Check className="!text-[13px] text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </button>

            <button
              ref={eveningBtnRef}
              type="button"
              onClick={() => handleSwitchMode("evening")}
              className={`relative z-10 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-[12px] sm:text-[12.5px] font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer ${
                mode === "evening"
                  ? "text-stone-950 dark:text-white"
                  : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
              }`}
            >
              <NightsStayOutlined className="!text-[15px] text-indigo-500 dark:text-indigo-300 shrink-0" />
              <span className="sm:hidden">Wind-down</span>
              <span className="hidden sm:inline">Evening wind-down</span>
              {eveningDone && (
                <Check className="!text-[13px] text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close daily ritual"
            className="w-8 h-8 rounded-full flex items-center justify-center text-stone-500 hover:text-stone-900 hover:bg-stone-900/[0.06] dark:text-stone-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <Close className="!text-[18px]" />
          </button>
        </div>

        <div
          ref={contentOuterRef}
          className="overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
        >
          <div
            ref={contentInnerRef}
            key={mode}
            className={
              hasSwitched
                ? mode === "evening"
                  ? "animate-mori-slide-from-right motion-reduce:animate-none"
                  : "animate-mori-slide-from-left motion-reduce:animate-none"
                : ""
            }
          >
        {mode === "morning" ? (
          <div className="space-y-5">
            <div>
              <h2 className="text-[20px] font-display font-bold tracking-tight text-stone-950 dark:text-white">
                Set your day up calmly
              </h2>
              <p className="text-[13px] text-stone-600 dark:text-stone-400 mt-0.5">
                {overdueTasks.length > 0
                  ? `You have ${overdueTasks.length} ${
                      overdueTasks.length === 1 ? "task" : "tasks"
                    } carried over. Decide what deserves today.`
                  : pendingTodayTasks.length > 0
                  ? `Your slate is clear of overdue tasks — ${pendingTodayTasks.length} lined up for today.`
                  : "Your slate is wide open today. Add an intention or capture tasks when ready."}
              </p>
            </div>

            {/* Overdue Triage */}
            {overdueTasks.length > 0 && (
              <div className="rounded-2xl bg-amber-500/[0.06] dark:bg-amber-400/[0.07] border border-amber-500/20 dark:border-amber-300/15 p-3.5">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <span className="text-[12px] font-semibold text-amber-900 dark:text-amber-200">
                    Carried over ({overdueTasks.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleMoveAllOverdueToToday}
                    className="text-[11.5px] font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                  >
                    Move all to Today
                  </button>
                </div>

                <div className="space-y-2 max-h-[210px] overflow-y-auto pr-0.5">
                  {overdueTasks.map((task) => (
                    <div
                      key={task.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-white/85 dark:bg-white/[0.06] border border-stone-900/[0.06] dark:border-white/[0.08] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium text-stone-900 dark:text-stone-100 truncate">
                          {task.title}
                        </p>
                        {task.dueDisplay && (
                          <p className="text-[11px] text-[#c85a32] dark:text-[#f87171]">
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
                          className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-stone-900 text-white hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-stone-200 transition-colors cursor-pointer"
                        >
                          Today
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            onMoveTask(task.id, "this_week", "Tomorrow");
                          }}
                          className="px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-stone-900/[0.06] hover:bg-stone-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-stone-700 dark:text-stone-200 transition-colors cursor-pointer"
                        >
                          Tomorrow
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic("light");
                            onMoveTask(task.id, "later", "");
                          }}
                          className="px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-stone-900/[0.06] hover:bg-stone-900/[0.11] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-stone-700 dark:text-stone-200 transition-colors cursor-pointer"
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

            {/* Today's Lineup */}
            {pendingTodayTasks.length > 0 && (
              <div className="rounded-2xl bg-stone-900/[0.035] dark:bg-white/[0.045] border border-stone-900/[0.06] dark:border-white/[0.08] p-3.5">
                <p className="text-[12px] font-semibold text-stone-700 dark:text-stone-300 mb-2">
                  On your plate today ({pendingTodayTasks.length})
                </p>
                <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
                  {pendingTodayTasks.map((task) => (
                    <div key={task.id} className="flex items-center gap-2.5 py-0.5">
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
                      <span className="text-[13.5px] min-w-0 flex-1 truncate">
                        <ScribbleText
                          struck={task.completed}
                          onClick={() => onToggleTask(task.id)}
                          className="cursor-pointer text-stone-800 dark:text-stone-100"
                        >
                          {task.title}
                        </ScribbleText>
                      </span>
                      {task.dueDisplay && task.dueDisplay !== "Today" && (
                        <span className="text-[11px] text-stone-500 dark:text-stone-400 shrink-0">
                          {task.dueDisplay}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Morning Intention */}
            <div>
              <label
                htmlFor="mori-morning-intention"
                className="block text-[12px] font-medium text-stone-600 dark:text-stone-400 mb-1.5"
              >
                Today&apos;s intention (optional — saves to Notes)
              </label>
              <input
                id="mori-morning-intention"
                type="text"
                value={intentionInput}
                onChange={(e) => setIntentionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleFinishMorning();
                  }
                }}
                placeholder="What would make today feel like a win?"
                className="w-full px-3.5 py-2.5 rounded-xl bg-stone-900/[0.04] dark:bg-white/[0.06] border border-stone-900/[0.08] dark:border-white/[0.1] text-[13.5px] text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-amber-500/50"
              />
            </div>

            <button
              type="button"
              onClick={handleFinishMorning}
              className="w-full py-2.5 px-4 rounded-full bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            >
              <WbSunnyOutlined className="!text-[17px]" />
              <span>Start my day</span>
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <h2 className="text-[20px] font-display font-bold tracking-tight text-stone-950 dark:text-white">
                Wind down &amp; close the day
              </h2>
              <p className="text-[13px] text-stone-600 dark:text-stone-400 mt-0.5">
                Look at what you moved forward today, and roll the rest cleanly to tomorrow.
              </p>
            </div>

            {/* Today's Wins Summary */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-emerald-500/[0.08] dark:bg-emerald-400/[0.1] border border-emerald-500/20 dark:border-emerald-400/15 p-3.5">
                <p className="text-[22px] font-display font-bold text-emerald-700 dark:text-emerald-300 leading-none">
                  {completedTodayTasks.length}
                </p>
                <p className="text-[12px] font-medium text-emerald-900/80 dark:text-emerald-200/80 mt-1">
                  {completedTodayTasks.length === 1 ? "Task finished today" : "Tasks finished today"}
                </p>
              </div>
              <div className="rounded-2xl bg-purple-500/[0.07] dark:bg-purple-400/[0.09] border border-purple-500/20 dark:border-purple-400/15 p-3.5">
                <p className="text-[22px] font-display font-bold text-purple-700 dark:text-purple-300 leading-none">
                  {notesCapturedTodayCount}
                </p>
                <p className="text-[12px] font-medium text-purple-900/80 dark:text-purple-200/80 mt-1">
                  {notesCapturedTodayCount === 1 ? "Note captured today" : "Notes captured today"}
                </p>
              </div>
            </div>

            {/* Completed Today List */}
            {completedTodayTasks.length > 0 && (
              <div className="rounded-2xl bg-stone-900/[0.03] dark:bg-white/[0.04] border border-stone-900/[0.06] dark:border-white/[0.08] p-3.5">
                <p className="text-[12px] font-semibold text-stone-700 dark:text-stone-300 mb-2 inline-flex items-center gap-1.5">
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
              <div className="rounded-2xl bg-indigo-500/[0.06] dark:bg-indigo-400/[0.08] border border-indigo-500/20 dark:border-indigo-300/15 p-3.5">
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
                      className="flex items-center justify-between gap-2 rounded-xl bg-white/80 dark:bg-white/[0.06] border border-stone-900/[0.06] dark:border-white/[0.08] px-3 py-1.5"
                    >
                      <span className="text-[13px] text-stone-800 dark:text-stone-100 truncate min-w-0 flex-1">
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
                          className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 transition-colors cursor-pointer"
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

            {/* Evening Reflection */}
            <div>
              <label
                htmlFor="mori-evening-reflection"
                className="block text-[12px] font-medium text-stone-600 dark:text-stone-400 mb-1.5"
              >
                One win or thought from today (optional — saves to Notes)
              </label>
              <input
                id="mori-evening-reflection"
                type="text"
                value={reflectionInput}
                onChange={(e) => setReflectionInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleFinishEvening();
                  }
                }}
                placeholder="What went well, or what's on your mind?"
                className="w-full px-3.5 py-2.5 rounded-xl bg-stone-900/[0.04] dark:bg-white/[0.06] border border-stone-900/[0.08] dark:border-white/[0.1] text-[13.5px] text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none focus:border-indigo-500/50"
              />
            </div>

            <button
              type="button"
              onClick={handleFinishEvening}
              className="w-full py-2.5 px-4 rounded-full bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            >
              <NightsStayOutlined className="!text-[17px]" />
              <span>Close the day</span>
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
