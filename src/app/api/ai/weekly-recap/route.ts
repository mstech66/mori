import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  generateGeminiWeeklyRecap,
  WeeklyRecapEntry,
} from "@/lib/geminiServer";

/**
 * POST /api/ai/weekly-recap
 * Generates a calm 3-line weekly postcard recap from recent daily ritual entries.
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
    entries?: unknown;
    guestApiKey?: unknown;
    guestModel?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawEntries = Array.isArray(body.entries) ? body.entries : [];
  const entries: WeeklyRecapEntry[] = rawEntries
    .filter(
      (e): e is Record<string, unknown> =>
        Boolean(e && typeof e === "object" && typeof (e as Record<string, unknown>).dateKey === "string")
    )
    .map((e) => ({
      dateKey: String(e.dateKey).slice(0, 10),
      morningDone: Boolean(e.morningDone),
      eveningDone: Boolean(e.eveningDone),
      morningIntention:
        typeof e.morningIntention === "string" ? e.morningIntention : undefined,
      eveningReflection:
        typeof e.eveningReflection === "string" ? e.eveningReflection : undefined,
      morningMood: typeof e.morningMood === "string" ? e.morningMood : undefined,
      eveningMood: typeof e.eveningMood === "string" ? e.eveningMood : undefined,
      focusTaskTitle:
        typeof e.focusTaskTitle === "string" ? e.focusTaskTitle : undefined,
    }));

  if (entries.length === 0) {
    return NextResponse.json({ empty: true });
  }

  const guestApiKey =
    typeof body.guestApiKey === "string" ? body.guestApiKey : null;
  const guestModel =
    typeof body.guestModel === "string" ? body.guestModel : null;

  try {
    const result = await generateGeminiWeeklyRecap({
      userId,
      entries,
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
      title: result.title,
      lines: result.lines,
      gentleNote: result.gentleNote,
      source: result.source,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return new NextResponse(null, { status: 499 });
    }
    return NextResponse.json(
      { error: "Failed to generate weekly recap" },
      { status: 500 }
    );
  }
}
