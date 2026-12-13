import { NextRequest, NextResponse } from "next/server";
import { v5 as uuidv5 } from "uuid";
import { prisma } from "@/lib/prisma";
import { notifyUserSync } from "@/lib/syncBus";
import {
  requireSessionUser,
  sanitizeSubtasks,
  syncNoteImages,
  syncNoteTags,
  unauthorizedResponse,
} from "@/lib/syncServer";

const MORI_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

function deterministicRemap(userId: string, originalId: string): string {
  return uuidv5(`${userId}:${originalId}`, MORI_NAMESPACE);
}

interface IncomingMergeNote {
  id: string | number;
  title?: string | null;
  content?: string | null;
  color?: string;
  type?: string;
  pinned?: boolean;
  pinOrder?: number | null;
  tag?: string;
  images?: string[];
  createdAt?: number;
  updatedAt?: number;
}

interface IncomingMergeTask {
  id: string;
  title: string;
  completed?: boolean;
  section?: string;
  tags?: string[];
  subtasks?: unknown;
  sourceNote?: string;
  dueDisplay?: string;
  completedAt?: string;
}

/**
 * POST /api/notes/merge
 * Idempotently merges local guest notes (and optional tasks) into the user's cloud account.
 */
export async function POST(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  let body: {
    notes?: IncomingMergeNote[];
    tasks?: IncomingMergeTask[];
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const incomingNotes = Array.isArray(body.notes) ? body.notes : [];
  const incomingTasks = Array.isArray(body.tasks) ? body.tasks : [];

  const syncedIds: Array<string | number> = [];
  const remappedIds: Array<{ oldId: string | number; newId: string }> = [];
  const syncedTaskIds: string[] = [];

  const noteIds = Array.from(
    new Set(incomingNotes.map((n) => String(n.id)).filter(Boolean))
  );

  const [sameUserRows, otherUserRows] =
    noteIds.length > 0
      ? await Promise.all([
          prisma.note.findMany({
            where: { userId: user.id, id: { in: noteIds } },
            select: { id: true },
          }),
          prisma.note.findMany({
            where: { id: { in: noteIds }, userId: { not: user.id } },
            select: { id: true },
          }),
        ])
      : [[], []];

  const sameUserSet = new Set(sameUserRows.map((r) => r.id));
  const otherUserSet = new Set(otherUserRows.map((r) => r.id));

  for (const item of incomingNotes) {
    const rawId = String(item.id);
    if (!rawId) continue;

    if (sameUserSet.has(rawId)) {
      syncedIds.push(item.id);
      continue;
    }

    const existingOtherUser = otherUserSet.has(rawId);
    const targetId = existingOtherUser
      ? deterministicRemap(user.id, rawId)
      : rawId;

    await prisma.$transaction(async (tx) => {
      const alreadyRemapped = existingOtherUser
        ? await tx.note.findUnique({
            where: { userId_id: { userId: user.id, id: targetId } },
            select: { id: true },
          })
        : null;

      if (!alreadyRemapped) {
        await tx.note.create({
          data: {
            userId: user.id,
            id: targetId,
            title: item.title ?? null,
            content: item.content ?? null,
            color: item.color ?? "#ffffff",
            type: item.type === "photo" ? "photo" : "text",
            pinned: Boolean(item.pinned),
            pinOrder: typeof item.pinOrder === "number" ? item.pinOrder : null,
            version: 1,
            ...(item.createdAt ? { createdAt: new Date(item.createdAt) } : {}),
            ...(item.updatedAt ? { updatedAt: new Date(item.updatedAt) } : {}),
          },
        });
        await syncNoteTags(tx, user.id, targetId, item.tag);
        await syncNoteImages(tx, user.id, targetId, item.images);
      }
    });

    if (existingOtherUser) {
      remappedIds.push({ oldId: item.id, newId: targetId });
    } else {
      syncedIds.push(item.id);
    }
  }

  const validTasks = incomingTasks.filter((t) => Boolean(t.id && t.title));
  if (validTasks.length > 0) {
    await prisma.task.createMany({
      data: validTasks.map((task) => ({
        userId: user.id,
        id: task.id,
        title: task.title,
        completed: Boolean(task.completed),
        section: task.section || "today",
        tags: Array.isArray(task.tags) ? task.tags : [],
        subtasks: sanitizeSubtasks(task.subtasks),
        sourceNote: task.sourceNote ?? null,
        dueDisplay: task.dueDisplay ?? "",
        completedAt: task.completedAt ?? null,
        version: 1,
      })),
      skipDuplicates: true,
    });
    for (const task of validTasks) {
      syncedTaskIds.push(task.id);
    }
  }

  if (syncedIds.length > 0 || remappedIds.length > 0 || syncedTaskIds.length > 0) {
    notifyUserSync(user.id, "all");
  }

  return NextResponse.json({
    syncedIds,
    remappedIds,
    syncedTaskIds,
  });
}
