import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getMinValidCursor,
  requireSessionUser,
  serializeTask,
  unauthorizedResponse,
} from "@/lib/syncServer";

const CURSOR_OVERLAP = 50;
const PAGE_LIMIT = 100;

/**
 * GET /api/tasks?cursor=0
 * Delta sync endpoint for tasks.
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

  const rows = await prisma.task.findMany({
    where: {
      userId: user.id,
      ...(clientCursor > 0
        ? { syncCursor: { gt: BigInt(effectiveCursor) } }
        : {}),
    },
    orderBy: { syncCursor: "asc" },
    take: PAGE_LIMIT + 1,
  });

  const hasMore = rows.length > PAGE_LIMIT;
  const page = hasMore ? rows.slice(0, PAGE_LIMIT) : rows;
  const tasks = page.map(serializeTask);
  const newCursor =
    tasks.length > 0 ? tasks[tasks.length - 1].syncCursor : clientCursor;

  return NextResponse.json({
    tasks,
    newCursor,
    hasMore,
  });
}

/**
 * POST /api/tasks
 * Creates a task idempotently.
 */
export async function POST(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  let body: {
    id?: string;
    title?: string;
    completed?: boolean;
    section?: string;
    tags?: string[];
    sourceNote?: string;
    dueDisplay?: string;
    completedAt?: string;
    mutationId?: string;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const taskId = body.id ? String(body.id) : "";
  if (!taskId || !body.title?.trim()) {
    return NextResponse.json(
      { error: "Task id and title are required" },
      { status: 400 }
    );
  }

  const existing = await prisma.task.findUnique({
    where: { userId_id: { userId: user.id, id: taskId } },
  });

  if (existing) {
    if (body.mutationId && existing.lastMutationId === body.mutationId) {
      return NextResponse.json({
        task: serializeTask(existing),
        version: existing.version,
        syncCursor: Number(existing.syncCursor),
      });
    }

    const updated = await prisma.task.update({
      where: { userId_id: { userId: user.id, id: taskId } },
      data: {
        title: body.title.trim(),
        completed: Boolean(body.completed),
        section: body.section || "today",
        tags: Array.isArray(body.tags) ? body.tags : [],
        sourceNote: body.sourceNote ?? null,
        dueDisplay: body.dueDisplay ?? "",
        completedAt: body.completedAt ?? null,
        deletedAt: null,
        version: { increment: 1 },
        lastMutationId: body.mutationId ?? null,
      },
    });

    return NextResponse.json({
      task: serializeTask(updated),
      version: updated.version,
      syncCursor: Number(updated.syncCursor),
    });
  }

  const created = await prisma.task.create({
    data: {
      userId: user.id,
      id: taskId,
      title: body.title.trim(),
      completed: Boolean(body.completed),
      section: body.section || "today",
      tags: Array.isArray(body.tags) ? body.tags : [],
      sourceNote: body.sourceNote ?? null,
      dueDisplay: body.dueDisplay ?? "",
      completedAt: body.completedAt ?? null,
      version: 1,
      lastMutationId: body.mutationId ?? null,
    },
  });

  return NextResponse.json(
    {
      task: serializeTask(created),
      version: created.version,
      syncCursor: Number(created.syncCursor),
    },
    { status: 201 }
  );
}
