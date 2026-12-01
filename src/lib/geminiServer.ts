import { prisma } from "@/lib/prisma";
import { decryptSecret } from "@/lib/crypto";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const ALLOWED_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
] as const;

export type GeminiModelId = (typeof ALLOWED_GEMINI_MODELS)[number];

export function normalizeGeminiModel(model?: string | null): GeminiModelId {
  if (model && (ALLOWED_GEMINI_MODELS as readonly string[]).includes(model)) {
    return model as GeminiModelId;
  }
  return DEFAULT_GEMINI_MODEL;
}

export interface SuggestInput {
  userId?: string | null;
  kind: "note" | "task";
  title?: string;
  content?: string;
  section?: string;
  dueDisplay?: string;
  currentTags?: string[];
  userTags?: string[];
  guestApiKey?: string | null;
  guestModel?: string | null;
  signal?: AbortSignal;
}

export type SuggestResult =
  | {
      ok: true;
      tags: string[];
      suggestedTitle?: string;
      source: "personal" | "guest" | "server";
      model: GeminiModelId;
    }
  | {
      ok: false;
      code:
        | "DISABLED"
        | "NEEDS_API_KEY"
        | "INVALID_API_KEY"
        | "RATE_LIMITED"
        | "UPSTREAM_ERROR";
      error: string;
    };

function extractGeminiResponseText(data: any): string | null {
  const parts: Array<{ text?: string; thought?: boolean }> =
    data?.candidates?.[0]?.content?.parts || [];
  const text = parts
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("")
    .trim();
  return text || null;
}

