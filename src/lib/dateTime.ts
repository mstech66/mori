/**
 * Browser-aware date & time formatting utilities.
 * Uses native Intl and toLocale* APIs with undefined locale to automatically
 * adopt the user's browser language, date order, and 12h/24h preference.
 */

// Formats a Date or timestamp to user's localized short date (e.g. "Nov 18" in US, "18 Nov" in UK; includes year if different year, e.g. "Nov 18, 2020")
export const formatUserDate = (date: Date | number = new Date()): string => {
  const d = typeof date === "number" ? new Date(date) : date;
  const isDifferentYear = d.getFullYear() !== new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(isDifferentYear ? { year: "numeric" } : {}),
  });
};

// Formats a Date or timestamp to user's localized time (e.g. "1:15 PM" for 12h, "13:15" for 24h)
export const formatUserTime = (date: Date | number = new Date()): string => {
  const d = typeof date === "number" ? new Date(date) : date;
  return d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
};

// Formats a Date or timestamp to both localized date and time: "Nov 18 · 1:15 PM" (or "18 Nov · 13:15")
export const formatUserDateTime = (date: Date | number = new Date()): string => {
  const d = typeof date === "number" ? new Date(date) : date;
  const dateStr = formatUserDate(d);
  const timeStr = formatUserTime(d);
  return `${dateStr} · ${timeStr}`;
};

// Converts string times like "10:30 AM" or "8:15 PM" to the user's browser 12h/24h format
export const formatTimeString = (timeStr?: string): string => {
  if (!timeStr) return "";
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?$/);
  if (!match) return timeStr;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[3]?.toUpperCase();
  if (ampm === "PM" && hours < 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;

  const d = new Date();
  d.setHours(hours, minutes, 0, 0);
  return formatUserTime(d);
};

// Converts string dates like "Oct 13" or "Sep 20" to the user's browser date order
const MONTH_MAP: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

// Converts string dates like "Oct 13" or "Nov 18, 2020" to the user's browser date order
export const formatDateString = (dateStr?: string): string => {
  if (!dateStr) return "";
  const match = dateStr.trim().match(/^([A-Za-z]{3})\s+(\d{1,2})(?:,?\s*(\d{4}))?$/);
  if (match) {
    const monthIndex = MONTH_MAP[match[1].toLowerCase()];
    const day = parseInt(match[2], 10);
    const currentYear = new Date().getFullYear();
    const year = match[3] ? parseInt(match[3], 10) : currentYear;
    if (monthIndex !== undefined) {
      const d = new Date(year, monthIndex, day);
      return formatUserDate(d);
    }
  }
  return dateStr;
};

// Formats full header date for navigation (e.g. "Wednesday, November 18")
export const formatNavHeaderDate = (date: Date = new Date()): string => {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
};

// ---------------------------------------------------------------------------
// Task Sorting Utilities
// ---------------------------------------------------------------------------

const WEEKDAY_ORDER: Record<string, number> = {
  mon: 0,
  monday: 0,
  tue: 1,
  tues: 1,
  tuesday: 1,
  wed: 2,
  wednesday: 2,
  thu: 3,
  thur: 3,
  thurs: 3,
  thursday: 3,
  fri: 4,
  friday: 4,
  sat: 5,
  saturday: 5,
  sun: 6,
  sunday: 6,
};

export const parseTimeToMinutes = (timeStr?: string): number => {
  if (!timeStr) return -1;
  const match = timeStr.trim().match(/(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?/);
  if (!match) return -1;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10) || 0;
  const ampm = match[3]?.toUpperCase();

  if (ampm === "PM" && hours < 12) hours += 12;
  else if (ampm === "AM" && hours === 12) hours = 0;
  else if (!ampm && hours > 23) hours = 23;

  return hours * 60 + minutes;
};

export const getTaskWeekdayIndex = (dueDisplay?: string): number => {
  if (!dueDisplay) return -1;
  const lower = dueDisplay.toLowerCase().trim();

  const dayMatch = lower.match(
    /\b(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)\b/
  );
  if (dayMatch && dayMatch[1] in WEEKDAY_ORDER) {
    return WEEKDAY_ORDER[dayMatch[1]];
  } else if (lower.includes("tomorrow")) {
    const now = new Date();
    const todayIndex = (now.getDay() + 6) % 7;
    return (todayIndex + 1) % 7;
  }

  return -1;
};

