"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Add,
  ArrowForward,
  AutoAwesome,
  Check,
  Close,
  ContentCopyOutlined,
  ExpandMoreRounded,
  KeyboardVoiceRounded,
  NightsStayOutlined,
  WbSunnyOutlined,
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
  formatDateString,
  formatUserDate,
  formatUserTime,
  getEffectiveDueDisplay,
  getEffectiveTaskSection,
  isTaskCompletedBeforeToday,
  isTaskOverdue,
  sortOverdueTasks,
  sortTodayTasks,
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
import { parseNoteContent } from "@/lib/noteContent";
import { extractScrapbookLayout } from "@/lib/scrapbookLayout";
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
  CaptureMode,
  getTimeGreeting,
  HOME_SUGGESTION_CHIPS,
  looksLikeQuestion,
  parseQuickCapture,
} from "@/components/home/homeHelpers";
import { renderFormattedAnswer } from "@/components/home/FormattedAskAnswer";

interface HomeDashboardProps {
  onNavigateTab: (tab: ActiveTab) => void;
}

const KIND_COMPLETION_LINES = [
  "Nice — one less thing on your mind.",
  "Quietly done. Well handled.",
  "Steady progress. Keep going.",
  "Check. That's one step lighter.",
  "Done and dusted. Take a breath.",
] as const;

