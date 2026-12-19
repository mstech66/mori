export type RitualMood =
  | "clear"
  | "steady"
  | "scattered"
  | "tired"
  | "grateful";

export interface RitualMoodOption {
  id: RitualMood;
  label: string;
}

export const RITUAL_MOODS: RitualMoodOption[] = [
  { id: "clear", label: "Clear" },
  { id: "steady", label: "Steady" },
  { id: "scattered", label: "Scattered" },
  { id: "tired", label: "Tired" },
  { id: "grateful", label: "Grateful" },
];

export function getMoodLabel(mood?: string): string | null {
  if (!mood) return null;
  const found = RITUAL_MOODS.find((m) => m.id === mood);
  return found ? found.label : null;
}

export interface DailyRitualState {
  dateKey: string;
  morningDone: boolean;
  eveningDone: boolean;
  morningIntention?: string;
  eveningReflection?: string;
  morningMood?: RitualMood;
  eveningMood?: RitualMood;
  focusTaskId?: string;
  focusTaskTitle?: string;
  morningDoneAt?: string;
  eveningDoneAt?: string;
  updatedAt?: string;
}

const DAILY_RITUAL_V1_KEY = "mori:daily-ritual:v1";
const DAILY_RITUAL_V2_KEY = "mori:daily-ritual:v2";
const MAX_STORED_DAYS = 90;

const MORNING_PROMPTS = [
  "What would make today feel like a quiet win?",
  "If you only finish one thing today, what matters most?",
  "What kind of energy do you want to bring into today?",
  "One small promise to yourself before the day speeds up…",
  "What would make tonight feel lighter when you close the day?",
  "Where does your calm focus belong today?",
  "What's one gentle priority worth protecting today?",
];

const EVENING_PROMPTS = [
  "One small thing that went well today…",
  "What are you glad you didn't rush today?",
  "What gave you a bit of energy or calm?",
  "A tiny win, even if it didn't make the to-do list…",
  "Anything you'd like to set down before tomorrow?",
  "What's one moment from today worth remembering?",
  "How are you feeling as the day winds down?",
];

const ALLOWED_MOOD_IDS = new Set<string>(RITUAL_MOODS.map((m) => m.id));

function normalizeMood(value: unknown): RitualMood | undefined {
  if (typeof value === "string" && ALLOWED_MOOD_IDS.has(value)) {
    return value as RitualMood;
  }
  return undefined;
}

