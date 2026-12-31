"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowForward,
  Add,
  Check,
  Close,
  ContentCopyOutlined,
  ExpandMoreRounded,
  KeyboardVoiceRounded,
  StickyNote2Outlined,
} from "@mui/icons-material";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import {
  getNoteImages,
  noteActions,
  NoteItem,
  sortPinnedNotes,
} from "@/store/Note";
import { usePinnedReorder } from "@/lib/usePinnedReorder";
import { modalActions } from "@/store/Modal";
import { taskActions, TaskSection } from "@/store/Task";
import { ActiveTab } from "@/store/View";
import { useMounted } from "@/lib/useMounted";
import { useAppHydrated } from "@/providers/AppProviders";
import { useSession } from "@/lib/auth-client";
import { generateUuid } from "@/lib/id";
import {
  formatUserDate,
  formatUserTime,
  getEffectiveDueDisplay,
  getEffectiveTaskSection,
  isTaskCompletedBeforeToday,
  isTaskOverdue,
  RECURRENCE_LABELS,
  sortOverdueTasks,
  sortTodayTasks,
  TaskRecurrence,
} from "@/lib/dateTime";
import Note from "@/components/note/Note";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import SwipeableTaskRow from "@/components/tasks/SwipeableTaskRow";
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import { playPencilScribbleSound } from "@/lib/sounds";
import { triggerAllDoneCelebration } from "@/lib/celebration";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { openNoteWithViewTransition } from "@/lib/noteViewTransition";
import { getLocalGeminiConfig } from "@/lib/geminiClient";
import { parseTextWithLinks } from "@/lib/links";
import {
  MORI_FOCUS_HOME_CAPTURE_EVENT,
  MORI_VOICE_CAPTURE_EVENT,
} from "@/lib/shortcuts";
import { showUndoToast } from "@/lib/undoToast";
import GeminiSettingsDialog from "@/components/ai/GeminiSettingsDialog";
import DailyRitualDialog, {
  RitualMode,
} from "@/components/home/DailyRitualDialog";
import JournalDrawer from "@/components/home/JournalDrawer";
import {
  getMoodLabel,
  loadTodayRitualState,
  saveRitualEntry,
  pushDailyEntryToServer,
  syncDailyEntriesFromServer,
  DailyRitualState,
  RitualMood,
} from "@/lib/dailyRitual";
import {
  MasonryItemInput,
  useMasonryColumns,
} from "@/components/noteslist/useMasonryLayout";

interface HomeDashboardProps {
  onNavigateTab: (tab: ActiveTab) => void;
}

import {
  BoardGridItem,
  CaptureMode,
  estimateNoteHeight,
  getTimeGreeting,
  HOME_SUGGESTION_CHIPS,
  looksLikeQuestion,
  parseQuickCapture,
  subscribeResize,
} from "@/components/home/homeHelpers";
import { renderFormattedAnswer } from "@/components/home/FormattedAskAnswer";

const getHomeNotesColumnSnapshot = (): number => {
  if (typeof window === "undefined") return 2;
  return window.innerWidth >= 420 ? 2 : 1;
};
const getServerHomeNotesColumns = (): number => 2;