function getPlainHomePreview(rawContent: string | null | undefined): string {
  if (!rawContent) return "";
  const { body } = extractScrapbookLayout(rawContent);
  if (!body) return "";
  const parts: string[] = [];
  for (const seg of parseNoteContent(body)) {
    if (seg.type === "text") {
      const noUrls = parseTextWithLinks(seg.value)
        .filter((s) => s.type !== "link")
        .map((s) => s.value)
        .join("");
      parts.push(noUrls);
    } else if (seg.type === "checklist") {
      for (const item of seg.items) {
        const noUrls = parseTextWithLinks(item.text)
          .filter((s) => s.type !== "link")
          .map((s) => s.value)
          .join("");
        if (noUrls.trim()) parts.push(noUrls.trim());
      }
    } else if (seg.type === "inline-code") {
      if (seg.value.trim()) parts.push(seg.value.trim());
    } else if (seg.type === "flight") {
      const route = [seg.data.from, seg.data.to].filter(Boolean).join(" → ");
      parts.push([seg.data.flightNumber, route].filter(Boolean).join(" · "));
    } else if (seg.type === "table") {
      parts.push(seg.headers.filter(Boolean).join(" · "));
    } else if (seg.type === "code-block") {
      const firstLine = seg.code.split(/\r?\n/).find((l) => l.trim());
      if (firstLine) parts.push(firstLine.trim());
    }
  }
  return parts
    .join(" ")
    .replace(/<[^>]+>/g, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/==(.+?)==/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getNoteDisplayDate(note: NoteItem): string {
  const isEdited = Boolean(
    note.updatedAt && (!note.createdAt || note.updatedAt !== note.createdAt)
  );
  if (isEdited && note.updatedAt) return formatUserDate(note.updatedAt);
  if (note.createdAt) return formatUserDate(note.createdAt);
  return formatDateString(note.date || "");
}

const HomeDashboard: React.FC<HomeDashboardProps> = ({ onNavigateTab }) => {
  const dispatch = useAppDispatch();
  const mounted = useMounted();
  const isHydrated = useAppHydrated();
  const { data: session } = useSession();
  const tasks = useAppSelector((state) => state.tasks.tasks);
  const notes = useAppSelector((state) => state.notes.notes);

  const [captureInput, setCaptureInput] = useState("");
  const [inlineTaskInput, setInlineTaskInput] = useState("");
  const [askDropdownOpen, setAskDropdownOpen] = useState(false);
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
  const [showCompletedToday, setShowCompletedToday] = useState(false);
  const [completionMoment, setCompletionMoment] = useState<{
    text: string;
    taskId: string;
    tick: number;
  } | null>(null);
  const completionTimerRef = useRef<number | null>(null);
  const completionTickRef = useRef(0);
  const askAbortRef = useRef<AbortController | null>(null);
  const captureTextareaRef = useRef<HTMLTextAreaElement>(null);
  const askContainerRef = useRef<HTMLDivElement>(null);
  const inlineTaskInputRef = useRef<HTMLInputElement>(null);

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
        setAskDropdownOpen(true);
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
    if (!askDropdownOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        askContainerRef.current &&
        !askContainerRef.current.contains(e.target as Node)
      ) {
        setAskDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    return () => document.removeEventListener("pointerdown", handleOutside);
  }, [askDropdownOpen]);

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
        month: "long",
        day: "numeric",
      }).format(currentDate)
    : "\u00A0";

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
  const pendingTodayTasks = useMemo(
    () => todayCardTasks.filter((t) => !t.completed),
    [todayCardTasks]
  );
  const completedTodayTasks = useMemo(
    () => todayCardTasks.filter((t) => t.completed),
    [todayCardTasks]
  );

  const totalTodayCount = todayCardTasks.length;
  const doneTodayCount = completedTodayTasks.length;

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
    const timer = window.setTimeout(() => setCopiedValue(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedValue]);

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
      if (completionTimerRef.current) {
        window.clearTimeout(completionTimerRef.current);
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
      .catch(() => {});
  }, []);

  const isEveningHours = currentDate.getHours() >= 17;
  const recommendedRitualMode: RitualMode =
    isEveningHours && (overdueTasks.length === 0 || ritualState?.morningDone)
      ? "evening"
      : "morning";

  const notesCapturedTodayCount = useMemo(() => {
    const [year, month, day] = todayKey.split("-").map(Number);
    const startOfDay = new Date(year, month, day).getTime();
    return notes.filter((n) => (n.createdAt ?? 0) >= startOfDay).length;
  }, [notes, todayKey]);

  const handleOpenRitual = (mode: RitualMode) => {
    triggerHaptic("light");
    setAskDropdownOpen(false);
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

  const handleToggleTask = (taskId: string) => {
    const target = activeTasks.find((t) => t.id === taskId);
    if (!target) return;
    const willComplete = !target.completed;
    triggerHaptic(willComplete ? "success" : "light");
    if (willComplete) {
      playPencilScribbleSound();
      const incompleteTodayAndOverdue = todayCardTasks.filter((t) => !t.completed);
      const isLastToday =
        incompleteTodayAndOverdue.length === 1 &&
        incompleteTodayAndOverdue[0].id === target.id;
      if (isLastToday) {
        triggerAllDoneCelebration(todayCardTasks.length);
      }
      if (completionTimerRef.current) {
        window.clearTimeout(completionTimerRef.current);
      }
      completionTickRef.current += 1;
      const nextTick = completionTickRef.current;
      const message = isLastToday
        ? "Desk cleared — enjoy the rest of your day."
        : KIND_COMPLETION_LINES[nextTick % KIND_COMPLETION_LINES.length];
      setCompletionMoment({ text: message, taskId, tick: nextTick });
      completionTimerRef.current = window.setTimeout(() => {
        setCompletionMoment(null);
      }, 3400);
    }
    dispatch(taskActions.toggleTask(taskId));
  };

  const handleDeleteTask = (task: (typeof activeTasks)[number]) => {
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
    const next = saveRitualEntry(kind, { text: content, markDone });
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

  const unpinnedRecentNotes = useMemo(
    () =>
      [...notes]
        .filter((n) => !n.pinned)
        .sort(
          (a, b) =>
            (b.updatedAt ?? b.createdAt ?? 0) -
            (a.updatedAt ?? a.createdAt ?? 0)
        ),
    [notes]
  );

  // Your notes: pinned notes first, followed by recent ones, 5 cards matching the 5-column desktop grid
  const orderedNotes = useMemo(
    () => [...allPinnedNotes, ...unpinnedRecentNotes],
    [allPinnedNotes, unpinnedRecentNotes]
  );
  const featuredNotes = useMemo(() => orderedNotes.slice(0, 5), [orderedNotes]);
  const remainingRecentNotes = useMemo(
    () => orderedNotes.slice(5, 17),
    [orderedNotes]
  );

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

  const parsed = useMemo(() => parseQuickCapture(captureInput), [captureInput]);

  const handleOpenNote = useCallback(
    (note: NoteItem, sourceEl?: HTMLElement | null) => {
      triggerHaptic("light");
      const imgs = getNoteImages(note);
      openNoteWithViewTransition(
        note.id,
        () => {
          dispatch(
            modalActions.showModal({
              data: {
                id: note.id,
                title: note.title,
                content: note.content,
                color: note.color || (imgs.length > 0 ? "#d4a373" : "#fbe89d"),
                type: note.type || (imgs.length > 0 ? "photo" : "text"),
                photoHeight: note.photoHeight,
                imageUrl: imgs[0] || null,
                images: imgs,
                date: note.date,
                time: note.time,
                tag: note.tag,
                pinned: note.pinned,
                createdAt: note.createdAt,
                updatedAt: note.updatedAt,
              },
            })
          );
        },
        sourceEl ?? null
      );
    },
    [dispatch]
  );

  const handleAskSubmit = async (question: string) => {
    askAbortRef.current?.abort();
    const controller = new AbortController();
    askAbortRef.current = controller;

    setAskDropdownOpen(false);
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
    if (!trimmed) {
      captureTextareaRef.current?.focus();
      setAskDropdownOpen(true);
      return;
    }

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
    setAskDropdownOpen(false);
  };

  const handleInlineAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineTaskInput.trim();
    if (!trimmed) return;
    const inlineParsed = parseQuickCapture(trimmed);
    triggerHaptic("light");
    dispatch(
      taskActions.addTask({
        title: inlineParsed.cleanTitle || trimmed,
        section: inlineParsed.section,
        tags: inlineParsed.tags,
        dueDisplay: inlineParsed.dueDisplay,
        recurrence: inlineParsed.recurrence,
      })
    );
    setInlineTaskInput("");
  };

  const handleNewNote = (e?: React.MouseEvent<HTMLElement>) => {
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
    if (match) handleOpenNote(match);
  };

  const handleSuggestionChipClick = (prompt: string) => {
    triggerHaptic("light");
    setCaptureInput(prompt);
    setManualModeOverride(true);
    setCaptureMode("ask");
    setAskDropdownOpen(false);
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
  const showSuggestions = mounted && askDropdownOpen && !captureInput.trim();

  const renderTaskRow = (task: (typeof activeTasks)[number]) => {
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
    const isJustCompleted = completionMoment?.taskId === task.id;

    return (
      <SwipeableTaskRow
        key={task.id}
        completed={task.completed}
        onSwipeComplete={() => handleToggleTask(task.id)}
        onSwipeDelete={() => handleDeleteTask(task)}
      >
        <div
          className={`min-h-[44px] sm:min-h-[38px] py-2 flex items-start gap-3 select-none transition-opacity duration-300 motion-reduce:transition-none ${
            isNew ? "animate-mori-task-enter motion-reduce:animate-none" : ""
          } ${isJustCompleted ? "opacity-85" : ""}`}
        >
          <span
            className={`mt-0.5 inline-flex transition-transform duration-300 ease-out motion-reduce:transition-none ${
              isJustCompleted ? "motion-safe:scale-110" : "scale-100"
            }`}
          >
            <TaskCheckbox
              checked={task.completed}
              onToggle={() => handleToggleTask(task.id)}
              isPastDue={isPastDue}
              flat
              touchTarget
              ariaLabel={`Mark "${task.title}" as ${
                task.completed ? "incomplete" : "complete"
              }`}
            />
          </span>

          <div className="min-w-0 flex-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="min-w-0 flex-1 text-[14px] leading-snug font-sans break-words">
              <ScribbleText
                struck={task.completed}
                onClick={() => handleToggleTask(task.id)}
                className={`cursor-pointer ${
                  task.completed
                    ? "text-[var(--mori-text-muted)] line-through decoration-transparent font-normal"
                    : "text-[var(--mori-text)] font-medium"
                }`}
              >
                {task.title}
              </ScribbleText>
            </p>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] leading-tight shrink-0">
              {Array.isArray(task.subtasks) && task.subtasks.length > 0 && (
                <span className="font-medium text-[var(--mori-text-muted)] tabular-nums">
                  {task.subtasks.filter((s) => s.completed).length}/
                  {task.subtasks.length}
                </span>
              )}

              {task.tags && task.tags.length > 0 && (
                <span className="text-[var(--mori-text-muted)]">
                  {task.tags
                    .map((t) => (t.startsWith("#") ? t : `#${t}`))
                    .join(" ")}
                </span>
              )}

              {task.sourceNote && (
                <button
                  type="button"
                  onClick={() => handleSourceNoteClick(task.sourceNote!)}
                  className="text-[var(--mori-text-muted)] underline underline-offset-2 decoration-[var(--mori-border-strong)] hover:text-[var(--mori-text)] cursor-pointer mori-home-focus-ring rounded-[4px]"
                >
                  {task.sourceNote}
                </button>
              )}

              <span
                className={
                  task.completed
                    ? "text-[var(--mori-text-muted)]"
                    : isPastDue
                    ? "text-[var(--mori-danger)] font-medium"
                    : "text-[var(--mori-text-muted)]"
                }
              >
                {task.completed ? completedLabel : task.dueDisplay}
              </span>
            </div>
          </div>
        </div>
      </SwipeableTaskRow>
    );
  };

  const getNoteTitleForRow = (note: NoteItem): string => {
    const title = note.title?.trim();
    if (title) return title;
    const preview = getPlainHomePreview(note.content);
    if (preview) return preview;
    return "Untitled";
  };

  return (
    <div
      id="view-home"
      role="tabpanel"
      aria-labelledby="tab-home"
      className="w-full max-w-[1280px] mx-auto px-5 sm:px-6 lg:px-8 pt-4 sm:pt-7 pb-[calc(6rem+env(safe-area-inset-bottom))] flex flex-col gap-10 sm:gap-12"
    >
      {/* 2. Hero, centred: date, dynamic greeting, large pill-shaped Ask/capture bar */}
      <section
        aria-label="Daily overview"
        className="relative z-30 w-full flex flex-col items-center text-center animate-mori-home-fade-up motion-reduce:animate-none"
      >
        <p className="text-[12.5px] font-normal text-[var(--mori-text-muted)] leading-none select-none mb-2">
          {headerDateLabel}
        </p>

        <h1 className="font-newsreader text-[36px] sm:text-[46px] font-normal tracking-[-0.025em] text-[var(--mori-text)] leading-[1.12] max-w-full break-words select-none">
          {greeting}
        </h1>

        {/* Focal point: pill-shaped Ask / capture bar (max-width 620px) */}
        <div
          ref={askContainerRef}
          className="relative w-full max-w-[620px] mx-auto mt-5 min-w-0 text-left"
        >
          <form
            onSubmit={handleCaptureSubmit}
            className="w-full min-h-[50px] mori-home-ask-bar rounded-[28px] flex items-center gap-2 pl-5 pr-1.5 py-1"
          >
            <textarea
              ref={captureTextareaRef}
              rows={1}
              value={captureInput}
              placeholder="Ask, or jot down an idea…"
              onFocus={() => setAskDropdownOpen(true)}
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
                  setAskDropdownOpen(false);
                  e.currentTarget.blur();
                }
              }}
              aria-label="Ask, or jot down an idea"
              className="flex-1 min-w-0 resize-none overflow-y-auto max-h-[120px] bg-transparent py-1.5 text-[14.5px] leading-snug text-[var(--mori-text)] placeholder:text-[var(--mori-text-muted)] focus:outline-none"
            />

            <div className="flex items-center shrink-0">
              {/* Idle controls: / shortcut + mic (smoothly collapse as user types) */}
              <div
                aria-hidden={captureInput.trim().length > 0}
                className={`flex items-center gap-1 overflow-hidden transition-[max-width,opacity,transform,margin] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                  captureInput.trim().length > 0
                    ? "max-w-0 opacity-0 scale-90 mr-0 pointer-events-none"
                    : "max-w-[76px] opacity-100 scale-100 mr-1"
                }`}
              >
                <kbd
                  aria-hidden="true"
                  title="Press / to focus"
                  className="hidden sm:inline-flex items-center justify-center w-[21px] h-[21px] rounded-[6px] border border-[var(--mori-border)] bg-[var(--mori-surface-subtle)] text-[var(--mori-text-muted)] select-none shrink-0"
                >
                  <svg
                    viewBox="0 0 12 12"
                    className="w-3 h-3 block"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  >
                    <path d="M7.6 2.3 4.4 9.7" />
                  </svg>
                </kbd>
                <button
                  type="button"
                  tabIndex={captureInput.trim().length > 0 ? -1 : 0}
                  onClick={() => {
                    triggerHaptic("light");
                    setAskDropdownOpen(false);
                    window.dispatchEvent(
                      new CustomEvent(MORI_VOICE_CAPTURE_EVENT)
                    );
                  }}
                  aria-label="Speak to create a note or tasks"
                  title="Voice capture (V)"
                  className="flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-full border border-[var(--mori-border)] hover:bg-[var(--mori-surface-subtle)] text-[var(--mori-text)] mori-home-focus-ring transition-colors cursor-pointer shrink-0"
                >
                  <KeyboardVoiceRounded className="!block !w-[16px] !h-[16px] !text-[16px]" />
                </button>
              </div>

              {/* Active mode pill (smoothly expands & crossfades colors/labels) */}
              <div
                aria-hidden={captureInput.trim().length === 0}
                className={`flex items-center overflow-hidden transition-[max-width,opacity,transform,margin] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                  captureInput.trim().length > 0
                    ? "max-w-[110px] opacity-100 scale-100 mr-1.5"
                    : "max-w-0 opacity-0 scale-90 mr-0 pointer-events-none"
                }`}
              >
                <button
                  type="button"
                  tabIndex={captureInput.trim().length > 0 ? 0 : -1}
                  onClick={() => {
                    setManualModeOverride(true);
                    setCaptureMode((prev) =>
                      prev === "task" ? "note" : prev === "note" ? "ask" : "task"
                    );
                  }}
                  title="Click to switch between Task, Note, and Ask"
                  className={`flex items-center justify-center gap-1.5 px-3 h-9 sm:h-8 rounded-full text-[12px] font-medium leading-none whitespace-nowrap cursor-pointer select-none transition-colors duration-200 mori-home-focus-ring ${
                    captureMode === "task"
                      ? "bg-[#e5f0da] text-[#2f5222] dark:bg-emerald-950/70 dark:text-emerald-300"
                      : captureMode === "note"
                      ? "bg-[#fef3c7] text-amber-900 dark:bg-amber-950/70 dark:text-amber-200"
                      : "bg-purple-100 text-purple-900 dark:bg-purple-950/70 dark:text-purple-200"
                  }`}
                >
                  <AutoAwesome
                    aria-hidden="true"
                    className="!w-[13px] !h-[13px] !text-[13px] shrink-0 block"
                  />
                  <span
                    key={captureMode}
                    className="inline-flex items-center leading-none translate-y-[0.5px] animate-mori-fade-up motion-reduce:animate-none"
                  >
                    {captureMode === "task"
                      ? "Task"
                      : captureMode === "note"
                      ? "Note"
                      : "Ask"}
                  </span>
                </button>
              </div>

              <button
                type="submit"
                disabled={askLoading}
                className="rounded-full bg-[var(--mori-accent)] hover:bg-[var(--mori-accent-hover)] text-[var(--mori-accent-text)] border border-transparent px-4 h-10 sm:h-9 text-[13.5px] font-medium leading-none flex items-center justify-center shrink-0 transition-[background-color,color,opacity,transform] duration-200 active:scale-[0.97] cursor-pointer mori-home-focus-ring disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <span
                  key={
                    captureInput.trim()
                      ? captureMode === "ask"
                        ? askLoading
                          ? "asking"
                          : "ask"
                        : "add"
                      : "idle-ask"
                  }
                  className="inline-flex items-center leading-none animate-mori-fade-up motion-reduce:animate-none"
                >
                  {captureInput.trim()
                    ? captureMode === "ask"
                      ? askLoading
                        ? "Asking..."
                        : "Ask"
                      : "Add"
                    : "Ask"}
                </span>
              </button>
            </div>
          </form>

          {/* Focus Dropdown: Suggestions (smooth flat enter/exit) */}
          {mounted && (
            <div
              role="region"
              aria-label="Suggestions"
              aria-hidden={!showSuggestions}
              className={`absolute right-0 left-0 top-[calc(100%+8px)] z-50 rounded-[20px] bg-[var(--mori-surface)] border border-[var(--mori-border)] p-2 flex flex-col gap-1 origin-top transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                showSuggestions
                  ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                  : "opacity-0 -translate-y-1.5 scale-[0.98] pointer-events-none"
              }`}
            >
              <p className="px-3 pt-1 pb-0.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--mori-text-muted)] select-none">
                Suggestions
              </p>

              {HOME_SUGGESTION_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  tabIndex={showSuggestions ? 0 : -1}
                  onClick={() => handleSuggestionChipClick(chip)}
                  className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-[10px] hover:bg-[var(--mori-surface-subtle)] text-[13.5px] text-[var(--mori-text)] text-left transition-colors cursor-pointer mori-home-focus-ring"
                >
                  <span>{chip}</span>
                  <span aria-hidden="true" className="text-[11px] text-[var(--mori-text-muted)]">
                    ✦
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Collapsible AI Answer */}
        {(askLoading || askResult || askError) && (
          <div
            role="region"
            aria-label="Answer"
            className="w-full max-w-[620px] mx-auto mt-5 text-left rounded-[20px] bg-[var(--mori-surface)] border border-[var(--mori-border)] p-5 animate-mori-home-fade-up motion-reduce:animate-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 text-[14px] text-[var(--mori-text)]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--mori-text-muted)] mb-2 select-none">
                  <span aria-hidden="true">✦</span>
                  <span>
                    {askLoading ? "Searching your notes & tasks..." : "Answer"}
                  </span>
                </div>

                {askLoading ? (
                  <div className="space-y-2 py-0.5">
                    <div className="h-3 w-3/4 rounded bg-[var(--mori-surface-subtle)] animate-pulse motion-reduce:animate-none" />
                    <div className="h-3 w-1/2 rounded bg-[var(--mori-surface-subtle)] animate-pulse motion-reduce:animate-none" />
                  </div>
                ) : askError ? (
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-[var(--mori-text-muted)]">
                    <span>{askError}</span>
                    {(askNeedsApiKey || askDisabled) && (
                      <button
                        type="button"
                        onClick={() => setGeminiSettingsOpen(true)}
                        className="min-h-[44px] inline-flex items-center text-[13px] font-semibold underline underline-offset-2 text-[var(--mori-text)] hover:opacity-80 cursor-pointer mori-home-focus-ring rounded-[6px]"
                      >
                        Configure Gemini
                      </button>
                    )}
                  </div>
                ) : askResult ? (
                  <div className="space-y-3">
                    <p className="leading-relaxed">
                      {renderFormattedAnswer(
                        askResult.answer,
                        copiedValue,
                        handleCopyText
                      )}
                    </p>
                    {askResult.sourceNoteId && (
                      <button
                        type="button"
                        onClick={() => {
                          const match = notes.find(
                            (n) => String(n.id) === String(askResult.sourceNoteId)
                          );
                          if (match) handleOpenNote(match);
                        }}
                        className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-full text-[13px] font-medium border border-[var(--mori-border)] hover:bg-[var(--mori-surface-subtle)] text-[var(--mori-text)] transition-colors cursor-pointer mori-home-focus-ring"
                      >
                        <span>{askResult.sourceNoteTitle || "Open source note"}</span>
                        <ArrowForward className="!text-[14px]" />
                      </button>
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
                    aria-label={
                      copiedValue === "full-answer" ? "Copied answer" : "Copy answer"
                    }
                    className="w-11 h-11 rounded-full border border-[var(--mori-border)] text-[var(--mori-text-muted)] hover:text-[var(--mori-text)] hover:bg-[var(--mori-surface-subtle)] flex items-center justify-center transition-colors cursor-pointer mori-home-focus-ring"
                  >
                    {copiedValue === "full-answer" ? (
                      <Check className="!text-[16px]" />
                    ) : (
                      <ContentCopyOutlined className="!text-[15px]" />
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
                  className="w-11 h-11 rounded-full border border-[var(--mori-border)] text-[var(--mori-text-muted)] hover:text-[var(--mori-text)] hover:bg-[var(--mori-surface-subtle)] flex items-center justify-center transition-colors cursor-pointer mori-home-focus-ring"
                >
                  <Close className="!text-[17px]" />
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. Today: slim horizontal strip with thin top and bottom borders; grows when tasks exist */}
      <section
        aria-label="Today's tasks"
        className="w-full min-w-0 border-y border-[var(--mori-border)]"
      >
        <div className="py-1.5 sm:py-2 flex flex-nowrap items-center gap-x-3 sm:gap-x-4 min-h-[44px]">
          <div className="flex items-center gap-2 shrink-0">
            <h2 className="font-newsreader text-[17px] sm:text-[18px] font-medium tracking-[-0.015em] text-[var(--mori-text)] leading-none translate-y-[1px]">
              Today
            </h2>
            {mounted && totalTodayCount > 0 && (
              <span className="text-[12px] font-medium text-[var(--mori-text-muted)] tabular-nums leading-none">
                {doneTodayCount === totalTodayCount
                  ? `${totalTodayCount}/${totalTodayCount}`
                  : `${doneTodayCount}/${totalTodayCount}`}
              </span>
            )}
          </div>

          <form
            onSubmit={handleInlineAddTask}
            className="flex-1 min-w-0 flex items-center gap-1.5 sm:gap-2 min-h-[44px] sm:min-h-[34px]"
          >
            <Add
              aria-hidden="true"
              className="!text-[16px] text-[var(--mori-text-muted)] shrink-0"
            />
            <input
              ref={inlineTaskInputRef}
              type="text"
              value={inlineTaskInput}
              onChange={(e) => setInlineTaskInput(e.target.value)}
              placeholder="What’s one thing for today?"
              aria-label="Add task for today"
              className="flex-1 min-w-0 min-h-[44px] sm:min-h-[34px] bg-transparent text-[14px] leading-normal text-[var(--mori-text)] placeholder:text-[var(--mori-text-muted)] placeholder:truncate focus:outline-none"
            />
            {inlineTaskInput.trim().length > 0 && (
              <button
                type="submit"
                className="text-[12.5px] font-medium px-3.5 min-h-[34px] sm:min-h-[30px] rounded-full bg-[var(--mori-accent)] hover:bg-[var(--mori-accent-hover)] text-[var(--mori-accent-text)] cursor-pointer shrink-0 transition-colors mori-home-focus-ring"
              >
                Add
              </button>
            )}
          </form>

          <div className="flex items-center gap-2 shrink-0">
            {mounted && (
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
                    ? "Morning check-in"
                    : "Evening wind-down"
                }
                className="w-9 h-9 sm:w-8 sm:h-8 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] flex items-center justify-center transition-colors cursor-pointer shrink-0 mori-home-focus-ring"
              >
                {recommendedRitualMode === "morning" ? (
                  <WbSunnyOutlined className="!text-[16px] text-[#C98A2E]" />
                ) : (
                  <NightsStayOutlined className="!text-[16px] text-indigo-500 dark:text-indigo-300" />
                )}
              </button>
            )}
            <button
              ref={attachHapticRef}
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onNavigateTab("tasks");
              }}
              className="h-9 sm:h-8 px-3.5 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] inline-flex items-center justify-center gap-1.5 text-[12.5px] font-medium leading-none text-[var(--mori-text-muted)] hover:text-[var(--mori-text)] transition-colors cursor-pointer shrink-0 whitespace-nowrap mori-home-focus-ring"
            >
              <span>All tasks</span>
              <ArrowForward className="!text-[13px] shrink-0" />
            </button>
          </div>
        </div>

        {completionMoment && (
          <div
            key={completionMoment.tick}
            role="status"
            aria-live="polite"
            className="py-2.5 border-t border-[var(--mori-border)] flex items-center gap-2 text-[14px] font-medium text-[var(--mori-text)] animate-mori-home-fade-up motion-reduce:animate-none"
          >
            <span
              aria-hidden="true"
              className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[var(--mori-surface-subtle)] text-[var(--mori-text)] shrink-0"
            >
              <Check className="!text-[11px]" />
            </span>
            <span>{completionMoment.text}</span>
          </div>
        )}

        {!mounted || !isHydrated ? (
          <div
            className="py-3 border-t border-[var(--mori-border)] space-y-2.5"
            aria-busy="true"
            aria-label="Loading tasks"
          >
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 py-1 animate-pulse motion-reduce:animate-none"
              >
                <span className="w-5 h-5 rounded-full bg-[var(--mori-surface-subtle)] shrink-0" />
                <span className="h-3.5 w-1/2 rounded-full bg-[var(--mori-surface-subtle)]" />
              </div>
            ))}
          </div>
        ) : totalTodayCount > 0 ? (
          <div className="border-t border-[var(--mori-border)]">
            {pendingTodayTasks.length > 0 ? (
              <div className="divide-y divide-[var(--mori-border)]">
                {pendingTodayTasks.map((t) => renderTaskRow(t))}
              </div>
            ) : (
              <p className="py-3.5 text-[14.5px] text-[var(--mori-text-muted)] select-none">
                Desk cleared — enjoy the rest of your day.
              </p>
            )}

            {completedTodayTasks.length > 0 && (
              <div className="border-t border-[var(--mori-border)]">
                <button
                  type="button"
                  onClick={() => setShowCompletedToday((v) => !v)}
                  className="w-full min-h-[44px] py-2 flex items-center justify-between text-[13px] font-medium text-[var(--mori-text-muted)] hover:text-[var(--mori-text)] transition-colors cursor-pointer select-none mori-home-focus-ring rounded-[6px]"
                >
                  <span>{completedTodayTasks.length} completed</span>
                  <ExpandMoreRounded
                    className={`!text-[17px] transition-transform duration-200 motion-reduce:transition-none ${
                      showCompletedToday ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {showCompletedToday && (
                  <div className="divide-y divide-[var(--mori-border)] border-t border-[var(--mori-border)]">
                    {completedTodayTasks.map((t) => renderTaskRow(t))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* 4. Your notes: pinned first, then recent, 4 cards in responsive grid (min 190px, 16px gap) */}
      <section aria-label="Your notes" className="w-full min-w-0 flex flex-col">
        <div className="flex items-center justify-between gap-4 mb-3.5">
          <h2 className="font-newsreader text-[22px] font-medium tracking-[-0.02em] text-[var(--mori-text)] leading-none">
            Your notes
          </h2>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-new-note-trigger="true"
              onClick={handleNewNote}
              className="h-9 sm:h-8 px-3.5 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] inline-flex items-center justify-center gap-1 text-[12.5px] font-medium leading-none text-[var(--mori-text)] transition-colors cursor-pointer shrink-0 whitespace-nowrap mori-home-focus-ring"
            >
              <Add className="!text-[14px] shrink-0" />
              <span>New</span>
            </button>
            <button
              ref={attachHapticRef}
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onNavigateTab("notes");
              }}
              className="h-9 sm:h-8 px-3.5 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] inline-flex items-center justify-center gap-1.5 text-[12.5px] font-medium leading-none text-[var(--mori-text-muted)] hover:text-[var(--mori-text)] transition-colors cursor-pointer shrink-0 whitespace-nowrap mori-home-focus-ring"
            >
              <span>All notes</span>
              <ArrowForward className="!text-[13px] shrink-0" />
            </button>
          </div>
        </div>

        {!mounted || !isHydrated ? (
          <div
            className="grid gap-3 sm:gap-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
            aria-busy="true"
            aria-label="Loading notes"
          >
            {[0, 1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="min-h-[140px] rounded-[22px] sm:rounded-[24px] bg-[var(--mori-surface)] border border-[var(--mori-border)] animate-pulse motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : featuredNotes.length === 0 ? (
          <button
            type="button"
            onClick={handleNewNote}
            className="w-full min-h-[176px] rounded-[20px] p-5 border border-dashed border-[var(--mori-border-strong)] bg-[var(--mori-surface)] hover:bg-[var(--mori-surface-subtle)] flex flex-col justify-between items-start text-left transition-colors cursor-pointer mori-home-focus-ring"
          >
            <div>
              <p className="text-[16px] font-medium text-[var(--mori-text)]">
                Capture your first note
              </p>
              <p className="mt-1.5 text-[14px] text-[var(--mori-text-muted)] max-w-[440px]">
                Jot down an idea, save a helpful link, or pin something you want to keep close.
              </p>
            </div>
            <span className="mt-4 inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-full bg-[var(--mori-accent)] text-[var(--mori-accent-text)] text-[13.5px] font-medium">
              <Add className="!text-[16px]" />
              <span>Create a note</span>
            </span>
          </button>
        ) : (
          <div className="grid gap-3 sm:gap-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 items-start min-w-0">
            {featuredNotes.map((note) => {
              const idStr = String(note.id);
              const isPinned = Boolean(note.pinned);
              const isDragging = isPinned && draggingId === idStr;
              const isDragOver = isPinned && dragOverId === idStr;

              return (
                <div
                  key={idStr}
                  {...(isPinned ? getDragProps(note.id) : {})}
                  className={`min-w-0 transition-all duration-150 ${
                    isDragging ? "opacity-45 scale-[0.97]" : ""
                  } ${
                    isDragOver
                      ? "ring-2 ring-[var(--mori-focus)] rounded-[24px]"
                      : ""
                  }`}
                >
                  <Note
                    variant="home"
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
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Remaining recent notes: compact rows (title and date) in 2 columns, 1 on mobile */}
      {mounted && isHydrated && remainingRecentNotes.length > 0 && (
        <section
          aria-label="Remaining recent notes"
          className="w-full min-w-0 -mt-4 flex flex-col"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 min-w-0">
            {remainingRecentNotes.map((note) => {
              const idStr = String(note.id);
              const rowTitle = getNoteTitleForRow(note);
              const dateLabel = getNoteDisplayDate(note);
              return (
                <button
                  key={idStr}
                  type="button"
                  data-note-morph-id={idStr}
                  onClick={(e) => handleOpenNote(note, e.currentTarget)}
                  className="group w-full min-h-[44px] sm:min-h-[40px] py-2.5 flex items-center justify-between gap-4 border-b border-[var(--mori-border)] text-left hover:bg-[var(--mori-surface-subtle)]/70 px-2 -mx-2 rounded-[8px] transition-colors cursor-pointer mori-home-focus-ring min-w-0"
                >
                  <span className="text-[14px] font-medium text-[var(--mori-text)] truncate min-w-0 flex-1">
                    {rowTitle}
                  </span>
                  {dateLabel && (
                    <span className="text-[12.5px] font-normal text-[var(--mori-text-muted)] whitespace-nowrap shrink-0 tabular-nums">
                      {dateLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <GeminiSettingsDialog
        open={geminiSettingsOpen}
        onClose={() => setGeminiSettingsOpen(false)}
      />

      <DailyRitualDialog
        key={ritualKey}
        open={ritualOpen}
        initialMode={ritualInitialMode}
        onClose={() => setRitualOpen(false)}
        overdueTasks={overdueTasks}
        todayTasks={todayCardTasks}
        completedTodayTasks={completedTodayTasks}
        notesCapturedTodayCount={notesCapturedTodayCount}
        ritualState={ritualState}
        onMoveTask={handleMoveTaskFromRitual}
        onToggleTask={handleToggleTask}
        onDeleteTask={handleDeleteTask}
        onSaveRitual={handleSaveRitual}
        onUpdateMood={handleUpdateRitualMood}
        onSelectAnchorTask={handleSelectAnchorTask}
        onSaveAsNote={handleSaveRitualAsNote}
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