function normalizeEntry(
  key: string,
  val: Partial<DailyRitualState>
): DailyRitualState {
  return {
    dateKey: key,
    morningDone: Boolean(val.morningDone),
    eveningDone: Boolean(val.eveningDone),
    morningIntention:
      typeof val.morningIntention === "string" && val.morningIntention.trim()
        ? val.morningIntention
        : undefined,
    eveningReflection:
      typeof val.eveningReflection === "string" && val.eveningReflection.trim()
        ? val.eveningReflection
        : undefined,
    morningMood: normalizeMood(val.morningMood),
    eveningMood: normalizeMood(val.eveningMood),
    focusTaskId:
      typeof val.focusTaskId === "string" && val.focusTaskId.trim()
        ? val.focusTaskId
        : undefined,
    focusTaskTitle:
      typeof val.focusTaskTitle === "string" && val.focusTaskTitle.trim()
        ? val.focusTaskTitle
        : undefined,
    morningDoneAt:
      typeof val.morningDoneAt === "string" ? val.morningDoneAt : undefined,
    eveningDoneAt:
      typeof val.eveningDoneAt === "string" ? val.eveningDoneAt : undefined,
    updatedAt: typeof val.updatedAt === "string" ? val.updatedAt : undefined,
  };
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDailyPrompt(
  kind: "morning" | "evening",
  date: Date = new Date()
): string {
  const list = kind === "morning" ? MORNING_PROMPTS : EVENING_PROMPTS;
  const startOfYear = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - startOfYear.getTime();
  const dayOfYear = Math.floor(diff / 86_400_000);
  return list[Math.abs(dayOfYear) % list.length];
}

function emptyEntry(dateKey: string): DailyRitualState {
  return {
    dateKey,
    morningDone: false,
    eveningDone: false,
  };
}

function loadRitualHistory(): Record<string, DailyRitualState> {
  if (typeof window === "undefined") return {};
  try {
    const rawV2 = window.localStorage.getItem(DAILY_RITUAL_V2_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Record<string, Partial<DailyRitualState>>;
      if (parsed && typeof parsed === "object") {
        const result: Record<string, DailyRitualState> = {};
        for (const [key, val] of Object.entries(parsed)) {
          if (val && typeof val === "object") {
            result[key] = normalizeEntry(key, val);
          }
        }
        return result;
      }
    }

    // One-time read fallback from v1 for today's checkmarks
    const rawV1 = window.localStorage.getItem(DAILY_RITUAL_V1_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as Partial<DailyRitualState>;
      const todayKey = getLocalDateKey();
      if (parsed && parsed.dateKey === todayKey) {
        return {
          [todayKey]: {
            dateKey: todayKey,
            morningDone: Boolean(parsed.morningDone),
            eveningDone: Boolean(parsed.eveningDone),
          },
        };
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return {};
}

function persistRitualHistory(history: Record<string, DailyRitualState>): void {
  if (typeof window === "undefined") return;
  try {
    const keys = Object.keys(history).sort();
    const trimmed: Record<string, DailyRitualState> = {};
    const keepKeys = keys.slice(-MAX_STORED_DAYS);
    for (const key of keepKeys) {
      trimmed[key] = history[key];
    }
    window.localStorage.setItem(DAILY_RITUAL_V2_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTodayRitualState(): DailyRitualState {
  const todayKey = getLocalDateKey();
  const history = loadRitualHistory();
  return history[todayKey] ?? emptyEntry(todayKey);
}

export function loadAllRitualEntries(): DailyRitualState[] {
  const history = loadRitualHistory();
  return Object.values(history)
    .filter(
      (entry) =>
        entry.morningDone ||
        entry.eveningDone ||
        Boolean(entry.morningIntention) ||
        Boolean(entry.eveningReflection) ||
        Boolean(entry.morningMood) ||
        Boolean(entry.eveningMood) ||
        Boolean(entry.focusTaskTitle)
    )
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export interface SaveRitualUpdates {
  text?: string;
  mood?: RitualMood | null;
  focusTaskId?: string | null;
  focusTaskTitle?: string | null;
  markDone?: boolean;
}

export function saveRitualEntry(
  kind: "morning" | "evening",
  updates: SaveRitualUpdates
): DailyRitualState {
  const todayKey = getLocalDateKey();
  const history = loadRitualHistory();
  const current = history[todayKey] ?? emptyEntry(todayKey);
  const nowIso = new Date().toISOString();

  const next: DailyRitualState = {
    ...current,
    dateKey: todayKey,
    updatedAt: nowIso,
  };

  if (kind === "morning") {
    if (updates.text !== undefined) {
      const trimmed = updates.text.trim();
      next.morningIntention = trimmed || undefined;
    }
    if (updates.mood !== undefined) {
      next.morningMood = updates.mood ?? undefined;
    }
    if (updates.focusTaskId !== undefined) {
      next.focusTaskId = updates.focusTaskId ?? undefined;
    }
    if (updates.focusTaskTitle !== undefined) {
      next.focusTaskTitle = updates.focusTaskTitle ?? undefined;
    }
    if (updates.markDone) {
      next.morningDone = true;
      next.morningDoneAt = nowIso;
    }
  } else {
    if (updates.text !== undefined) {
      const trimmed = updates.text.trim();
      next.eveningReflection = trimmed || undefined;
    }
    if (updates.mood !== undefined) {
      next.eveningMood = updates.mood ?? undefined;
    }
    if (updates.markDone) {
      next.eveningDone = true;
      next.eveningDoneAt = nowIso;
    }
  }

  history[todayKey] = next;
  persistRitualHistory(history);
  return next;
}

export function markRitualDone(kind: "morning" | "evening"): DailyRitualState {
  return saveRitualEntry(kind, { markDone: true });
}

export function getRecentRitualDays(
  count: number = 7,
  referenceDate: Date = new Date()
): DailyRitualState[] {
  const history = loadRitualHistory();
  const days: DailyRitualState[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() - i
    );
    const key = getLocalDateKey(d);
    days.push(history[key] ?? emptyEntry(key));
  }
  return days;
}

export async function pushDailyEntryToServer(
  entry: DailyRitualState
): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await fetch("/api/daily-entries", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dateKey: entry.dateKey,
        morningDone: entry.morningDone,
        eveningDone: entry.eveningDone,
        morningIntention: entry.morningIntention ?? null,
        eveningReflection: entry.eveningReflection ?? null,
        morningMood: entry.morningMood ?? null,
        eveningMood: entry.eveningMood ?? null,
        focusTaskId: entry.focusTaskId ?? null,
        focusTaskTitle: entry.focusTaskTitle ?? null,
        morningDoneAt: entry.morningDoneAt ?? null,
        eveningDoneAt: entry.eveningDoneAt ?? null,
      }),
    });
  } catch {
    // Offline or unauthenticated — local cache remains authoritative until next sync
  }
}

export async function syncDailyEntriesFromServer(): Promise<DailyRitualState | null> {
  if (typeof window === "undefined") return null;
  try {
    const res = await fetch("/api/daily-entries?limit=90", {
      method: "GET",
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      entries?: Partial<DailyRitualState>[];
    };
    if (!Array.isArray(data.entries)) return null;

    const localHistory = loadRitualHistory();
    const merged: Record<string, DailyRitualState> = { ...localHistory };

    for (const raw of data.entries) {
      if (!raw || typeof raw.dateKey !== "string") continue;
      const serverEntry = normalizeEntry(raw.dateKey, raw);
      const localEntry = localHistory[raw.dateKey];
      if (!localEntry) {
        merged[raw.dateKey] = serverEntry;
        continue;
      }

      const serverTime = serverEntry.updatedAt
        ? new Date(serverEntry.updatedAt).getTime()
        : 0;
      const localTime = localEntry.updatedAt
        ? new Date(localEntry.updatedAt).getTime()
        : 0;

      if (serverTime >= localTime) {
        merged[raw.dateKey] = {
          ...localEntry,
          ...serverEntry,
        };
      }
    }

    persistRitualHistory(merged);
    const todayKey = getLocalDateKey();
    return merged[todayKey] ?? emptyEntry(todayKey);
  } catch {
    return null;
  }
}
