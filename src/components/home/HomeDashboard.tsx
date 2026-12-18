"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowForward,
  Add,
  Check,
  CheckCircleOutlineRounded,
  Close,
  ContentCopyOutlined,
  KeyboardVoiceRounded,
  NightsStayOutlined,
  ScheduleOutlined,
  StickyNote2Outlined,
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
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import { playPencilScribbleSound } from "@/lib/sounds";
import { triggerAllDoneCelebration } from "@/lib/celebration";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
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
import {
  loadTodayRitualState,
  markRitualDone,
  DailyRitualState,
} from "@/lib/dailyRitual";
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

type CaptureMode = "task" | "note" | "ask";

const IDLE_CAPTURE_PROMPTS = [
  "Add a task...",
  "Add a note...",
  "Ask a question...",
] as const;

const QUESTION_STARTERS = new Set([
  "what", "whats", "when", "whens", "where", "wheres", "who", "whos",
  "whom", "whose", "why", "whys", "how", "hows", "which",
  "did", "do", "does", "is", "are", "was", "were", "can", "could",
  "will", "would", "should", "tell", "summarize", "explain", "list",
  "show", "find", "give", "any", "have",
]);

function looksLikeQuestion(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.endsWith("?")) return true;
  const words = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const firstWord = words[0]
      .replace(/n['’]t$/, "")
      .replace(/['’](s|re|ve|ll|d|m)$/, "");
    if (QUESTION_STARTERS.has(firstWord)) return true;
  }
  return false;
}

function InlineCopyButton({
  value,
  copyKey,
  copiedValue,
  onCopy,
}: {
  value: string;
  copyKey: string;
  copiedValue: string | null;
  onCopy: (value: string, key: string) => void;
}) {
  const isCopied = copiedValue === copyKey;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCopy(value, copyKey);
      }}
      aria-label={isCopied ? "Copied" : `Copy ${value}`}
      title={isCopied ? "Copied!" : `Copy "${value}"`}
      className={`inline-flex items-center justify-center w-5 h-5 ml-1 rounded-md align-middle transition-colors cursor-pointer ${
        isCopied
          ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
          : "bg-black/[0.06] hover:bg-black/[0.12] dark:bg-white/10 dark:hover:bg-white/20 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white"
      }`}
    >
      {isCopied ? (
        <Check className="!text-[11px]" />
      ) : (
        <ContentCopyOutlined className="!text-[11px]" />
      )}
    </button>
  );
}

function renderInlineWithLinks(
  text: string,
  keyPrefix: string,
  copiedValue: string | null,
  onCopy: (value: string, key: string) => void
): React.ReactNode {
  const segments = parseTextWithLinks(text);
  return segments.map((seg, idx) =>
    seg.type === "link" ? (
      <span key={`${keyPrefix}-${idx}`} className="inline">
        <a
          href={seg.href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 text-purple-700 dark:text-purple-300 hover:opacity-80 break-all"
        >
          {seg.value}
        </a>
        <InlineCopyButton
          value={seg.href}
          copyKey={`link-${keyPrefix}-${idx}`}
          copiedValue={copiedValue}
          onCopy={onCopy}
        />
      </span>
    ) : (
      <React.Fragment key={`${keyPrefix}-${idx}`}>{seg.value}</React.Fragment>
    )
  );
}

function renderFormattedAnswer(
  text: string,
  copiedValue: string | null,
  onCopy: (value: string, key: string) => void
): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      const inner = part.slice(2, -2);
      const hasLink = parseTextWithLinks(inner).some((s) => s.type === "link");
      if (hasLink) {
        return (
          <strong
            key={idx}
            className="font-semibold text-stone-950 dark:text-white"
          >
            {renderInlineWithLinks(inner, `b-${idx}`, copiedValue, onCopy)}
          </strong>
        );
      }
      const cleanCopy = inner.trim().replace(/[.,;:!?]+$/, "").trim();
      return (
        <span key={idx} className="inline">
          <strong className="font-semibold text-stone-950 dark:text-white">
            {inner}
          </strong>
          {cleanCopy && (
            <InlineCopyButton
              value={cleanCopy}
              copyKey={`bold-${idx}`}
              copiedValue={copiedValue}
              onCopy={onCopy}
            />
          )}
        </span>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      const code = part.slice(1, -1);
      return (
        <span key={idx} className="inline">
          <code className="font-mono text-[0.9em] px-1.5 py-0.5 rounded-md bg-black/[0.07] dark:bg-white/12 text-stone-900 dark:text-stone-100">
            {code}
          </code>
          <InlineCopyButton
            value={code}
            copyKey={`code-${idx}`}
            copiedValue={copiedValue}
            onCopy={onCopy}
          />
        </span>
      );
    }
    return (
      <React.Fragment key={idx}>
        {renderInlineWithLinks(part, `t-${idx}`, copiedValue, onCopy)}
      </React.Fragment>
    );
  });
}

