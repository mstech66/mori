import { NextRequest, NextResponse } from "next/server";
import { getLinkDomain } from "@/lib/links";
import {
  GoogleMapsPlaceInfo,
  isGoogleMapsUrl,
  isShortGoogleMapsUrl,
  parseGoogleMapsUrl,
} from "@/lib/googleMaps";

export interface LinkPreviewResponse {
  url: string;
  domain: string;
  title: string;
  description?: string;
  image?: string;
  favicon?: string;
  siteName?: string;
  fallback?: boolean;
  map?: GoogleMapsPlaceInfo;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_CACHE_ENTRIES = 500;
const MAX_HTML_BYTES = 256 * 1024; // 256 KB
const FETCH_TIMEOUT_MS = 5000;

interface CacheEntry {
  data: LinkPreviewResponse;
  expiresAt: number;
}

const serverCache = new Map<string, CacheEntry>();

function getCachedPreview(url: string): LinkPreviewResponse | null {
  const entry = serverCache.get(url);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    serverCache.delete(url);
    return null;
  }
  return entry.data;
}

function setCachedPreview(url: string, data: LinkPreviewResponse): void {
  if (serverCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = serverCache.keys().next().value;
    if (oldestKey) serverCache.delete(oldestKey);
  }
  serverCache.set(url, {
    data,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower === "localhost" ||
    lower === "0.0.0.0" ||
    lower === "::1" ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower.endsWith(".localhost")
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT checks
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  // IPv6 unique local / link-local
  if (
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe80:")
  ) {
    return true;
  }

  return false;
}

function validatePublicHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname || isBlockedHostname(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex =
    /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tag)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[key] = val;
  }
  return attrs;
}

function resolveHttpUrl(candidate: string | undefined, baseUrl: string): string | undefined {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith("data:")) return undefined;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return undefined;
    }
    return resolved.toString();
  } catch {
    return undefined;
  }
}

function extractHtmlMetadata(html: string, finalUrl: string): LinkPreviewResponse {
  const domain = getLinkDomain(finalUrl);
  const metaMap = new Map<string, string>();

  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = parseAttributes(tag);
    const key = (attrs.property || attrs.name || "").toLowerCase().trim();
    const content = attrs.content;
    if (key && content && !metaMap.has(key)) {
      metaMap.set(key, decodeHtmlEntities(content));
    }
  }

  let titleTag = "";
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    titleTag = decodeHtmlEntities(titleMatch[1]);
  }

  let iconHref: string | undefined;
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const attrs = parseAttributes(tag);
    const rel = (attrs.rel || "").toLowerCase();
    if (
      rel === "icon" ||
      rel === "shortcut icon" ||
      rel === "apple-touch-icon" ||
      rel.split(/\s+/).includes("icon")
    ) {
      if (attrs.href) {
        iconHref = resolveHttpUrl(attrs.href, finalUrl);
        if (iconHref) break;
      }
    }
  }

  const origin = new URL(finalUrl).origin;
  const favicon = iconHref || `${origin}/favicon.ico`;

  const title =
    metaMap.get("og:title") ||
    metaMap.get("twitter:title") ||
    titleTag ||
    domain;

  const description =
    metaMap.get("og:description") ||
    metaMap.get("twitter:description") ||
    metaMap.get("description") ||
    undefined;

  const rawImage =
    metaMap.get("og:image:secure_url") ||
    metaMap.get("og:image") ||
    metaMap.get("twitter:image:src") ||
    metaMap.get("twitter:image");

  const image = resolveHttpUrl(rawImage, finalUrl);
  const siteName = metaMap.get("og:site_name") || domain;

  return {
    url: finalUrl,
    domain,
    title: title.slice(0, 200),
    ...(description ? { description: description.slice(0, 300) } : {}),
    ...(image ? { image } : {}),
    favicon,
    siteName,
  };
}

async function readHeadLimitedText(response: Response): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, MAX_HTML_BYTES);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      totalBytes += value.byteLength;
      // Early stop once </head> is reached
      const decodedSoFar = Buffer.concat(chunks).toString("utf-8");
      if (/<\/head>/i.test(decodedSoFar)) {
        return decodedSoFar;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }

  return Buffer.concat(chunks).toString("utf-8");
}

