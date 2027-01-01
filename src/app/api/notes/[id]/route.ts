import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteImageKitUrls } from "@/lib/imagekitServer";
import { notifyUserSync } from "@/lib/syncBus";
import {
  noteInclude,
  parseTagNames,
  requireSessionUser,
  serializeNote,
  syncNoteImages,
  syncNoteTags,
  unauthorizedResponse,
} from "@/lib/syncServer";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * PUT /api/notes/[id]
 * Atomic optimistic-concurrency update with mutationId idempotency.
 */
export async function PUT(request: NextRequest, context: RouteContext) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  let body: {
    title?: string | null;
    content?: string | null;
    color?: string;
    type?: string;
    pinned?: boolean;
    pinOrder?: number | null;
    tag?: string;
    images?: string[];
    imageMeta?: Array<{ url: string; sizeBytes?: number; width?: number; height?: number }>;
    baseVersion?: number;
    mutationId?: string;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  try {
    const existing = await prisma.note.findUnique({
      where: { userId_id: { userId: user.id, id } },
      include: noteInclude,
    });

    if (!existing || existing.deletedAt !== null) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    if (body.mutationId && existing.lastMutationId === body.mutationId) {
      return NextResponse.json({
        note: serializeNote(existing),
        version: existing.version,
        syncCursor: Number(existing.syncCursor),
      });
    }

    let removedUrls: string[] = [];

    const result = await prisma.$transaction(
      async (tx) => {
        const whereClause =
          typeof body.baseVersion === "number"
            ? {
                userId: user.id,
                id,
                version: body.baseVersion,
                deletedAt: null,
              }
            : {
                userId: user.id,
                id,
                deletedAt: null,
              };

        const existingTagNames = existing.tags
          .map((nt) => nt.tag?.name)
          .filter((name): name is string => Boolean(name));
        const nextTagNames = body.tag !== undefined ? parseTagNames(body.tag) : null;
        const tagsChanged =
          nextTagNames !== null &&
          (nextTagNames.length !== existingTagNames.length ||
            nextTagNames.some((t, i) => t !== existingTagNames[i]));

        const existingUrls = (existing.images ?? []).map((img) => img.storageKey);
        const imagesChanged =
          body.images !== undefined &&
          (body.images.length !== existingUrls.length ||
            body.images.some((u, i) => u !== existingUrls[i]));

        const nextTitle = body.title ?? null;
        const nextContent = body.content ?? null;
        const nextColor = body.color ?? "#ffffff";
        const nextType = body.type === "photo" ? "photo" : "text";
        const contentChanged =
          nextTitle !== existing.title ||
          nextContent !== existing.content ||
          nextType !== existing.type ||
          tagsChanged ||
          imagesChanged;

        const updatedCount = await tx.note.updateMany({
          where: whereClause,
          data: {
            title: nextTitle,
            content: nextContent,
            color: nextColor,
            type: nextType,
            ...(body.pinned !== undefined ? { pinned: Boolean(body.pinned) } : {}),
            ...(body.pinned === false
              ? { pinOrder: null }
              : body.pinOrder !== undefined
              ? { pinOrder: typeof body.pinOrder === "number" ? body.pinOrder : null }
              : {}),
            ...(!contentChanged ? { updatedAt: existing.updatedAt } : {}),
            version: { increment: 1 },
            lastMutationId: body.mutationId ?? null,
          },
        });

        if (updatedCount.count === 0) {
          return null;
        }

        if (tagsChanged) {
          await syncNoteTags(tx, user.id, id, body.tag);
        }

        if (body.images !== undefined) {
          const nextRemoteUrls = body.images.filter(
            (url) => typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))
          );
          const imagesChanged =
            nextRemoteUrls.length !== existingUrls.length ||
            nextRemoteUrls.some((u, i) => u !== existingUrls[i]);

          if (imagesChanged) {
            removedUrls = await syncNoteImages(
              tx,
              user.id,
              id,
              body.images,
              body.imageMeta
            );
          }
        }

        return tx.note.findUniqueOrThrow({
          where: { userId_id: { userId: user.id, id } },
          include: noteInclude,
        });
      },
      { maxWait: 10000, timeout: 15000 }
    );

    if (removedUrls.length > 0) {
      await deleteImageKitUrls(removedUrls, user.id);
    }

    if (!result) {
      const latest = await prisma.note.findUnique({
        where: { userId_id: { userId: user.id, id } },
        include: noteInclude,
      });
      if (!latest || latest.deletedAt !== null) {
        return NextResponse.json({ error: "Note not found" }, { status: 404 });
      }
      return NextResponse.json(
        {
          error: "Conflict",
          serverVersion: latest.version,
          note: serializeNote(latest),
        },
        { status: 409 }
      );
    }

    notifyUserSync(user.id, "notes", { noteCursor: Number(result.syncCursor) });

    return NextResponse.json({
      note: serializeNote(result),
      version: result.version,
      syncCursor: Number(result.syncCursor),
    });
  } catch (err) {
    console.error(`[PUT /api/notes/${id}] Failed:`, err);
    return NextResponse.json(
      { error: "Failed to update note" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/notes/[id]
 * Soft-deletes a note for the authenticated user.
 */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;

  const existingImages = await prisma.noteImage.findMany({
    where: { noteUserId: user.id, noteId: id },
    select: { storageKey: true },
  });

  const updated = await prisma.note.updateMany({
    where: { userId: user.id, id, deletedAt: null },
    data: {
      deletedAt: new Date(),
      version: { increment: 1 },
    },
  });

  if (updated.count === 0) {
    return NextResponse.json({ error: "Note not found" }, { status: 404 });
  }

  if (existingImages.length > 0) {
    await prisma.noteImage.deleteMany({
      where: { noteUserId: user.id, noteId: id },
    });
    await deleteImageKitUrls(
      existingImages.map((img) => img.storageKey),
      user.id
    );
  }

  notifyUserSync(user.id, "notes");

  return NextResponse.json({ deleted: true, id });
}
