"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { get as idbGet, set as idbSet } from "idb-keyval";
import { getLinkDomain } from "./links";
import {
  GoogleMapsPlaceInfo,
  isGoogleMapsUrl,
  isShortGoogleMapsUrl,
  parseGoogleMapsUrl,
} from "./googleMaps";

export interface LinkPreviewData {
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

export interface LinkPreviewState {
  status: "loading" | "ready";
  data?: LinkPreviewData;
}

interface StoredPreviewEntry {
  data: LinkPreviewData;
  expiresAt: number;
}

const CLIENT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const FALLBACK_TTL_MS = 15 * 60 * 1000; // 15 minutes
const IDB_PREFIX = "mori_link_preview:";
const DISMISSED_STORAGE_KEY = "mori_dismissed_link_previews_v1";
const DISMISSED_EVENT = "mori:link-preview-dismissed";

const memoryCache = new Map<string, LinkPreviewData>();
const inflightRequests = new Map<string, Promise<LinkPreviewData>>();

function buildClientFallback(url: string): LinkPreviewData {
  const mapInfo = isGoogleMapsUrl(url) ? parseGoogleMapsUrl(url, url) : null;
  if (mapInfo) {
    return {
      url,
      domain: "google.com/maps",
      title: mapInfo.placeName,
      description: mapInfo.subtitle,
      favicon: "https://www.google.com/favicon.ico",
      siteName: "Google Maps",
      map: mapInfo,
      fallback: mapInfo.isShortUrl,
    };
  }
  const domain = getLinkDomain(url);
  let favicon: string | undefined;
  try {
    favicon = `${new URL(url).origin}/favicon.ico`;
  } catch {
    favicon = undefined;
  }
  return {
    url,
    domain,
    title: domain,
    favicon,
    siteName: domain,
    fallback: true,
  };
}

function isStaleShortMapPreview(url: string, data: LinkPreviewData): boolean {
  return (
    isShortGoogleMapsUrl(url) &&
    Boolean(data.fallback || !data.map || data.map.kind === "generic" || data.map.isShortUrl)
  );
}

export async function fetchLinkPreview(url: string): Promise<LinkPreviewData> {
  const mem = memoryCache.get(url);
  if (mem && !isStaleShortMapPreview(url, mem)) return mem;

  // Full Google Maps links can be parsed synchronously without any network round-trip
  if (isGoogleMapsUrl(url) && !isShortGoogleMapsUrl(url)) {
    const mapInfo = parseGoogleMapsUrl(url, url);
    if (mapInfo) {
      const immediate: LinkPreviewData = {
        url,
        domain: "google.com/maps",
        title: mapInfo.placeName,
        description: mapInfo.subtitle,
        favicon: "https://www.google.com/favicon.ico",
        siteName: "Google Maps",
        map: mapInfo,
      };
      memoryCache.set(url, immediate);
      return immediate;
    }
  }

  const existing = inflightRequests.get(url);
  if (existing) return existing;

  const promise = (async (): Promise<LinkPreviewData> => {
    try {
      const stored = await idbGet<StoredPreviewEntry>(`${IDB_PREFIX}${url}`);
      if (
        stored &&
        stored.expiresAt > Date.now() &&
        stored.data &&
        !isStaleShortMapPreview(url, stored.data)
      ) {
        memoryCache.set(url, stored.data);
        return stored.data;
      }
    } catch {
      // IndexedDB may be unavailable in private browsing or SSR
    }

    try {
      const res = await fetch(
        `/api/link-preview?v=2&url=${encodeURIComponent(url)}`,
        {
          method: "GET",
          ...(isShortGoogleMapsUrl(url) ? { cache: "no-store" } : {}),
        }
      );
      if (!res.ok) {
        const fb = buildClientFallback(url);
        memoryCache.set(url, fb);
        return fb;
      }
      const data = (await res.json()) as LinkPreviewData;
      const normalized: LinkPreviewData = {
        ...data,
        url: data.url || url,
        domain: data.domain || getLinkDomain(url),
        title: data.title || getLinkDomain(url),
      };
      memoryCache.set(url, normalized);
      const ttl = normalized.fallback ? FALLBACK_TTL_MS : CLIENT_TTL_MS;
      idbSet(`${IDB_PREFIX}${url}`, {
        data: normalized,
        expiresAt: Date.now() + ttl,
      } satisfies StoredPreviewEntry).catch(() => {});
      return normalized;
    } catch {
      const fb = buildClientFallback(url);
      memoryCache.set(url, fb);
      return fb;
    } finally {
      inflightRequests.delete(url);
    }
  })();

  inflightRequests.set(url, promise);
  return promise;
}

/**
 * Fetches and caches link preview metadata for a list of URLs.
 */
export function useLinkPreviews(
  urls: string[]
): Record<string, LinkPreviewState> {
  const urlsKey = urls.join("\n");
  const stableUrls = useMemo(
    () => (urlsKey ? urlsKey.split("\n") : []),
    [urlsKey]
  );

  const [fetched, setFetched] = useState<Record<string, LinkPreviewData>>({});

  useEffect(() => {
    if (stableUrls.length === 0) return;

    let cancelled = false;
    const toFetch = stableUrls.filter((u) => !memoryCache.has(u));
    if (toFetch.length === 0) return;

    for (const u of toFetch) {
      // Seed full Google Maps links synchronously into memory cache
      if (isGoogleMapsUrl(u) && !isShortGoogleMapsUrl(u)) {
        const mapInfo = parseGoogleMapsUrl(u, u);
        if (mapInfo) {
          const immediate: LinkPreviewData = {
            url: u,
            domain: "google.com/maps",
            title: mapInfo.placeName,
            description: mapInfo.subtitle,
            favicon: "https://www.google.com/favicon.ico",
            siteName: "Google Maps",
            map: mapInfo,
          };
          memoryCache.set(u, immediate);
          continue;
        }
      }
      fetchLinkPreview(u).then((data) => {
        if (cancelled) return;
        setFetched((prev) => ({
          ...prev,
          [u]: data,
        }));
      });
    }

    return () => {
      cancelled = true;
    };
  }, [stableUrls]);

  return useMemo(() => {
    const result: Record<string, LinkPreviewState> = {};
    for (const u of stableUrls) {
      let data = memoryCache.get(u) ?? fetched[u];
      if (!data && isGoogleMapsUrl(u) && !isShortGoogleMapsUrl(u)) {
        const mapInfo = parseGoogleMapsUrl(u, u);
        if (mapInfo) {
          data = {
            url: u,
            domain: "google.com/maps",
            title: mapInfo.placeName,
            description: mapInfo.subtitle,
            favicon: "https://www.google.com/favicon.ico",
            siteName: "Google Maps",
            map: mapInfo,
          };
        }
      }
      result[u] = data ? { status: "ready", data } : { status: "loading" };
    }
    return result;
  }, [stableUrls, fetched]);
}

function readDismissedMap(): Record<string, string[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeDismissedMap(map: Record<string, string[]>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(DISMISSED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Tracks dismissed link preview URLs per note (matching Google Keep's remove-preview behavior).
 */
export function useDismissedLinkPreviews(noteId?: string | number | null) {
  const key = noteId !== undefined && noteId !== null ? String(noteId) : "";
  const [dismissedUrls, setDismissedUrls] = useState<string[]>(() =>
    key ? readDismissedMap()[key] ?? [] : []
  );

  useEffect(() => {
    const sync = () => {
      setDismissedUrls(key ? readDismissedMap()[key] ?? [] : []);
    };
    sync();
    window.addEventListener(DISMISSED_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(DISMISSED_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [key]);

  const dismissUrl = useCallback(
    (url: string) => {
      if (!key) return;
      const map = readDismissedMap();
      const current = map[key] ?? [];
      if (!current.includes(url)) {
        map[key] = [...current, url];
        writeDismissedMap(map);
      }
    },
    [key]
  );

  return { dismissedUrls, dismissUrl };
}
