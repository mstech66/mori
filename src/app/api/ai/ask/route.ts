import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { askNotesWithGemini, NoteAskItem, TaskAskItem } from "@/lib/geminiServer";
import { stripScrapbookBlock } from "@/lib/scrapbookLayout";

/**
 * POST /api/ai/ask
 * Answers a natural-language question over the user's notes using Gemini.
 */
export async function POST(request: NextRequest) {
  let userId: string | null = null;
  try {
    const session = await auth.api.getSession({
      headers: request.headers,
    });
    userId = session?.user?.id ?? null;
  } catch {
    userId = null;
  }

  let body: {
    query?: unknown;
    notes?: unknown;
    tasks?: unknown;
    guestApiKey?: unknown;
    guestModel?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query) {
    return NextResponse.json(
      { error: "Query is required." },
      { status: 400 }
    );
  }

  const rawNotes = Array.isArray(body.notes) ? body.notes : [];
  const notes: NoteAskItem[] = rawNotes
    .filter(
      (n): n is Record<string, unknown> =>
        Boolean(n && typeof n === "object" && (typeof (n as Record<string, unknown>).id === "string" || typeof (n as Record<string, unknown>).id === "number"))
    )
    .map((n) => ({
      id: String(n.id),
      title: typeof n.title === "string" ? n.title : "",
      content: typeof n.content === "string" ? stripScrapbookBlock(n.content) : "",
      tag: typeof n.tag === "string" ? n.tag : undefined,
      date: typeof n.date === "string" ? n.date : undefined,
    }));

  const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];
  const tasks: TaskAskItem[] = rawTasks
    .filter(
      (t): t is Record<string, unknown> =>
        Boolean(t && typeof t === "object" && typeof (t as Record<string, unknown>).title === "string")
    )
    .map((t) => ({
      id: String(t.id ?? ""),
      title: String(t.title),
      completed: Boolean(t.completed),
      section: typeof t.section === "string" ? t.section : undefined,
      dueDisplay: typeof t.dueDisplay === "string" ? t.dueDisplay : undefined,
      tags: Array.isArray(t.tags)
        ? t.tags.filter((tag): tag is string => typeof tag === "string")
        : undefined,
      subtasks: Array.isArray(t.subtasks)
        ? t.subtasks
            .filter(
              (s): s is Record<string, unknown> =>
                Boolean(s && typeof s === "object" && typeof (s as Record<string, unknown>).title === "string")
            )
            .map((s) => ({
              title: String(s.title),
              completed: Boolean(s.completed),
            }))
        : undefined,
      completedAt: typeof t.completedAt === "string" ? t.completedAt : undefined,
    }));

  if (notes.length === 0 && tasks.length === 0) {
    return NextResponse.json({
      answer: "You don't have any notes or tasks yet to search through.",
      sourceNoteId: null,
      sourceNoteTitle: null,
    });
  }

  const guestApiKey =
    typeof body.guestApiKey === "string" ? body.guestApiKey : null;
  const guestModel =
    typeof body.guestModel === "string" ? body.guestModel : null;

  try {
    const result = await askNotesWithGemini({
      userId,
      query,
      notes,
      tasks,
      guestApiKey,
      guestModel,
      signal: request.signal,
    });

    if (!result.ok) {
      const statusMap: Record<typeof result.code, number> = {
        DISABLED: 200,
        NEEDS_API_KEY: 422,
        INVALID_API_KEY: 401,
        RATE_LIMITED: 429,
        UPSTREAM_ERROR: 502,
      };

      return NextResponse.json(
        {
          code: result.code,
          error: result.error,
          disabled: result.code === "DISABLED",
          needsApiKey: result.code === "NEEDS_API_KEY",
        },
        { status: statusMap[result.code] }
      );
    }

    return NextResponse.json({
      answer: result.answer,
      sourceNoteId: result.sourceNoteId,
      sourceNoteTitle: result.sourceNoteTitle,
      source: result.source,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return new NextResponse(null, { status: 499 });
    }
    return NextResponse.json(
      { error: "Failed to answer from notes" },
      { status: 500 }
    );
  }
}
