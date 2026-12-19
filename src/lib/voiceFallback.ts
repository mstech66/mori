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
  /^(?:please\s+)?(?:remind me to|set a reminder to|add a? ?tasks? to|create a? ?tasks? to|don't forget to|remember to|make sure to|be sure to|i need to|we need to|need to|i have to|we have to|have to|i gotta|gotta|i should|we should|todo:?|task:?)\s+/i,
  /^(?:also|then|and|plus)\s+/i,
];

const NOTE_LEAD_PATTERN =
  /^(?:create a note(?: about| that| saying)?|make a note(?: about| that| saying)?|add a note(?: about| that| saying)?|jot down|write down|note that|note:|idea:|thought:|reflection:|journal:)\s+/i;

const TASK_VERB_LIST =
  "buy|call|email|text|message|send|schedule|book|pay|finish|complete|submit|review|fix|clean|pick up|drop off|prepare|write|check|update|order|cancel|renew|meet|follow up|create|add|grab|bring|pack|ask|reply|visit";

const TASK_VERB_HINT = new RegExp(`\\b(${TASK_VERB_LIST})\\b`, "i");

const SPLIT_AND_VERB_REGEX = new RegExp(
  `\\s+and\\s+(?=(?:${TASK_VERB_LIST}|remind|don't forget|remember|i need|we need|i have|we have|make sure)\\b)`,
  "i"
);

const NOTE_HINT =
  /\b(idea|note|thought|meeting|summary|recap|journal|remember that|recipe|quote|reflection|brainstorm|learned)\b/i;

function formatExtractedTime(raw: string): string {
  const match = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!match) return raw.trim();
  const hour = match[1];
  const minutes = match[2] || "00";
  const meridiem = match[3] ? ` ${match[3].toUpperCase()}` : "";
  return `${hour}:${minutes}${meridiem}`;
}

