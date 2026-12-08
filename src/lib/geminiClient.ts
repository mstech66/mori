import { normalizeTag } from "@/store/Note";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const GEMINI_MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (Fast, Recommended)" },
  { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite (Ultra-fast)" },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro (Deepest)" },
] as const;

export interface LocalGeminiConfig {
  enabled: boolean;
  apiKey: string;
  model: string;
}

const LOCAL_STORAGE_KEY = "mori:gemini:guest";
export const GEMINI_CONFIG_CHANGED_EVENT = "mori:gemini-config-changed";

export function getLocalGeminiConfig(): LocalGeminiConfig {
  if (typeof window === "undefined") {
    return { enabled: true, apiKey: "", model: DEFAULT_GEMINI_MODEL };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return { enabled: true, apiKey: "", model: DEFAULT_GEMINI_MODEL };
    }
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model:
        typeof parsed.model === "string" && parsed.model
          ? parsed.model
          : DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return { enabled: true, apiKey: "", model: DEFAULT_GEMINI_MODEL };
  }
}

export function saveLocalGeminiConfig(config: Partial<LocalGeminiConfig>): void {
  if (typeof window === "undefined") return;
  const current = getLocalGeminiConfig();
  const next: LocalGeminiConfig = {
    enabled: config.enabled ?? current.enabled,
    apiKey: config.apiKey ?? current.apiKey,
    model: config.model ?? current.model,
  };
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(GEMINI_CONFIG_CHANGED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function notifyGeminiConfigChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(GEMINI_CONFIG_CHANGED_EVENT));
}

/**
 * Ensures every tag token in a free-form input string begins with `#` while typing.
 */
export function formatTagInput(value: string): string {
  if (!value) return "";
  return value
    .replace(/#{2,}/g, "#")
    .replace(/(^|[\s,;]+)(?!#|[\s,;]|$)([^\s,;]+)/g, "$1#$2");
}

/**
 * Parses a space/comma-separated tag string into normalized `#tag` tokens.
 */
export function parseTagList(tagString: string | undefined | null): string[] {
  if (!tagString) return [];
  return tagString
    .split(/[\s,;]+/)
    .map(normalizeTag)
    .filter(Boolean)
    .map((t) => `#${t}`);
}

/**
 * Appends a suggested `#tag` to an existing tag input string without duplicating it.
 */
export function appendTagToString(current: string, newTag: string): string {
  const formatted = newTag.trim().startsWith("#")
    ? newTag.trim()
    : `#${newTag.trim()}`;
  const normalizedNew = normalizeTag(formatted);
  if (!normalizedNew) return current;

  const existing = parseTagList(current);
  if (existing.some((t) => normalizeTag(t) === normalizedNew)) {
    return current;
  }

  const trimmed = current.trim();
  return trimmed ? `${trimmed} ${formatted}` : formatted;
}
