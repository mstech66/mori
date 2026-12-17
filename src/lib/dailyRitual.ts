export interface DailyRitualState {
  dateKey: string;
  morningDone: boolean;
  eveningDone: boolean;
}

const DAILY_RITUAL_STORAGE_KEY = "mori:daily-ritual:v1";

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function loadTodayRitualState(): DailyRitualState {
  const todayKey = getLocalDateKey();
  if (typeof window === "undefined") {
    return { dateKey: todayKey, morningDone: false, eveningDone: false };
  }
  try {
    const raw = window.localStorage.getItem(DAILY_RITUAL_STORAGE_KEY);
    if (!raw) {
      return { dateKey: todayKey, morningDone: false, eveningDone: false };
    }
    const parsed = JSON.parse(raw) as Partial<DailyRitualState>;
    if (parsed.dateKey !== todayKey) {
      return { dateKey: todayKey, morningDone: false, eveningDone: false };
    }
    return {
      dateKey: todayKey,
      morningDone: Boolean(parsed.morningDone),
      eveningDone: Boolean(parsed.eveningDone),
    };
  } catch {
    return { dateKey: todayKey, morningDone: false, eveningDone: false };
  }
}

export function markRitualDone(kind: "morning" | "evening"): DailyRitualState {
  const current = loadTodayRitualState();
  const next: DailyRitualState = {
    dateKey: current.dateKey,
    morningDone: kind === "morning" ? true : current.morningDone,
    eveningDone: kind === "evening" ? true : current.eveningDone,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(DAILY_RITUAL_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}