function extractSchedule(clause: string): {
  section: "today" | "this_week" | "later";
  dueDisplay: string;
  recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null;
  timeLabel: string | null;
} {
  const lower = clause.toLowerCase();

  let recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null = null;
  if (/\bevery\s*(?:day|morning|evening|night)\b|\bdaily\b/.test(lower)) {
    recurrence = "daily";
  } else if (/\bevery\s*weekday\b|\bweekdays\b|\bmon(?:day)?\s*(?:to|through|-)\s*fri(?:day)?\b/.test(lower)) {
    recurrence = "weekdays";
  } else if (
    /\bevery\s*week\b|\bweekly\b|\bevery\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/.test(
      lower
    )
  ) {
    recurrence = "weekly";
  } else if (/\bevery\s*month\b|\bmonthly\b/.test(lower)) {
    recurrence = "monthly";
  }

  const timeMatch =
    clause.match(/\b(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i) ||
    clause.match(/\bat\s+(\d{1,2}:\d{2})\b/i);
  const timeLabel = timeMatch ? formatExtractedTime(timeMatch[1]) : null;

  let section: "today" | "this_week" | "later" = "today";
  let baseDue = "Today";

  if (/\btomorrow\b/.test(lower)) {
    section = "this_week";
    baseDue = "Tomorrow";
  } else if (
    /\btoday\b|\btonight\b|\bthis evening\b|\bthis afternoon\b|\bthis morning\b/.test(
      lower
    )
  ) {
    section = "today";
    baseDue = "Today";
  } else {
    const weekdayMatch = lower.match(
      /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/
    );
    if (weekdayMatch) {
      section = "this_week";
      const day = weekdayMatch[1];
      baseDue = day.charAt(0).toUpperCase() + day.slice(1);
    } else if (/\bthis week\b/.test(lower)) {
      section = "this_week";
      baseDue = "This week";
    } else if (/\bnext week\b|\bnext month\b|\blater\b|\bsomeday\b/.test(lower)) {
      section = "later";
      baseDue = "Later";
    }
  }

  const dueDisplay = timeLabel ? `${baseDue} · ${timeLabel}` : baseDue;
  return { section, dueDisplay, recurrence, timeLabel };
}

function cleanTaskTitle(raw: string): string {
  let cleaned = raw.replace(/^[\s,;:-]+|[\s,;:-]+$/g, "");

  // Repeatedly strip filler lead-ins ("Also, I need to...", "Please remind me to...")
  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of TASK_LEAD_PATTERNS) {
      const next = cleaned.replace(pattern, "").replace(/^[\s,;:-]+/, "");
      if (next !== cleaned) {
        cleaned = next;
        changed = true;
      }
    }
  }

  // Strip extracted schedule/time/hashtag tokens when they leave a valid title
  const withoutSchedule = cleaned
    .replace(
      /\b(?:for|on|by)?\s*(?:tomorrow|today|tonight|this evening|this afternoon|this morning|this week|next week|next month|later|someday)\b/gi,
      " "
    )
    .replace(
      /\b(?:on\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi,
      " "
    )
    .replace(/\b(?:at|by)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?\b/gi, " ")
    .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, " ")
    .replace(
      /\b(?:every\s*(?:day|morning|evening|night|weekday|week|month|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|daily|weekdays|weekly|monthly)\b/gi,
      " "
    )
    .replace(/#[a-zA-Z0-9_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:-]+|[\s,;:.!?-]+$/g, "")
    .trim();

  const finalTitle = withoutSchedule.length >= 3 ? withoutSchedule : cleaned;
  const trimmedFinal = finalTitle.replace(/[.!?]+$/, "").trim();
  if (!trimmedFinal) return raw.trim();
  return trimmedFinal.charAt(0).toUpperCase() + trimmedFinal.slice(1);
}

function splitIntoClauses(transcript: string): string[] {
  // Split on sentence boundaries (avoiding decimals like 3.5)
  const sentences = transcript
    .split(/(?<!\d)[.!?]+(?=\s|$)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const clauses: string[] = [];

  for (const sentence of sentences) {
    // Split on discourse connectors ("also,", "and then", "oh and", "plus,")
    const connectorParts = sentence
      .split(
        /(?:,\s*(?:and\s+also|also|and\s+then|then|plus)\b[\s,;:-]*|\b(?:and\s+also|oh\s+and)\b[\s,;:-]*)/i
      )
      .map((p) => p.replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim())
      .filter(Boolean);

    for (const part of connectorParts) {
      // Split compound tasks joined by "and <task verb>" (e.g. "call Alex and buy coffee")
      const subParts = part
        .split(SPLIT_AND_VERB_REGEX)
        .map((p) => p.replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim())
        .filter((p) => p.length > 2);

      clauses.push(...subParts);
    }
  }

  return clauses;
}

function buildNoteFromParts(
  parts: string[],
  hashtags: string[]
): FallbackVoiceNote | null {
  if (parts.length === 0) return null;

  const cleanedParts = parts
    .map((part) => {
      let p = part.replace(/^[\s,;:-]+|[\s,;:-]+$/g, "").trim();
      p = p.replace(NOTE_LEAD_PATTERN, "").trim();
      p = p.replace(/#[a-zA-Z0-9_-]+/g, "").replace(/\s+/g, " ").trim();
      if (!p) return "";
      return p.charAt(0).toUpperCase() + p.slice(1);
    })
    .filter(Boolean);

  if (cleanedParts.length === 0) return null;

  let title: string | null = null;
  let content = cleanedParts.join(". ");

  // Infer a clean title from patterns like "Idea for weekend trip: rent a cabin"
  const first = cleanedParts[0];
  const topicMatch = first.match(
    /^(?:idea(?:s)?\s+for|notes?\s+(?:on|about|for)|meeting\s+(?:notes?|recap)(?:\s+(?:with|on|about|for))?)\s+([^:.\-—\n]{2,48})(?:\s*[:\-—]+\s*(.+))?$/i
  );

  if (topicMatch) {
    const rawTopic = topicMatch[1].trim();
    title = rawTopic.charAt(0).toUpperCase() + rawTopic.slice(1);
    const remainder = topicMatch[2]?.trim();
    const restParts = [remainder, ...cleanedParts.slice(1)].filter(Boolean);
    if (restParts.length > 0) {
      content = restParts.join(". ");
    }
  } else {
    const colonMatch = first.match(/^([^:.\n]{2,40}):\s+(.+)$/);
    if (colonMatch && !/^https?$/i.test(colonMatch[1].trim())) {
      title = colonMatch[1].trim();
      const restParts = [colonMatch[2].trim(), ...cleanedParts.slice(1)].filter(
        Boolean
      );
      content = restParts.join(". ");
    }
  }

  return {
    title,
    content: content.trim(),
    tags: hashtags,
    color: "#fbe89d",
  };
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

  const clauses = splitIntoClauses(trimmed);
  const tasks: FallbackVoiceTask[] = [];
  const noteParts: string[] = [];

  for (const clause of clauses) {
    const cleanClause = clause.replace(/^[\s,;:-]+/, "").trim();
    if (!cleanClause) continue;

    const explicitNoteLead = NOTE_LEAD_PATTERN.test(cleanClause);
    const hasTaskLead = TASK_LEAD_PATTERNS.some((p) => p.test(cleanClause));
    const looksLikeTask =
      !explicitNoteLead &&
      (hasTaskLead ||
        (TASK_VERB_HINT.test(cleanClause) &&
          cleanClause.length < 140 &&
          !NOTE_HINT.test(cleanClause)));

    if (looksLikeTask && tasks.length < 6) {
      const sched = extractSchedule(cleanClause);
      tasks.push({
        title: cleanTaskTitle(cleanClause),
        section: sched.section,
        dueDisplay: sched.dueDisplay,
        recurrence: sched.recurrence,
        tags: hashtags.slice(0, 2),
        subtasks: [],
      });
    } else {
      noteParts.push(cleanClause);
    }
  }

  const note = buildNoteFromParts(noteParts, hashtags);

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
      ? `I've lined up ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} and a note for you.`
      : recommendedAction === "task"
      ? `I've lined up ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} from what you said.`
      : "I've captured a note from what you said.";

  return {
    summary,
    recommendedAction,
    tasks,
    note,
    usedFallback: true,
  };
}