function parseGeminiJson<T>(rawText: string): T | null {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildGenerationConfig(
  model: GeminiModelId,
  temperature: number,
  maxOutputTokens: number,
  responseSchema: Record<string, unknown>
) {
  // Gemini 3+ models use thinkingLevel instead of thinkingBudget
  const thinkingConfig = model.startsWith("gemini-3")
    ? { thinkingConfig: { thinkingLevel: "MINIMAL" } }
    : model !== "gemini-2.5-pro"
      ? { thinkingConfig: { thinkingBudget: 0 } }
      : {};

  return {
    temperature,
    maxOutputTokens: model === "gemini-2.5-pro" ? Math.max(maxOutputTokens, 1024) : maxOutputTokens,
    responseMimeType: "application/json",
    responseSchema,
    ...thinkingConfig,
  };
}

function sanitizeTag(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^#+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned || cleaned.length < 2 || cleaned.length > 24) return null;
  return `#${cleaned}`;
}

async function resolveUserGeminiConfig(options: {
  userId?: string | null;
  guestApiKey?: string | null;
  guestModel?: string | null;
}): Promise<
  | {
      ok: true;
      apiKey: string;
      source: "personal" | "guest" | "server";
      model: GeminiModelId;
    }
  | {
      ok: false;
      code: "DISABLED" | "NEEDS_API_KEY";
      error: string;
    }
> {
  let apiKey: string | null = null;
  let source: "personal" | "guest" | "server" = "server";
  let model: GeminiModelId = normalizeGeminiModel(options.guestModel);

  if (options.userId) {
    try {
      const userRecord = await prisma.user.findUnique({
        where: { id: options.userId },
        select: {
          geminiApiKeyEncrypted: true,
          geminiEnabled: true,
          geminiModel: true,
        },
      });

      if (userRecord) {
        if (!userRecord.geminiEnabled) {
          return {
            ok: false,
            code: "DISABLED",
            error: "Gemini suggestions are disabled in your profile settings.",
          };
        }
        model = normalizeGeminiModel(userRecord.geminiModel);
        const personalKey = decryptSecret(userRecord.geminiApiKeyEncrypted);
        if (personalKey) {
          apiKey = personalKey;
          source = "personal";
        }
      }
    } catch {
      // If DB is temporarily unavailable, fall back to guest/server key if provided
    }
  }

  if (!apiKey && options.guestApiKey?.trim()) {
    apiKey = options.guestApiKey.trim();
    source = "guest";
  }

  if (!apiKey && process.env.GEMINI_API_KEY?.trim()) {
    apiKey = process.env.GEMINI_API_KEY.trim();
    source = "server";
  }

  if (!apiKey) {
    return {
      ok: false,
      code: "NEEDS_API_KEY",
      error: "Add your personal Gemini API key to enable AI features.",
    };
  }

  return { ok: true, apiKey, source, model };
}

function mapGeminiHttpError(status: number, message: string): {
  code: "INVALID_API_KEY" | "RATE_LIMITED" | "UPSTREAM_ERROR";
  error: string;
} {
  const isApiKeyError =
    status === 401 ||
    status === 403 ||
    (status === 400 && /api[_ ]?key|permission/i.test(message));

  if (isApiKeyError) {
    return {
      code: "INVALID_API_KEY",
      error:
        "Your Gemini API key appears invalid or lacks permission. Please check it in settings.",
    };
  }
  if (status === 429) {
    return {
      code: "RATE_LIMITED",
      error: "Gemini rate limit reached. Suggestions will resume shortly.",
    };
  }
  return {
    code: "UPSTREAM_ERROR",
    error: message,
  };
}

export async function generateGeminiSuggestions(
  input: SuggestInput
): Promise<SuggestResult> {
  const resolved = await resolveUserGeminiConfig({
    userId: input.userId,
    guestApiKey: input.guestApiKey,
    guestModel: input.guestModel,
  });

  if (!resolved.ok) {
    return resolved;
  }

  const { apiKey, source, model } = resolved;

  const title = (input.title || "").trim().slice(0, 300);
  const content = (input.content || "").trim().slice(0, 3000);
  const currentSet = new Set(
    (input.currentTags || [])
      .map((t) => sanitizeTag(t))
      .filter((t): t is string => Boolean(t))
  );
  const userTagVocab = Array.from(
    new Set(
      (input.userTags || [])
        .map((t) => sanitizeTag(t))
        .filter((t): t is string => Boolean(t))
    )
  ).slice(0, 40);

  const shouldSuggestTitle =
    input.kind === "note" && !title && content.length >= 30;

  const systemInstruction = [
    "You are Mori's personal tagging assistant for an individual user.",
    "Analyze the user's single note or task and suggest 2 to 4 concise, relevant hashtag labels.",
    "Rules:",
    "- Prefer tags from the user's existing tag vocabulary when they genuinely fit.",
    "- If none of the existing tags fit well, suggest concise 1-word (or short hyphenated) lowercase tags.",
    "- Do NOT repeat any tag already applied to the item.",
    "- Return tags without spaces (e.g. #work, #groceries, #reading, #travel).",
    shouldSuggestTitle
      ? "- Since the note has no title yet, also provide a short, natural 2-5 word suggestedTitle."
      : "- Omit suggestedTitle or leave it empty.",
  ].join("\n");

  const userPromptLines = [
    `Item type: ${input.kind}`,
    input.section ? `Task section: ${input.section}` : null,
    input.dueDisplay ? `Due: ${input.dueDisplay}` : null,
    title ? `Title: ${title}` : null,
    content ? `Content:\n${content}` : null,
    currentSet.size > 0
      ? `Already applied tags (do not suggest these): ${Array.from(currentSet).join(", ")}`
      : "Already applied tags: none",
    userTagVocab.length > 0
      ? `User's existing tag vocabulary: ${userTagVocab.join(", ")}`
      : "User's existing tag vocabulary: #work, #ideas, #home, #travel, #recipes, #reading, #health",
  ]
    .filter(Boolean)
    .join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: input.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPromptLines }],
          },
        ],
        generationConfig: buildGenerationConfig(model, 0.2, 300, {
          type: "OBJECT",
          properties: {
            tags: {
              type: "ARRAY",
              items: { type: "STRING" },
            },
            ...(shouldSuggestTitle
              ? {
                  suggestedTitle: {
                    type: "STRING",
                  },
                }
              : {}),
          },
          required: ["tags"],
        }),
      }),
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      const message =
        errBody?.error?.message || `Gemini API returned ${response.status}`;
      return { ok: false, ...mapGeminiHttpError(response.status, message) };
    }

    const data = await response.json();
    const rawText = extractGeminiResponseText(data);

    if (!rawText) {
      return {
        ok: true,
        tags: [],
        source,
        model,
      };
    }

    const parsed =
      parseGeminiJson<{ tags?: unknown; suggestedTitle?: unknown }>(rawText) ||
      {};

    const rawTags = Array.isArray(parsed.tags) ? parsed.tags : [];
    const uniqueTags: string[] = [];
    const seen = new Set<string>(currentSet);

    for (const item of rawTags) {
      if (typeof item !== "string") continue;
      const normalized = sanitizeTag(item);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      uniqueTags.push(normalized);
      if (uniqueTags.length >= 4) break;
    }

    const suggestedTitle =
      shouldSuggestTitle && typeof parsed.suggestedTitle === "string"
        ? parsed.suggestedTitle.trim().slice(0, 80) || undefined
        : undefined;

    return {
      ok: true,
      tags: uniqueTags,
      suggestedTitle,
      source,
      model,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    return {
      ok: false,
      code: "UPSTREAM_ERROR",
      error:
        err instanceof Error
          ? err.message
          : "Failed to reach Gemini API.",
    };
  }
}