export const getThisWeekSortKey = (dueDisplay?: string): number => {
  if (!dueDisplay) return 70000;
  const dayIndex = getTaskWeekdayIndex(dueDisplay);
  const safeDayIndex = dayIndex >= 0 ? dayIndex : 7;

  const minutes = parseTimeToMinutes(dueDisplay);
  const minuteOffset = minutes >= 0 ? minutes : -1;

  return safeDayIndex * 2000 + minuteOffset;
};

export const getTodaySortKey = (dueDisplay?: string): number => {
  if (!dueDisplay) return -1;
  return parseTimeToMinutes(dueDisplay);
};

export const getLaterSortKey = (dueDisplay?: string): number => {
  if (!dueDisplay || dueDisplay.toLowerCase().includes("no date")) {
    return Infinity;
  }

  const match = dueDisplay
    .trim()
    .match(
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:,?\s*(\d{4}))?/i
    );
  if (!match) {
    return Infinity;
  }

  const monthStr = match[1].toLowerCase();
  const monthIndex = MONTH_MAP[monthStr];
  if (monthIndex === undefined) return Infinity;

  const day = parseInt(match[2], 10);
  const now = new Date();
  const currentYear = now.getFullYear();
  let year = match[3] ? parseInt(match[3], 10) : currentYear;

  // If no year specified and date in current year is before today, it refers to next year
  if (!match[3]) {
    const candidate = new Date(currentYear, monthIndex, day);
    const startOfToday = new Date(currentYear, now.getMonth(), now.getDate());
    if (candidate < startOfToday) {
      year = currentYear + 1;
    }
  }

  const totalMinutes = parseTimeToMinutes(dueDisplay);
  const hours = totalMinutes >= 0 ? Math.floor(totalMinutes / 60) : 0;
  const minutes = totalMinutes >= 0 ? totalMinutes % 60 : 0;

  return new Date(year, monthIndex, day, hours, minutes).getTime();
};

export const getOverdueSortKey = (dueDisplay?: string): number => {
  if (!dueDisplay) return 0;
  const match = dueDisplay
    .trim()
    .match(
      /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:,?\s*(\d{4}))?/i
    );
  if (match) {
    const monthIndex = MONTH_MAP[match[1].toLowerCase()];
    if (monthIndex !== undefined) {
      const day = parseInt(match[2], 10);
      const now = new Date();
      const currentYear = now.getFullYear();
      let year = match[3] ? parseInt(match[3], 10) : currentYear;
      if (!match[3]) {
        const candidate = new Date(currentYear, monthIndex, day);
        const startOfToday = new Date(currentYear, now.getMonth(), now.getDate());
        if (candidate > startOfToday) {
          year = currentYear - 1;
        }
      }
      const totalMinutes = parseTimeToMinutes(dueDisplay);
      const hours = totalMinutes >= 0 ? Math.floor(totalMinutes / 60) : 0;
      const minutes = totalMinutes >= 0 ? totalMinutes % 60 : 0;
      return new Date(year, monthIndex, day, hours, minutes).getTime();
    }
  }
  return 0;
};

export function sortThisWeekTasks<T extends { dueDisplay: string }>(a: T, b: T): number {
  return getThisWeekSortKey(a.dueDisplay) - getThisWeekSortKey(b.dueDisplay);
}

export function sortTodayTasks<T extends { dueDisplay: string }>(a: T, b: T): number {
  return getTodaySortKey(a.dueDisplay) - getTodaySortKey(b.dueDisplay);
}

export function sortLaterTasks<T extends { dueDisplay: string }>(a: T, b: T): number {
  return getLaterSortKey(a.dueDisplay) - getLaterSortKey(b.dueDisplay);
}

export function sortOverdueTasks<T extends { dueDisplay: string }>(a: T, b: T): number {
  return getOverdueSortKey(a.dueDisplay) - getOverdueSortKey(b.dueDisplay);
}

