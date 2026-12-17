import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { parseVoiceTranscriptWithGemini } from "@/lib/geminiServer";

/**
 * POST /api/ai/voice-parse
 * Analyzes spoken transcript text via Gemini and suggests tasks and/or a note.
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
    transcript?: unknown;
    userTags?: unknown;
    todayLabel?: unknown;
    guestApiKey?: unknown;
    guestModel?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const transcript =
    typeof body.transcript === "string" ? body.transcript.trim() : "";

  if (transcript.length < 2) {
    return NextResponse.json(
      { error: "Spoken transcript is too short." },
      { status: 400 }
    );
  }

  const userTags = Array.isArray(body.userTags)
    ? body.userTags.filter((t): t is string => typeof t === "string")
    : [];

  const todayLabel =
    typeof body.todayLabel === "string" ? body.todayLabel : undefined;
  const guestApiKey =
    typeof body.guestApiKey === "string" ? body.guestApiKey : null;
  const guestModel =
    typeof body.guestModel === "string" ? body.guestModel : null;

  try {
    const result = await parseVoiceTranscriptWithGemini({
      userId,
      transcript,
      userTags,
      todayLabel,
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
      summary: result.summary,
      recommendedAction: result.recommendedAction,
      tasks: result.tasks,
      note: result.note,
      source: result.source,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return NextResponse.json({ aborted: true }, { status: 499 });
    }
    return NextResponse.json(
      { error: "Failed to analyze voice transcript." },
      { status: 500 }
    );
  }
}