const HomeDashboard: React.FC<HomeDashboardProps> = ({ onNavigateTab }) => {
  const dispatch = useAppDispatch();
  const mounted = useMounted();
  const isHydrated = useAppHydrated();
  const { data: session } = useSession();
  const tasks = useAppSelector((state) => state.tasks.tasks);
  const notes = useAppSelector((state) => state.notes.notes);

  const [captureInput, setCaptureInput] = useState("");
  const [mountTime] = useState(() => Date.now());
  const [captureMode, setCaptureMode] = useState<CaptureMode>("task");
  const [manualModeOverride, setManualModeOverride] = useState(false);
  const [askLoading, setAskLoading] = useState(false);
  const [askResult, setAskResult] = useState<{
    query: string;
    answer: string;
    sourceNoteId: string | null;
    sourceNoteTitle: string | null;
  } | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [askNeedsApiKey, setAskNeedsApiKey] = useState(false);
  const [askDisabled, setAskDisabled] = useState(false);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);
  const askAbortRef = useRef<AbortController | null>(null);
  const captureTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const handleFocusCapture = (e: Event) => {
      const mode = (e as CustomEvent<{ mode?: CaptureMode }>).detail?.mode;
      if (mode === "task" || mode === "note" || mode === "ask") {
        setManualModeOverride(true);
        setCaptureMode(mode);
      }
      requestAnimationFrame(() => {
        const el = captureTextareaRef.current;
        if (!el) return;
        el.focus();
        el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    };
    window.addEventListener(MORI_FOCUS_HOME_CAPTURE_EVENT, handleFocusCapture);
    return () => {
      window.removeEventListener(
        MORI_FOCUS_HOME_CAPTURE_EVENT,
        handleFocusCapture
      );
    };
  }, []);

  useEffect(() => {
    const syncHeight = () => {
      const el = captureTextareaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    };
    syncHeight();
    window.addEventListener("resize", syncHeight);
    return () => window.removeEventListener("resize", syncHeight);
  }, [captureInput]);

  const currentDate = new Date();
  const todayKey = `${currentDate.getFullYear()}-${currentDate.getMonth()}-${currentDate.getDate()}`;
  const headerDateLabel = mounted
    ? new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
      })
        .format(currentDate)
        .toUpperCase()
    : "\u00A0";

  // Active tasks normalized for today/overdue (matching TasksView)
  const activeTasks = useMemo(
    () =>
      tasks
        .filter((t) => !isTaskCompletedBeforeToday(t, currentDate))
        .map((t) => {
          const effectiveSection = getEffectiveTaskSection(t, currentDate);
          const effectiveDueDisplay = getEffectiveDueDisplay(
            t,
            effectiveSection,
            currentDate
          );
          if (
            effectiveSection === t.section &&
            effectiveDueDisplay === t.dueDisplay
          ) {
            return t;
          }
          return {
            ...t,
            section: effectiveSection,
            dueDisplay: effectiveDueDisplay,
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, todayKey]
  );

  const overdueTasks = useMemo(
    () => activeTasks.filter((t) => t.section === "overdue").sort(sortOverdueTasks),
    [activeTasks]
  );
  const todayTasks = useMemo(
    () => activeTasks.filter((t) => t.section === "today").sort(sortTodayTasks),
    [activeTasks]
  );

  const todayCardTasks = useMemo(
    () => [...overdueTasks, ...todayTasks],
    [overdueTasks, todayTasks]
  );

  const totalTodayCount = todayCardTasks.length;
  const doneTodayCount = todayCardTasks.filter((t) => t.completed).length;
  const pendingTodayCount = totalTodayCount - doneTodayCount;
  const progressPct =
    totalTodayCount > 0 ? Math.round((doneTodayCount / totalTodayCount) * 100) : 0;

  const pendingTaskCount = useMemo(
    () => activeTasks.filter((t) => !t.completed).length,
    [activeTasks]
  );

  const [settlingFocusId, setSettlingFocusId] = useState<string | null>(null);
  const [showCompletedToday, setShowCompletedToday] = useState(false);
  const focusSettleTimerRef = useRef<number | null>(null);
  const [ritualOpen, setRitualOpen] = useState(false);
  const [ritualInitialMode, setRitualInitialMode] = useState<RitualMode>("morning");
  const [ritualKey, setRitualKey] = useState(0);
  const [journalOpen, setJournalOpen] = useState(false);
  const [ritualOverride, setRitualOverride] =
    useState<DailyRitualState | null>(null);
  const ritualState = useMemo(
    () => (mounted ? ritualOverride ?? loadTodayRitualState() : null),
    [mounted, ritualOverride]
  );

  // Background account sync for DailyEntry when mounted
  useEffect(() => {
    if (!mounted) return;
    let active = true;
    void syncDailyEntriesFromServer().then((syncedToday) => {
      if (active && syncedToday) {
        setRitualOverride(syncedToday);
      }
    });
    return () => {
      active = false;
    };
  }, [mounted, session?.user?.id]);

  useEffect(() => {
    if (!copiedValue) return;
    const timer = window.setTimeout(() => {
      setCopiedValue(null);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [copiedValue]);

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
      if (focusSettleTimerRef.current) {
        window.clearTimeout(focusSettleTimerRef.current);
      }
    };
  }, []);

  const handleCopyText = useCallback((value: string, key: string) => {
    void navigator.clipboard
      .writeText(value)
      .then(() => {
        triggerHaptic("light");
        setCopiedValue(key);
      })
      .catch(() => {
        // Clipboard API may be unavailable
      });
  }, []);

  const focusTask = useMemo(() => {
    if (settlingFocusId) {
      const settling = activeTasks.find((t) => t.id === settlingFocusId);
      if (settling) return settling;
    }
    return (
      overdueTasks[0] ??
      todayTasks.find((t) => !t.completed) ??
      activeTasks.find((t) => !t.completed) ??
      null
    );
  }, [settlingFocusId, overdueTasks, todayTasks, activeTasks]);

  const remainingTodayCardTasks = useMemo(
    () =>
      focusTask
        ? todayCardTasks.filter((t) => t.id !== focusTask.id)
        : todayCardTasks,
    [todayCardTasks, focusTask]
  );

  const pendingRemainingTasks = useMemo(
    () => remainingTodayCardTasks.filter((t) => !t.completed),
    [remainingTodayCardTasks]
  );

  const completedRemainingTasks = useMemo(
    () => remainingTodayCardTasks.filter((t) => t.completed),
    [remainingTodayCardTasks]
  );

  const handleToggleFocusTask = () => {
    if (!focusTask) return;
    const willComplete = !focusTask.completed;
    triggerHaptic(willComplete ? "success" : "light");
    if (willComplete) {
      playPencilScribbleSound();
      const incompleteTodayAndOverdue = todayCardTasks.filter((t) => !t.completed);
      if (
        incompleteTodayAndOverdue.length === 1 &&
        incompleteTodayAndOverdue[0].id === focusTask.id
      ) {
        triggerAllDoneCelebration(todayCardTasks.length);
      }
      if (focusSettleTimerRef.current) {
        window.clearTimeout(focusSettleTimerRef.current);
      }
      setSettlingFocusId(focusTask.id);
      focusSettleTimerRef.current = window.setTimeout(() => {
        setSettlingFocusId(null);
      }, 700);
    } else {
      if (focusSettleTimerRef.current) {
        window.clearTimeout(focusSettleTimerRef.current);
      }
      setSettlingFocusId(null);
    }
    dispatch(taskActions.toggleTask(focusTask.id));
  };

  const isEveningHours = currentDate.getHours() >= 17;
  const recommendedRitualMode: RitualMode =
    isEveningHours && (overdueTasks.length === 0 || ritualState?.morningDone)
      ? "evening"
      : "morning";

  const completedTodayTasks = useMemo(
    () => todayCardTasks.filter((t) => t.completed),
    [todayCardTasks]
  );

  const notesCapturedTodayCount = useMemo(() => {
    const [year, month, day] = todayKey.split("-").map(Number);
    const startOfDay = new Date(year, month, day).getTime();
    return notes.filter((n) => (n.createdAt ?? 0) >= startOfDay).length;
  }, [notes, todayKey]);

  const handleOpenRitual = (mode: RitualMode) => {
    triggerHaptic("light");
    setRitualInitialMode(mode);
    setRitualKey((k) => k + 1);
    setRitualOpen(true);
  };

  const handleMoveTaskFromRitual = (
    taskId: string,
    section: TaskSection,
    dueDisplay: string
  ) => {
    dispatch(taskActions.updateTask({ id: taskId, section, dueDisplay }));
  };

  const handleToggleTaskFromRitual = (taskId: string) => {
    const target = activeTasks.find((t) => t.id === taskId);
    if (!target) return;
    if (!target.completed) {
      const incompleteTodayAndOverdue = todayCardTasks.filter((t) => !t.completed);
      if (
        incompleteTodayAndOverdue.length === 1 &&
        incompleteTodayAndOverdue[0].id === target.id
      ) {
        triggerAllDoneCelebration(todayCardTasks.length);
      }
    }
    dispatch(taskActions.toggleTask(taskId));
  };

  const handleDeleteTaskFromRitual = (task: (typeof activeTasks)[number]) => {
    const index = tasks.findIndex((t) => t.id === task.id);
    dispatch(taskActions.deleteTask(task.id));
    showUndoToast({
      label: `Dropped "${task.title}"`,
      onUndo: () => {
        dispatch(taskActions.restoreTask({ task, index }));
      },
    });
  };

  const handleSaveRitual = (
    kind: RitualMode,
    content: string,
    markDone: boolean
  ) => {
    const next = saveRitualEntry(kind, {
      text: content,
      markDone,
    });
    setRitualOverride(next);
    if (session?.user?.id) {
      void pushDailyEntryToServer(next);
    }
  };

  const handleUpdateRitualMood = (
    kind: RitualMode,
    mood: RitualMood | null
  ) => {
    const next = saveRitualEntry(kind, { mood });
    setRitualOverride(next);
    if (session?.user?.id) {
      void pushDailyEntryToServer(next);
    }
  };

  const handleSelectAnchorTask = (task: (typeof activeTasks)[number] | null) => {
    const next = saveRitualEntry("morning", {
      focusTaskId: task ? task.id : null,
      focusTaskTitle: task ? task.title : null,
    });
    setRitualOverride(next);
    if (session?.user?.id) {
      void pushDailyEntryToServer(next);
    }
  };

  const handleSaveRitualAsNote = (kind: RitualMode, content: string) => {
    const now = Date.now();
    const dateLabel = formatUserDate(now);
    dispatch(
      noteActions.addNote({
        id: generateUuid(),
        title:
          kind === "morning"
            ? `Morning intention · ${dateLabel}`
            : `Evening reflection · ${dateLabel}`,
        content,
        color: kind === "morning" ? "#fbe89d" : "#d8e2dc",
        type: "text",
        tag: kind === "morning" ? "intention" : "reflection",
        date: dateLabel,
        time: formatUserTime(now),
        createdAt: now,
        updatedAt: now,
      })
    );
  };

  const allPinnedNotes = useMemo(() => sortPinnedNotes(notes), [notes]);
  const hasPinnedNotes = allPinnedNotes.length > 0;

  const deskNotes = useMemo(() => {
    const baseNotes = hasPinnedNotes
      ? allPinnedNotes
      : [...notes].sort(
          (a, b) =>
            (b.updatedAt ?? b.createdAt ?? 0) -
            (a.updatedAt ?? a.createdAt ?? 0)
        );

    return baseNotes.slice(0, 8);
  }, [notes, hasPinnedNotes, allPinnedNotes]);

  const allPinnedIds = useMemo(
    () => allPinnedNotes.map((n) => n.id),
    [allPinnedNotes]
  );

  const { draggingId, dragOverId, getDragProps } = usePinnedReorder({
    allPinnedIds,
    onReorder: (orderedIds) =>
      dispatch(noteActions.reorderPinnedNotes({ orderedIds })),
    enabled: hasPinnedNotes,
  });

  const masonryItems = useMemo<BoardGridItem[]>(() => {
    if (!mounted) return [];
    return deskNotes.map((note) => ({
      key: String(note.id),
      note,
      estimatedHeight: estimateNoteHeight(note),
    }));
  }, [mounted, deskNotes]);

  const columnCount = useSyncExternalStore(
    subscribeResize,
    getHomeNotesColumnSnapshot,
    getServerHomeNotesColumns
  );
  const { columns, registerItem } = useMasonryColumns(masonryItems, columnCount);

  const parsed = useMemo(() => parseQuickCapture(captureInput), [captureInput]);

  const handleAskSubmit = async (question: string) => {
    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;

    setAskLoading(true);
    setAskError(null);
    setAskNeedsApiKey(false);
    setAskDisabled(false);

    const isSignedIn = Boolean(session?.user?.id);
    const localCfg = isSignedIn ? null : getLocalGeminiConfig();

    try {
      const response = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          query: question,
          notes: notes.slice(0, 60).map((n) => ({
            id: n.id,
            title: n.title,
            content: n.content,
            tag: n.tag,
            date: n.date,
          })),
          tasks: tasks.slice(0, 120).map((t) => ({
            id: t.id,
            title: t.title,
            completed: t.completed,
            section: t.section,
            dueDisplay: t.dueDisplay,
            tags: t.tags,
            subtasks: t.subtasks?.map((s) => ({
              title: s.title,
              completed: s.completed,
            })),
            completedAt: t.completedAt,
          })),
          ...(localCfg?.apiKey ? { guestApiKey: localCfg.apiKey } : {}),
          ...(localCfg?.model ? { guestModel: localCfg.model } : {}),
        }),
      });

      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (payload?.needsApiKey || payload?.code === "NEEDS_API_KEY") {
          setAskNeedsApiKey(true);
        }
        setAskResult(null);
        setAskError(payload?.error || "Could not answer right now.");
        return;
      }

      if (payload?.disabled) {
        setAskDisabled(true);
        setAskResult(null);
        setAskError(payload?.error || "Gemini AI is turned off.");
        return;
      }

      setAskResult({
        query: question,
        answer: payload?.answer || "No answer returned.",
        sourceNoteId: payload?.sourceNoteId ?? null,
        sourceNoteTitle: payload?.sourceNoteTitle ?? null,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setAskResult(null);
      setAskError("Could not reach AI search right now.");
    } finally {
      setAskLoading(false);
    }
  };

  const handleCaptureSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = captureInput.trim();
    if (!trimmed) return;

    if (captureMode === "ask") {
      void handleAskSubmit(trimmed);
      return;
    }

    if (captureMode === "task") {
      const title = parsed.cleanTitle || trimmed;
      dispatch(
        taskActions.addTask({
          title,
          section: parsed.section,
          tags: parsed.tags,
          dueDisplay: parsed.dueDisplay,
          recurrence: parsed.recurrence,
        })
      );
    } else {
      const now = Date.now();
      const noteId = generateUuid();
      const content = parsed.cleanTitle || trimmed;
      dispatch(
        noteActions.addNote({
          id: noteId,
          title: null,
          content,
          color: "#fbe89d",
          type: "text",
          tag: parsed.tags.join(" ") || undefined,
          date: formatUserDate(now),
          time: formatUserTime(now),
          createdAt: now,
          updatedAt: now,
        })
      );
      showUndoToast({
        label: "Saved to Notes",
        onUndo: () => {
          dispatch(noteActions.deleteNote({ id: noteId }));
        },
      });
    }

    setCaptureInput("");
    setManualModeOverride(false);
    setCaptureMode("task");
  };

  const handleNewNote = (e?: React.MouseEvent<HTMLButtonElement>) => {
    const sourceEl = e?.currentTarget ?? null;
    openNoteWithViewTransition(
      undefined,
      () => {
        dispatch(
          modalActions.showModal({
            data: {
              title: null,
              content: null,
              color: "#fbe89d",
              type: "text",
            },
          })
        );
      },
      sourceEl
    );
  };

  const handleSourceNoteClick = (sourceTitle: string) => {
    const match = notes.find(
      (n) => (n.title || "").trim().toLowerCase() === sourceTitle.trim().toLowerCase()
    );
    if (match) {
      const imgs = getNoteImages(match);
      dispatch(
        modalActions.showModal({
          data: {
            id: match.id,
            title: match.title,
            content: match.content,
            color: match.color || (imgs.length > 0 ? "#d4a373" : "#fbe89d"),
            type: match.type || (imgs.length > 0 ? "photo" : "text"),
            photoHeight: match.photoHeight,
            imageUrl: imgs[0] || null,
            images: imgs,
            date: match.date,
            time: match.time,
            tag: match.tag,
            pinned: match.pinned,
            createdAt: match.createdAt,
            updatedAt: match.updatedAt,
          },
        })
      );
    }
  };

  const handleFocusTaskCapture = () => {
    triggerHaptic("light");
    setManualModeOverride(true);
    setCaptureMode("task");
    requestAnimationFrame(() => {
      const el = captureTextareaRef.current;
      if (!el) return;
      el.focus();
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  };

  const handleSuggestionChipClick = (prompt: string) => {
    triggerHaptic("light");
    setCaptureInput(prompt);
    setManualModeOverride(true);
    setCaptureMode("ask");
    requestAnimationFrame(() => {
      const el = captureTextareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  };

  const firstName = session?.user?.name?.trim().split(/\s+/)[0] || "";
  const greeting = mounted ? getTimeGreeting(firstName) : "\u00A0";
  const activeMoodLabel = mounted
    ? getMoodLabel(
        isEveningHours
          ? ritualState?.eveningMood ?? ritualState?.morningMood
          : ritualState?.morningMood
      )
    : null;
  const todayIntentionLine = mounted
    ? ritualState?.morningIntention?.trim() || null
    : null;

  const renderTaskRow = (task: (typeof todayCardTasks)[number]) => {
    const isPastDue = isTaskOverdue(task, currentDate) && !task.completed;
    const completedDate = task.completedAt ? new Date(task.completedAt) : null;
    const completedLabel =
      completedDate && !Number.isNaN(completedDate.getTime())
        ? `Done ${formatUserTime(completedDate)}`
        : "Done";

    const isNew =
      !task.completed &&
      typeof task.createdAt === "number" &&
      task.createdAt > mountTime;

    return (
      <SwipeableTaskRow
        key={task.id}
        completed={task.completed}
        onSwipeComplete={() => handleToggleTaskFromRitual(task.id)}
        onSwipeDelete={() => handleDeleteTaskFromRitual(task)}
      >
        <div
          className={`py-3 sm:py-2.5 flex items-start gap-3 select-none rounded-xl ${
            isNew ? "animate-mori-task-enter" : ""
          }`}
        >
          <TaskCheckbox
            checked={task.completed}
            onToggle={() => {
              const willComplete = !task.completed;
              triggerHaptic(willComplete ? "success" : "light");
              if (willComplete) {
                playPencilScribbleSound();
                const incompleteTodayAndOverdue = todayCardTasks.filter(
                  (t) => !t.completed
                );
                if (
                  incompleteTodayAndOverdue.length === 1 &&
                  incompleteTodayAndOverdue[0].id === task.id
                ) {
                  triggerAllDoneCelebration(todayCardTasks.length);
                }
              }
              dispatch(taskActions.toggleTask(task.id));
            }}
            isPastDue={isPastDue}
            ariaLabel={`Mark "${task.title}" as ${
              task.completed ? "incomplete" : "complete"
            }`}
            className="mt-0.5"
          />

          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] leading-snug font-content break-words">
              <ScribbleText
                struck={task.completed}
                onClick={() => {
                  triggerHaptic(task.completed ? "light" : "success");
                  if (!task.completed) {
                    playPencilScribbleSound();
                  }
                  dispatch(taskActions.toggleTask(task.id));
                }}
                className={`cursor-pointer ${
                  task.completed
                    ? "text-stone-400 dark:text-stone-500 font-normal"
                    : "text-stone-900 dark:text-stone-100 font-medium"
                }`}
              >
                {task.title}
              </ScribbleText>
            </p>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-tight">
              <span
                className={
                  task.completed
                    ? "text-stone-500 dark:text-stone-400"
                    : isPastDue
                    ? "text-[#b84c26] dark:text-[#fca5a5] font-medium"
                    : "text-stone-600 dark:text-stone-300"
                }
              >
                {task.completed ? completedLabel : task.dueDisplay}
              </span>

              {Array.isArray(task.subtasks) && task.subtasks.length > 0 && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-stone-900/[0.06] dark:bg-white/[0.09] text-[10.5px] font-medium text-stone-700 dark:text-stone-200">
                  {task.subtasks.filter((s) => s.completed).length}/
                  {task.subtasks.length}
                </span>
              )}

              {task.tags && task.tags.length > 0 && (
                <span className="text-stone-600 dark:text-stone-300">
                  {task.tags
                    .map((t) => (t.startsWith("#") ? t : `#${t}`))
                    .join(" ")}
                </span>
              )}

              {task.sourceNote && (
                <button
                  type="button"
                  onClick={() => handleSourceNoteClick(task.sourceNote!)}
                  className="text-stone-600 dark:text-stone-300 underline underline-offset-2 decoration-stone-400 dark:decoration-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
                >
                  {task.sourceNote}
                </button>
              )}
            </div>
          </div>
        </div>
      </SwipeableTaskRow>
    );
  };

  return (
    <div
      id="view-home"
      role="tabpanel"
      aria-labelledby="tab-home"
      className="w-full max-w-[960px] mx-auto px-5 sm:px-6 flex flex-col justify-start gap-12 pt-12 md:pt-24 pb-[calc(6rem+env(safe-area-inset-bottom))]"
    >
      {/* Centered Hero: Date label, Newsreader Greeting, Check-in Button */}
      <section
        aria-label="Daily overview"
        className="w-full flex flex-col items-center text-center animate-mori-home-fade-up"
        style={{ animationDelay: "0ms" }}
      >
        <p className="text-[11.5px] sm:text-[12px] font-semibold uppercase tracking-[0.14em] text-stone-600 dark:text-stone-300 leading-none select-none mb-4">
          {headerDateLabel}
        </p>

        <h1 className="font-newsreader text-[38px] sm:text-[48px] font-medium tracking-[-0.025em] text-stone-900 dark:text-stone-50 leading-[1.08] select-none">
          {greeting}
        </h1>

        {mounted && (
          <div className="mt-5 flex items-center justify-center">
            <button
              type="button"
              onClick={() => handleOpenRitual(recommendedRitualMode)}
              title={
                recommendedRitualMode === "morning"
                  ? "Morning check-in — triage & set today's focus"
                  : "Evening wind-down — review wins & roll remaining"
              }
              aria-label={
                recommendedRitualMode === "morning"
                  ? "Open morning check-in"
                  : "Open evening wind-down"
              }
              className="group touch-manipulation inline-flex items-center gap-2 px-4 py-2 rounded-full mori-home-chip mori-home-focus-ring text-[13px] font-medium leading-[1.2] tracking-[-0.005em] text-stone-700 dark:text-stone-200 hover:text-stone-950 dark:hover:text-white cursor-pointer max-w-full min-w-0"
            >
              <svg
                viewBox="0 0 8 8"
                width="8"
                height="8"
                aria-hidden="true"
                className={`w-[7px] h-[7px] shrink-0 block ${
                  recommendedRitualMode === "morning"
                    ? "text-amber-500 dark:text-amber-300"
                    : "text-indigo-500 dark:text-indigo-300"
                }`}
              >
                <circle cx="4" cy="4" r="3.5" fill="currentColor" />
              </svg>
              <span className="truncate">
                {activeMoodLabel && todayIntentionLine ? (
                  <>
                    <span>{activeMoodLabel}</span>
                    <span className="mx-1.5 text-stone-400 dark:text-stone-500">
                      ·
                    </span>
                    <span className="font-normal italic">
                      &ldquo;{todayIntentionLine}&rdquo;
                    </span>
                  </>
                ) : todayIntentionLine ? (
                  <span className="font-normal italic">
                    &ldquo;{todayIntentionLine}&rdquo;
                  </span>
                ) : activeMoodLabel ? (
                  activeMoodLabel
                ) : recommendedRitualMode === "morning" ? (
                  "Morning check-in"
                ) : (
                  "Evening wind-down"
                )}
              </span>
              {recommendedRitualMode === "morning" &&
                overdueTasks.length > 0 &&
                !ritualState?.morningDone && (
                  <span className="text-[12px] font-medium tabular-nums text-[#b84c26] dark:text-[#fca5a5] shrink-0">
                    · {overdueTasks.length} carried over
                  </span>
                )}
              <ArrowForward
                aria-hidden="true"
                className="!text-[13px] text-stone-500 dark:text-stone-400 -ml-0.5 shrink-0 transition-colors duration-150 group-hover:text-stone-800 dark:group-hover:text-stone-100"
              />
            </button>
          </div>
        )}
      </section>

      {/* Ask Bar (Focal Point) + Suggestion Text Links */}
      <section
        aria-label="Ask or quick capture"
        className="w-full"
      >
        <form
          onSubmit={handleCaptureSubmit}
          className="w-full min-h-[64px] mori-home-ask-bar rounded-full flex items-center gap-2 pl-5 sm:pl-6 pr-2.5 py-2 animate-mori-home-fade-up"
          style={{ animationDelay: "70ms" }}
        >
          <div className="relative flex-1 min-w-0 flex items-center">
            <textarea
              ref={captureTextareaRef}
              rows={1}
              value={captureInput}
              placeholder="Ask, or jot down an idea…"
              onChange={(e) => {
                const val = e.target.value;
                setCaptureInput(val);
                if (!val.trim()) {
                  setManualModeOverride(false);
                  setCaptureMode("task");
                  return;
                }
                if (!manualModeOverride) {
                  setCaptureMode(looksLikeQuestion(val) ? "ask" : "task");
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleCaptureSubmit();
                } else if (e.key === "Escape") {
                  e.currentTarget.blur();
                }
              }}
              aria-label="Ask, or jot down an idea"
              className="w-full min-w-0 resize-none overflow-y-auto max-h-[120px] bg-transparent py-2 text-base sm:text-[15.5px] leading-snug text-stone-900 dark:text-stone-100 placeholder:text-stone-500 dark:placeholder:text-stone-400 focus:outline-none"
            />
          </div>

          <div className="flex items-center shrink-0">
            {!captureInput.trim() && (
              <>
                <kbd
                  aria-hidden="true"
                  title="Press / to focus"
                  className="hidden sm:inline-flex items-center justify-center w-[22px] h-[22px] rounded-[8px] border border-black/[0.08] dark:border-white/[0.1] bg-[#f5f4f0] dark:bg-white/[0.05] text-[11px] font-medium text-stone-600 dark:text-stone-300 select-none shrink-0"
                >
                  /
                </kbd>
                <span
                  aria-hidden="true"
                  className="hidden sm:block w-px h-4 mx-2 bg-black/[0.08] dark:bg-white/[0.08] shrink-0"
                />
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    window.dispatchEvent(new CustomEvent(MORI_VOICE_CAPTURE_EVENT));
                  }}
                  aria-label="Speak to create a note or tasks"
                  title="Voice capture (V)"
                  className="flex items-center justify-center p-0 leading-none w-10 h-10 mr-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.08] bg-transparent hover:bg-black/[0.03] dark:hover:bg-white/[0.05] hover:border-black/[0.14] dark:hover:border-white/[0.14] text-stone-700 dark:text-stone-200 mori-home-focus-ring transition-colors cursor-pointer shrink-0"
                >
                  <KeyboardVoiceRounded className="!block !w-[19px] !h-[19px] !text-[19px] shrink-0 -translate-y-px" />
                </button>
              </>
            )}
            <button
              type="button"
              aria-hidden={!captureInput.trim()}
              tabIndex={captureInput.trim().length > 0 ? 0 : -1}
              onClick={() => {
                setManualModeOverride(true);
                setCaptureMode((prev) =>
                  prev === "task" ? "note" : prev === "note" ? "ask" : "task"
                );
              }}
              title="Click to switch between Task, Note, and Ask"
              className={`inline-flex items-center gap-1.5 py-1 rounded-full text-[12px] font-medium whitespace-nowrap overflow-hidden transition-[max-width,padding,margin,opacity,background-color,color] duration-200 motion-reduce:transition-none cursor-pointer select-none mori-home-focus-ring ${
                captureInput.trim().length > 0
                  ? "max-w-[260px] px-3 mr-2 opacity-100"
                  : "max-w-0 px-0 mr-0 opacity-0 pointer-events-none"
              } ${
                captureMode === "task"
                  ? "bg-[#e5f0da] text-[#2f5222] hover:bg-[#dae9cb] dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                  : captureMode === "note"
                  ? "bg-[#fef3c7] text-amber-900 hover:bg-[#fde68a] dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                  : "bg-purple-100 text-purple-900 hover:bg-purple-200/80 dark:bg-purple-950/65 dark:text-purple-200 dark:hover:bg-purple-900/60"
              }`}
            >
              <span
                aria-hidden="true"
                className={`text-[11px] inline-block shrink-0 transition-transform duration-200 ${
                  captureMode === "note" ? "rotate-45" : "rotate-0"
                }`}
              >
                ✦
              </span>
              <span className="hidden sm:inline">
                {captureMode === "task"
                  ? `Task · ${parsed.previewMeta}`
                  : captureMode === "note"
                  ? `Note${parsed.tags.length > 0 ? ` · ${parsed.tags.join(" ")}` : " · Notes"}`
                  : "Ask · Notes & Tasks"}
              </span>
              <span className="sm:hidden">
                {captureMode === "task" ? "Task" : captureMode === "note" ? "Note" : "Ask"}
              </span>
            </button>

            {(() => {
              const activeAction: "add" | "ask" | "asking" = captureInput.trim()
                ? captureMode === "ask"
                  ? askLoading
                    ? "asking"
                    : "ask"
                  : "add"
                : "ask";

              return (
                <button
                  type="submit"
                  disabled={!captureInput.trim() || askLoading}
                  className="rounded-full bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 border border-transparent px-5 h-10 text-[14px] font-medium inline-flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer mori-home-focus-ring disabled:bg-black/[0.05] disabled:text-stone-500 disabled:border-black/[0.08] dark:disabled:bg-white/[0.06] dark:disabled:text-stone-400 dark:disabled:border-white/[0.08] disabled:cursor-not-allowed"
                >
                  <span className="inline-grid items-center justify-items-center overflow-hidden">
                    <span
                      aria-hidden={activeAction !== "add"}
                      className={`col-start-1 row-start-1 transition-all duration-200 motion-reduce:transition-none ${
                        activeAction === "add"
                          ? "opacity-100 translate-y-0"
                          : "opacity-0 -translate-y-1.5 pointer-events-none"
                      }`}
                    >
                      Add
                    </span>
                    <span
                      aria-hidden={activeAction !== "ask"}
                      className={`col-start-1 row-start-1 transition-all duration-200 motion-reduce:transition-none ${
                        activeAction === "ask"
                          ? "opacity-100 translate-y-0"
                          : "opacity-0 translate-y-1.5 pointer-events-none"
                      }`}
                    >
                      Ask
                    </span>
                    <span
                      aria-hidden={activeAction !== "asking"}
                      className={`col-start-1 row-start-1 transition-all duration-200 motion-reduce:transition-none ${
                        activeAction === "asking"
                          ? "opacity-100 translate-y-0"
                          : "opacity-0 translate-y-1.5 pointer-events-none"
                      }`}
                    >
                      Asking...
                    </span>
                  </span>
                </button>
              );
            })()}
          </div>
        </form>

        {/* 3 Suggestion Links (muted text, no border or fill) */}
        <div
          className="mt-3.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 animate-mori-home-fade-up"
          style={{ animationDelay: "120ms" }}
        >
          {HOME_SUGGESTION_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleSuggestionChipClick(chip)}
              className="bg-transparent border-0 p-0 text-[13px] font-normal text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:underline underline-offset-4 transition-colors cursor-pointer select-none rounded-[6px] mori-home-focus-ring"
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Collapsible AI Answer */}
        <div
          aria-hidden={!(askLoading || askResult || askError)}
          className={`w-full grid transition-[grid-template-rows,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            askLoading || askResult || askError
              ? "grid-rows-[1fr] opacity-100 translate-y-0 mt-4"
              : "grid-rows-[0fr] opacity-0 -translate-y-1.5 mt-0 pointer-events-none"
          }`}
        >
          <div className="overflow-hidden">
            <div className="mori-home-card rounded-[24px] px-5 py-4 text-[13.5px] text-stone-800 dark:text-stone-200">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-stone-600 dark:text-stone-300 mb-1 select-none">
                    <span aria-hidden="true">✦</span>
                    <span>{askLoading ? "Searching your notes & tasks..." : "Answer"}</span>
                  </div>

                  {askLoading ? (
                    <div className="space-y-1.5 py-0.5">
                      <div className="h-3 w-3/4 rounded bg-black/10 dark:bg-white/10 animate-pulse" />
                      <div className="h-3 w-1/2 rounded bg-black/10 dark:bg-white/10 animate-pulse" />
                    </div>
                  ) : askError ? (
                    <div className="flex flex-wrap items-center gap-2 text-[13px] text-stone-700 dark:text-stone-300">
                      <span>{askError}</span>
                      {(askNeedsApiKey || askDisabled) && (
                        <button
                          type="button"
                          onClick={() => setGeminiSettingsOpen(true)}
                          className="text-[12px] font-semibold underline underline-offset-2 text-amber-700 dark:text-amber-300 hover:opacity-80 cursor-pointer mori-home-focus-ring rounded-[4px]"
                        >
                          Configure Gemini
                        </button>
                      )}
                    </div>
                  ) : askResult ? (
                    <div className="space-y-2">
                      <p className="leading-relaxed">
                        {renderFormattedAnswer(
                          askResult.answer,
                          copiedValue,
                          handleCopyText
                        )}
                      </p>
                      {askResult.sourceNoteId && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const match = notes.find(
                                (n) => String(n.id) === String(askResult.sourceNoteId)
                              );
                              if (match) {
                                const imgs = getNoteImages(match);
                                dispatch(
                                  modalActions.showModal({
                                    data: {
                                      id: match.id,
                                      title: match.title,
                                      content: match.content,
                                      color: match.color || (imgs.length > 0 ? "#d4a373" : "#fbe89d"),
                                      type: match.type || (imgs.length > 0 ? "photo" : "text"),
                                      photoHeight: match.photoHeight,
                                      imageUrl: imgs[0] || null,
                                      images: imgs,
                                      date: match.date,
                                      time: match.time,
                                      tag: match.tag,
                                      pinned: match.pinned,
                                      createdAt: match.createdAt,
                                      updatedAt: match.updatedAt,
                                    },
                                  })
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium border border-black/[0.08] dark:border-white/[0.1] bg-transparent hover:bg-black/[0.03] dark:hover:bg-white/[0.05] text-stone-800 dark:text-stone-100 transition-colors cursor-pointer mori-home-focus-ring"
                          >
                            <span>{askResult.sourceNoteTitle || "Open source note"}</span>
                            <ArrowForward className="!text-[12px]" />
                          </button>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {askResult && !askLoading && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          askResult.answer.replace(/\*\*/g, ""),
                          "full-answer"
                        )
                      }
                      aria-label={copiedValue === "full-answer" ? "Copied answer" : "Copy answer"}
                      title={copiedValue === "full-answer" ? "Copied" : "Copy full answer"}
                      className={`w-7 h-7 rounded-full border flex items-center justify-center transition-colors cursor-pointer mori-home-focus-ring ${
                        copiedValue === "full-answer"
                          ? "border-emerald-500/30 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10"
                          : "border-black/[0.08] dark:border-white/[0.08] text-stone-600 dark:text-stone-300 hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
                      }`}
                    >
                      {copiedValue === "full-answer" ? (
                        <Check className="!text-[14px]" />
                      ) : (
                        <ContentCopyOutlined className="!text-[13px]" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      askAbortRef.current?.abort();
                      setAskLoading(false);
                      setAskResult(null);
                      setAskError(null);
                    }}
                    aria-label="Dismiss answer"
                    title="Dismiss"
                    className="w-7 h-7 rounded-full border border-black/[0.08] dark:border-white/[0.08] text-stone-600 dark:text-stone-300 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] flex items-center justify-center transition-colors cursor-pointer mori-home-focus-ring"
                  >
                    <Close className="!text-[15px]" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Cards: 2fr Today / 3fr Notes, stacked on mobile */}
      <div className="grid grid-cols-1 md:grid-cols-[2fr_3fr] gap-6 items-stretch">
        {/* Today Card */}
        <section
          aria-label="Today's tasks"
          className="mori-home-card rounded-[24px] min-h-[280px] p-6 flex flex-col text-stone-900 dark:text-stone-50 animate-mori-home-fade-up"
          style={{ animationDelay: "180ms" }}
        >
          {/* Card Header */}
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="w-7 h-7 rounded-[8px] bg-black/[0.04] text-stone-500 dark:bg-white/[0.06] dark:text-stone-400 flex items-center justify-center shrink-0"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="w-4 h-4"
                >
                  <circle cx="10" cy="10" r="3.2" />
                  <path d="M10 2.5v1.6M10 15.9v1.6M2.5 10h1.6M15.9 10h1.6M4.7 4.7l1.1 1.1M14.2 14.2l1.1 1.1M15.3 4.7l-1.1 1.1M5.8 14.2l-1.1 1.1" />
                </svg>
              </span>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-stone-900 dark:text-stone-50">
                Today
              </h2>
            </div>

            {mounted && totalTodayCount > 0 && (
              doneTodayCount === totalTodayCount ? (
                <span className="text-[12px] font-medium text-[#3b722c] dark:text-emerald-300 tabular-nums">
                  All {totalTodayCount} done
                </span>
              ) : (
                <span className="text-[12px] font-medium text-stone-600 dark:text-stone-300 tabular-nums">
                  {`${doneTodayCount} / ${totalTodayCount}`}
                </span>
              )
            )}
          </div>

          {/* Hairline Progress Bar (hidden when no tasks) */}
          {mounted && totalTodayCount > 0 && (
            <div className="h-[3px] w-full rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden mb-4">
              <div
                className={`h-full rounded-full transition-all duration-500 ease-out ${
                  doneTodayCount === totalTodayCount
                    ? "bg-[#4f8d3d] dark:bg-emerald-400"
                    : "bg-stone-800 dark:bg-stone-200"
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          {mounted && focusTask && (
            <div className="pb-3.5 mb-2 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div className="flex items-center justify-between gap-2 mb-2 select-none">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-600 dark:text-stone-300">
                  {focusTask.section === "overdue"
                    ? "Focus · Overdue"
                    : focusTask.section === "today"
                    ? "Focus · Next up"
                    : "Focus · Coming up"}
                </span>
                {focusTask.dueDisplay && (
                  <span
                    className={`text-[11.5px] font-medium tabular-nums ${
                      focusTask.completed
                        ? "text-stone-500 dark:text-stone-400"
                        : isTaskOverdue(focusTask, currentDate)
                        ? "text-[#b84c26] dark:text-[#fca5a5]"
                        : "text-stone-600 dark:text-stone-300"
                    }`}
                  >
                    {focusTask.dueDisplay}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <TaskCheckbox
                  checked={focusTask.completed}
                  onToggle={handleToggleFocusTask}
                  isPastDue={
                    isTaskOverdue(focusTask, currentDate) && !focusTask.completed
                  }
                  ariaLabel={`Mark "${focusTask.title}" as ${
                    focusTask.completed ? "incomplete" : "complete"
                  }`}
                />
                <p className="min-w-0 flex-1 break-words text-[14.5px] font-medium leading-[1.35] tracking-[-0.01em]">
                  <ScribbleText
                    struck={focusTask.completed}
                    onClick={handleToggleFocusTask}
                    className={`cursor-pointer ${
                      focusTask.completed
                        ? "text-stone-400 dark:text-stone-500"
                        : "text-stone-900 dark:text-stone-50"
                    }`}
                  >
                    {focusTask.title}
                  </ScribbleText>
                </p>
              </div>
            </div>
          )}

          {/* Task List / Empty State */}
          <div className="flex flex-col flex-1">
            {mounted &&
              totalTodayCount > 0 &&
              doneTodayCount === totalTodayCount &&
              overdueTasks.length === 0 && (
                <p className="pt-1 pb-2 text-[13px] text-stone-600 dark:text-stone-300 animate-mori-fade-up select-none">
                  Desk cleared — enjoy the rest of your day.
                </p>
              )}

            {!mounted || !isHydrated ? (
              <div
                className="py-2 space-y-3"
                aria-busy="true"
                aria-label="Loading tasks"
              >
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-3 py-2 animate-pulse"
                  >
                    <span className="w-5 h-5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] shrink-0" />
                    <span
                      className={`h-3.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] ${
                        idx === 0 ? "w-3/4" : idx === 1 ? "w-1/2" : "w-2/3"
                      }`}
                    />
                  </div>
                ))}
              </div>
            ) : todayCardTasks.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
                <p className="text-[14px] text-stone-600 dark:text-stone-300 mb-4">
                  A clear day.
                </p>
                <button
                  type="button"
                  onClick={handleFocusTaskCapture}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-transparent border border-black/[0.14] dark:border-white/[0.14] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] hover:border-black/[0.22] dark:hover:border-white/[0.22] text-stone-900 dark:text-stone-100 text-[12.5px] font-medium leading-none cursor-pointer transition-colors mori-home-focus-ring"
                >
                  <Add className="!block !w-[15px] !h-[15px] !text-[15px] shrink-0" />
                  <span className="block leading-none">Add task</span>
                </button>
              </div>
            ) : (
              <>
                {pendingRemainingTasks.length > 0 && (
                  <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                    {pendingRemainingTasks.map(renderTaskRow)}
                  </div>
                )}

                {completedRemainingTasks.length > 0 && (
                  <div
                    className={
                      pendingRemainingTasks.length > 0
                        ? "mt-1 pt-1 border-t border-black/[0.05] dark:border-white/[0.07]"
                        : ""
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setShowCompletedToday((v) => !v)}
                      className="w-full py-2 flex items-center justify-between text-[12px] font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100 transition-colors cursor-pointer select-none mori-home-focus-ring rounded-[6px]"
                    >
                      <span>{completedRemainingTasks.length} completed</span>
                      <ExpandMoreRounded
                        className={`!text-[16px] transition-transform duration-200 ${
                          showCompletedToday ||
                          pendingRemainingTasks.length === 0
                            ? "rotate-180"
                            : ""
                        }`}
                      />
                    </button>
                    {(showCompletedToday ||
                      pendingRemainingTasks.length === 0) && (
                      <div className="divide-y divide-black/[0.05] dark:divide-white/[0.07]">
                        {completedRemainingTasks.map(renderTaskRow)}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Footer: All tasks -> */}
            <div className="mt-auto pt-4">
              <button
                ref={attachHapticRef}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onNavigateTab("tasks");
                }}
                className="w-full flex items-center justify-between pt-3.5 border-t border-black/[0.06] dark:border-white/[0.08] text-[12.5px] font-medium text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white transition-colors cursor-pointer group mori-home-focus-ring rounded-[6px]"
              >
                <span>All tasks</span>
                <ArrowForward className="!text-[15px] text-stone-500 dark:text-stone-400 group-hover:text-stone-900 dark:group-hover:text-stone-100 transition-colors" />
              </button>
            </div>
          </div>
        </section>

        {/* Notes Card */}
        <section
          aria-label="Notes"
          className="mori-home-card rounded-[24px] min-h-[280px] p-6 flex flex-col text-stone-900 dark:text-stone-50 animate-mori-home-fade-up"
          style={{ animationDelay: "240ms" }}
        >
          {/* Card Header */}
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="w-7 h-7 rounded-[8px] bg-black/[0.04] text-stone-500 dark:bg-white/[0.06] dark:text-stone-400 flex items-center justify-center shrink-0"
              >
                <StickyNote2Outlined className="!text-[16px]" />
              </span>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-stone-900 dark:text-stone-50">
                Notes
              </h2>
              {mounted && isHydrated && notes.length > 0 && (
                <span className="text-[12px] font-medium text-stone-600 dark:text-stone-300 tabular-nums">
                  {hasPinnedNotes ? `Pinned · ${notes.length}` : notes.length}
                </span>
              )}
            </div>

            {mounted && isHydrated && deskNotes.length > 0 && (
              <button
                type="button"
                data-new-note-trigger="true"
                onClick={handleNewNote}
                className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.08] text-[12px] font-medium leading-none text-stone-700 dark:text-stone-200 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] hover:border-black/[0.14] dark:hover:border-white/[0.14] transition-colors cursor-pointer mori-home-focus-ring"
              >
                <Add className="!block !w-[14px] !h-[14px] !text-[14px] shrink-0 opacity-85" />
                <span className="block leading-none">New</span>
              </button>
            )}
          </div>

          {/* Notes Masonry Grid / Empty State */}
          <div className="flex-1 flex flex-col">
            {!mounted || !isHydrated ? (
              <div
                className="grid grid-cols-2 gap-3"
                aria-busy="true"
                aria-label="Loading notes"
              >
                {[128, 148].map((height, idx) => (
                  <div
                    key={idx}
                    style={{ height }}
                    className="rounded-[20px] bg-black/[0.04] dark:bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            ) : deskNotes.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
                <p className="text-[14px] text-stone-600 dark:text-stone-300 mb-4">
                  Your ideas start here.
                </p>
                <button
                  type="button"
                  data-new-note-trigger="true"
                  onClick={handleNewNote}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-transparent border border-black/[0.14] dark:border-white/[0.14] hover:bg-black/[0.03] dark:hover:bg-white/[0.05] hover:border-black/[0.22] dark:hover:border-white/[0.22] text-stone-900 dark:text-stone-100 text-[12.5px] font-medium leading-none cursor-pointer transition-colors mori-home-focus-ring"
                >
                  <Add className="!block !w-[15px] !h-[15px] !text-[15px] shrink-0" />
                  <span className="block leading-none">New note</span>
                </button>
              </div>
            ) : (
              <div className="flex items-start gap-3 pb-2">
                {columns.map((columnItems, colIndex) => (
                  <div key={colIndex} className="flex-1 min-w-0 flex flex-col gap-3">
                    {columnItems.map((item, rowIndex) => {
                      const { note } = item;
                      const dropDelayMs = Math.min(rowIndex * 80 + colIndex * 45, 700);
                      const idStr = String(note.id);
                      const isDragging = draggingId === idStr;
                      const isDragOver = dragOverId === idStr;
                      return (
                        <div
                          key={item.key}
                          data-masonry-key={item.key}
                          ref={registerItem(item.key)}
                          {...(note.pinned ? getDragProps(note.id) : {})}
                          className={`transition-all duration-150 ${
                            isDragging ? "opacity-45 scale-[0.97]" : ""
                          } ${
                            isDragOver
                              ? "ring-2 ring-amber-500/60 dark:ring-amber-300/60 rounded-[24px]"
                              : ""
                          }`}
                        >
                          <div
                            className="animate-mori-card-drop"
                            style={{ animationDelay: `${dropDelayMs}ms` }}
                          >
                            <Note
                              id={note.id}
                              title={note.title}
                              content={note.content}
                              color={note.color}
                              type={note.type}
                              photoHeight={note.photoHeight}
                              imageUrl={note.imageUrl}
                              images={note.images}
                              date={note.date}
                              time={note.time}
                              tag={note.tag}
                              pinned={note.pinned}
                              createdAt={note.createdAt}
                              updatedAt={note.updatedAt}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {/* Footer: All notes -> */}
            <div className="mt-auto pt-4">
              <button
                ref={attachHapticRef}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  onNavigateTab("notes");
                }}
                className="w-full flex items-center justify-between pt-3.5 border-t border-black/[0.06] dark:border-white/[0.08] text-[12.5px] font-medium text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white transition-colors cursor-pointer group mori-home-focus-ring rounded-[6px]"
              >
                <span>All notes</span>
                <ArrowForward className="!text-[15px] text-stone-500 dark:text-stone-400 group-hover:text-stone-900 dark:group-hover:text-stone-100 transition-colors" />
              </button>
            </div>
          </div>
        </section>
      </div>

      <GeminiSettingsDialog
        open={geminiSettingsOpen}
        onClose={() => setGeminiSettingsOpen(false)}
      />
      <DailyRitualDialog
        key={ritualKey}
        open={ritualOpen}
        initialMode={ritualInitialMode}
        ritualState={ritualState}
        overdueTasks={overdueTasks}
        todayTasks={todayTasks}
        completedTodayTasks={completedTodayTasks}
        notesCapturedTodayCount={notesCapturedTodayCount}
        onClose={() => setRitualOpen(false)}
        onMoveTask={handleMoveTaskFromRitual}
        onToggleTask={handleToggleTaskFromRitual}
        onDeleteTask={handleDeleteTaskFromRitual}
        onSaveRitual={handleSaveRitual}
        onSaveAsNote={handleSaveRitualAsNote}
        onUpdateMood={handleUpdateRitualMood}
        onSelectAnchorTask={handleSelectAnchorTask}
        onOpenJournal={() => {
          setRitualOpen(false);
          setJournalOpen(true);
        }}
      />
      <JournalDrawer
        open={journalOpen}
        onClose={() => setJournalOpen(false)}
        onSaveAsNote={handleSaveRitualAsNote}
      />
    </div>
  );
};

export default HomeDashboard;