export interface TaskSummaryItem {
  title: string;
  completed: boolean;
  section: string;
  dueDisplay?: string;
  tags?: string[];
}

export interface TaskSummaryInput {
  userId?: string | null;
  tasks: TaskSummaryItem[];
  guestApiKey?: string | null;
  guestModel?: string | null;
  signal?: AbortSignal;
}

export type TaskSummaryResult =
  | {
      ok: true;
      headline: string;
      summary: string;
      focusItems: string[];
      source: "personal" | "guest" | "server";
      model: GeminiModelId;
    }
  | {
      ok: false;
      code:
        | "DISABLED"
        | "NEEDS_API_KEY"
        | "INVALID_API_KEY"
        | "RATE_LIMITED"
        | "UPSTREAM_ERROR";
      error: string;
    };

export async function generateGeminiTaskSummary(
  input: TaskSummaryInput
): Promise<TaskSummaryResult> {
  const resolved = await resolveUserGeminiConfig({
    userId: input.userId,
    guestApiKey: input.guestApiKey,
    guestModel: input.guestModel,
  });

  if (!resolved.ok) {
    return resolved;
  }

  const { apiKey, source, model } = resolved;

  const trimmedTasks = input.tasks.slice(0, 60).map((t) => ({
    title: t.title.trim().slice(0, 140),
    completed: Boolean(t.completed),
    section: t.section,
    dueDisplay: t.dueDisplay || "",
    tags: (t.tags || []).slice(0, 5),
  }));

  const pendingCount = trimmedTasks.filter((t) => !t.completed).length;
  const completedCount = trimmedTasks.length - pendingCount;

  const systemInstruction = [
    "You are Mori's personal productivity assistant for an individual user.",
    "Write a concise, encouraging, and practical summary of the user's current tasks.",
    "Rules:",
    "- headline: 4 to 7 words summarizing the current state (e.g. '3 key priorities due today' or 'All caught up for today').",
    "- summary: 2 concise sentences highlighting urgent/today items, themes/tags, and completion progress.",
    "- focusItems: 0 to 3 very short bullet highlights (max 8 words each) of the top pending tasks to tackle next. If all tasks are completed, return an empty array.",
    "- Refer only to the tasks provided. Be warm, clear, and direct.",
  ].join("\n");

  const taskLines = trimmedTasks
    .map(
      (t, idx) =>
        `${idx + 1}. [${t.completed ? "DONE" : "TODO"}] (${t.section}${
          t.dueDisplay ? `, ${t.dueDisplay}` : ""
        }) ${t.title}${t.tags.length > 0 ? ` ${t.tags.join(" ")}` : ""}`
    )
    .join("\n");

  const userPrompt = [
    `Total tasks: ${trimmedTasks.length} (${pendingCount} pending, ${completedCount} completed)`,
    "Tasks:",
    taskLines,
  ].join("\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: input.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: buildGenerationConfig(model, 0.3, 512, {
          type: "OBJECT",
          properties: {
            headline: { type: "STRING" },
            summary: { type: "STRING" },
            focusItems: {
              type: "ARRAY",
              items: { type: "STRING" },
            },
          },
          required: ["headline", "summary", "focusItems"],
        }),
      }),
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      const message =
        errBody?.error?.message || `Gemini API returned ${response.status}`;
      return { ok: false, ...mapGeminiHttpError(response.status, message) };
    }

    const data = await response.json();
    const rawText = extractGeminiResponseText(data);

    if (!rawText) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Gemini returned an empty summary.",
      };
    }

    const parsed = parseGeminiJson<{
      headline?: unknown;
      summary?: unknown;
      focusItems?: unknown;
    }>(rawText);

    if (!parsed) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Could not parse Gemini summary response.",
      };
    }

    const headline =
      typeof parsed.headline === "string" && parsed.headline.trim()
        ? parsed.headline.trim().slice(0, 100)
        : "Your task summary";
    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 500)
        : "";
    const focusItems = Array.isArray(parsed.focusItems)
      ? parsed.focusItems
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 100))
          .slice(0, 3)
      : [];

    return {
      ok: true,
      headline,
      summary,
      focusItems,
      source,
      model,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    return {
      ok: false,
      code: "UPSTREAM_ERROR",
      error:
        err instanceof Error ? err.message : "Failed to reach Gemini API.",
    };
  }
}

export interface NoteAskItem {
  id: string;
  title: string;
  content: string;
  tag?: string;
  date?: string;
}

export interface NoteAskInput {
  userId?: string | null;
  query: string;
  notes: NoteAskItem[];
  guestApiKey?: string | null;
  guestModel?: string | null;
  signal?: AbortSignal;
}

