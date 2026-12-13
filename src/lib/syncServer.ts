import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

export async function requireSessionUser(request: NextRequest) {
  const session = await auth.api.getSession({
    headers: request.headers,
  });
  if (!session?.user) {
    return null;
  }
  return session.user;
}

export function unauthorizedResponse() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function parseTagNames(tagStr?: string | null): string[] {
  if (!tagStr) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tagStr.split(/[\s,;]+/)) {
    const cleaned = raw.trim().replace(/^#+/, "");
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export type NoteWithTags = Prisma.NoteGetPayload<{
  include: {
    tags: { include: { tag: true } };
    images: { orderBy: { position: "asc" } };
  };
}>;

export const noteInclude = {
  tags: { include: { tag: true } },
  images: { orderBy: { position: "asc" } },
} as const;

export function serializeNote(note: NoteWithTags) {
  const tagNames = note.tags
    .map((nt) => nt.tag?.name)
    .filter((name): name is string => Boolean(name));
  const imageUrls = (note.images ?? []).map((img) => img.storageKey);

  return {
    id: note.id,
    title: note.title,
    content: note.content,
    color: note.color ?? "#ffffff",
    type: note.type === "photo" ? "photo" : "text",
    pinned: Boolean(note.pinned),
    pinOrder: typeof note.pinOrder === "number" ? note.pinOrder : undefined,
    images: imageUrls.length > 0 ? imageUrls : undefined,
    tag: tagNames.length > 0 ? tagNames.join(", ") : undefined,
    version: note.version,
    createdAt: note.createdAt.getTime(),
    updatedAt: note.updatedAt.getTime(),
    deletedAt: note.deletedAt ? note.deletedAt.getTime() : null,
    syncCursor: Number(note.syncCursor),
  };
}

export function sanitizeSubtasks(raw: unknown): Array<{
  id: string;
  title: string;
  completed: boolean;
}> {
  if (!Array.isArray(raw)) return [];
  const result: Array<{ id: string; title: string; completed: boolean }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id : "";
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    if (!id || !title) continue;
    result.push({
      id,
      title,
      completed: Boolean(rec.completed),
    });
  }
  return result;
}

export function serializeTask(task: {
  id: string;
  title: string;
  completed: boolean;
  section: string;
  tags: string[];
  subtasks?: unknown;
  sourceNote: string | null;
  dueDisplay: string;
  completedAt: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  syncCursor: bigint;
}) {
  return {
    id: task.id,
    title: task.title,
    completed: task.completed,
    section: task.section,
    tags: task.tags ?? [],
    subtasks: sanitizeSubtasks(task.subtasks),
    sourceNote: task.sourceNote ?? undefined,
    dueDisplay: task.dueDisplay,
    completedAt: task.completedAt ?? undefined,
    version: task.version,
    createdAt: task.createdAt.getTime(),
    updatedAt: task.updatedAt.getTime(),
    deletedAt: task.deletedAt ? task.deletedAt.getTime() : null,
    syncCursor: Number(task.syncCursor),
  };
}

export async function syncNoteTags(
  tx: Prisma.TransactionClient,
  userId: string,
  noteId: string,
  tagStr?: string | null
) {
  const tagNames = parseTagNames(tagStr);

  await tx.noteTag.deleteMany({
    where: { noteUserId: userId, noteId },
  });

  if (tagNames.length === 0) return;

  await tx.tag.createMany({
    data: tagNames.map((name) => ({ userId, name })),
    skipDuplicates: true,
  });

  await tx.tag.updateMany({
    where: { userId, name: { in: tagNames }, deletedAt: { not: null } },
    data: { deletedAt: null },
  });

  const tags = await tx.tag.findMany({
    where: { userId, name: { in: tagNames } },
    select: { id: true },
  });

  if (tags.length > 0) {
    await tx.noteTag.createMany({
      data: tags.map((tag) => ({
        noteUserId: userId,
        noteId,
        tagId: tag.id,
      })),
      skipDuplicates: true,
    });
  }
}

export async function syncNoteImages(
  tx: Prisma.TransactionClient,
  userId: string,
  noteId: string,
  images?: string[],
  imageMeta?: Array<{ url: string; sizeBytes?: number; width?: number; height?: number }>
): Promise<string[]> {
  if (!Array.isArray(images)) return [];

  const remoteUrls = images.filter(
    (url) => typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))
  );
  const remoteSet = new Set(remoteUrls);

  const existingImages = await tx.noteImage.findMany({
    where: { noteUserId: userId, noteId },
    select: { storageKey: true },
  });
  const removedUrls = existingImages
    .map((img) => img.storageKey)
    .filter((key) => !remoteSet.has(key));

  await tx.noteImage.deleteMany({
    where: { noteUserId: userId, noteId },
  });

  if (remoteUrls.length === 0) return removedUrls;

  const metaMap = new Map(
    (imageMeta ?? []).map((m) => [m.url, m])
  );

  await tx.noteImage.createMany({
    data: remoteUrls.map((url, i) => {
      const meta = metaMap.get(url);
      return {
        noteUserId: userId,
        noteId,
        userId,
        storageKey: url,
        sizeBytes: meta?.sizeBytes ?? 0,
        width: meta?.width ?? null,
        height: meta?.height ?? null,
        position: i,
      };
    }),
  });

  return removedUrls;
}

export async function getMinValidCursor(): Promise<number> {
  const meta = await prisma.syncMeta.findUnique({
    where: { key: "minValidCursor" },
  });
  return meta ? Number(meta.value) : 0;
}
