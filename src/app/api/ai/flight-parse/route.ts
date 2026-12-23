import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { parseFlightDocumentWithGemini } from "@/lib/geminiServer";

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
]);

// ~6 MB raw file (base64 expands by ~4/3)
const MAX_BASE64_LENGTH = 8_500_000;

/**
 * POST /api/ai/flight-parse
 * Extracts one or more structured flight legs from an uploaded PDF/image
 * boarding pass or e-ticket via Gemini.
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
    mimeType?: unknown;
    base64Data?: unknown;
    guestApiKey?: unknown;
    guestModel?: unknown;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawMime =
    typeof body.mimeType === "string" ? body.mimeType.trim().toLowerCase() : "";
  const mimeType = rawMime === "image/jpg" ? "image/jpeg" : rawMime;

  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return NextResponse.json(
      { error: "Please upload a PDF, PNG, JPG, or WebP document." },
      { status: 400 }
    );
  }

  const rawBase64 =
    typeof body.base64Data === "string" ? body.base64Data.trim() : "";
  // Strip optional data URL prefix if sent
  const base64Data = rawBase64.replace(/^data:[^;]+;base64,/, "");

  if (!base64Data || base64Data.length < 32) {
    return NextResponse.json(
      { error: "Document content is empty." },
      { status: 400 }
    );
  }

  if (base64Data.length > MAX_BASE64_LENGTH) {
    return NextResponse.json(
      { error: "Document is too large (max 6 MB)." },
      { status: 413 }
    );
  }

  const guestApiKey =
    typeof body.guestApiKey === "string" ? body.guestApiKey : null;
  const guestModel =
    typeof body.guestModel === "string" ? body.guestModel : null;

  try {
    const result = await parseFlightDocumentWithGemini({
      userId,
      mimeType,
      base64Data,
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
      flights: result.flights,
      source: result.source,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return NextResponse.json({ aborted: true }, { status: 499 });
    }
    return NextResponse.json(
      { error: "Failed to read flight document." },
      { status: 500 }
    );
  }
}
