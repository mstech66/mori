"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowForward,
  Add,
  CheckCircleOutlineRounded,
  ScheduleOutlined,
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
import { useSession } from "@/lib/auth-client";
import { generateUuid } from "@/lib/id";
import {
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
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import { playPencilScribbleSound } from "@/lib/sounds";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import {
  MasonryItemInput,
  useMasonryColumns,
} from "@/components/noteslist/useMasonryLayout";

interface HomeDashboardProps {
  onNavigateTab: (tab: ActiveTab) => void;
}

function pickGreeting(firstName: string, rand: number): string {
  const hour = new Date().getHours();
  const namePart = firstName ? `, ${firstName}` : "";

  const timeGreetings =
    hour >= 5 && hour < 12
      ? [
          `Good morning${namePart}`,
          `Fresh start today${namePart}`,
          `Morning${namePart} — ready to roll?`,
        ]
      : hour >= 12 && hour < 17
      ? [
          `Good afternoon${namePart}`,
          `Hope your day's flowing${namePart}`,
          `Midday check-in${namePart}`,
        ]
      : hour >= 17 && hour < 22
      ? [
          `Good evening${namePart}`,
          `Nice to see you${namePart}`,
          `Winding down nicely${namePart}`,
        ]
      : [
          `Late night thoughts${namePart}?`,
          `Quiet hours${namePart}`,
          `Burning the midnight oil${namePart}?`,
        ];

  const generalGreetings = [
    `Welcome back${namePart}`,
    `Good to see you${namePart}`,
    `What's on your mind${namePart}?`,
    `Ready when you are${namePart}`,
    `Here's your space${namePart}`,
  ];

  const pool = [...timeGreetings, ...generalGreetings];
  const index = Math.floor(rand * pool.length) % pool.length;
  return pool[index];
}

type CaptureMode = "task" | "note";

interface ParsedCapture {
  cleanTitle: string;
  tags: string[];
  section: TaskSection;
  dueDisplay: string;
  previewMeta: string;
}

const WEEKDAY_MAP: Record<string, { label: string; dayIndex: number }> = {
  sun: { label: "Sun", dayIndex: 0 },
  sunday: { label: "Sun", dayIndex: 0 },
  mon: { label: "Mon", dayIndex: 1 },
  monday: { label: "Mon", dayIndex: 1 },
  tue: { label: "Tue", dayIndex: 2 },
  tues: { label: "Tue", dayIndex: 2 },
  tuesday: { label: "Tue", dayIndex: 2 },
  wed: { label: "Wed", dayIndex: 3 },
  wednesday: { label: "Wed", dayIndex: 3 },
  thu: { label: "Thu", dayIndex: 4 },
  thur: { label: "Thu", dayIndex: 4 },
  thurs: { label: "Thu", dayIndex: 4 },
  thursday: { label: "Thu", dayIndex: 4 },
  fri: { label: "Fri", dayIndex: 5 },
  friday: { label: "Fri", dayIndex: 5 },
  sat: { label: "Sat", dayIndex: 6 },
  saturday: { label: "Sat", dayIndex: 6 },
};

function formatTimeMatch(hourRaw: string, minRaw: string | undefined, ampmRaw: string | undefined): string {
  let hour = parseInt(hourRaw, 10);
  const mins = minRaw ? minRaw.padStart(2, "0") : "";
  if (ampmRaw) {
    const period = ampmRaw.toUpperCase();
    if (hour > 12) hour = hour % 12 || 12;
    if (hour === 0) hour = 12;
    return mins && mins !== "00" ? `${hour}:${mins} ${period}` : `${hour} ${period}`;
  }
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return mins && mins !== "00" ? `${h12}:${mins} ${period}` : `${h12} ${period}`;
}

function parseQuickCapture(raw: string): ParsedCapture {
  const tags: string[] = [];
  let working = raw;

  // Extract #tags
  working = working.replace(/(^|\s)(#[a-zA-Z0-9_-]+)/g, (_, lead, tag) => {
    const lower = tag.toLowerCase();
    if (!tags.includes(lower)) tags.push(lower);
    return lead;
  });

  // Extract time like "11am", "11:30 pm", "17:00"
  let timeDisplay = "";
  working = working.replace(
    /\b(\d{1,2})(?::(\d{2}))?\s*([ap]m)\b/i,
    (_, h, m, ap) => {
      if (!timeDisplay) timeDisplay = formatTimeMatch(h, m, ap);
      return "";
    }
  );
  if (!timeDisplay) {
    working = working.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b/, (_, h, m) => {
      if (!timeDisplay) timeDisplay = formatTimeMatch(h, m, undefined);
      return "";
    });
  }

  // Extract day keyword
  let section: TaskSection = "today";
  let dayLabel = "";
  const todayIdx = new Date().getDay();

  working = working.replace(
    /\b(today|tomorrow|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i,
    (match) => {
      const lower = match.toLowerCase();
      if (lower === "today") {
        section = "today";
        dayLabel = "Today";
        return "";
      }
      if (lower === "tomorrow") {
        section = "this_week";
        dayLabel = "Tomorrow";
        return "";
      }
      const wd = WEEKDAY_MAP[lower];
      if (wd) {
        if (wd.dayIndex === todayIdx) {
          section = "today";
          dayLabel = "Today";
        } else {
          section = "this_week";
          dayLabel = wd.label;
        }
        return "";
      }
      return match;
    }
  );

  const cleanTitle = working.replace(/\s{2,}/g, " ").trim();

  let dueDisplay = "Today";
  if (section === "today") {
    dueDisplay = timeDisplay || "Today";
  } else if (dayLabel && timeDisplay) {
    dueDisplay = `${dayLabel} ${timeDisplay}`;
  } else {
    dueDisplay = dayLabel || timeDisplay || "This week";
  }

  const metaParts: string[] = [];
  if (section === "today" && !timeDisplay && !dayLabel) {
    metaParts.push("Today");
  } else {
    metaParts.push(dueDisplay);
  }
  if (tags.length > 0) {
    metaParts.push(tags.join(" "));
  }

  return {
    cleanTitle,
    tags,
    section,
    dueDisplay,
    previewMeta: metaParts.join(" · "),
  };
}

const getBoardColumnSnapshot = (): number => {
  if (typeof window === "undefined") return 3;
  const width = window.innerWidth;
  if (width >= 1024) return 3;
  if (width >= 640) return 3;
  return 2;
};

const getServerBoardColumns = (): number => 3;

const subscribeResize = (callback: () => void) => {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
};

const estimateNoteHeight = (note: NoteItem): number => {
  const isPhoto = note.type === "photo" || getNoteImages(note).length > 0;
  if (isPhoto) {
    const base = typeof note.photoHeight === "number" ? note.photoHeight : 190;
    const hasText = Boolean(note.title || note.content);
    return base + (hasText ? 80 : 24);
  }
  const contentLen = note.content?.length ?? 0;
  return 110 + Math.min(126, Math.floor(contentLen / 3)) + 24;
};

type BoardGridItem = MasonryItemInput & { note: NoteItem };

const HomeDashboard: React.FC<HomeDashboardProps> = ({ onNavigateTab }) => {
  const dispatch = useAppDispatch();
  const mounted = useMounted();
  const { data: session } = useSession();
  const [greetingSeed] = useState(() => Math.random());
  const tasks = useAppSelector((state) => state.tasks.tasks);
  const notes = useAppSelector((state) => state.notes.notes);

  const [captureInput, setCaptureInput] = useState("");
  const [mountTime] = useState(() => Date.now());
  const [captureMode, setCaptureMode] = useState<CaptureMode>("task");
  const [tasksCountVisible, setTasksCountVisible] = useState(true);
  const [notesCountVisible, setNotesCountVisible] = useState(true);
  const [tasksPillExpanded, setTasksPillExpanded] = useState(true);
  const [notesPillExpanded, setNotesPillExpanded] = useState(true);
  const [tasksPillHovered, setTasksPillHovered] = useState(false);
  const [notesPillHovered, setNotesPillHovered] = useState(false);
  const tasksTimerRef = useRef<number | null>(null);
  const notesTimerRef = useRef<number | null>(null);
  const tasksCollapseTimerRef = useRef<number | null>(null);
  const notesCollapseTimerRef = useRef<number | null>(null);
  const lastTasksTapRef = useRef<number>(0);
  const lastNotesTapRef = useRef<number>(0);
  const captureTextareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!mounted) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      setTasksCountVisible(false);
      setNotesCountVisible(false);
      setTasksPillExpanded(false);
      setNotesPillExpanded(false);
      return;
    }

    tasksTimerRef.current = window.setTimeout(() => {
      setTasksCountVisible(false);
    }, 900);
    notesTimerRef.current = window.setTimeout(() => {
      setNotesCountVisible(false);
    }, 1100);
    tasksCollapseTimerRef.current = window.setTimeout(() => {
      setTasksPillExpanded(false);
    }, 2600);
    notesCollapseTimerRef.current = window.setTimeout(() => {
      setNotesPillExpanded(false);
    }, 2900);

    return () => {
      if (tasksTimerRef.current) window.clearTimeout(tasksTimerRef.current);
      if (notesTimerRef.current) window.clearTimeout(notesTimerRef.current);
      if (tasksCollapseTimerRef.current) window.clearTimeout(tasksCollapseTimerRef.current);
      if (notesCollapseTimerRef.current) window.clearTimeout(notesCollapseTimerRef.current);
    };
  }, [mounted]);

  const replayMobileTasksCount = () => {
    if (tasksTimerRef.current) window.clearTimeout(tasksTimerRef.current);
    setTasksCountVisible(true);
    tasksTimerRef.current = window.setTimeout(() => {
      setTasksCountVisible(false);
    }, 1800);
  };

  const replayMobileNotesCount = () => {
    if (notesTimerRef.current) window.clearTimeout(notesTimerRef.current);
    setNotesCountVisible(true);
    notesTimerRef.current = window.setTimeout(() => {
      setNotesCountVisible(false);
    }, 1800);
  };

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
    ? new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        day: "numeric",
        month: "short",
      }).format(currentDate)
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
  const focusSettleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (focusSettleTimerRef.current) {
        window.clearTimeout(focusSettleTimerRef.current);
      }
    };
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

  const handleToggleFocusTask = () => {
    if (!focusTask) return;
    const willComplete = !focusTask.completed;
    triggerHaptic(willComplete ? "success" : "light");
    if (willComplete) {
      playPencilScribbleSound();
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

    return baseNotes.slice(0, 6);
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
    getBoardColumnSnapshot,
    getServerBoardColumns
  );
  const { columns, registerItem } = useMasonryColumns(masonryItems, columnCount);

  const parsed = useMemo(() => parseQuickCapture(captureInput), [captureInput]);

  const handleCaptureSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = captureInput.trim();
    if (!trimmed) return;

    if (captureMode === "task") {
      const title = parsed.cleanTitle || trimmed;
      dispatch(
        taskActions.addTask({
          title,
          section: parsed.section,
          tags: parsed.tags,
          dueDisplay: parsed.dueDisplay,
        })
      );
    } else {
      const now = Date.now();
      const content = parsed.cleanTitle || trimmed;
      dispatch(
        noteActions.addNote({
          id: generateUuid(),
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
    }

    setCaptureInput("");
  };

  const handleNewNote = () => {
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

  const firstName = session?.user?.name?.trim().split(/\s+/)[0] || "";
  const greeting =
    mounted && session?.user ? pickGreeting(firstName, greetingSeed) : null;

  return (
    <div
      id="view-home"
      role="tabpanel"
      aria-labelledby="tab-home"
      className="w-full max-w-[1280px] mx-auto px-5 sm:px-6 lg:px-8 pt-4 sm:pt-3 pb-24"
    >
      {/* Header Row: Date & Summary Counts */}
      <div className="flex flex-row items-end justify-between gap-2.5 mb-5">
        <div className="min-w-0">
          {greeting && (
            <p className="text-[13.5px] sm:text-[14px] font-normal tracking-[-0.005em] text-stone-500/90 dark:text-stone-400/90 mb-1 select-none animate-mori-fade-up truncate">
              {greeting}
            </p>
          )}
          <h1 className="text-[clamp(24px,6.6vw,28px)] sm:text-[36px] font-bold tracking-tight text-stone-900 dark:text-stone-100 leading-tight select-none whitespace-nowrap">
            {headerDateLabel}
          </h1>
        </div>
        {mounted && (
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 pb-0.5 sm:pb-1 select-none">
            <button
              type="button"
              onMouseEnter={() => setTasksPillHovered(true)}
              onMouseLeave={() => setTasksPillHovered(false)}
              onClick={() => {
                triggerHaptic("light");
                if (typeof window !== "undefined" && window.innerWidth < 640) {
                  const now = Date.now();
                  if (now - lastTasksTapRef.current < 320) {
                    lastTasksTapRef.current = 0;
                    if (tasksTimerRef.current) {
                      window.clearTimeout(tasksTimerRef.current);
                    }
                    setTasksCountVisible(false);
                    onNavigateTab("tasks");
                    return;
                  }
                  lastTasksTapRef.current = now;
                  replayMobileTasksCount();
                  return;
                }
                if (tasksTimerRef.current) {
                  window.clearTimeout(tasksTimerRef.current);
                }
                setTasksCountVisible(false);
                onNavigateTab("tasks");
              }}
              aria-label={
                pendingTodayCount === 0 && totalTodayCount > 0
                  ? "All caught up — double tap on mobile or click to view tasks"
                  : pendingTodayCount > 0
                  ? `${pendingTodayCount} ${pendingTodayCount === 1 ? "task" : "tasks"} left — double tap on mobile or click to view tasks`
                  : "Clear day — double tap on mobile or click to view tasks"
              }
              title={
                pendingTodayCount === 0 && totalTodayCount > 0
                  ? "All caught up"
                  : pendingTodayCount > 0
                  ? `${pendingTodayCount} ${pendingTodayCount === 1 ? "task" : "tasks"} left`
                  : "Clear day"
              }
              className={`touch-manipulation inline-flex items-center justify-center w-9 h-9 sm:w-auto sm:h-8 rounded-full text-[12.5px] font-medium border cursor-pointer overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none active:scale-[0.95] hover:brightness-[0.97] dark:hover:brightness-110 ${
                tasksPillExpanded
                  ? "sm:px-3.5 sm:gap-2"
                  : "sm:px-[7.5px] sm:gap-0"
              } ${
                pendingTodayCount === 0 && totalTodayCount > 0
                  ? "bg-emerald-100/75 text-emerald-900 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/45"
                  : pendingTodayCount > 0
                  ? "bg-[#cbe5fa]/70 text-stone-800 border-sky-200/70 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-800/45"
                  : "bg-stone-200/60 text-stone-700 border-stone-300/60 dark:bg-stone-800/70 dark:text-stone-300 dark:border-stone-700/60"
              }`}
            >
              {/* Animated count -> icon slot (mobile tap & desktop hover) */}
              <span className="relative w-full h-full sm:w-[15px] sm:h-[15px] flex items-center justify-center shrink-0 overflow-hidden">
                <span
                  className={`absolute inset-0 flex items-center justify-center text-[13px] sm:text-[12px] font-bold tabular-nums transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    tasksCountVisible || tasksPillHovered
                      ? "translate-y-0 opacity-100"
                      : "-translate-y-full opacity-0"
                  }`}
                >
                  {pendingTodayCount}
                </span>
                <span
                  className={`flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    tasksCountVisible || tasksPillHovered
                      ? "translate-y-full opacity-0"
                      : "translate-y-0 opacity-100"
                  }`}
                >
                  {pendingTodayCount === 0 && totalTodayCount > 0 ? (
                    <CheckCircleOutlineRounded className="!text-[18px] sm:!text-[15px] opacity-85" />
                  ) : pendingTodayCount > 0 ? (
                    <ScheduleOutlined className="!text-[18px] sm:!text-[15px] opacity-85" />
                  ) : (
                    <CheckCircleOutlineRounded className="!text-[18px] sm:!text-[15px] opacity-85" />
                  )}
                </span>
              </span>

              {/* Desktop: expanding pill label */}
              <span
                className={`hidden sm:inline-block overflow-hidden whitespace-nowrap leading-normal py-0.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                  tasksPillExpanded
                    ? "sm:max-w-[140px] sm:opacity-100"
                    : "sm:max-w-0 sm:opacity-0"
                }`}
              >
                {pendingTodayCount === 0 && totalTodayCount > 0
                  ? "All caught up"
                  : pendingTodayCount > 0
                  ? `${pendingTodayCount} ${pendingTodayCount === 1 ? "task" : "tasks"} left`
                  : "Clear day"}
              </span>
            </button>

            <button
              type="button"
              onMouseEnter={() => setNotesPillHovered(true)}
              onMouseLeave={() => setNotesPillHovered(false)}
              onClick={() => {
                triggerHaptic("light");
                if (typeof window !== "undefined" && window.innerWidth < 640) {
                  const now = Date.now();
                  if (now - lastNotesTapRef.current < 320) {
                    lastNotesTapRef.current = 0;
                    if (notesTimerRef.current) {
                      window.clearTimeout(notesTimerRef.current);
                    }
                    setNotesCountVisible(false);
                    onNavigateTab("notes");
                    return;
                  }
                  lastNotesTapRef.current = now;
                  replayMobileNotesCount();
                  return;
                }
                if (notesTimerRef.current) {
                  window.clearTimeout(notesTimerRef.current);
                }
                setNotesCountVisible(false);
                onNavigateTab("notes");
              }}
              aria-label={`${notes.length} ${notes.length === 1 ? "note" : "notes"} — double tap on mobile or click to view notes`}
              title={`${notes.length} ${notes.length === 1 ? "note" : "notes"}`}
              className={`touch-manipulation inline-flex items-center justify-center w-9 h-9 sm:w-auto sm:h-8 rounded-full text-[12.5px] font-medium bg-[#fbe89d]/65 text-stone-800 border border-amber-200/70 dark:bg-amber-950/35 dark:text-amber-200 dark:border-amber-800/45 cursor-pointer overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none active:scale-[0.95] hover:brightness-[0.97] dark:hover:brightness-110 ${
                notesPillExpanded
                  ? "sm:px-3.5 sm:gap-2"
                  : "sm:px-[7.5px] sm:gap-0"
              }`}
            >
              {/* Animated count -> icon slot (mobile tap & desktop hover) */}
              <span className="relative w-full h-full sm:w-[15px] sm:h-[15px] flex items-center justify-center shrink-0 overflow-hidden">
                <span
                  className={`absolute inset-0 flex items-center justify-center text-[13px] sm:text-[12px] font-bold tabular-nums transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    notesCountVisible || notesPillHovered
                      ? "translate-y-0 opacity-100"
                      : "-translate-y-full opacity-0"
                  }`}
                >
                  {notes.length}
                </span>
                <span
                  className={`flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    notesCountVisible || notesPillHovered
                      ? "translate-y-full opacity-0"
                      : "translate-y-0 opacity-100"
                  }`}
                >
                  <StickyNote2Outlined className="!text-[18px] sm:!text-[15px] opacity-85" />
                </span>
              </span>

              {/* Desktop: expanding pill label */}
              <span
                className={`hidden sm:inline-block overflow-hidden whitespace-nowrap leading-normal py-0.5 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                  notesPillExpanded
                    ? "sm:max-w-[120px] sm:opacity-100"
                    : "sm:max-w-0 sm:opacity-0"
                }`}
              >
                {notes.length} {notes.length === 1 ? "note" : "notes"}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Quick Capture Bar */}
      <form
        onSubmit={handleCaptureSubmit}
        className="w-full rounded-full bg-white dark:bg-stone-900 border border-stone-200/75 dark:border-stone-800 shadow-[0_2px_10px_rgba(0,0,0,0.035)] dark:shadow-none flex items-center gap-2 pl-4 sm:pl-5 pr-1.5 py-1.5 mb-6 sm:mb-7 transition-shadow focus-within:shadow-[0_4px_16px_rgba(0,0,0,0.06)] dark:focus-within:shadow-none"
      >
        <textarea
          ref={captureTextareaRef}
          rows={1}
          value={captureInput}
          onChange={(e) => setCaptureInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleCaptureSubmit();
            }
          }}
          placeholder="Add a task or note..."
          aria-label="Quick capture task or note"
          className="flex-1 min-w-0 resize-none overflow-y-auto max-h-[120px] bg-transparent py-1.5 text-[14.5px] sm:text-[15px] leading-snug text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
        />

        <div className="flex items-center gap-2 shrink-0">
          {captureInput.trim().length > 0 && (
            <button
              type="button"
              onClick={() =>
                setCaptureMode((prev) => (prev === "task" ? "note" : "task"))
              }
              title="Click to switch between Task and Note"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer select-none ${
                captureMode === "task"
                  ? "bg-[#e5f0da] text-[#2f5222] hover:bg-[#dae9cb] dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                  : "bg-[#fef3c7] text-amber-900 hover:bg-[#fde68a] dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
              }`}
            >
              <span aria-hidden="true" className="text-[11px]">
                ✦
              </span>
              <span className="hidden sm:inline">
                {captureMode === "task"
                  ? `Task · ${parsed.previewMeta}`
                  : `Note${parsed.tags.length > 0 ? ` · ${parsed.tags.join(" ")}` : " · Notes"}`}
              </span>
              <span className="sm:hidden">
                {captureMode === "task" ? "Task" : "Note"}
              </span>
            </button>
          )}

          <button
            type="submit"
            disabled={!captureInput.trim()}
            className="rounded-full bg-[#18181b] hover:bg-[#27272a] dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 px-4 sm:px-5 py-2 sm:py-2.5 text-[13.5px] sm:text-[14px] font-medium inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:bg-stone-200 disabled:text-stone-400 dark:disabled:bg-stone-800 dark:disabled:text-stone-500 disabled:cursor-not-allowed"
          >
            Add
          </button>
        </div>
      </form>

      {/* Main Two-Column Content */}
      <div className="flex flex-col lg:flex-row items-start gap-7">
        {/* Left Column: AI Focus + Today Tasks */}
        <div className="w-full lg:w-[340px] xl:w-[360px] shrink-0 flex flex-col gap-5">
          {/* Calm AI Focus Card */}
          {mounted && (
            <section
              aria-label="Your focus right now"
              className="w-full rounded-[22px] bg-[#efe9fb] dark:bg-[#241f31] border border-purple-950/[0.06] dark:border-purple-400/15 p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] text-stone-900 dark:text-purple-50"
            >
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-purple-950/80 dark:text-purple-200/90 mb-2 select-none">
                <span aria-hidden="true" className="text-purple-700 dark:text-purple-300">✦</span>
                <span>
                  {focusTask
                    ? "Your focus right now"
                    : totalTodayCount > 0 && doneTodayCount === totalTodayCount
                    ? "All caught up"
                    : "Calm slate"}
                </span>
              </div>

              {focusTask ? (
                <>
                  <h2 className="text-[17px] font-display font-bold leading-snug tracking-tight mb-1 text-stone-950 dark:text-stone-50">
                    {focusTask.section === "overdue"
                      ? "Clear this overdue task first"
                      : focusTask.section === "today"
                      ? "Start with one thing today"
                      : "Next up on your radar"}
                  </h2>
                  <p className="text-[12.5px] leading-relaxed text-stone-700/90 dark:text-purple-100/75 mb-3.5">
                    {pendingTaskCount === 1
                      ? "One task left — finishing this clears your plate."
                      : `${pendingTaskCount} tasks pending. Finishing this one first builds calm momentum.`}
                  </p>

                  <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white/80 dark:bg-black/25 border border-purple-950/[0.06] dark:border-white/10">
                    <TaskCheckbox
                      checked={focusTask.completed}
                      onToggle={handleToggleFocusTask}
                      isPastDue={isTaskOverdue(focusTask, currentDate) && !focusTask.completed}
                      ariaLabel={`Mark "${focusTask.title}" as ${
                        focusTask.completed ? "incomplete" : "complete"
                      }`}
                    />
                    <div className="min-w-0 flex-1 flex items-center justify-between gap-2.5">
                      <p className="min-w-0 flex-1 text-[13.5px] font-semibold leading-snug break-words">
                        <ScribbleText
                          struck={focusTask.completed}
                          onClick={handleToggleFocusTask}
                          className={`cursor-pointer ${
                            focusTask.completed
                              ? "text-stone-400 dark:text-stone-500"
                              : "text-stone-900 dark:text-stone-100"
                          }`}
                        >
                          {focusTask.title}
                        </ScribbleText>
                      </p>
                      {focusTask.dueDisplay && (
                        <span
                          className={`shrink-0 whitespace-nowrap text-[11.5px] ${
                            focusTask.completed
                              ? "text-stone-400 dark:text-stone-500"
                              : isTaskOverdue(focusTask, currentDate)
                              ? "text-[#c85a32] dark:text-[#f87171] font-medium"
                              : "text-stone-500 dark:text-stone-400"
                          }`}
                        >
                          {focusTask.dueDisplay}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              ) : totalTodayCount > 0 && doneTodayCount === totalTodayCount ? (
                <>
                  <h2 className="text-[17px] font-display font-bold leading-snug tracking-tight mb-1 text-stone-950 dark:text-stone-50">
                    Breathe easy — today is clear
                  </h2>
                  <p className="text-[12.5px] leading-relaxed text-stone-700/90 dark:text-purple-100/75">
                    You finished all {totalTodayCount}{" "}
                    {totalTodayCount === 1 ? "task" : "tasks"} scheduled for today.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-[17px] font-display font-bold leading-snug tracking-tight mb-1 text-stone-950 dark:text-stone-50">
                    Nothing urgent right now
                  </h2>
                  <p className="text-[12.5px] leading-relaxed text-stone-700/90 dark:text-purple-100/75">
                    Capture a thought or task above whenever you&apos;re ready.
                  </p>
                </>
              )}
            </section>
          )}

          <section
            aria-label="Today's tasks"
            className="w-full bg-white dark:bg-stone-900/90 rounded-[22px] border border-stone-200/75 dark:border-stone-800 p-5 shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
          >
          {/* Card Header */}
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-display font-bold tracking-tight text-stone-900 dark:text-stone-100">
              Today
            </h2>
            <span className="text-[12.5px] font-medium text-stone-500 dark:text-stone-400">
              {mounted ? `${doneTodayCount} of ${totalTodayCount} done` : "\u00A0"}
            </span>
          </div>

          {/* Progress Bar */}
          <div className="h-1 w-full rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden mt-3 mb-2">
            <div
              className="h-full rounded-full bg-[#5c9e47] dark:bg-emerald-500 transition-all duration-300 ease-out"
              style={{ width: `${mounted ? progressPct : 0}%` }}
            />
          </div>

          {/* Task List */}
          {!mounted ? (
            <div className="py-8 text-center text-[13px] text-stone-400">
              Loading tasks...
            </div>
          ) : todayCardTasks.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-[13px] text-stone-500 dark:text-stone-400">
                No tasks scheduled for today.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {todayCardTasks.map((task) => {
                const isPastDue =
                  isTaskOverdue(task, currentDate) && !task.completed;
                const completedDate = task.completedAt
                  ? new Date(task.completedAt)
                  : null;
                const completedLabel =
                  completedDate && !Number.isNaN(completedDate.getTime())
                    ? `Done ${formatUserTime(completedDate)}`
                    : "Done";

                const isNew =
                  typeof task.createdAt === "number" && task.createdAt > mountTime;

                return (
                  <div
                    key={task.id}
                    className={`py-3.5 sm:py-3 flex items-start gap-3.5 sm:gap-3 select-none rounded-xl ${
                      isNew ? "animate-mori-task-enter" : ""
                    }`}
                  >
                    <TaskCheckbox
                      checked={task.completed}
                      onToggle={() => {
                        triggerHaptic(task.completed ? "light" : "success");
                        if (!task.completed) {
                          playPencilScribbleSound();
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
                              ? "text-stone-400 dark:text-stone-500 font-medium"
                              : "text-stone-900 dark:text-stone-100 font-medium"
                          }`}
                        >
                          {task.title}
                        </ScribbleText>
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-tight">
                        <span
                          className={
                            task.completed
                              ? "text-stone-400 dark:text-stone-500"
                              : isPastDue
                              ? "text-[#c85a32] dark:text-[#f87171] font-medium"
                              : "text-stone-500 dark:text-stone-400"
                          }
                        >
                          {task.completed ? completedLabel : task.dueDisplay}
                        </span>

                        {Array.isArray(task.subtasks) && task.subtasks.length > 0 && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-[10.5px] font-medium text-stone-600 dark:text-stone-300">
                            {task.subtasks.filter((s) => s.completed).length}/{task.subtasks.length}
                          </span>
                        )}

                        {task.tags && task.tags.length > 0 && (
                          <span className="text-stone-500 dark:text-stone-400">
                            {task.tags
                              .map((t) => (t.startsWith("#") ? t : `#${t}`))
                              .join(" ")}
                          </span>
                        )}

                        {task.sourceNote && (
                          <button
                            type="button"
                            onClick={() => handleSourceNoteClick(task.sourceNote!)}
                            className="text-[#8a7c45] dark:text-amber-400/80 hover:underline cursor-pointer"
                          >
                            from {task.sourceNote}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer: All tasks -> */}
          <button
            ref={attachHapticRef}
            type="button"
            onClick={() => {
              triggerHaptic("light");
              onNavigateTab("tasks");
            }}
            className="w-full flex items-center justify-between pt-3.5 mt-1 border-t border-stone-100 dark:border-stone-800/80 text-[13px] font-semibold text-stone-800 dark:text-stone-200 hover:text-stone-950 dark:hover:text-white transition-colors cursor-pointer group"
          >
            <span>All tasks</span>
            <ArrowForward className="!text-[16px] text-stone-500 group-hover:translate-x-0.5 transition-transform" />
          </button>
        </section>
        </div>

        {/* Right Column: On Your Desk (Notes Masonry) */}
        <section aria-label="On your desk" className="flex-1 min-w-0 w-full">
          {/* Header with All notes link */}
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="text-[18px] font-display font-bold tracking-tight text-stone-900 dark:text-stone-100">
              On your desk
            </h2>

            <button
              ref={attachHapticRef}
              type="button"
              onClick={() => {
                triggerHaptic("light");
                onNavigateTab("notes");
              }}
              className="inline-flex items-center gap-1 text-[13px] font-semibold text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors cursor-pointer group"
            >
              <span>All notes</span>
              <ArrowForward className="!text-[15px] group-hover:translate-x-0.5 transition-transform" />
            </button>
          </div>

          {/* Notes Masonry Grid */}
          {mounted && deskNotes.length === 0 ? (
            <div className="w-full min-h-[180px] rounded-[18px] border-[1.5px] border-dashed border-stone-300 dark:border-stone-700 bg-[#ebece5]/60 dark:bg-stone-800/30 p-6 flex flex-col items-center justify-center text-center">
              <p className="text-[13.5px] font-medium text-stone-600 dark:text-stone-400 mb-2">
                No notes yet.
              </p>
              <button
                type="button"
                onClick={handleNewNote}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 text-[12.5px] font-semibold cursor-pointer hover:opacity-90 transition-opacity"
              >
                <Add className="!text-[16px]" />
                <span>New note</span>
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-3 sm:gap-4">
              {columns.map((columnItems, colIndex) => (
                <div key={colIndex} className="flex-1 min-w-0 flex flex-col gap-3 sm:gap-4">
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
                            ? "ring-2 ring-stone-900/35 dark:ring-white/45 rounded-[24px]"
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
        </section>
      </div>
    </div>
  );
};

export default HomeDashboard;
