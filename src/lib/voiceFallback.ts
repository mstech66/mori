export interface FallbackVoiceTask {
  title: string;
  section: "today" | "this_week" | "later";
  dueDisplay: string;
  recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null;
  tags: string[];
  subtasks: string[];
}

export interface FallbackVoiceNote {
  title: string | null;
  content: string;
  tags: string[];
  color: string;
}

export interface VoiceSuggestionPayload {
  summary: string;
  recommendedAction: "task" | "note" | "both";
  tasks: FallbackVoiceTask[];
  note: FallbackVoiceNote | null;
  usedFallback?: boolean;
}

const TASK_LEAD_PATTERNS = [
  /^(?:remind me to|don't forget to|remember to|i need to|need to|i have to|have to|gotta|todo:?|task:?|please)\s+/i,
];

const TASK_VERB_HINT =
  /\b(buy|call|email|text|message|send|schedule|book|pay|finish|complete|submit|review|fix|clean|pick up|drop off|prepare|write|check|update|order|cancel|renew|meet|follow up)\b/i;

const NOTE_HINT =
  /\b(idea|note|thought|meeting|summary|recap|journal|remember that|recipe|quote|reflection|brainstorm|learned)\b/i;

function inferSchedule(clause: string): {
  section: "today" | "this_week" | "later";
  dueDisplay: string;
  recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null;
} {
  const lower = clause.toLowerCase();

  let recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null = null;
  if (/\bevery\s*day\b|\bdaily\b/.test(lower)) recurrence = "daily";
  else if (/\bevery\s*weekday\b|\bweekdays\b/.test(lower)) recurrence = "weekdays";
  else if (/\bevery\s*week\b|\bweekly\b/.test(lower)) recurrence = "weekly";
  else if (/\bevery\s*month\b|\bmonthly\b/.test(lower)) recurrence = "monthly";

  if (/\btomorrow\b/.test(lower)) {
    return { section: "this_week", dueDisplay: "Tomorrow", recurrence };
  }
  if (/\btoday\b|\btonight\b|\bthis evening\b|\bthis afternoon\b/.test(lower)) {
    return { section: "today", dueDisplay: "Today", recurrence };
  }
  if (
    /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|this week)\b/.test(
      lower
    )
  ) {
    return { section: "this_week", dueDisplay: "This week", recurrence };
  }
  if (/\bnext week\b|\bnext month\b|\blater\b|\bsomeday\b/.test(lower)) {
    return { section: "later", dueDisplay: "Later", recurrence };
  }
  return { section: "today", dueDisplay: "Today", recurrence };
}

function cleanTaskTitle(raw: string): string {
  let cleaned = raw.trim();
  for (const pattern of TASK_LEAD_PATTERNS) {
    cleaned = cleaned.replace(pattern, "");
  }
  cleaned = cleaned.replace(/[.!?]+$/, "").trim();
  if (!cleaned) return raw.trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Deterministic local fallback parser used when Gemini AI is unavailable or unconfigured.
 */
export function parseVoiceTranscriptFallback(
  transcript: string
): VoiceSuggestionPayload {
  const trimmed = transcript.trim();
  const hashtags = Array.from(
    new Set(
      (trimmed.match(/#[a-zA-Z0-9_-]+/g) || [])
        .map((t) => t.toLowerCase())
        .slice(0, 4)
    )
  );

  // Split by sentence boundaries or explicit "and also" / "oh and"
  const clauses = trimmed
    .split(/(?:[.!?]+|\b(?:and also|oh and|also)\b)+/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 2);

  const tasks: FallbackVoiceTask[] = [];
  const noteParts: string[] = [];

  for (const clause of clauses) {
    const looksLikeTask =
      TASK_LEAD_PATTERNS.some((p) => p.test(clause)) ||
      (TASK_VERB_HINT.test(clause) && clause.length < 140 && !NOTE_HINT.test(clause));

    if (looksLikeTask && tasks.length < 6) {
      const sched = inferSchedule(clause);
      tasks.push({
        title: cleanTaskTitle(clause),
        section: sched.section,
        dueDisplay: sched.dueDisplay,
        recurrence: sched.recurrence,
        tags: hashtags.slice(0, 2),
        subtasks: [],
      });
    } else {
      noteParts.push(clause);
    }
  }

  const noteContent = noteParts.join(". ").trim();
  const note: FallbackVoiceNote | null = noteContent
    ? {
        title: null,
        content: noteContent,
        tags: hashtags,
        color: "#fbe89d",
      }
    : null;

  if (tasks.length === 0 && !note) {
    return {
      summary: "Captured your spoken text as a note.",
      recommendedAction: "note",
      tasks: [],
      note: {
        title: null,
        content: trimmed,
        tags: hashtags,
        color: "#fbe89d",
      },
      usedFallback: true,
    };
  }

  const recommendedAction: "task" | "note" | "both" =
    tasks.length > 0 && note
      ? "both"
      : tasks.length > 0
      ? "task"
      : "note";

  const summary =
    recommendedAction === "both"
      ? `Found ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} and a note from what you said.`
      : recommendedAction === "task"
      ? `Suggested ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} from your voice note.`
      : "Suggested creating a note from what you said.";

  return {
    summary,
    recommendedAction,
    tasks,
    note,
    usedFallback: true,
  };
}
