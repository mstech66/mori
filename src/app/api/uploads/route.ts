import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser, unauthorizedResponse } from "@/lib/syncServer";
import { deleteImageKitUrls } from "@/lib/imagekitServer";

/**
 * GET /api/uploads
 * Returns short-lived ImageKit client-side upload authentication parameters.
 */
export async function GET(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const publicKey = process.env.IMAGEKIT_PUBLIC_KEY;
  const privateKey = process.env.IMAGEKIT_PRIVATE_KEY;
  const urlEndpoint = process.env.IMAGEKIT_URL_ENDPOINT;

  if (!publicKey || !privateKey || !urlEndpoint) {
    return NextResponse.json(
      { error: "ImageKit is not configured" },
      { status: 503 }
    );
  }

  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 600; // 10 minutes
  const signature = crypto
    .createHmac("sha1", privateKey)
    .update(token + expire)
    .digest("hex");

  return NextResponse.json({
    token,
    expire,
    signature,
    publicKey,
    urlEndpoint,
    folder: `/mori/${user.id}`,
  });
}

/**
 * DELETE /api/uploads
 * Deletes one or more ImageKit files owned by the authenticated user.
 */
export async function DELETE(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  let body: { urls?: string[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const urls = Array.isArray(body.urls) ? body.urls : [];
  if (urls.length > 0) {
    await deleteImageKitUrls(urls, user.id);
  }

  return NextResponse.json({ deleted: true });
}