function buildFallbackPreview(parsedUrl: URL): LinkPreviewResponse {
  const domain = getLinkDomain(parsedUrl.toString());
  return {
    url: parsedUrl.toString(),
    domain,
    title: domain,
    favicon: `${parsedUrl.origin}/favicon.ico`,
    siteName: domain,
    fallback: true,
  };
}

function unwrapGoogleRedirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const param of ["continue", "link", "q", "url"]) {
      const candidate = parsed.searchParams.get(param);
      if (candidate && isGoogleMapsUrl(candidate) && !isShortGoogleMapsUrl(candidate)) {
        return candidate;
      }
    }
  } catch {
    // Ignore malformed URLs
  }
  return rawUrl;
}

function extractGoogleMapsUrlFromHtml(html: string): string | null {
  const candidates: string[] = [];

  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const attrs = parseAttributes(tag);
    const prop = (attrs.property || attrs.name || "").toLowerCase();
    const httpEquiv = (attrs["http-equiv"] || "").toLowerCase();
    if (prop === "og:url" && attrs.content) {
      candidates.push(decodeHtmlEntities(attrs.content));
    }
    if (httpEquiv === "refresh" && attrs.content) {
      const match = decodeHtmlEntities(attrs.content).match(/url\s*=\s*['"]?([^'";\s]+)/i);
      if (match?.[1]) candidates.push(match[1]);
    }
  }

  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const attrs = parseAttributes(tag);
    if ((attrs.rel || "").toLowerCase() === "canonical" && attrs.href) {
      candidates.push(decodeHtmlEntities(attrs.href));
    }
  }

  for (const raw of candidates) {
    const unwrapped = unwrapGoogleRedirectUrl(raw);
    if (isGoogleMapsUrl(unwrapped) && !isShortGoogleMapsUrl(unwrapped)) {
      return unwrapped;
    }
  }
  return null;
}

const MAX_REDIRECTS = 5;

