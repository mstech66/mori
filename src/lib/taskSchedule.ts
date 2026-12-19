import { TaskSection } from "@/store/Task";

export interface TimeSlotOption {
  value: string;
  label: string;
  minutes: number;
}

export function parseTimeString(timeStr: string): {
  hour: number;
  minute: string;
  period: "AM" | "PM";
  is24h: boolean;
} {
  if (!timeStr) return { hour: 9, minute: "30", period: "AM", is24h: false };
  if (timeStr === "Evening") return { hour: 7, minute: "00", period: "PM", is24h: false };
  if (timeStr === "Morning") return { hour: 9, minute: "00", period: "AM", is24h: false };

  const trimmed = timeStr.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?$/);
  if (!match) {
    const fallback = trimmed.match(/(\d+)(?::(\d+))?\s*(AM|PM)?/i);
    if (!fallback) return { hour: 9, minute: "30", period: "AM", is24h: false };
    const h = parseInt(fallback[1], 10);
    const m = fallback[2] ? fallback[2].padStart(2, "0") : "00";
    const p = fallback[3]?.toUpperCase() as "AM" | "PM" | undefined;
    if (p) {
      return { hour: h > 12 ? h - 12 : h === 0 ? 12 : h, minute: m, period: p, is24h: false };
    }
    if (h >= 0 && h <= 23) {
      return { hour: h, minute: m, period: h >= 12 ? "PM" : "AM", is24h: true };
    }
    return { hour: 9, minute: "30", period: "AM", is24h: false };
  }

  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const ampm = match[3]?.toUpperCase();

  if (ampm === "AM" || ampm === "PM") {
    if (hour > 12) hour = hour - 12;
    if (hour === 0) hour = 12;
    return { hour, minute, period: ampm, is24h: false };
  } else {
    if (hour > 23) hour = 23;
    if (hour < 0) hour = 0;
    return { hour, minute, period: hour >= 12 ? "PM" : "AM", is24h: true };
  }
}

export function toMinutes(
  h: number,
  m: string | number,
  p: "AM" | "PM",
  is24: boolean
): number {
  const minNum = typeof m === "string" ? parseInt(m, 10) || 0 : m;
  let h24 = h;
  if (!is24) {
    if (p === "AM") {
      h24 = h === 12 ? 0 : h;
    } else {
      h24 = h === 12 ? 12 : h + 12;
    }
  }
  return h24 * 60 + minNum;
}

export function minutesToTime(
  totalMin: number,
  is24: boolean
): { hour: number; minute: string; period: "AM" | "PM" } {
  const clamped = Math.max(0, Math.min(1439, totalMin));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const minute = String(m).padStart(2, "0");
  if (is24) {
    return { hour: h24, minute, period: h24 >= 12 ? "PM" : "AM" };
  } else {
    const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
    let hour = h24 % 12;
    if (hour === 0) hour = 12;
    return { hour, minute, period };
  }
}

export function buildTimeSlots(is24h: boolean, isToday: boolean): TimeSlotOption[] {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const slots: TimeSlotOption[] = [];

  for (let m = 0; m < 1440; m += 15) {
    if (isToday && m <= nowMin) continue;
    const h24 = Math.floor(m / 60);
    const minStr = String(m % 60).padStart(2, "0");
    if (is24h) {
      const formatted = `${String(h24).padStart(2, "0")}:${minStr}`;
      slots.push({ value: formatted, label: formatted, minutes: m });
    } else {
      const period = h24 >= 12 ? "PM" : "AM";
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      const formatted = `${h12}:${minStr} ${period}`;
      slots.push({ value: formatted, label: formatted, minutes: m });
    }
  }
  return slots;
}

export function formatTimeValueForFormat(timeStr: string, targetIs24h: boolean): string {
  if (!timeStr) return "";
  const p = parseTimeString(timeStr);
  const totalMin = toMinutes(p.hour, p.minute, p.period, p.is24h);
  const t = minutesToTime(totalMin, targetIs24h);
  return targetIs24h
    ? `${String(t.hour).padStart(2, "0")}:${t.minute}`
    : `${t.hour}:${t.minute} ${t.period}`;
}

export function getEarliestValidTime(is24: boolean): {
  hour: number;
  minute: string;
  period: "AM" | "PM";
} {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  let targetMinutes = Math.ceil((currentMinutes + 1) / 5) * 5;
  if (targetMinutes >= 1440) targetMinutes = 1439;
  return minutesToTime(targetMinutes, is24);
}

export function getThisWeekRemainingDays(
  referenceDate: Date = new Date()
): { day: string; dateStr: string }[] {
  const dayOfWeek = referenceDate.getDay(); // 0 = Sun, 1 = Mon...
  const mondayIndex = (dayOfWeek + 6) % 7;
  const daysLeft = 7 - mondayIndex;

  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const result: { day: string; dateStr: string }[] = [];

  // Start from tomorrow (i = 1) so Today is excluded from "This Week"
  for (let i = 1; i < daysLeft; i++) {
    const d = new Date(referenceDate);
    d.setDate(referenceDate.getDate() + i);
    const dayName = dayNames[(mondayIndex + i) % 7];
    const label = `${dayName} (${d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    })})`;

    result.push({
      day: dayName,
      dateStr: label,
    });
  }

  // If today is Sunday (end of week), provide upcoming days
  if (result.length === 0) {
    for (let i = 1; i <= 6; i++) {
      const d = new Date(referenceDate);
      d.setDate(referenceDate.getDate() + i);
      const dayName = dayNames[(mondayIndex + i) % 7];
      result.push({
        day: dayName,
        dateStr: `${dayName} (${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })})`,
      });
    }
  }

  return result;
}

