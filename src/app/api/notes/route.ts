import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { notifyUserSync } from "@/lib/syncBus";
import {
  getMinValidCursor,
  noteInclude,
  requireSessionUser,
  serializeNote,
  syncNoteImages,
  syncNoteTags,
  unauthorizedResponse,
} from "@/lib/syncServer";

const CURSOR_OVERLAP = 50;
const PAGE_LIMIT = 100;

/**
 * GET /api/notes?cursor=0
 * Delta sync endpoint for notes, with overlap window and tombstone cursor check.
 */
export async function GET(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const cursorParam = request.nextUrl.searchParams.get("cursor");
  const clientCursor = cursorParam ? Math.max(0, Number(cursorParam) || 0) : 0;

  if (clientCursor > 0) {
    const minValidCursor = await getMinValidCursor();
    if (clientCursor < minValidCursor) {
      return NextResponse.json(
        { fullResyncRequired: true },
        { status: 410 }
      );
    }
  }

  const effectiveCursor =
    clientCursor > 0 ? Math.max(0, clientCursor - CURSOR_OVERLAP) : 0;

  const rows = await prisma.note.findMany({
    where: {
      userId: user.id,
      ...(clientCursor > 0
        ? { syncCursor: { gt: BigInt(effectiveCursor) } }
        : {}),
    },
    include: noteInclude,
    orderBy: { syncCursor: "asc" },
    take: PAGE_LIMIT + 1,
  });

  const hasMore = rows.length > PAGE_LIMIT;
  const page = hasMore ? rows.slice(0, PAGE_LIMIT) : rows;
  const notes = page.map(serializeNote);
  const newCursor =
    notes.length > 0 ? notes[notes.length - 1].syncCursor : clientCursor;

  return NextResponse.json({
    notes,
    newCursor,
    hasMore,
  });
}

/**
 * POST /api/notes
 * Creates a note idempotently (checks existing id + lastMutationId).
 */
export async function POST(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  let body: {
    id?: string;
    title?: string | null;
    content?: string | null;
    color?: string;
    type?: string;
    pinned?: boolean;
    pinOrder?: number | null;
    tag?: string;
    images?: string[];
    imageMeta?: Array<{ url: string; sizeBytes?: number; width?: number; height?: number }>;
    mutationId?: string;
    createdAt?: number;
    updatedAt?: number;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const noteId = body.id ? String(body.id) : "";
  if (!noteId) {
    return NextResponse.json({ error: "Note id is required" }, { status: 400 });
  }

  const existing = await prisma.note.findUnique({
    where: { userId_id: { userId: user.id, id: noteId } },
    include: noteInclude,
  });

  if (existing) {
    if (body.mutationId && existing.lastMutationId === body.mutationId) {
      return NextResponse.json({
        note: serializeNote(existing),
        version: existing.version,
        syncCursor: Number(existing.syncCursor),
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.note.update({
        where: { userId_id: { userId: user.id, id: noteId } },
        data: {
          title: body.title ?? null,
          content: body.content ?? null,
          color: body.color ?? "#ffffff",
          type: body.type === "photo" ? "photo" : "text",
          pinned: Boolean(body.pinned),
          pinOrder: typeof body.pinOrder === "number" ? body.pinOrder : null,
          deletedAt: null,
          version: { increment: 1 },
          lastMutationId: body.mutationId ?? null,
        },
      });
      await syncNoteTags(tx, user.id, noteId, body.tag);
      await syncNoteImages(tx, user.id, noteId, body.images, body.imageMeta);
      return tx.note.findUniqueOrThrow({
        where: { userId_id: { userId: user.id, id: noteId } },
        include: noteInclude,
      });
    });

    notifyUserSync(user.id, "notes", { noteCursor: Number(updated.syncCursor) });

    return NextResponse.json({
      note: serializeNote(updated),
      version: updated.version,
      syncCursor: Number(updated.syncCursor),
    });
  }

  const created = await prisma.$transaction(async (tx) => {
    await tx.note.create({
      data: {
        userId: user.id,
        id: noteId,
        title: body.title ?? null,
        content: body.content ?? null,
        color: body.color ?? "#ffffff",
        type: body.type === "photo" ? "photo" : "text",
        pinned: Boolean(body.pinned),
        pinOrder: typeof body.pinOrder === "number" ? body.pinOrder : null,
        version: 1,
        lastMutationId: body.mutationId ?? null,
        ...(body.createdAt ? { createdAt: new Date(body.createdAt) } : {}),
        ...(body.updatedAt ? { updatedAt: new Date(body.updatedAt) } : {}),
      },
    });
    await syncNoteTags(tx, user.id, noteId, body.tag);
    await syncNoteImages(tx, user.id, noteId, body.images, body.imageMeta);
    return tx.note.findUniqueOrThrow({
      where: { userId_id: { userId: user.id, id: noteId } },
      include: noteInclude,
    });
  });

  notifyUserSync(user.id, "notes", { noteCursor: Number(created.syncCursor) });

  return NextResponse.json(
    {
      note: serializeNote(created),
      version: created.version,
      syncCursor: Number(created.syncCursor),
    },
    { status: 201 }
  );
}