async function fetchWithSafeRedirects(
  initialUrl: URL
): Promise<{ response: Response; finalUrl: URL } | null> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(currentUrl.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/*;q=0.8,*/*;q=0.5",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        return { response, finalUrl: currentUrl };
      }
      if (hop === MAX_REDIRECTS) {
        return null;
      }
      let nextRaw: string;
      try {
        nextRaw = new URL(location, currentUrl).toString();
      } catch {
        return null;
      }
      const nextUrl = validatePublicHttpUrl(nextRaw);
      if (!nextUrl) {
        return null;
      }
      currentUrl = nextUrl;
      continue;
    }

    return { response, finalUrl: currentUrl };
  }

  return null;
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url")?.trim() || "";
  const parsedUrl = validatePublicHttpUrl(rawUrl);

  if (!parsedUrl) {
    return NextResponse.json(
      { error: "A valid public http(s) URL is required" },
      { status: 400 }
    );
  }

  const normalizedUrl = parsedUrl.toString();
  const cached = getCachedPreview(normalizedUrl);
  if (
    cached &&
    !(
      isShortGoogleMapsUrl(normalizedUrl) &&
      (cached.fallback || !cached.map || cached.map.kind === "generic")
    )
  ) {
    return NextResponse.json(cached, {
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    });
  }

  // Fast path for full (non-shortened) Google Maps URLs: parse directly without waiting on consent HTML
  if (isGoogleMapsUrl(normalizedUrl) && !isShortGoogleMapsUrl(normalizedUrl)) {
    const mapInfo = parseGoogleMapsUrl(normalizedUrl, normalizedUrl);
    if (mapInfo) {
      const mapPreview: LinkPreviewResponse = {
        url: normalizedUrl,
        domain: "google.com/maps",
        title: mapInfo.placeName,
        description: mapInfo.subtitle,
        favicon: "https://www.google.com/favicon.ico",
        siteName: "Google Maps",
        map: mapInfo,
      };
      setCachedPreview(normalizedUrl, mapPreview);
      return NextResponse.json(mapPreview, {
        headers: {
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
        },
      });
    }
  }

  try {
    const result = await fetchWithSafeRedirects(parsedUrl);
    if (!result) {
      return NextResponse.json(
        { error: "Blocked redirect destination" },
        { status: 400 }
      );
    }

    const { response, finalUrl: finalParsed } = result;
    const finalUrl = finalParsed.toString();

    const unwrappedFinalUrl = unwrapGoogleRedirectUrl(finalUrl);

    // If a shortened Google Maps share link (maps.app.goo.gl / goo.gl/maps) redirected
    // to a full Google Maps URL, parse it directly for exact place name & coordinates.
    if (isGoogleMapsUrl(normalizedUrl) || isGoogleMapsUrl(unwrappedFinalUrl)) {
      let resolvedMapInfo = parseGoogleMapsUrl(unwrappedFinalUrl, normalizedUrl);
      let htmlForMaps: string | null = null;

      // Some iOS share links (e.g. maps.app.goo.gl/...?g_st=ic) land on a Firebase/consent
      // HTML page whose og:url / canonical / meta-refresh holds the real directions URL.
      if (!resolvedMapInfo || resolvedMapInfo.isShortUrl || resolvedMapInfo.kind === "generic") {
        const ct = (response.headers.get("content-type") || "").toLowerCase();
        if (ct.includes("text/html") || ct.includes("application/xhtml+xml")) {
          htmlForMaps = await readHeadLimitedText(response);
          const extractedMapsUrl = extractGoogleMapsUrlFromHtml(htmlForMaps);
          if (extractedMapsUrl) {
            const candidateInfo = parseGoogleMapsUrl(extractedMapsUrl, normalizedUrl);
            if (candidateInfo && !candidateInfo.isShortUrl) {
              resolvedMapInfo = candidateInfo;
            }
          }
        }
      }

      if (resolvedMapInfo && !resolvedMapInfo.isShortUrl) {
        const isGeneric = resolvedMapInfo.kind === "generic";
        const mapPreview: LinkPreviewResponse = {
          url: normalizedUrl,
          domain: "google.com/maps",
          title: resolvedMapInfo.placeName,
          description: resolvedMapInfo.subtitle,
          favicon: "https://www.google.com/favicon.ico",
          siteName: "Google Maps",
          ...(isGeneric ? { fallback: true } : {}),
          map: resolvedMapInfo,
        };
        if (!isGeneric) {
          setCachedPreview(normalizedUrl, mapPreview);
        }
        return NextResponse.json(mapPreview, {
          headers: {
            "Cache-Control": isGeneric
              ? "public, max-age=60"
              : "public, max-age=3600, s-maxage=86400",
          },
        });
      }

      if (htmlForMaps) {
        const metadata = extractHtmlMetadata(htmlForMaps, unwrappedFinalUrl);
        return NextResponse.json(
          { ...metadata, fallback: true },
          { headers: { "Cache-Control": "public, max-age=60" } }
        );
      }
    }

    if (!response.ok) {
      const fallback = buildFallbackPreview(finalParsed);
      setCachedPreview(normalizedUrl, fallback);
      return NextResponse.json(fallback, {
        headers: { "Cache-Control": "public, max-age=600" },
      });
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();

    if (contentType.startsWith("image/")) {
      const domain = getLinkDomain(finalParsed.toString());
      const pathName = finalParsed.pathname.split("/").filter(Boolean).pop();
      const imagePreview: LinkPreviewResponse = {
        url: finalParsed.toString(),
        domain,
        title: pathName || domain,
        image: finalParsed.toString(),
        favicon: `${finalParsed.origin}/favicon.ico`,
        siteName: domain,
      };
      setCachedPreview(normalizedUrl, imagePreview);
      return NextResponse.json(imagePreview, {
        headers: {
          "Cache-Control": "public, max-age=3600, s-maxage=86400",
        },
      });
    }

    if (
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml")
    ) {
      const fallback = buildFallbackPreview(finalParsed);
      setCachedPreview(normalizedUrl, fallback);
      return NextResponse.json(fallback, {
        headers: { "Cache-Control": "public, max-age=3600" },
      });
    }

    const html = await readHeadLimitedText(response);
    const metadata = extractHtmlMetadata(html, finalParsed.toString());
    setCachedPreview(normalizedUrl, metadata);

    return NextResponse.json(metadata, {
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    });
  } catch {
    const fallback = buildFallbackPreview(parsedUrl);
    setCachedPreview(normalizedUrl, fallback);
    return NextResponse.json(fallback, {
      headers: { "Cache-Control": "public, max-age=300" },
    });
  }
}