export const isTaskOverdue = (
  task: { completed: boolean; section: string; dueDisplay: string },
  referenceDate: Date = new Date()
): boolean => {
  if (task.completed) return false;

  // 1. Explicitly overdue section
  if (task.section === "overdue") return true;

  // 2. Today's task with time that has passed
  if (task.section === "today") {
    const taskMinutes = parseTimeToMinutes(task.dueDisplay);
    if (taskMinutes >= 0) {
      const currentMinutes = referenceDate.getHours() * 60 + referenceDate.getMinutes();
      return taskMinutes < currentMinutes;
    }
    return false;
  }

  // 3. This week task: past weekday or past time on current weekday
  if (task.section === "this_week") {
    const todayIndex = (referenceDate.getDay() + 6) % 7; // Monday = 0
    const taskDayIndex = getTaskWeekdayIndex(task.dueDisplay);
    if (taskDayIndex >= 0) {
      if (taskDayIndex < todayIndex) return true;
      if (taskDayIndex === todayIndex) {
        const taskMinutes = parseTimeToMinutes(task.dueDisplay);
        if (taskMinutes >= 0) {
          const currentMinutes = referenceDate.getHours() * 60 + referenceDate.getMinutes();
          return taskMinutes < currentMinutes;
        }
      }
    }
    return false;
  }

  // 4. Later task with past calendar date
  if (task.section === "later") {
    const timestamp = getLaterSortKey(task.dueDisplay);
    if (timestamp !== Infinity) {
      return timestamp < referenceDate.getTime();
    }
    return false;
  }

  return false;
};

/**
 * Extracts a completion timestamp (ms) from completedAt (ISO string),
 * falling back to updatedAt or the task id creation timestamp.
 */
export const getTaskCompletedTimestamp = (task: {
  id?: string;
  completedAt?: string | null;
  updatedAt?: number;
}): number | null => {
  if (task.completedAt) {
    const parsed = Date.parse(task.completedAt);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  if (task.updatedAt !== undefined) {
    return task.updatedAt;
  }

  if (task.id) {
    const idMatch = task.id.match(/^task-(\d{13})-/);
    if (idMatch) {
      return Number(idMatch[1]);
    }
  }

  return null;
};

/**
 * Returns true if a task was completed on an earlier calendar day than referenceDate.
 */
export const isTaskCompletedBeforeToday = (
  task: {
    id?: string;
    completed: boolean;
    completedAt?: string | null;
    updatedAt?: number;
  },
  referenceDate: Date = new Date()
): boolean => {
  if (!task.completed) return false;

  const startOfToday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();

  const ts = getTaskCompletedTimestamp(task);
  return ts !== null ? ts < startOfToday : false;
};

/**
 * Formats a completion date label for past completed tasks (e.g. "Yesterday", "Nov 29").
 */
export const formatCompletedDateLabel = (
  task: {
    id?: string;
    completedAt?: string | null;
    updatedAt?: number;
  },
  referenceDate: Date = new Date()
): string => {
  const ts = getTaskCompletedTimestamp(task);
  if (ts === null) return "Earlier";

  const startOfToday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();
  const startOfYesterday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - 1
  ).getTime();

  if (ts >= startOfToday) {
    return "Today";
  }

  if (ts >= startOfYesterday && ts < startOfToday) {
    return "Yesterday";
  }

  return formatUserDate(ts);
};

/**
 * Extracts a task's schedule reference timestamp (ms) from updatedAt, createdAt, or task id.
 */
export const getTaskScheduleTimestamp = (task: {
  id?: string;
  createdAt?: number;
  updatedAt?: number;
}): number | null => {
  if (task.updatedAt !== undefined) return task.updatedAt;
  if (task.createdAt !== undefined) return task.createdAt;
  if (task.id) {
    const idMatch = task.id.match(/^task-(\d{13})-/);
    if (idMatch) return Number(idMatch[1]);
  }
  return null;
};

/**
 * Computes the effective section for a task relative to referenceDate
 * so tasks scheduled for "this_week" (e.g. "Tue") or "later" (e.g. "Dec 1")
 * automatically roll into "today" or "overdue" as days pass.
 */
export const getEffectiveTaskSection = (
  task: {
    id?: string;
    completed: boolean;
    section: "overdue" | "today" | "this_week" | "later";
    dueDisplay: string;
    createdAt?: number;
    updatedAt?: number;
  },
  referenceDate: Date = new Date()
): "overdue" | "today" | "this_week" | "later" => {
  if (task.section === "overdue") return "overdue";

  const y = referenceDate.getFullYear();
  const m = referenceDate.getMonth();
  const d = referenceDate.getDate();
  const startOfToday = new Date(y, m, d, 0, 0, 0, 0).getTime();
  const endOfToday = new Date(y, m, d, 23, 59, 59, 999).getTime();
  const todayIndex = (referenceDate.getDay() + 6) % 7; // Monday = 0
  const startOfCurrentWeek = new Date(y, m, d - todayIndex, 0, 0, 0, 0).getTime();
  const scheduleTs = getTaskScheduleTimestamp(task);

  if (task.section === "today") {
    if (!task.completed && scheduleTs !== null && scheduleTs < startOfToday) {
      return "overdue";
    }
    return "today";
  }

  if (task.section === "this_week") {
    const taskDayIndex = getTaskWeekdayIndex(task.dueDisplay);
    if (taskDayIndex < 0) return "this_week";

    if (scheduleTs !== null && scheduleTs < startOfCurrentWeek) {
      return "overdue";
    }
    if (taskDayIndex < todayIndex) return "overdue";
    if (taskDayIndex === todayIndex) return "today";
    return "this_week";
  }

  if (task.section === "later") {
    const timestamp = getLaterSortKey(task.dueDisplay);
    if (timestamp !== Infinity && timestamp >= startOfToday && timestamp <= endOfToday) {
      return "today";
    }
    return "later";
  }

  return task.section;
};

