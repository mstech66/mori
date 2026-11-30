"use client";

export interface UploadedImageResult {
  url: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
}

interface ImageKitAuthParams {
  token: string;
  expire: number;
  signature: string;
  publicKey: string;
  urlEndpoint: string;
  folder: string;
}

const IMAGEKIT_UPLOAD_URL = "https://upload.imagekit.io/api/v1/files/upload";

/**
 * Uploads a Blob or data URL directly to ImageKit using short-lived auth params
 * from GET /api/uploads. Returns null if ImageKit is not configured or the user
 * is not signed in.
 */
export async function uploadToImageKit(
  fileOrDataUrl: Blob | string,
  fileName = `note-${Date.now()}.webp`
): Promise<UploadedImageResult | null> {
  try {
    const authRes = await fetch("/api/uploads");
    if (!authRes.ok) {
      return null;
    }

    const auth = (await authRes.json()) as ImageKitAuthParams;
    const formData = new FormData();
    formData.append("file", fileOrDataUrl);
    formData.append("fileName", fileName);
    formData.append("publicKey", auth.publicKey);
    formData.append("signature", auth.signature);
    formData.append("expire", String(auth.expire));
    formData.append("token", auth.token);
    formData.append("folder", auth.folder);
    formData.append("useUniqueFileName", "true");

    const uploadRes = await fetch(IMAGEKIT_UPLOAD_URL, {
      method: "POST",
      body: formData,
    });

    if (!uploadRes.ok) {
      return null;
    }

    const data = (await uploadRes.json()) as {
      url?: string;
      size?: number;
      width?: number;
      height?: number;
    };

    if (!data.url) return null;

    return {
      url: data.url,
      sizeBytes: data.size,
      width: data.width,
      height: data.height,
    };
  } catch {
    return null;
  }
}

/**
 * Ensures any `data:image/...` URLs in a note's images array are uploaded to ImageKit
 * before syncing to Neon. Returns the updated URLs and uploaded metadata.
 */
export async function resolveNoteImagesForCloud(
  images?: string[]
): Promise<{
  images: string[];
  imageMeta: UploadedImageResult[];
}> {
  if (!Array.isArray(images) || images.length === 0) {
    return { images: [], imageMeta: [] };
  }

  const resolved: string[] = [];
  const imageMeta: UploadedImageResult[] = [];

  for (let i = 0; i < images.length; i++) {
    const src = images[i];
    if (!src) continue;

    if (src.startsWith("data:image/")) {
      const uploaded = await uploadToImageKit(src, `note-img-${Date.now()}-${i}.webp`);
      if (uploaded) {
        resolved.push(uploaded.url);
        imageMeta.push(uploaded);
      } else {
        resolved.push(src);
      }
    } else {
      resolved.push(src);
    }
  }

  return { images: resolved, imageMeta };
}

/**
 * Deletes one or more ImageKit URLs belonging to the signed-in user.
 */
export async function deleteFromImageKit(urls: string[]): Promise<void> {
  const remoteUrls = urls.filter(
    (u) => typeof u === "string" && (u.startsWith("https://") || u.startsWith("http://"))
  );
  if (remoteUrls.length === 0) return;

  try {
    await fetch("/api/uploads", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls: remoteUrls }),
    });
  } catch {
    // Best-effort cleanup
  }
}
