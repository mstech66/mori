import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { generateGeminiSuggestions } from "@/lib/geminiServer";

/**
 * POST /api/ai/suggest
 * Generates per-user Gemini tag (and optional title) suggestions for an individual note or task.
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
    kind?: unknown;
    title?: unknown;
    content?: unknown;
    section?: unknown;
    dueDisplay?: unknown;
    currentTags?: unknown;
    userTags?: unknown;
    guestApiKey?: unknown;
    guestModel?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const kind = body.kind === "task" ? "task" : body.kind === "note" ? "note" : null;
  if (!kind) {
    return NextResponse.json(
      { error: "Invalid item kind. Expected 'note' or 'task'." },
      { status: 400 }
    );
  }

  const title = typeof body.title === "string" ? body.title : "";
  const content = typeof body.content === "string" ? body.content : "";
  const combinedLength = title.trim().length + content.trim().length;

  if (combinedLength < 4) {
    return NextResponse.json({ tags: [], skipped: true });
  }

  const currentTags = Array.isArray(body.currentTags)
    ? body.currentTags.filter((t): t is string => typeof t === "string")
    : [];
  const userTags = Array.isArray(body.userTags)
    ? body.userTags.filter((t): t is string => typeof t === "string")
    : [];

  const guestApiKey =
    typeof body.guestApiKey === "string" ? body.guestApiKey : null;
  const guestModel =
    typeof body.guestModel === "string" ? body.guestModel : null;

  try {
    const result = await generateGeminiSuggestions({
      userId,
      kind,
      title,
      content,
      section: typeof body.section === "string" ? body.section : undefined,
      dueDisplay:
        typeof body.dueDisplay === "string" ? body.dueDisplay : undefined,
      currentTags,
      userTags,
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
          tags: [],
          code: result.code,
          error: result.error,
          disabled: result.code === "DISABLED",
          needsApiKey: result.code === "NEEDS_API_KEY",
        },
        { status: statusMap[result.code] }
      );
    }

    return NextResponse.json({
      tags: result.tags,
      suggestedTitle: result.suggestedTitle,
      suggestedTask: result.suggestedTask,
      source: result.source,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return new NextResponse(null, { status: 499 });
    }
    return NextResponse.json(
      { error: "Failed to generate suggestions" },
      { status: 500 }
    );
  }
}
