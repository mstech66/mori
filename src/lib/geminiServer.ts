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

export interface SuggestedTaskPayload {
  title: string;
  section: "today" | "this_week" | "later";
  dueDisplay: string;
  recurrence?: "daily" | "weekdays" | "weekly" | "monthly" | null;
}

export type SuggestResult =
  | {
      ok: true;
      tags: string[];
      suggestedTitle?: string;
      suggestedTask?: SuggestedTaskPayload;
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
    input.kind === "note" && !title && content.length >= 45;
  const shouldSuggestTask =
    input.kind === "note" && title.length + content.length >= 10;

  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const systemInstruction = [
    "You are Mori's personal assistant for an individual user.",
    "Analyze the user's single note or task and suggest 2 to 4 concise, relevant hashtag labels.",
    "Rules:",
    "- Prefer tags from the user's existing tag vocabulary when they genuinely fit.",
    "- If none of the existing tags fit well, suggest concise 1-word (or short hyphenated) lowercase tags.",
    "- Do NOT repeat any tag already applied to the item.",
    "- Return tags without spaces (e.g. #work, #groceries, #reading, #travel).",
    shouldSuggestTitle
      ? "- Since the note has no title yet, also provide a clean 2-4 word suggestedTitle summarizing the topic (never include dates, times, or meta text like 'relative to')."
      : "- Omit suggestedTitle or leave it empty.",
    shouldSuggestTask
      ? "- If the note clearly expresses an actionable reminder, plan, or to-do (e.g. 'need to pay rent every 5th of month', 'watch big boss tomorrow at 10:30', 'code everyday after 7 pm'), ALSO include suggestedTask with: title (concise 1-5 words of ONLY the core action â€” NEVER include dates, times, or repeat words like 'after 7 PM', 'tomorrow', or 'every day', e.g. 'Pay rent', 'Watch Big Boss', 'Code'), section ('today' | 'this_week' | 'later'), dueDisplay (e.g. 'Today', 'Thu 7:00 PM', 'Jan 5' using Current date below), and recurrence ('none' | 'daily' | 'weekdays' | 'weekly' | 'monthly'). IMPORTANT: set recurrence to 'none' unless the note explicitly says it repeats (e.g. 'every day', 'everyday', 'daily', 'every weekday', 'every week', 'every month', 'every 5th'). If the note is purely informational/reference (links, quotes, meeting notes with no user action), omit suggestedTask."
      : "- Omit suggestedTask.",
  ].join("\n");

  const userPromptLines = [
    `Item type: ${input.kind}`,
    `Current date: ${todayLabel}`,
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
        generationConfig: buildGenerationConfig(model, 0.2, 450, {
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
            ...(shouldSuggestTask
              ? {
                  suggestedTask: {
                    type: "OBJECT",
                    properties: {
                      title: { type: "STRING" },
                      section: {
                        type: "STRING",
                        enum: ["today", "this_week", "later"],
                      },
                      dueDisplay: { type: "STRING" },
                      recurrence: {
                        type: "STRING",
                        enum: ["none", "daily", "weekdays", "weekly", "monthly"],
                      },
                    },
                    required: ["title", "section", "dueDisplay"],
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
      parseGeminiJson<{
        tags?: unknown;
        suggestedTitle?: unknown;
        suggestedTask?: {
          title?: unknown;
          section?: unknown;
          dueDisplay?: unknown;
          recurrence?: unknown;
        };
      }>(rawText) || {};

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

    let suggestedTask: SuggestedTaskPayload | undefined;
    if (
      shouldSuggestTask &&
      parsed.suggestedTask &&
      typeof parsed.suggestedTask.title === "string"
    ) {
      const rawTaskTitle = parsed.suggestedTask.title.trim().slice(0, 100);
      const taskTitle =
        rawTaskTitle
          .replace(/\s+(?:at|by|after|before|around|on)\s+\d{1,2}(?::\d{2})?\s*(?:[ap]m)?$/i, "")
          .trim() || rawTaskTitle;
      if (taskTitle) {
        const rawSection = parsed.suggestedTask.section;
        const section: "today" | "this_week" | "later" =
          rawSection === "this_week" || rawSection === "later"
            ? rawSection
            : "today";
        const dueDisplay =
          typeof parsed.suggestedTask.dueDisplay === "string" &&
          parsed.suggestedTask.dueDisplay.trim()
            ? parsed.suggestedTask.dueDisplay.trim().slice(0, 32)
            : "Today";
        const rawRecurrence = parsed.suggestedTask.recurrence;
        const noteText = `${title} ${content}`;
        const hasExplicitRecurrence =
          /\b(every\s*day|every|daily|weekdays?|weekly|monthly|each\s+(?:day|week|month|mon|tue|wed|thu|fri|sat|sun))\b/i.test(
            noteText
          );
        let recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null =
          hasExplicitRecurrence &&
          (rawRecurrence === "daily" ||
            rawRecurrence === "weekdays" ||
            rawRecurrence === "weekly" ||
            rawRecurrence === "monthly")
            ? rawRecurrence
            : null;
        if (!recurrence && /\b(everyday|every\s+day|daily)\b/i.test(noteText)) {
          recurrence = "daily";
        } else if (!recurrence && /\b(every\s+weekday|weekdays)\b/i.test(noteText)) {
          recurrence = "weekdays";
        } else if (!recurrence && /\b(every\s+week|weekly)\b/i.test(noteText)) {
          recurrence = "weekly";
        } else if (!recurrence && /\b(every\s+month|monthly)\b/i.test(noteText)) {
          recurrence = "monthly";
        }
        suggestedTask = {
          title: taskTitle,
          section,
          dueDisplay,
          recurrence,
        };
      }
    }

    return {
      ok: true,
      tags: uniqueTags,
      suggestedTitle,
      suggestedTask,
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

export interface TaskAskSubtask {
  title: string;
  completed: boolean;
}

export interface TaskAskItem {
  id: string;
  title: string;
  completed: boolean;
  section?: string;
  dueDisplay?: string;
  tags?: string[];
  subtasks?: TaskAskSubtask[];
  completedAt?: string;
}

export interface NoteAskInput {
  userId?: string | null;
  query: string;
  notes: NoteAskItem[];
  tasks?: TaskAskItem[];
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

  const trimmedTasks = (input.tasks ?? []).slice(0, 120).map((t) => ({
    id: String(t.id),
    title: (t.title || "").trim().slice(0, 160),
    completed: Boolean(t.completed),
    section: (t.section || "").trim().slice(0, 24),
    dueDisplay: (t.dueDisplay || "").trim().slice(0, 40),
    tags: Array.isArray(t.tags) ? t.tags.slice(0, 6) : [],
    subtasks: Array.isArray(t.subtasks)
      ? t.subtasks.slice(0, 20).map((s) => ({
          title: (s.title || "").trim().slice(0, 80),
          completed: Boolean(s.completed),
        }))
      : [],
    completedAt: (t.completedAt || "").trim().slice(0, 40),
  }));

  const hasTasks = trimmedTasks.length > 0;

  // Pre-compute exact counts so Gemini never miscounts tasks, subtasks, or note checklists
  const completedTasksCount = trimmedTasks.filter((t) => t.completed).length;
  const pendingTasksCount = trimmedTasks.length - completedTasksCount;
  let totalSubtasksCount = 0;
  let completedSubtasksCount = 0;
  for (const t of trimmedTasks) {
    totalSubtasksCount += t.subtasks.length;
    completedSubtasksCount += t.subtasks.filter((s) => s.completed).length;
  }

  let totalNoteChecklistCount = 0;
  let completedNoteChecklistCount = 0;
  for (const n of trimmedNotes) {
    const lines = n.content.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*[-*]\s+\[([ xX])\]\s?/);
      if (m) {
        totalNoteChecklistCount += 1;
        if (m[1].toLowerCase() === "x") {
          completedNoteChecklistCount += 1;
        }
      }
    }
  }

  const systemInstruction = [
    hasTasks
      ? "You are Mori's personal assistant for searching and answering questions about the user's notes and tasks."
      : "You are Mori's personal note search assistant.",
    hasTasks
      ? "Answer the user's question concisely using ONLY the provided Summary, Notes, and Tasks."
      : "Answer the user's question concisely using ONLY the provided notes.",
    "Rules:",
    "- answer: 1 to 3 clear, direct sentences answering the question. Wrap key dates, numbers, names, task titles, or facts in **double asterisks** for emphasis (e.g. 'You completed **3 tasks** overall.').",
    hasTasks
      ? "- When the user asks about tasks, completed items, subtasks, or checklists, use the exact counts from the Summary and the Tasks/Notes lists. Distinguish clearly between completed tasks, subtasks, and note checklist items when relevant."
      : "",
    hasTasks
      ? "- If neither the notes nor the tasks contain enough information to answer, say so honestly in 1 short sentence and set sourceNoteId and sourceNoteTitle to null."
      : "- If the notes do not contain enough information to answer, say so honestly in 1 short sentence and set sourceNoteId and sourceNoteTitle to null.",
    "- sourceNoteId: the exact string id of the single most relevant note that answers the question, or null if the answer comes from tasks or no note is relevant.",
    "- sourceNoteTitle: a short display title (2 to 5 words) for that note (preferring its title, or a concise label from its content), or null if sourceNoteId is null.",
  ]
    .filter(Boolean)
    .join("\n");

  const summaryBlock = hasTasks
    ? [
        "Summary:",
        `- Tasks: ${trimmedTasks.length} total (${completedTasksCount} completed, ${pendingTasksCount} pending)`,
        `- Task subtasks: ${completedSubtasksCount} completed out of ${totalSubtasksCount} total`,
        `- Notes: ${trimmedNotes.length} total (note checklist items: ${completedNoteChecklistCount} completed out of ${totalNoteChecklistCount} total)`,
        "",
      ].join("\n")
    : "";

  const notesBlock =
    trimmedNotes.length > 0
      ? trimmedNotes
          .map(
            (n, idx) =>
              `[Note ${idx + 1}] id="${n.id}"${n.title ? ` title="${n.title}"` : ""}${
                n.tag ? ` tags="${n.tag}"` : ""
              }${n.date ? ` date="${n.date}"` : ""}\n${n.content || "(empty)"}`
          )
          .join("\n\n")
      : "(no notes)";

  const tasksBlock = hasTasks
    ? "\n\nTasks:\n" +
      trimmedTasks
        .map((t, idx) => {
          const doneSubs = t.subtasks.filter((s) => s.completed).length;
          const subStr =
            t.subtasks.length > 0
              ? ` subtasks="${doneSubs}/${t.subtasks.length} (${t.subtasks
                  .map((s) => `${s.completed ? "[x]" : "[ ]"} ${s.title}`)
                  .join(", ")})"`
              : "";
          return `[Task ${idx + 1}] status="${t.completed ? "completed" : "pending"}"${
            t.section ? ` section="${t.section}"` : ""
          }${t.dueDisplay ? ` due="${t.dueDisplay}"` : ""}${
            t.completedAt ? ` completedAt="${t.completedAt}"` : ""
          }${t.tags.length > 0 ? ` tags="${t.tags.join(" ")}"` : ""}${subStr} â€” ${t.title}`;
        })
        .join("\n")
    : "";

  const userPrompt = `Question: ${input.query.trim().slice(0, 300)}\n\n${summaryBlock}Notes:\n${notesBlock}${tasksBlock}`;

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

export interface VoiceSuggestedTask {
  title: string;
  section: "today" | "this_week" | "later";
  dueDisplay: string;
  recurrence: "daily" | "weekdays" | "weekly" | "monthly" | null;
  tags: string[];
  subtasks: string[];
}

export interface VoiceSuggestedNote {
  title: string | null;
  content: string;
  tags: string[];
  color: string;
}

export interface VoiceParseInput {
  userId?: string | null;
  transcript: string;
  userTags?: string[];
  todayLabel?: string;
  guestApiKey?: string | null;
  guestModel?: string | null;
  signal?: AbortSignal;
}

export type VoiceParseResult =
  | {
      ok: true;
      summary: string;
      recommendedAction: "task" | "note" | "both";
      tasks: VoiceSuggestedTask[];
      note: VoiceSuggestedNote | null;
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

const VOICE_NOTE_COLORS = new Set([
  "#fbe89d",
  "#cbe5fa",
  "#c4f99b",
  "#dec8fa",
  "#ffd6ba",
  "#b8f2e6",
  "#f8c8dc",
]);

export async function parseVoiceTranscriptWithGemini(
  input: VoiceParseInput
): Promise<VoiceParseResult> {
  const resolved = await resolveUserGeminiConfig({
    userId: input.userId,
    guestApiKey: input.guestApiKey,
    guestModel: input.guestModel,
  });

  if (!resolved.ok) {
    return resolved;
  }

  const { apiKey, source, model } = resolved;
  const transcript = input.transcript.trim().slice(0, 4000);
  const existingTags = (input.userTags || [])
    .map((t) => sanitizeTag(t))
    .filter((t): t is string => Boolean(t))
    .slice(0, 30);

  const todayLabel = (input.todayLabel || new Date().toDateString()).slice(0, 60);

  const systemInstruction = [
    "You are Mori's voice-to-organization assistant.",
    "The user spoke freely into a microphone. Analyze their spoken text and suggest whether to create tasks, a note, or both.",
    "Guidelines:",
    "- Actionable items, reminders, errands, deadlines, or 'remind me to...' / 'I need to...' become tasks in `tasks`.",
    "- Ideas, meeting recaps, journal thoughts, recipes, lists of facts, or reference info become a note in `note`.",
    "- If the user mentions BOTH actionable items and general thoughts/info, return BOTH `tasks` and `note` with `recommendedAction: \"both\"`.",
    "- Even if the user only asks for a note, you can omit `tasks` (empty array); if they only mention tasks, set `note` to null.",
    "- For each task: infer `section` ('today', 'this_week', or 'later'), `dueDisplay` ('Today', 'Tomorrow', 'No date', or short date like 'Fri, Dec 18', optionally with time like 'Today Â· 5:00 PM'), `recurrence` ('daily', 'weekdays', 'weekly', 'monthly', or null â€” e.g. 'every day'/'every morning' -> 'daily', 'every weekday'/'Mon-Fri' -> 'weekdays', 'every week'/'every Monday' -> 'weekly', 'every month' -> 'monthly'), up to 2 short `#tags`, and optional `subtasks` if they listed steps.",
    "- For `note`: provide a concise `title` (or null if very brief), clean well-structured `content`, up to 3 `#tags`, and a pastel `color` from ['#fbe89d', '#cbe5fa', '#c4f99b', '#dec8fa', '#ffd6ba', '#b8f2e6', '#f8c8dc'].",
    "- Prefer reusing relevant tags from `Existing user tags` when applicable.",
    "- Write `summary` as a friendly, concise 1-sentence confirmation (under ~14 words) of what you understood.",
  ].join("\n");

  const userPrompt = [
    `Today's date: ${todayLabel}`,
    existingTags.length > 0
      ? `Existing user tags: ${existingTags.join(", ")}`
      : "Existing user tags: none",
    `Spoken transcript:\n"""\n${transcript}\n"""`,
  ].join("\n\n");

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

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
        generationConfig: buildGenerationConfig(model, 0.2, 768, {
          type: "OBJECT",
          properties: {
            summary: { type: "STRING" },
            recommendedAction: {
              type: "STRING",
              enum: ["task", "note", "both"],
            },
            tasks: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  title: { type: "STRING" },
                  section: {
                    type: "STRING",
                    enum: ["today", "this_week", "later"],
                  },
                  dueDisplay: { type: "STRING" },
                  recurrence: {
                    type: "STRING",
                    enum: ["daily", "weekdays", "weekly", "monthly"],
                    nullable: true,
                  },
                  tags: {
                    type: "ARRAY",
                    items: { type: "STRING" },
                  },
                  subtasks: {
                    type: "ARRAY",
                    items: { type: "STRING" },
                  },
                },
                required: ["title", "section", "dueDisplay"],
              },
            },
            note: {
              type: "OBJECT",
              nullable: true,
              properties: {
                title: { type: "STRING", nullable: true },
                content: { type: "STRING" },
                tags: {
                  type: "ARRAY",
                  items: { type: "STRING" },
                },
                color: { type: "STRING" },
              },
              required: ["content"],
            },
          },
          required: ["summary", "recommendedAction", "tasks"],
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
        error: "Gemini returned an empty response.",
      };
    }

    const parsed = parseGeminiJson<{
      summary?: unknown;
      recommendedAction?: unknown;
      tasks?: unknown;
      note?: unknown;
    }>(rawText);

    if (!parsed) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Could not parse Gemini voice response.",
      };
    }

    const tasks: VoiceSuggestedTask[] = Array.isArray(parsed.tasks)
      ? parsed.tasks
          .slice(0, 8)
          .map((item): VoiceSuggestedTask | null => {
            if (!item || typeof item !== "object") return null;
            const t = item as Record<string, unknown>;
            const title = typeof t.title === "string" ? t.title.trim() : "";
            if (!title) return null;
            const section =
              t.section === "today" ||
              t.section === "this_week" ||
              t.section === "later"
                ? t.section
                : "today";
            const dueDisplay =
              typeof t.dueDisplay === "string" && t.dueDisplay.trim()
                ? t.dueDisplay.trim().slice(0, 40)
                : section === "today"
                ? "Today"
                : "No date";
            const recurrence =
              t.recurrence === "daily" ||
              t.recurrence === "weekdays" ||
              t.recurrence === "weekly" ||
              t.recurrence === "monthly"
                ? t.recurrence
                : null;
            const tags = Array.isArray(t.tags)
              ? t.tags
                  .map((tag) => (typeof tag === "string" ? sanitizeTag(tag) : null))
                  .filter((tag): tag is string => Boolean(tag))
                  .slice(0, 3)
              : [];
            const subtasks = Array.isArray(t.subtasks)
              ? t.subtasks
                  .map((s) => (typeof s === "string" ? s.trim() : ""))
                  .filter(Boolean)
                  .slice(0, 6)
              : [];
            return {
              title: title.slice(0, 180),
              section,
              dueDisplay,
              recurrence,
              tags,
              subtasks,
            };
          })
          .filter((t): t is VoiceSuggestedTask => Boolean(t))
      : [];

    let note: VoiceSuggestedNote | null = null;
    if (parsed.note && typeof parsed.note === "object") {
      const n = parsed.note as Record<string, unknown>;
      const content = typeof n.content === "string" ? n.content.trim() : "";
      if (content) {
        const title =
          typeof n.title === "string" && n.title.trim()
            ? n.title.trim().slice(0, 100)
            : null;
        const tags = Array.isArray(n.tags)
          ? n.tags
              .map((tag) => (typeof tag === "string" ? sanitizeTag(tag) : null))
              .filter((tag): tag is string => Boolean(tag))
              .slice(0, 4)
          : [];
        const rawColor = typeof n.color === "string" ? n.color.trim().toLowerCase() : "";
        const color = VOICE_NOTE_COLORS.has(rawColor) ? rawColor : "#fbe89d";
        note = { title, content: content.slice(0, 4000), tags, color };
      }
    }

    const recommendedAction: "task" | "note" | "both" =
      parsed.recommendedAction === "task" ||
      parsed.recommendedAction === "note" ||
      parsed.recommendedAction === "both"
        ? parsed.recommendedAction
        : tasks.length > 0 && note
        ? "both"
        : tasks.length > 0
        ? "task"
        : "note";

    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 220)
        : "Here is what I understood from your voice note.";

    return {
      ok: true,
      summary,
      recommendedAction,
      tasks,
      note,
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


export interface WeeklyRecapEntry {
  dateKey: string;
  morningDone?: boolean;
  eveningDone?: boolean;
  morningIntention?: string;
  eveningReflection?: string;
  morningMood?: string;
  eveningMood?: string;
  focusTaskTitle?: string;
}

export interface WeeklyRecapInput {
  userId?: string | null;
  entries: WeeklyRecapEntry[];
  guestApiKey?: string | null;
  guestModel?: string | null;
  signal?: AbortSignal;
}

export type WeeklyRecapResult =
  | {
      ok: true;
      title: string;
      lines: string[];
      gentleNote: string;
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

export async function generateGeminiWeeklyRecap(
  input: WeeklyRecapInput
): Promise<WeeklyRecapResult> {
  const resolved = await resolveUserGeminiConfig({
    userId: input.userId,
    guestApiKey: input.guestApiKey,
    guestModel: input.guestModel,
  });

  if (!resolved.ok) {
    return resolved;
  }

  const { apiKey, source, model } = resolved;

  const trimmedEntries = input.entries.slice(0, 14);
  const entryLines = trimmedEntries
    .map((e) => {
      const parts: string[] = [];
      if (e.morningMood) parts.push(`morning mood: ${e.morningMood}`);
      if (e.focusTaskTitle)
        parts.push(`anchor: "${e.focusTaskTitle.slice(0, 160)}"`);
      if (e.morningIntention)
        parts.push(`intention: "${e.morningIntention.slice(0, 260)}"`);
      if (e.eveningMood) parts.push(`evening mood: ${e.eveningMood}`);
      if (e.eveningReflection)
        parts.push(`reflection: "${e.eveningReflection.slice(0, 260)}"`);
      if (parts.length === 0) {
        const checks = [
          e.morningDone ? "morning check-in" : null,
          e.eveningDone ? "evening check-in" : null,
        ].filter(Boolean);
        parts.push(checks.length > 0 ? checks.join(", ") : "checked in");
      }
      return `- ${e.dateKey}: ${parts.join(" | ")}`;
    })
    .join("\n");

  const systemInstruction = [
    "You are Mori's calm, warm journaling companion writing a short weekly postcard for one user.",
    "Reflect back what they lived through over the past week using ONLY the entries provided.",
    "Rules:",
    "- title: 3 to 6 warm, understated words (e.g. 'A steady, thoughtful week').",
    "- lines: exactly 3 concise sentences (max 24 words each) weaving together moods, intentions, anchors, and small wins. Never sound corporate, preachy, or guilt-tripping.",
    "- gentleNote: 1 short, kind closing thought for the week ahead (max 16 words).",
    "- If there are only 1 or 2 short entries, keep it cozy, honest, and grounded â€” never invent facts.",
  ].join("\n");

  const userPrompt = [
    `Recent daily check-ins (${trimmedEntries.length} ${
      trimmedEntries.length === 1 ? "day" : "days"
    }):`,
    entryLines,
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
        generationConfig: buildGenerationConfig(model, 0.45, 512, {
          type: "OBJECT",
          properties: {
            title: { type: "STRING" },
            lines: {
              type: "ARRAY",
              items: { type: "STRING" },
            },
            gentleNote: { type: "STRING" },
          },
          required: ["title", "lines", "gentleNote"],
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
        error: "Gemini returned an empty recap.",
      };
    }

    const parsed = parseGeminiJson<{
      title?: unknown;
      lines?: unknown;
      gentleNote?: unknown;
    }>(rawText);

    if (!parsed) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Could not parse the weekly recap response.",
      };
    }

    const title =
      typeof parsed.title === "string" && parsed.title.trim()
        ? parsed.title.trim().slice(0, 80)
        : "Your week in reflection";

    const lines = Array.isArray(parsed.lines)
      ? parsed.lines
          .filter((l): l is string => typeof l === "string" && l.trim().length > 0)
          .map((l) => l.trim().slice(0, 220))
          .slice(0, 3)
      : [];

    if (lines.length === 0) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Could not format the weekly recap.",
      };
    }

    const gentleNote =
      typeof parsed.gentleNote === "string" && parsed.gentleNote.trim()
        ? parsed.gentleNote.trim().slice(0, 140)
        : "Carry whatever felt calm into next week.";

    return {
      ok: true,
      title,
      lines,
      gentleNote,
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

export interface ParsedFlightPayload {
  passenger: string;
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  date: string;
  departureTime: string;
  arrivalTime: string;
  duration: string;
  terminal: string;
  gate: string;
  seat: string;
  pnr: string;
}

export interface ParseFlightDocumentInput {
  userId?: string | null;
  mimeType: string;
  base64Data: string;
  guestApiKey?: string | null;
  guestModel?: string | null;
  signal?: AbortSignal;
}

export type ParseFlightDocumentResult =
  | {
      ok: true;
      flights: ParsedFlightPayload[];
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
 * Extracts one or more flight legs from a boarding pass or e-ticket PDF/image
 * using Gemini multimodal input.
 */
export async function parseFlightDocumentWithGemini(
  input: ParseFlightDocumentInput
): Promise<ParseFlightDocumentResult> {
  const config = await resolveUserGeminiConfig({
    userId: input.userId,
    guestApiKey: input.guestApiKey,
    guestModel: input.guestModel,
  });

  if (!config.ok) {
    return config;
  }

  const { apiKey, source, model } = config;

  const systemInstruction = [
    "You extract structured flight details from boarding passes, e-tickets, airline confirmation PDFs, or flight screenshots.",
    "Return JSON matching the schema with a `flights` array containing one entry per passenger per flight leg in chronological order (handle multi-passenger bookings, round-trip, or connecting flights cleanly).",
    "Rules:",
    "- ALWAYS extract every passenger/ticket holder name listed on the document! If a booking or PDF contains 2 or more passengers (e.g. multiple boarding passes or a shared e-ticket listing multiple travelers), output a separate `flights` entry for EACH passenger with their exact name and their own seat (if shown), duplicating the shared flight details (flightNumber, from, to, date, times, pnr, etc.).",
    "- Format `passenger` cleanly as the person's full name (e.g. 'Manthan Patel'), omitting booking codes or passenger-type tags like ADT/CHD.",
    "- Use 3-letter uppercase IATA airport codes for `from` and `to` (e.g. DEL, HYD, BOM, BLR). If only a city/airport name is visible, infer its standard IATA code.",
    "- Format `date` as YYYY-MM-DD when a full date is present (otherwise empty string).",
    "- Format `departureTime` and `arrivalTime` in 24-hour HH:mm format when possible (e.g. 09:15, 21:40).",
    "- Format `flightNumber` in uppercase with standard spacing (e.g. '6E 2041', 'AI 542').",
    "- Format `duration` concisely (e.g. '2h 15m'). If not explicitly listed, leave empty.",
    "- Put terminal like 'T1' or '1', gate like '12' or 'A4', seat like '14A', and booking reference/PNR uppercase.",
    "- Use empty string \"\" for any field not found in the document. Do not invent values.",
    "- If no flight details exist in the document, return an empty `flights` array.",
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
            parts: [
              {
                text: "Extract all flight legs and every passenger/ticket holder from this travel document into the requested JSON schema.",
              },
              {
                inlineData: {
                  mimeType: input.mimeType,
                  data: input.base64Data,
                },
              },
            ],
          },
        ],
        generationConfig: buildGenerationConfig(model, 0.1, 2048, {
          type: "OBJECT",
          properties: {
            flights: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  passenger: { type: "STRING" },
                  airline: { type: "STRING" },
                  flightNumber: { type: "STRING" },
                  from: { type: "STRING" },
                  to: { type: "STRING" },
                  date: { type: "STRING" },
                  departureTime: { type: "STRING" },
                  arrivalTime: { type: "STRING" },
                  duration: { type: "STRING" },
                  terminal: { type: "STRING" },
                  gate: { type: "STRING" },
                  seat: { type: "STRING" },
                  pnr: { type: "STRING" },
                },
                required: [
                  "passenger",
                  "airline",
                  "flightNumber",
                  "from",
                  "to",
                  "date",
                  "departureTime",
                  "arrivalTime",
                  "duration",
                  "terminal",
                  "gate",
                  "seat",
                  "pnr",
                ],
              },
            },
          },
          required: ["flights"],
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
        error: "Gemini returned an empty response.",
      };
    }

    const parsed = parseGeminiJson<{ flights?: unknown }>(rawText);
    if (!parsed || !Array.isArray(parsed.flights)) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        error: "Could not parse flight details from the document.",
      };
    }

    const cleanStr = (val: unknown, upper = false, maxLen = 40) => {
      if (typeof val !== "string") return "";
      const s = val.trim().slice(0, maxLen);
      return upper ? s.toUpperCase() : s;
    };

    const flights: ParsedFlightPayload[] = parsed.flights
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object" && !Array.isArray(item))
      )
      .map((item) => ({
        passenger: cleanStr(item.passenger, false, 60),
        airline: cleanStr(item.airline, false, 32),
        flightNumber: cleanStr(item.flightNumber, true, 16),
        from: cleanStr(item.from, true, 5),
        to: cleanStr(item.to, true, 5),
        date: cleanStr(item.date, false, 16),
        departureTime: cleanStr(item.departureTime, false, 12),
        arrivalTime: cleanStr(item.arrivalTime, false, 12),
        duration: cleanStr(item.duration, false, 14),
        terminal: cleanStr(item.terminal, true, 8),
        gate: cleanStr(item.gate, true, 8),
        seat: cleanStr(item.seat, true, 8),
        pnr: cleanStr(item.pnr, true, 12),
      }))
      .filter((f) => f.flightNumber || f.from || f.to)
      .slice(0, 12);

    return {
      ok: true,
      flights,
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
