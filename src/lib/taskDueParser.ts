import { parseTimeToMinutes } from "@/lib/dateTime";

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
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const WEEKDAY_MAP: Record<string, number> = {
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

interface ZonedParts {
  year: number;
  month: number; // 0-11
  day: number;
  hour: number;
  minute: number;
  weekdayIndex: number; // 0 = Mon .. 6 = Sun
}

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  let tz = timeZone || "UTC";
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    const hourRaw = parseInt(map.hour || "0", 10);
    const weekdayStr = (map.weekday || "mon").toLowerCase();
    return {
      year: parseInt(map.year || "1970", 10),
      month: parseInt(map.month || "1", 10) - 1,
      day: parseInt(map.day || "1", 10),
      hour: hourRaw === 24 ? 0 : hourRaw,
      minute: parseInt(map.minute || "0", 10),
      weekdayIndex: WEEKDAY_MAP[weekdayStr] ?? 0,
    };
  } catch {
    // Fallback to UTC if an invalid timezone string was stored
    tz = "UTC";
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      weekdayIndex: (date.getUTCDay() + 6) % 7,
    };
  }
}

/**
 * Converts a local wall-clock date/time in `timeZone` to a UTC Date.
 */
function zonedWallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): Date {
  const approxUtc = Date.UTC(year, month, day, hour, minute, 0, 0);
  const zoned = getZonedParts(new Date(approxUtc), timeZone);
  const zonedAsUtc = Date.UTC(
    zoned.year,
    zoned.month,
    zoned.day,
    zoned.hour,
    zoned.minute,
    0,
    0
  );
  const offsetMs = zonedAsUtc - approxUtc;
  return new Date(approxUtc - offsetMs);
}

function extractTimeMinutes(dueDisplay: string): number {
  const parsed = parseTimeToMinutes(dueDisplay);
  if (parsed >= 0) return parsed;
  const lower = dueDisplay.toLowerCase();
  if (lower.includes("morning")) return 9 * 60;
  if (lower.includes("evening")) return 19 * 60;
  return -1;
}

/**
 * Computes the UTC due Date for a task in the user's timezone, or null if
 * the task does not have an actionable due date/time.
 */
export function getTaskDueUtcDate(
  task: {
    section: string;
    dueDisplay: string;
    createdAt: Date;
  },
  timeZone: string
): Date | null {
  const dueDisplay = (task.dueDisplay || "").trim();
  const timeMinutes = extractTimeMinutes(dueDisplay);

  if (task.section === "today") {
    if (timeMinutes < 0) return null;
    const anchor = getZonedParts(task.createdAt, timeZone);
    const hour = Math.floor(timeMinutes / 60);
    const minute = timeMinutes % 60;
    return zonedWallClockToUtc(
      anchor.year,
      anchor.month,
      anchor.day,
      hour,
      minute,
      timeZone
    );
  }

  // Check for explicit calendar date like "Dec 18" or "Jan 5, 2027"
  const dateMatch = dueDisplay.match(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:,?\s*(\d{4}))?/i
  );
  if (dateMatch) {
    const monthIndex = MONTH_MAP[dateMatch[1].toLowerCase()];
    if (monthIndex !== undefined) {
      const day = parseInt(dateMatch[2], 10);
      const anchor = getZonedParts(task.createdAt, timeZone);
      let year = dateMatch[3] ? parseInt(dateMatch[3], 10) : anchor.year;
      if (!dateMatch[3]) {
        const candidate = Date.UTC(anchor.year, monthIndex, day);
        const anchorStart = Date.UTC(anchor.year, anchor.month, anchor.day);
        if (candidate < anchorStart) {
          year = anchor.year + 1;
        }
      }
      const mins = timeMinutes >= 0 ? timeMinutes : 9 * 60;
      return zonedWallClockToUtc(
        year,
        monthIndex,
        day,
        Math.floor(mins / 60),
        mins % 60,
        timeZone
      );
    }
  }

  if (task.section === "this_week") {
    const weekdayMatch = dueDisplay.match(
      /\b(mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i
    );
    if (weekdayMatch) {
      const targetWeekday = WEEKDAY_MAP[weekdayMatch[1].toLowerCase()];
      if (targetWeekday !== undefined) {
        const anchor = getZonedParts(task.createdAt, timeZone);
        const deltaDays = (targetWeekday - anchor.weekdayIndex + 7) % 7;
        const targetDate = new Date(
          Date.UTC(anchor.year, anchor.month, anchor.day + deltaDays)
        );
        const mins = timeMinutes >= 0 ? timeMinutes : 9 * 60;
        return zonedWallClockToUtc(
          targetDate.getUTCFullYear(),
          targetDate.getUTCMonth(),
          targetDate.getUTCDate(),
          Math.floor(mins / 60),
          mins % 60,
          timeZone
        );
      }
    }
  }

  return null;
}
