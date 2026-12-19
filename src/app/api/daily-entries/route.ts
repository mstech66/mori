import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSessionUser, unauthorizedResponse } from "@/lib/syncServer";

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_MOODS = new Set([
  "clear",
  "steady",
  "scattered",
  "tired",
  "grateful",
]);

function sanitizeMood(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value === "string" && ALLOWED_MOODS.has(value)) return value;
  return undefined;
}

function sanitizeText(value: unknown, maxLen: number = 4000): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function serializeDailyEntry(row: {
  dateKey: string;
  morningDone: boolean;
  eveningDone: boolean;
  morningIntention: string | null;
  eveningReflection: string | null;
  morningMood: string | null;
  eveningMood: string | null;
  focusTaskId: string | null;
  focusTaskTitle: string | null;
  morningDoneAt: Date | null;
  eveningDoneAt: Date | null;
  updatedAt: Date;
}) {
  return {
    dateKey: row.dateKey,
    morningDone: row.morningDone,
    eveningDone: row.eveningDone,
    morningIntention: row.morningIntention ?? undefined,
    eveningReflection: row.eveningReflection ?? undefined,
    morningMood: row.morningMood ?? undefined,
    eveningMood: row.eveningMood ?? undefined,
    focusTaskId: row.focusTaskId ?? undefined,
    focusTaskTitle: row.focusTaskTitle ?? undefined,
    morningDoneAt: row.morningDoneAt ? row.morningDoneAt.toISOString() : undefined,
    eveningDoneAt: row.eveningDoneAt ? row.eveningDoneAt.toISOString() : undefined,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * GET /api/daily-entries?limit=90
 * Returns the authenticated user's recent daily ritual entries.
 */
export async function GET(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const limitParam = Number(request.nextUrl.searchParams.get("limit") ?? 90);
    const take = Number.isFinite(limitParam)
      ? Math.min(Math.max(1, Math.floor(limitParam)), 365)
      : 90;

    const rows = await prisma.dailyEntry.findMany({
      where: { userId: user.id },
      orderBy: { dateKey: "desc" },
      take,
    });

    return NextResponse.json({
      entries: rows.map(serializeDailyEntry),
    });
  } catch (err) {
    console.error("[GET /api/daily-entries] Failed:", err);
    return NextResponse.json(
      { error: "Failed to fetch daily entries" },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/daily-entries
 * Upserts a single day's ritual entry for the authenticated user.
 */
export async function PUT(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const dateKey = typeof body.dateKey === "string" ? body.dateKey.trim() : "";
  if (!DATE_KEY_REGEX.test(dateKey)) {
    return NextResponse.json(
      { error: "Valid dateKey (YYYY-MM-DD) is required" },
      { status: 400 }
    );
  }

  const morningDone =
    typeof body.morningDone === "boolean" ? body.morningDone : undefined;
  const eveningDone =
    typeof body.eveningDone === "boolean" ? body.eveningDone : undefined;
  const morningIntention = sanitizeText(body.morningIntention);
  const eveningReflection = sanitizeText(body.eveningReflection);
  const morningMood = sanitizeMood(body.morningMood);
  const eveningMood = sanitizeMood(body.eveningMood);
  const focusTaskId = sanitizeText(body.focusTaskId, 128);
  const focusTaskTitle = sanitizeText(body.focusTaskTitle, 300);
  const morningDoneAt = parseOptionalDate(body.morningDoneAt);
  const eveningDoneAt = parseOptionalDate(body.eveningDoneAt);

  try {
    const updateData: {
      morningDone?: boolean;
      eveningDone?: boolean;
      morningIntention?: string | null;
      eveningReflection?: string | null;
      morningMood?: string | null;
      eveningMood?: string | null;
      focusTaskId?: string | null;
      focusTaskTitle?: string | null;
      morningDoneAt?: Date | null;
      eveningDoneAt?: Date | null;
    } = {};

    if (morningDone !== undefined) updateData.morningDone = morningDone;
    if (eveningDone !== undefined) updateData.eveningDone = eveningDone;
    if (morningIntention !== undefined) updateData.morningIntention = morningIntention;
    if (eveningReflection !== undefined) updateData.eveningReflection = eveningReflection;
    if (morningMood !== undefined) updateData.morningMood = morningMood;
    if (eveningMood !== undefined) updateData.eveningMood = eveningMood;
    if (focusTaskId !== undefined) updateData.focusTaskId = focusTaskId;
    if (focusTaskTitle !== undefined) updateData.focusTaskTitle = focusTaskTitle;
    if (morningDoneAt !== undefined) updateData.morningDoneAt = morningDoneAt;
    if (eveningDoneAt !== undefined) updateData.eveningDoneAt = eveningDoneAt;

    const saved = await prisma.dailyEntry.upsert({
      where: {
        userId_dateKey: {
          userId: user.id,
          dateKey,
        },
      },
      create: {
        userId: user.id,
        dateKey,
        morningDone: morningDone ?? false,
        eveningDone: eveningDone ?? false,
        morningIntention: morningIntention ?? null,
        eveningReflection: eveningReflection ?? null,
        morningMood: morningMood ?? null,
        eveningMood: eveningMood ?? null,
        focusTaskId: focusTaskId ?? null,
        focusTaskTitle: focusTaskTitle ?? null,
        morningDoneAt: morningDoneAt ?? null,
        eveningDoneAt: eveningDoneAt ?? null,
      },
      update: updateData,
    });

    return NextResponse.json({ entry: serializeDailyEntry(saved) });
  } catch (err) {
    console.error("[PUT /api/daily-entries] Failed:", err);
    return NextResponse.json(
      { error: "Failed to save daily entry" },
      { status: 500 }
    );
  }
}