/**
 * Formats the due label for display when a task has rolled into a new effective section.
 */
export const getEffectiveDueDisplay = (
  task: {
    id?: string;
    section: "overdue" | "today" | "this_week" | "later";
    dueDisplay: string;
    createdAt?: number;
    updatedAt?: number;
  },
  effectiveSection: "overdue" | "today" | "this_week" | "later",
  referenceDate: Date = new Date()
): string => {
  if (effectiveSection === "today" && (task.section === "this_week" || task.section === "later")) {
    const timeMatch = task.dueDisplay.match(/(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)/);
    return timeMatch ? timeMatch[1] : "Today";
  }

  if (effectiveSection === "overdue" && task.section === "today" && task.dueDisplay === "Today") {
    const ts = getTaskScheduleTimestamp(task);
    if (ts !== null) {
      const startOfYesterday = new Date(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate() - 1
      ).getTime();
      if (ts >= startOfYesterday) return "Yesterday";
      return formatUserDate(ts);
    }
  }

  return task.dueDisplay;
};

export type TaskRecurrence = "daily" | "weekdays" | "weekly" | "monthly";

export const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  daily: "Daily",
  weekdays: "Weekdays",
  weekly: "Weekly",
  monthly: "Monthly",
};

const WEEKDAY_SHORT_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/**
 * Computes the next section and dueDisplay when a recurring task is completed.
 * Preserves any explicit time (e.g. "9:00 AM" or "17:30") from `currentDueDisplay`.
 */
export const getNextRecurrenceSchedule = (
  recurrence: TaskRecurrence,
  currentDueDisplay: string,
  referenceDate: Date = new Date()
): { section: "this_week" | "later"; dueDisplay: string } => {
  const timeMatch = currentDueDisplay.match(
    /\b(\d{1,2}(?::\d{2})?\s*(?:[APap][Mm])|\d{1,2}:\d{2})\b/
  );
  const timePart = timeMatch ? timeMatch[1].trim() : "";

  const nextDate = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );

  if (recurrence === "daily") {
    nextDate.setDate(nextDate.getDate() + 1);
  } else if (recurrence === "weekdays") {
    const day = nextDate.getDay(); // 0=Sun, 5=Fri, 6=Sat
    if (day === 5) {
      nextDate.setDate(nextDate.getDate() + 3);
    } else if (day === 6) {
      nextDate.setDate(nextDate.getDate() + 2);
    } else {
      nextDate.setDate(nextDate.getDate() + 1);
    }
  } else if (recurrence === "weekly") {
    nextDate.setDate(nextDate.getDate() + 7);
  } else if (recurrence === "monthly") {
    const targetDay = nextDate.getDate();
    nextDate.setMonth(nextDate.getMonth() + 1);
    // Clamp month-end overflow (e.g. Jan 31 -> Feb 28)
    if (nextDate.getDate() !== targetDay) {
      nextDate.setDate(0);
    }
  }

  // Determine if nextDate falls within the remaining days of the current Mon–Sun week
  const todayMonIndex = (referenceDate.getDay() + 6) % 7;
  const msPerDay = 24 * 60 * 60 * 1000;
  const startOfToday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();
  const diffDays = Math.round((nextDate.getTime() - startOfToday) / msPerDay);

  if (diffDays >= 1 && todayMonIndex + diffDays <= 6) {
    const dayLabel = WEEKDAY_SHORT_NAMES[nextDate.getDay()];
    return {
      section: "this_week",
      dueDisplay: timePart ? `${dayLabel} ${timePart}` : dayLabel,
    };
  }

  const dateLabel = formatUserDate(nextDate);
  return {
    section: "later",
    dueDisplay: timePart ? `${dateLabel} ${timePart}` : dateLabel,
  };
};