export type NoteAskResult =
  | {
      ok: true;
      answer: string;
      sourceNoteId: string | null;
      sourceNoteTitle: string | null;
      source: "personal" | "guest" | "server";
      model: GeminiModelId;
    }
  | {
      ok: false;
      code:
        | "DISABLED"
        | "NEEDS_API_KEY"
        | "INVALID_API_KEY"
        | "RATE_LIMITED"
        | "UPSTREAM_ERROR";
      error: string;
    };

/**
 * Answers a user's question using their notes as context via Gemini.
 */
export async function askNotesWithGemini(
  input: NoteAskInput
): Promise<NoteAskResult> {
  const resolved = await resolveUserGeminiConfig({
    userId: input.userId,
    guestApiKey: input.guestApiKey,
    guestModel: input.guestModel,
  });

  if (!resolved.ok) {
    return resolved;
  }

  const { apiKey, source, model } = resolved;

  const trimmedNotes = input.notes.slice(0, 80).map((n) => ({
    id: String(n.id),
    title: (n.title || "").trim().slice(0, 120),
    content: (n.content || "").trim().slice(0, 600),
    tag: (n.tag || "").trim().slice(0, 60),
    date: (n.date || "").trim().slice(0, 40),
  }));

  const systemInstruction = [
    "You are Mori's personal note search assistant.",
    "Answer the user's question concisely using ONLY the provided notes.",
    "Rules:",
    "- answer: 1 to 2 clear, direct sentences answering the question. Wrap key dates, numbers, names, or facts in **double asterisks** for emphasis (e.g. 'The launch moved to **Nov 4**, after the payment provider review.').",
    "- If the notes do not contain enough information to answer, say so honestly in 1 short sentence and set sourceNoteId and sourceNoteTitle to null.",
    "- sourceNoteId: the exact string id of the single most relevant note that answers the question, or null if none.",
    "- sourceNoteTitle: a short display title (2 to 5 words) for that note (preferring its title, or a concise label from its content), or null if sourceNoteId is null.",
  ].join("\n");

  const notesBlock = trimmedNotes
    .map(
      (n, idx) =>
        `[Note ${idx + 1}] id="${n.id}"${n.title ? ` title="${n.title}"` : ""}${
          n.tag ? ` tags="${n.tag}"` : ""
        }${n.date ? ` date="${n.date}"` : ""}\n${n.content || "(empty)"}`
    )
    .join("\n\n");

  const userPrompt = `Question: ${input.query.trim().slice(0, 300)}\n\nNotes:\n${notesBlock}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: input.signal,
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: buildGenerationConfig(model, 0.2, 384, {
          type: "OBJECT",
          properties: {
            answer: { type: "STRING" },
            sourceNoteId: { type: "STRING", nullable: true },
            sourceNoteTitle: { type: "STRING", nullable: true },
          },
          required: ["answer"],
        }),
      }),
    });

    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      const message =
        errBody?.error?.message || `Gemini API returned ${response.status}`;
      return { ok: false, ...mapGeminiHttpError(response.status, message) };
    }

    const data = await response.json();
    const rawText = extractGeminiResponseText(data);

    if (!rawText) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Gemini returned an empty answer.",
      };
    }

    const parsed = parseGeminiJson<{
      answer?: unknown;
      sourceNoteId?: unknown;
      sourceNoteTitle?: unknown;
    }>(rawText);

    if (!parsed || typeof parsed.answer !== "string" || !parsed.answer.trim()) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Could not parse Gemini answer.",
      };
    }

    const validIds = new Set(trimmedNotes.map((n) => n.id));
    const rawSourceId =
      typeof parsed.sourceNoteId === "string" ? parsed.sourceNoteId.trim() : null;
    const sourceNoteId = rawSourceId && validIds.has(rawSourceId) ? rawSourceId : null;

    let sourceNoteTitle: string | null = null;
    if (sourceNoteId) {
      const matched = trimmedNotes.find((n) => n.id === sourceNoteId);
      const rawTitle =
        typeof parsed.sourceNoteTitle === "string"
          ? parsed.sourceNoteTitle.trim()
          : "";
      sourceNoteTitle =
        rawTitle || matched?.title || "Open note";
      sourceNoteTitle = sourceNoteTitle.slice(0, 48);
    }

    return {
      ok: true,
      answer: parsed.answer.trim().slice(0, 600),
      sourceNoteId,
      sourceNoteTitle,
      source,
      model,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw err;
    }
    return {
      ok: false,
      code: "UPSTREAM_ERROR",
      error:
        err instanceof Error ? err.message : "Failed to reach Gemini API.",
    };
  }
}
