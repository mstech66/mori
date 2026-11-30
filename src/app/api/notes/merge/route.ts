import { NextRequest, NextResponse } from "next/server";
import { v5 as uuidv5 } from "uuid";
import { prisma } from "@/lib/prisma";
import {
  requireSessionUser,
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

  for (const item of incomingNotes) {
    const rawId = String(item.id);
    if (!rawId) continue;

    const existingSameUser = await prisma.note.findUnique({
      where: { userId_id: { userId: user.id, id: rawId } },
      select: { id: true },
    });

    if (existingSameUser) {
      syncedIds.push(item.id);
      continue;
    }

    const existingOtherUser = await prisma.note.findFirst({
      where: { id: rawId, userId: { not: user.id } },
      select: { id: true },
    });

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

  for (const task of incomingTasks) {
    if (!task.id || !task.title) continue;
    const existingTask = await prisma.task.findUnique({
      where: { userId_id: { userId: user.id, id: task.id } },
      select: { id: true },
    });

    if (!existingTask) {
      await prisma.task.create({
        data: {
          userId: user.id,
          id: task.id,
          title: task.title,
          completed: Boolean(task.completed),
          section: task.section || "today",
          tags: Array.isArray(task.tags) ? task.tags : [],
          sourceNote: task.sourceNote ?? null,
          dueDisplay: task.dueDisplay ?? "",
          completedAt: task.completedAt ?? null,
          version: 1,
        },
      });
    }
    syncedTaskIds.push(task.id);
  }

  return NextResponse.json({
    syncedIds,
    remappedIds,
    syncedTaskIds,
  });
}
