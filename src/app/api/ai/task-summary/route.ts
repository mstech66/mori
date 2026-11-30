import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { generateGeminiTaskSummary, TaskSummaryItem } from "@/lib/geminiServer";

/**
 * POST /api/ai/task-summary
 * Generates a per-user Gemini summary based on the user's current tasks.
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
    tasks?: unknown;
    guestApiKey?: unknown;
    guestModel?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];
  const tasks: TaskSummaryItem[] = rawTasks
    .filter(
      (t): t is Record<string, unknown> =>
        Boolean(t && typeof t === "object" && typeof (t as Record<string, unknown>).title === "string")
    )
    .map((t) => ({
      title: String(t.title),
      completed: Boolean(t.completed),
      section: typeof t.section === "string" ? t.section : "today",
      dueDisplay: typeof t.dueDisplay === "string" ? t.dueDisplay : "",
      tags: Array.isArray(t.tags)
        ? t.tags.filter((tag): tag is string => typeof tag === "string")
        : [],
    }));

  if (tasks.length === 0) {
    return NextResponse.json({ empty: true });
  }

  const guestApiKey =
    typeof body.guestApiKey === "string" ? body.guestApiKey : null;
  const guestModel =
    typeof body.guestModel === "string" ? body.guestModel : null;

  try {
    const result = await generateGeminiTaskSummary({
      userId,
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
      headline: result.headline,
      summary: result.summary,
      focusItems: result.focusItems,
      source: result.source,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return new NextResponse(null, { status: 499 });
    }
    return NextResponse.json(
      { error: "Failed to generate task summary" },
      { status: 500 }
    );
  }
}