interface ParsedCapture {
  cleanTitle: string;
  tags: string[];
  section: TaskSection;
  dueDisplay: string;
  recurrence: TaskRecurrence | null;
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

  // Extract recurrence keywords ("every day", "everyday", "daily", "every weekday", "weekdays", "every week", "weekly", "every month", "monthly")
  let recurrence: TaskRecurrence | null = null;
  working = working.replace(
    /\b(every\s+weekday|weekdays|every\s*day|daily|every\s+week|weekly|every\s+month|monthly)\b/i,
    (match) => {
      if (recurrence) return match;
      const lower = match.toLowerCase().replace(/\s+/g, " ");
      if (lower === "every weekday" || lower === "weekdays") {
        recurrence = "weekdays";
      } else if (lower === "every day" || lower === "everyday" || lower === "daily") {
        recurrence = "daily";
      } else if (lower === "every week" || lower === "weekly") {
        recurrence = "weekly";
      } else if (lower === "every month" || lower === "monthly") {
        recurrence = "monthly";
      }
      return "";
    }
  );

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
  if (recurrence) {
    metaParts.push(`↻ ${RECURRENCE_LABELS[recurrence]}`);
  }
  if (tags.length > 0) {
    metaParts.push(tags.join(" "));
  }

  return {
    cleanTitle,
    tags,
    section,
    dueDisplay,
    recurrence,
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
  const [idlePromptIndex, setIdlePromptIndex] = useState(0);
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
  const copiedTimerRef = useRef<number | null>(null);
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);
  const askAbortRef = useRef<AbortController | null>(null);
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
    if (captureInput.length > 0) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setIdlePromptIndex((prev) => (prev + 1) % IDLE_CAPTURE_PROMPTS.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, [captureInput]);

