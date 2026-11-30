import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, maskApiKey } from "@/lib/crypto";
import { normalizeGeminiModel } from "@/lib/geminiServer";

const STORAGE_QUOTA_BYTES = 100 * 1024 * 1024; // 100 MB per user default

/**
 * GET /api/user/profile
 * Returns the authenticated user's profile, note/task/tag counts, R2 storage usage, and personal Gemini AI settings.
 */
export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  const [userRecord, noteCount, taskCount, tagCount, storageAgg] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          geminiApiKeyEncrypted: true,
          geminiEnabled: true,
          geminiModel: true,
        },
      }),
      prisma.note.count({
        where: { userId, deletedAt: null },
      }),
      prisma.task.count({
        where: { userId, deletedAt: null },
      }),
      prisma.tag.count({
        where: { userId, deletedAt: null },
      }),
      prisma.noteImage.aggregate({
        where: { userId },
        _sum: { sizeBytes: true },
      }),
    ]);

  const decryptedKey = decryptSecret(userRecord?.geminiApiKeyEncrypted);

  return NextResponse.json({
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      image: session.user.image,
      emailVerified: session.user.emailVerified,
      createdAt: session.user.createdAt,
    },
    stats: {
      notes: noteCount,
      tasks: taskCount,
      tags: tagCount,
      storageUsedBytes: storageAgg._sum.sizeBytes ?? 0,
      storageQuotaBytes: STORAGE_QUOTA_BYTES,
    },
    gemini: {
      enabled: userRecord?.geminiEnabled ?? true,
      model: normalizeGeminiModel(userRecord?.geminiModel),
      hasPersonalKey: Boolean(decryptedKey),
      maskedKey: maskApiKey(decryptedKey),
      hasServerFallback: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  });
}

/**
 * PATCH /api/user/profile
 * Updates editable profile fields (display name and/or personal Gemini AI settings).
 */
export async function PATCH(request: NextRequest) {
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    name?: unknown;
    geminiEnabled?: unknown;
    geminiModel?: unknown;
    geminiApiKey?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const updateData: {
    name?: string;
    geminiEnabled?: boolean;
    geminiModel?: string;
    geminiApiKeyEncrypted?: string | null;
  } = {};

  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 80) {
      return NextResponse.json(
        { error: "Name must be between 1 and 80 characters" },
        { status: 400 }
      );
    }
    updateData.name = name;
  }

  if (typeof body.geminiEnabled === "boolean") {
    updateData.geminiEnabled = body.geminiEnabled;
  }

  if (typeof body.geminiModel === "string") {
    updateData.geminiModel = normalizeGeminiModel(body.geminiModel);
  }

  if (body.geminiApiKey !== undefined) {
    if (body.geminiApiKey === null || body.geminiApiKey === "") {
      updateData.geminiApiKeyEncrypted = null;
    } else if (typeof body.geminiApiKey === "string") {
      const trimmedKey = body.geminiApiKey.trim();
      if (trimmedKey.length < 10 || trimmedKey.length > 256) {
        return NextResponse.json(
          { error: "Gemini API key length looks invalid." },
          { status: 400 }
        );
      }
      updateData.geminiApiKeyEncrypted = encryptSecret(trimmedKey);
    }
  }

  if (Object.keys(updateData).length === 0) {
    return NextResponse.json(
      { error: "No valid fields provided to update" },
      { status: 400 }
    );
  }

  const updated = await prisma.user.update({
    where: { id: session.user.id },
    data: updateData,
    select: {
      id: true,
      name: true,
      email: true,
      image: true,
      emailVerified: true,
      createdAt: true,
      geminiApiKeyEncrypted: true,
      geminiEnabled: true,
      geminiModel: true,
    },
  });

  const decryptedKey = decryptSecret(updated.geminiApiKeyEncrypted);

  return NextResponse.json({
    user: {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      image: updated.image,
      emailVerified: updated.emailVerified,
      createdAt: updated.createdAt,
    },
    gemini: {
      enabled: updated.geminiEnabled,
      model: normalizeGeminiModel(updated.geminiModel),
      hasPersonalKey: Boolean(decryptedKey),
      maskedKey: maskApiKey(decryptedKey),
      hasServerFallback: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  });
}

/**
 * DELETE /api/user/profile
 * Deletes the user account (Prisma cascades to Notes, NoteImages, Tags, Tasks, Sessions, Accounts).
 * Note: R2 object batch-cleanup will hook in here once R2 credentials are configured.
 */
export async function DELETE(request: NextRequest) {
  const session = await auth.api.getSession({
    headers: request.headers,
  });

  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await prisma.user.delete({
    where: { id: session.user.id },
  });

  return NextResponse.json({ deleted: true });
}