export function deriveSectionFromSchedule(
  scheduleDate: string,
  isNoDateFlag: boolean,
  remainingDays: { day: string; dateStr: string }[] = getThisWeekRemainingDays()
): TaskSection {
  if (isNoDateFlag || !scheduleDate) return "later";
  const todayStr = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  if (scheduleDate.trim() === todayStr) return "today";

  const now = new Date();
  const mondayIndex = (now.getDay() + 6) % 7;
  if (mondayIndex < 6) {
    const isThisWeek = remainingDays.some((item) => {
      const match = item.dateStr.match(/\(([^)]+)\)/);
      return match && match[1].trim() === scheduleDate.trim();
    });
    if (isThisWeek) return "this_week";
  }
  return "later";
}

export function resolveDueDisplayFromSchedule(
  section: TaskSection,
  scheduleDate: string,
  scheduleTime: string,
  isNoDateFlag: boolean,
  remainingDays: { day: string; dateStr: string }[] = getThisWeekRemainingDays()
): string {
  if (section === "today") {
    return scheduleTime.trim() || "Today";
  }
  if (section === "this_week") {
    const matched = remainingDays.find((item) => {
      const match = item.dateStr.match(/\(([^)]+)\)/);
      return match && match[1].trim() === scheduleDate.trim();
    });
    const dayLabel = matched?.day || remainingDays[0]?.day || "Fri";
    return scheduleTime.trim() ? `${dayLabel} ${scheduleTime.trim()}` : dayLabel;
  }
  if (isNoDateFlag || !scheduleDate) {
    return "No date";
  }
  return scheduleTime.trim() ? `${scheduleDate} ${scheduleTime.trim()}` : scheduleDate;
}

const SHORT_WEEKDAY_TO_JS_DAY: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

/**
 * Parses a task's section + dueDisplay (including natural/AI formats like
 * "Tomorrow · 3:00 PM" or "Sun, Dec 20 · 3:00 PM") into ModernDateTimePicker state.
 */
export function parseScheduleFromDueDisplay(
  section: TaskSection | string,
  dueDisplay: string,
  remainingDays: { day: string; dateStr: string }[] = getThisWeekRemainingDays(),
  referenceDate: Date = new Date()
): {
  scheduleDate: string;
  scheduleTime: string;
  isNoDate: boolean;
} {
  const raw = (dueDisplay || "").trim();
  const lower = raw.toLowerCase();

  if (lower.includes("no date") || lower === "later" || lower === "someday") {
    return { scheduleDate: "", scheduleTime: "", isNoDate: true };
  }

  const todayStr = referenceDate.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });

  // Extract time
  let scheduleTime = "";
  const timeMatch = raw.match(/(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)/);
  if (timeMatch) {
    scheduleTime = timeMatch[1].trim();
  } else {
    const hourOnlyMatch = raw.match(/\b(\d{1,2})\s*([APap][Mm])\b/);
    if (hourOnlyMatch) {
      scheduleTime = `${hourOnlyMatch[1]}:00 ${hourOnlyMatch[2].toUpperCase()}`;
    } else if (lower.includes("morning")) {
      scheduleTime = "9:00 AM";
    } else if (lower.includes("evening")) {
      scheduleTime = "7:00 PM";
    }
  }

  // 1. Explicit "Tomorrow"
  if (/\btomorrow\b/.test(lower)) {
    const tmrw = new Date(referenceDate);
    tmrw.setDate(referenceDate.getDate() + 1);
    return {
      scheduleDate: tmrw.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      scheduleTime,
      isNoDate: false,
    };
  }

  // 2. Explicit calendar date like "Dec 20" or "Sun, Dec 20 · 3:00 PM"
  const dateMatch = raw.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{1,2})\b/i
  );
  if (dateMatch) {
    const monthNormalized =
      dateMatch[1].slice(0, 1).toUpperCase() + dateMatch[1].slice(1, 3).toLowerCase();
    const dayNum = parseInt(dateMatch[2], 10);
    return {
      scheduleDate: `${monthNormalized} ${dayNum}`,
      scheduleTime,
      isNoDate: false,
    };
  }

  // 3. Explicit weekday name like "Sun" or "Friday"
  const dayMatch = raw.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\b/i);
  if (dayMatch) {
    const matchedShort = dayMatch[1].slice(0, 3).toLowerCase();
    const matchedCap = matchedShort.charAt(0).toUpperCase() + matchedShort.slice(1);
    const weekEntry = remainingDays.find((item) => item.day === matchedCap);
    const extracted = weekEntry?.dateStr.match(/\(([^)]+)\)/)?.[1];
    if (extracted) {
      return { scheduleDate: extracted, scheduleTime, isNoDate: false };
    }
    const targetJsDay = SHORT_WEEKDAY_TO_JS_DAY[matchedShort];
    if (targetJsDay !== undefined) {
      const delta = (targetJsDay - referenceDate.getDay() + 7) % 7 || 7;
      const targetDate = new Date(referenceDate);
      targetDate.setDate(referenceDate.getDate() + delta);
      return {
        scheduleDate: targetDate.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        }),
        scheduleTime,
        isNoDate: false,
      };
    }
  }

  // 4. Fallback by section
  if (section === "today" || lower.startsWith("today")) {
    return { scheduleDate: todayStr, scheduleTime, isNoDate: false };
  }

  if (section === "this_week") {
    const extracted = remainingDays[0]?.dateStr.match(/\(([^)]+)\)/)?.[1];
    return { scheduleDate: extracted || todayStr, scheduleTime, isNoDate: false };
  }

  if (section === "later") {
    return { scheduleDate: "", scheduleTime: "", isNoDate: true };
  }

  return { scheduleDate: todayStr, scheduleTime, isNoDate: false };
}
