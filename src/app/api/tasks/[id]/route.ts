import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  requireSessionUser,
  serializeTask,
  unauthorizedResponse,
} from "@/lib/syncServer";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PUT /api/tasks/[id]
 * Updates a task with mutationId idempotency.
 */
export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  let body: {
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

  const existing = await prisma.task.findUnique({
    where: { userId_id: { userId: user.id, id } },
  });

  if (!existing || existing.deletedAt !== null) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  if (body.mutationId && existing.lastMutationId === body.mutationId) {
    return NextResponse.json({
      task: serializeTask(existing),
      version: existing.version,
      syncCursor: Number(existing.syncCursor),
    });
  }

  const updated = await prisma.task.update({
    where: { userId_id: { userId: user.id, id } },
    data: {
      ...(body.title !== undefined ? { title: body.title.trim() } : {}),
      ...(body.completed !== undefined ? { completed: body.completed } : {}),
      ...(body.section !== undefined ? { section: body.section } : {}),
      ...(body.tags !== undefined ? { tags: body.tags } : {}),
      ...(body.sourceNote !== undefined
        ? { sourceNote: body.sourceNote ?? null }
        : {}),
      ...(body.dueDisplay !== undefined ? { dueDisplay: body.dueDisplay } : {}),
      ...(body.completedAt !== undefined
        ? { completedAt: body.completedAt ?? null }
        : {}),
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

/**
 * DELETE /api/tasks/[id]
 * Soft-deletes a task for the authenticated user.
 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;

  const updated = await prisma.task.updateMany({
    where: { userId: user.id, id, deletedAt: null },
    data: {
      deletedAt: new Date(),
      version: { increment: 1 },
    },
  });

  if (updated.count === 0) {
    return NextResponse.json({ error: "Task not found" }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id });
}