  useEffect(() => {
    const handleFocusCapture = () => {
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
  const [ritualOpen, setRitualOpen] = useState(false);
  const [ritualInitialMode, setRitualInitialMode] = useState<RitualMode>("morning");
  const [ritualKey, setRitualKey] = useState(0);
  const [ritualOverride, setRitualOverride] =
    useState<DailyRitualState | null>(null);
  const ritualState = useMemo(
    () => (mounted ? ritualOverride ?? loadTodayRitualState() : null),
    [mounted, ritualOverride]
  );

  useEffect(() => {
    return () => {
      askAbortRef.current?.abort();
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
      }
      if (focusSettleTimerRef.current) {
        window.clearTimeout(focusSettleTimerRef.current);
      }
    };
  }, []);

  const handleCopyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      triggerHaptic("light");
      setCopiedValue(key);
      if (copiedTimerRef.current) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedValue(null);
      }, 1800);
    } catch {
      // Clipboard API may be unavailable
    }
  };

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
    const startOfDay = new Date(
      currentDate.getFullYear(),
      currentDate.getMonth(),
      currentDate.getDate()
    ).getTime();
    return notes.filter((n) => (n.createdAt ?? 0) >= startOfDay).length;
  }, [notes, currentDate]);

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

  const handleSaveRitualReflection = (kind: RitualMode, content: string) => {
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

  const handleCompleteRitual = (kind: RitualMode) => {
    setRitualOverride(markRitualDone(kind));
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
    setManualModeOverride(false);
    setCaptureMode("task");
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
      className="w-full max-w-[1360px] mx-auto px-5 sm:px-6 lg:px-8 pt-4 sm:pt-3 pb-24"
    >
      {/* Top Liquid Glass Hero: Greeting, Date & Quick Capture */}
      <section
        aria-label="Daily overview and quick capture"
        className="w-full mori-liquid-glass rounded-[28px] p-5 sm:p-6 mb-6"
      >
        {/* Header Row: Date & Summary Counts */}
        <div className="flex flex-row items-end justify-between gap-4 sm:gap-6 mb-4 sm:mb-5">
        <div className="min-w-0">
          {greeting && (
            <p
              key={greeting}
              className="text-[13.5px] sm:text-[14px] font-normal tracking-[-0.005em] text-stone-500/90 dark:text-stone-400/90 mb-1 select-none animate-mori-calm-greet truncate"
            >
              {greeting}
            </p>
          )}
          <h1 className="text-[clamp(21px,5.6vw,26px)] sm:text-[36px] font-bold tracking-tight text-stone-900 dark:text-stone-100 leading-tight select-none whitespace-nowrap">
            {headerDateLabel}
          </h1>
        </div>
        {mounted && (
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 pb-0.5 sm:pb-1 select-none">
            <button
              type="button"
              onClick={() => handleOpenRitual(recommendedRitualMode)}
              title={
                recommendedRitualMode === "morning"
                  ? "Morning kickoff — triage & set today's focus"
                  : "Evening wind-down — review wins & roll remaining"
              }
              aria-label={
                recommendedRitualMode === "morning"
                  ? "Open morning kickoff"
                  : "Open evening wind-down"
              }
              className={`touch-manipulation inline-flex items-center justify-center gap-1.5 h-9 sm:h-8 px-2.5 sm:px-3 rounded-full text-[12px] font-medium border backdrop-blur-2xl backdrop-saturate-150 cursor-pointer transition-all duration-200 active:scale-[0.96] ${
                recommendedRitualMode === "morning"
                  ? overdueTasks.length > 0 && !ritualState?.morningDone
                    ? "bg-amber-200/55 border-amber-500/25 text-amber-950 dark:bg-amber-400/15 dark:border-amber-300/25 dark:text-amber-200 dark:hover:bg-amber-400/20"
                    : "bg-white/45 border-black/[0.06] text-stone-700 hover:bg-white/75 dark:bg-white/10 dark:border-white/[0.09] dark:text-stone-200 dark:hover:bg-white/15"
                  : "bg-indigo-200/45 border-indigo-500/20 text-indigo-950 dark:bg-indigo-400/15 dark:border-indigo-300/20 dark:text-indigo-200 dark:hover:bg-indigo-400/20"
              }`}
            >
              {recommendedRitualMode === "morning" ? (
                <WbSunnyOutlined className="!text-[15px] text-amber-600 dark:text-amber-300" />
              ) : (
                <NightsStayOutlined className="!text-[15px] text-indigo-600 dark:text-indigo-300" />
              )}
              <span className="hidden sm:inline">
                {recommendedRitualMode === "morning" ? "Kickoff" : "Wind down"}
              </span>
              {recommendedRitualMode === "morning" &&
                overdueTasks.length > 0 &&
                !ritualState?.morningDone && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10.5px] font-bold bg-amber-600/15 dark:bg-amber-300/20">
                    {overdueTasks.length}
                  </span>
                )}
            </button>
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
              className={`touch-manipulation inline-flex items-center justify-center w-9 h-9 sm:h-8 rounded-full text-[12.5px] font-medium border border-black/[0.06] dark:border-white/[0.09] backdrop-blur-2xl backdrop-saturate-150 cursor-pointer overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none active:scale-[0.95] hover:brightness-[0.98] dark:hover:brightness-110 ${
                tasksPillExpanded
                  ? "sm:w-auto sm:px-3.5 sm:gap-2"
                  : "sm:w-8 sm:px-0 sm:gap-0"
              } ${
                pendingTodayCount === 0 && totalTodayCount > 0
                  ? "bg-emerald-200/38 text-emerald-950 dark:bg-emerald-400/15 dark:text-emerald-200"
                  : pendingTodayCount > 0
                  ? "bg-[#cbe5fa]/42 text-stone-800 dark:bg-sky-400/15 dark:text-sky-200"
                  : "bg-white/40 text-stone-700 dark:bg-white/10 dark:text-stone-200"
              }`}
            >
              {/* Animated count -> icon slot (mobile tap & desktop hover) */}
              <span className="relative w-full h-full sm:w-4 sm:h-4 flex items-center justify-center shrink-0 overflow-hidden">
                <span
                  className={`absolute inset-0 flex items-center justify-center text-[13px] sm:text-[12px] font-bold tabular-nums leading-none transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    tasksCountVisible || tasksPillHovered
                      ? "translate-y-0 opacity-100"
                      : "-translate-y-full opacity-0"
                  }`}
                >
                  {pendingTodayCount}
                </span>
                <span
                  className={`absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    tasksCountVisible || tasksPillHovered
                      ? "translate-y-full opacity-0"
                      : "translate-y-0 opacity-100"
                  }`}
                >
                  {pendingTodayCount === 0 && totalTodayCount > 0 ? (
                    <CheckCircleOutlineRounded className="!block !text-[18px] sm:!text-[16px] opacity-85" />
                  ) : pendingTodayCount > 0 ? (
                    <ScheduleOutlined className="!block !text-[18px] sm:!text-[16px] opacity-85" />
                  ) : (
                    <CheckCircleOutlineRounded className="!block !text-[18px] sm:!text-[16px] opacity-85" />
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
              className={`touch-manipulation inline-flex items-center justify-center w-9 h-9 sm:h-8 rounded-full text-[12.5px] font-medium bg-[#fbe89d]/42 text-stone-800 border border-black/[0.06] dark:bg-amber-400/15 dark:text-amber-200 dark:border-white/[0.09] backdrop-blur-2xl backdrop-saturate-150 cursor-pointer overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none active:scale-[0.95] hover:brightness-[0.98] dark:hover:brightness-110 ${
                notesPillExpanded
                  ? "sm:w-auto sm:px-3.5 sm:gap-2"
                  : "sm:w-8 sm:px-0 sm:gap-0"
              }`}
            >
              {/* Animated count -> icon slot (mobile tap & desktop hover) */}
              <span className="relative w-full h-full sm:w-4 sm:h-4 flex items-center justify-center shrink-0 overflow-hidden">
                <span
                  className={`absolute inset-0 flex items-center justify-center text-[13px] sm:text-[12px] font-bold tabular-nums leading-none transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    notesCountVisible || notesPillHovered
                      ? "translate-y-0 opacity-100"
                      : "-translate-y-full opacity-0"
                  }`}
                >
                  {notes.length}
                </span>
                <span
                  className={`absolute inset-0 flex items-center justify-center transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                    notesCountVisible || notesPillHovered
                      ? "translate-y-full opacity-0"
                      : "translate-y-0 opacity-100"
                  }`}
                >
                  <StickyNote2Outlined className="!block !text-[18px] sm:!text-[16px] opacity-85" />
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
        className="w-full rounded-full bg-white/60 dark:bg-white/[0.06] shadow-[inset_0_1px_2px_rgba(24,24,27,0.04)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)] flex items-center gap-2 pl-4 sm:pl-5 pr-1.5 py-1.5 transition-colors focus-within:bg-white/80 dark:focus-within:bg-white/[0.09]"
      >
        <div className="relative flex-1 min-w-0 flex items-center">
          {!captureInput && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center overflow-hidden select-none text-[14.5px] sm:text-[15px] leading-snug text-stone-400 dark:text-stone-500"
            >
              <span className="inline-grid items-center overflow-hidden">
                {IDLE_CAPTURE_PROMPTS.map((prompt, idx) => {
                  const isActive = idx === idlePromptIndex;
                  const isPrev =
                    idx ===
                    (idlePromptIndex - 1 + IDLE_CAPTURE_PROMPTS.length) %
                      IDLE_CAPTURE_PROMPTS.length;
                  return (
                    <span
                      key={prompt}
                      className={`col-start-1 row-start-1 whitespace-nowrap truncate transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                        isActive
                          ? "opacity-100 translate-y-0 blur-0"
                          : isPrev
                          ? "opacity-0 -translate-y-2.5 blur-[1px]"
                          : "opacity-0 translate-y-2.5 blur-[1px]"
                      }`}
                    >
                      {prompt}
                    </span>
                  );
                })}
              </span>
            </span>
          )}
          <textarea
            ref={captureTextareaRef}
            rows={1}
            value={captureInput}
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
            aria-label="Add a task, note, or ask a question"
            className="w-full min-w-0 resize-none overflow-y-auto max-h-[120px] bg-transparent py-1.5 text-[14.5px] sm:text-[15px] leading-snug text-stone-900 dark:text-stone-100 focus:outline-none"
          />
        </div>

        <div className="flex items-center shrink-0">
          {!captureInput.trim() && (
            <>
              <kbd
                aria-hidden="true"
                title="Press / to focus"
                className="hidden sm:inline-flex items-center justify-center w-[22px] h-[22px] rounded-md border border-stone-200/90 dark:border-white/[0.1] bg-stone-100/80 dark:bg-white/[0.05] text-[11px] font-medium text-stone-400 dark:text-stone-500 select-none shrink-0"
              >
                /
              </kbd>
              <span
                aria-hidden="true"
                className="hidden sm:block w-px h-4 mx-2 bg-stone-200/90 dark:bg-white/[0.08] shrink-0"
              />
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  window.dispatchEvent(new CustomEvent(MORI_VOICE_CAPTURE_EVENT));
                }}
                aria-label="Speak to create a note or tasks"
                title="Voice capture (V)"
                className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 mr-1.5 rounded-full text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100 hover:bg-stone-900/[0.06] dark:hover:bg-white/[0.09] active:scale-[0.95] transition-all cursor-pointer shrink-0"
              >
                <KeyboardVoiceRounded className="!text-[19px]" />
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
            className={`inline-flex items-center gap-1.5 py-1 rounded-full text-[12px] font-medium whitespace-nowrap overflow-hidden transition-[max-width,padding,margin,opacity,transform,background-color,color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none cursor-pointer select-none ${
              captureInput.trim().length > 0
                ? "max-w-[260px] px-3 mr-2 opacity-100 translate-x-0"
                : "max-w-0 px-0 mr-0 opacity-0 translate-x-1.5 pointer-events-none"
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
              className={`text-[11px] inline-block shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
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
              : idlePromptIndex === 2
              ? "ask"
              : "add";

            return (
              <button
                type="submit"
                disabled={!captureInput.trim() || askLoading}
                className="rounded-full bg-[#18181b] hover:bg-[#27272a] dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 border border-transparent px-4 sm:px-5 py-2 sm:py-2.5 text-[13.5px] sm:text-[14px] font-medium inline-flex items-center justify-center shrink-0 transition-all duration-200 cursor-pointer disabled:bg-stone-900/[0.045] disabled:text-stone-400/85 disabled:border-stone-900/[0.06] disabled:shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] dark:disabled:bg-white/[0.06] dark:disabled:text-stone-500 dark:disabled:border-white/[0.08] dark:disabled:shadow-none disabled:cursor-not-allowed"
              >
                <span className="inline-grid items-center justify-items-center overflow-hidden">
                  <span
                    aria-hidden={activeAction !== "add"}
                    className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      activeAction === "add"
                        ? "opacity-100 translate-y-0 blur-0"
                        : "opacity-0 -translate-y-2 blur-[1px] pointer-events-none"
                    }`}
                  >
                    Add
                  </span>
                  <span
                    aria-hidden={activeAction !== "ask"}
                    className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      activeAction === "ask"
                        ? "opacity-100 translate-y-0 blur-0"
                        : "opacity-0 translate-y-2 blur-[1px] pointer-events-none"
                    }`}
                  >
                    Ask
                  </span>
                  <span
                    aria-hidden={activeAction !== "asking"}
                    className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      activeAction === "asking"
                        ? "opacity-100 translate-y-0 blur-0"
                        : "opacity-0 translate-y-2 blur-[1px] pointer-events-none"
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

      <div
        aria-hidden={!(askLoading || askResult || askError)}
        className={`w-full grid transition-[grid-template-rows,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          askLoading || askResult || askError
            ? "grid-rows-[1fr] opacity-100 translate-y-0 mt-3"
            : "grid-rows-[0fr] opacity-0 -translate-y-1.5 mt-0 pointer-events-none"
        }`}
      >
        <div className="overflow-hidden">
          <div className="rounded-2xl bg-white/65 dark:bg-white/[0.07] border border-black/[0.06] dark:border-white/[0.1] px-4 py-3 text-[13.5px] text-stone-800 dark:text-stone-200">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-purple-800 dark:text-purple-300 mb-1 select-none">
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
                      className="text-[12px] font-semibold underline underline-offset-2 text-purple-800 dark:text-purple-300 hover:opacity-80 cursor-pointer"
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
                      (val, key) => void handleCopyText(val, key)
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/15 text-stone-800 dark:text-stone-100 transition-colors cursor-pointer"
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
                  className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                    copiedValue === "full-answer"
                      ? "text-emerald-600 dark:text-emerald-300 bg-emerald-500/15"
                      : "text-stone-500 hover:text-stone-800 hover:bg-black/[0.06] dark:text-stone-400 dark:hover:text-white dark:hover:bg-white/10"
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
                className="w-6 h-6 rounded-full flex items-center justify-center text-stone-500 hover:text-stone-800 hover:bg-black/[0.06] dark:text-stone-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Close className="!text-[15px]" />
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>
      </section>

      {/* Main Two-Column Content */}
      <div className="flex flex-col lg:flex-row items-start gap-6 lg:gap-8">
        {/* Left Column: Unified Focus + Today Panel (Liquid Glass) */}
        <section
          aria-label="Focus and today's tasks"
          className="w-full lg:w-[320px] xl:w-[360px] shrink-0 mori-liquid-glass rounded-[28px] p-5 sm:p-6 flex flex-col text-stone-900 dark:text-stone-50"
        >
          {mounted && (
            <div className="pb-4 mb-4 border-b border-stone-900/[0.06] dark:border-white/[0.08]">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-purple-950/75 dark:text-purple-200/90 mb-1.5 select-none">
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
                  <p className="text-[12.5px] leading-relaxed text-stone-700/90 dark:text-stone-300/85 mb-3">
                    {pendingTaskCount === 1
                      ? "One task left — finishing this clears your plate."
                      : `${pendingTaskCount} tasks pending. Finishing this one first builds calm momentum.`}
                  </p>

                  <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-2xl bg-white/70 dark:bg-white/[0.06] border border-stone-900/[0.06] dark:border-white/[0.06]">
                    <TaskCheckbox
                      checked={focusTask.completed}
                      onToggle={handleToggleFocusTask}
                      isPastDue={isTaskOverdue(focusTask, currentDate) && !focusTask.completed}
                      ariaLabel={`Mark "${focusTask.title}" as ${
                        focusTask.completed ? "incomplete" : "complete"
                      }`}
                      className="mt-0.5"
                    />
                    <p
                      className="min-w-0 flex-1 break-words text-[13.5px] font-semibold leading-snug"
                    >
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
                        className={`shrink-0 whitespace-nowrap text-[11.5px] leading-snug mt-0.5 ${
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
                </>
              ) : totalTodayCount > 0 && doneTodayCount === totalTodayCount ? (
                <>
                  <h2 className="text-[17px] font-display font-bold leading-snug tracking-tight mb-1 text-stone-950 dark:text-stone-50">
                    Breathe easy — today is clear
                  </h2>
                  <p className="text-[12.5px] leading-relaxed text-stone-700/90 dark:text-stone-300/85">
                    You finished all {totalTodayCount}{" "}
                    {totalTodayCount === 1 ? "task" : "tasks"} scheduled for today.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-[17px] font-display font-bold leading-snug tracking-tight mb-1 text-stone-950 dark:text-stone-50">
                    Nothing urgent right now
                  </h2>
                  <p className="text-[12.5px] leading-relaxed text-stone-700/90 dark:text-stone-300/85">
                    Capture a thought or task above whenever you&apos;re ready.
                  </p>
                </>
              )}
            </div>
          )}

          {/* Today Tasks */}
          <div className="flex flex-col">
          {/* Section Header */}
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-display font-bold tracking-tight text-stone-900 dark:text-stone-100">
              Today
            </h2>
            {mounted ? (
              totalTodayCount > 0 && doneTodayCount === totalTodayCount ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#5c9e47]/10 dark:bg-emerald-500/18 border border-[#5c9e47]/20 dark:border-emerald-400/25 text-[11.5px] font-semibold text-[#4a8538] dark:text-emerald-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#5c9e47] dark:bg-emerald-400" />
                  All {totalTodayCount} done
                </span>
              ) : (
                <span className="text-[12.5px] font-medium text-stone-500 dark:text-stone-400">
                  {`${doneTodayCount} of ${totalTodayCount} done`}
                </span>
              )
            ) : (
              <span className="text-[12.5px] font-medium text-stone-500 dark:text-stone-400">
                {"\u00A0"}
              </span>
            )}
          </div>

          {/* Progress Bar */}
          <div className="h-1.5 w-full rounded-full bg-stone-900/[0.06] dark:bg-white/[0.08] overflow-hidden mt-3 mb-2">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${
                mounted && totalTodayCount > 0 && doneTodayCount === totalTodayCount
                  ? "bg-gradient-to-r from-[#5c9e47] to-emerald-400 dark:from-emerald-500 dark:to-teal-400 shadow-[0_0_12px_rgba(92,158,71,0.45)]"
                  : "bg-[#5c9e47] dark:bg-emerald-500"
              }`}
              style={{ width: `${mounted ? progressPct : 0}%` }}
            />
          </div>

          {mounted &&
            totalTodayCount > 0 &&
            doneTodayCount === totalTodayCount &&
            overdueTasks.length === 0 && (
              <div className="pt-1 pb-2 flex items-center gap-2 text-[12px] font-medium text-[#4a8538] dark:text-emerald-300/90 animate-mori-fade-up select-none">
                <svg
                  viewBox="0 0 16 16"
                  fill="currentColor"
                  aria-hidden="true"
                  className="w-3.5 h-3.5 shrink-0 opacity-90"
                >
                  <path d="M8 0.8C8.35 4.4 11.6 7.65 15.2 8C11.6 8.35 8.35 11.6 8 15.2C7.65 11.6 4.4 8.35 0.8 8C4.4 7.65 7.65 4.4 8 0.8Z" />
                </svg>
                <span>Desk cleared — go enjoy the rest of your day.</span>
              </div>
            )}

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
          ) : remainingTodayCardTasks.length === 0 ? null : (
            <div className="divide-y divide-stone-900/[0.06] dark:divide-white/[0.08]">
              {remainingTodayCardTasks.map((task) => {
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
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.08] text-[10.5px] font-medium text-stone-600 dark:text-stone-300">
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
            className="w-full flex items-center justify-between pt-3.5 mt-2 border-t border-stone-900/[0.06] dark:border-white/[0.08] text-[13px] font-semibold text-stone-800 dark:text-stone-200 hover:text-stone-950 dark:hover:text-white transition-colors cursor-pointer group"
          >
            <span>All tasks</span>
            <ArrowForward className="!text-[16px] text-stone-500 group-hover:translate-x-0.5 transition-transform" />
          </button>
          </div>
        </section>

        {/* Section 2: On Your Desk (Open Masonry Notes) */}
        <section
          aria-label="On your desk"
          className="flex-1 min-w-0 w-full"
        >
          {/* Notes Masonry Grid */}
          {mounted && deskNotes.length === 0 ? (
            <div className="w-full min-h-[180px] rounded-[24px] border-[1.5px] border-dashed border-stone-300/80 dark:border-stone-700/80 bg-white/45 dark:bg-stone-900/40 backdrop-blur-md p-6 flex flex-col items-center justify-center text-center">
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
            <div className="flex items-start gap-3.5 sm:gap-4">
              {columns.map((columnItems, colIndex) => (
                <div key={colIndex} className="flex-1 min-w-0 flex flex-col gap-3.5 sm:gap-4">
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

      <GeminiSettingsDialog
        open={geminiSettingsOpen}
        onClose={() => setGeminiSettingsOpen(false)}
      />
      <DailyRitualDialog
        key={ritualKey}
        open={ritualOpen}
        initialMode={ritualInitialMode}
        morningDone={Boolean(ritualState?.morningDone)}
        eveningDone={Boolean(ritualState?.eveningDone)}
        overdueTasks={overdueTasks}
        todayTasks={todayTasks}
        completedTodayTasks={completedTodayTasks}
        notesCapturedTodayCount={notesCapturedTodayCount}
        onClose={() => setRitualOpen(false)}
        onMoveTask={handleMoveTaskFromRitual}
        onToggleTask={handleToggleTaskFromRitual}
        onDeleteTask={handleDeleteTaskFromRitual}
        onSaveReflectionNote={handleSaveRitualReflection}
        onCompleteRitual={handleCompleteRitual}
      />
    </div>
  );
};

export default HomeDashboard;
