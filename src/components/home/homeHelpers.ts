import { getNoteImages, NoteItem } from "@/store/Note";
import { TaskSection } from "@/store/Task";
import { RECURRENCE_LABELS, TaskRecurrence } from "@/lib/dateTime";
import { MasonryItemInput } from "@/components/noteslist/useMasonryLayout";

export type CaptureMode = "task" | "note" | "ask";

export const IDLE_CAPTURE_PROMPTS = [
  "Add a task...",
  "Add a note...",
  "Ask a question...",
] as const;

export const HOME_SUGGESTION_CHIPS = [
  "What's on today?",
  "Summarize my notes",
  "Help me brainstorm",
] as const;

export function getTimeGreeting(firstName?: string): string {
  const hour = new Date().getHours();
  const base =
    hour >= 5 && hour < 12
      ? "Good morning"
      : hour >= 12 && hour < 17
      ? "Good afternoon"
      : hour >= 17 && hour < 22
      ? "Good evening"
      : "Good night";
  return firstName ? `${base}, ${firstName}` : base;
}

export function pickGreeting(firstName: string, rand: number): string {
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

const QUESTION_STARTERS = new Set([
  "what", "whats", "when", "whens", "where", "wheres", "who", "whos",
  "whom", "whose", "why", "whys", "how", "hows", "which",
  "did", "do", "does", "is", "are", "was", "were", "can", "could",
  "will", "would", "should", "tell", "summarize", "explain", "list",
  "show", "find", "give", "any", "have",
]);

export function looksLikeQuestion(raw: string): boolean {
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

export interface ParsedCapture {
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

function formatTimeMatch(
  hourRaw: string,
  minRaw: string | undefined,
  ampmRaw: string | undefined
): string {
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

export function parseQuickCapture(raw: string): ParsedCapture {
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

  // Extract recurrence keywords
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

export const getBoardColumnSnapshot = (): number => {
  if (typeof window === "undefined") return 4;
  const width = window.innerWidth;
  if (width >= 1280) return 4;
  if (width >= 640) return 3;
  return 2;
};

export const getServerBoardColumns = (): number => 4;

export const subscribeResize = (callback: () => void) => {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
};

export const estimateNoteHeight = (note: NoteItem): number => {
  const isPhoto = note.type === "photo" || getNoteImages(note).length > 0;
  if (isPhoto) {
    const base = typeof note.photoHeight === "number" ? note.photoHeight : 190;
    const hasText = Boolean(note.title || note.content);
    return base + (hasText ? 80 : 24);
  }
  const contentLen = note.content?.length ?? 0;
  return 110 + Math.min(126, Math.floor(contentLen / 3)) + 24;
};

export type BoardGridItem = MasonryItemInput & { note: NoteItem };
