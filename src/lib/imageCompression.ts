/**
 * Client-side WebP image compression utility.
 *
 * Resizes raster images to a maximum dimension (default 1600px) and encodes
 * them as WebP (default 82% quality) to minimize IndexedDB footprint today and
 * match the Cloudflare R2 upload pipeline in Phase 5.
 */

export const DEFAULT_MAX_DIMENSION = 1600;
export const DEFAULT_WEBP_QUALITY = 0.82;

export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
}

export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  mimeType: string;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to read blob as Data URL"));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("FileReader error"));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Failed to decode image"));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Compresses an image File to WebP (max 1600px on the longest side, 82% quality).
 * SVGs are passed through unmodified to preserve vector quality.
 */
export async function compressImageToWebP(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options.quality ?? DEFAULT_WEBP_QUALITY;

  if (file.type === "image/svg+xml") {
    const dataUrl = await readBlobAsDataUrl(file);
    return {
      blob: file,
      dataUrl,
      width: 0,
      height: 0,
      mimeType: file.type,
    };
  }

  let source: ImageBitmap | HTMLImageElement;
  let srcWidth: number;
  let srcHeight: number;
  let bitmap: ImageBitmap | null = null;

  if (typeof createImageBitmap === "function") {
    try {
      bitmap = await createImageBitmap(file);
      source = bitmap;
      srcWidth = bitmap.width;
      srcHeight = bitmap.height;
    } catch {
      const img = await loadImageElement(file);
      source = img;
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
    }
  } else {
    const img = await loadImageElement(file);
    source = img;
    srcWidth = img.naturalWidth || img.width;
    srcHeight = img.naturalHeight || img.height;
  }

  try {
    const longestSide = Math.max(srcWidth, srcHeight);
    const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable");
    }

    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    let blob = await canvasToBlob(canvas, "image/webp", quality);
    if (!blob) {
      blob = await canvasToBlob(canvas, "image/jpeg", quality);
    }
    if (!blob) {
      throw new Error("Failed to encode compressed image");
    }

    const dataUrl = await readBlobAsDataUrl(blob);
    return {
      blob,
      dataUrl,
      width: targetWidth,
      height: targetHeight,
      mimeType: blob.type || "image/webp",
    };
  } finally {
    bitmap?.close();
  }
}
