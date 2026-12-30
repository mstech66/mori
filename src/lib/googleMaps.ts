export interface GoogleMapsPlaceInfo {
  /** Original URL pasted in the note */
  originalUrl: string;
  /** Resolved canonical URL (differs from originalUrl for short links like maps.app.goo.gl) */
  resolvedUrl: string;
  /** True when the URL is a shortened Google Maps link that needs server redirect resolution */
  isShortUrl: boolean;
  /** Kind of Google Maps link */
  kind: "place" | "coordinates" | "search" | "directions" | "generic";
  /** Clean human-readable place title */
  placeName: string;
  /** Optional subtitle (e.g. formatted coordinates or route summary) */
  subtitle?: string;
  /** Latitude if extracted */
  lat?: number;
  /** Longitude if extracted */
  lng?: number;
  /** Zoom level if extracted */
  zoom?: number;
  /** Directions origin (for /dir/ links) */
  origin?: string;
  /** Directions destination (for /dir/ links) */
  destination?: string;
  /** Safe embed URL for Google Maps iframe (no API key required) */
  embedUrl?: string;
  /** One-tap Google Maps directions URL */
  directionsUrl: string;
}

const GOOGLE_MAPS_SHORT_HOST_RE = /^(?:maps\.app\.goo\.gl|goo\.gl)$/i;
const GOOGLE_MAPS_HOST_RE = /^(?:(?:www|maps)\.)?google\.[a-z]{2,3}(?:\.[a-z]{2})?$/i;

/**
 * Returns true if the URL is a Google Maps link (full or shortened).
 */
export function isGoogleMapsUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    if (host === "maps.app.goo.gl") return true;
    if (host === "goo.gl" && path.startsWith("/maps")) return true;
    if (host.startsWith("maps.google.")) return GOOGLE_MAPS_HOST_RE.test(host);
    if (GOOGLE_MAPS_HOST_RE.test(host)) {
      return path === "/maps" || path.startsWith("/maps/");
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Returns true if the URL is a shortened Google Maps share link
 * (e.g. https://maps.app.goo.gl/... or https://goo.gl/maps/...).
 */
export function isShortGoogleMapsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (!GOOGLE_MAPS_SHORT_HOST_RE.test(host)) return false;
    if (host === "maps.app.goo.gl") return true;
    return parsed.pathname.toLowerCase().startsWith("/maps");
  } catch {
    return false;
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " ")).trim();
  } catch {
    return value.replace(/\+/g, " ").trim();
  }
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Formats coordinates as a clean aesthetic label, e.g. "15.5494° N, 73.7535° E".
 */
export function formatCoordinates(lat: number, lng: number): string {
  const latDir = lat >= 0 ? "N" : "S";
  const lngDir = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

function parseLatLngPair(raw: string | null | undefined): { lat: number; lng: number } | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return isValidLatLng(lat, lng) ? { lat, lng } : null;
}

function cleanPlaceLabel(raw: string): string {
  return raw
    .replace(/\+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts structured place, coordinate, route, and iframe embed data
 * from any Google Maps URL without requiring an API key.
 */
export function parseGoogleMapsUrl(
  rawUrl: string,
  originalUrl?: string
): GoogleMapsPlaceInfo | null {
  if (!isGoogleMapsUrl(rawUrl)) return null;

  const orig = originalUrl || rawUrl;
  const isShort = isShortGoogleMapsUrl(rawUrl);

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const pathname = parsed.pathname;
  const fullHref = parsed.toString();

  // Extract coordinates from !3dLAT!4dLNG (exact pin) first, then @LAT,LNG,ZOOMz (viewport)
  let lat: number | undefined;
  let lng: number | undefined;
  let zoom: number | undefined;

  const pinMatch = fullHref.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pinMatch) {
    const pLat = Number(pinMatch[1]);
    const pLng = Number(pinMatch[2]);
    if (isValidLatLng(pLat, pLng)) {
      lat = pLat;
      lng = pLng;
    }
  }

  const atMatch = pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)z)?/);
  if (atMatch) {
    const aLat = Number(atMatch[1]);
    const aLng = Number(atMatch[2]);
    if (isValidLatLng(aLat, aLng)) {
      if (lat === undefined || lng === undefined) {
        lat = aLat;
        lng = aLng;
      }
      if (atMatch[3]) {
        const z = Math.round(Number(atMatch[3]));
        if (Number.isFinite(z) && z >= 1 && z <= 21) {
          zoom = z;
        }
      }
    }
  }

  // Fallback coordinates from query params (?q=lat,lng, ?ll=lat,lng, ?center=lat,lng)
  const qParam = parsed.searchParams.get("q") || parsed.searchParams.get("query");
  const llParam = parsed.searchParams.get("ll") || parsed.searchParams.get("center");
  const paramCoords = parseLatLngPair(qParam) || parseLatLngPair(llParam);
  if (paramCoords && (lat === undefined || lng === undefined)) {
    lat = paramCoords.lat;
    lng = paramCoords.lng;
  }

  // Short link not yet resolved server-side
  if (isShort) {
    return {
      originalUrl: orig,
      resolvedUrl: fullHref,
      isShortUrl: true,
      kind: "generic",
      placeName: "Google Maps Location",
      subtitle: "Resolving place…",
      directionsUrl: fullHref,
    };
  }

  // 1. /maps/dir/<origin>/<destination>/... (including /maps/dir//<destination>/...)
  //    or query-parameter directions (?origin=...&destination=... / ?saddr=...&daddr=...)
  const buildDirectionsInfo = (
    rawOrigin: string,
    rawDest: string
  ): GoogleMapsPlaceInfo | null => {
    const cleanOrigin =
      rawOrigin && !rawOrigin.startsWith("@") ? cleanPlaceLabel(rawOrigin) : "";
    const cleanDest =
      rawDest && !rawDest.startsWith("@") ? cleanPlaceLabel(rawDest) : "";

    if (!cleanOrigin && !cleanDest) return null;

    const shortOrigin = cleanOrigin.split(",")[0]?.trim() || cleanOrigin;
    const shortDest = cleanDest.split(",")[0]?.trim() || cleanDest;
    const routeLabel =
      shortOrigin && shortDest
        ? `${shortOrigin} → ${shortDest}`
        : shortDest || shortOrigin || "Directions";

    const embedUrl =
      cleanOrigin && cleanDest
        ? `https://maps.google.com/maps?saddr=${encodeURIComponent(cleanOrigin)}&daddr=${encodeURIComponent(cleanDest)}&output=embed`
        : cleanDest
        ? `https://maps.google.com/maps?q=${encodeURIComponent(cleanDest)}&z=${zoom ?? 12}&output=embed`
        : lat !== undefined && lng !== undefined
        ? `https://maps.google.com/maps?q=${lat},${lng}&z=${zoom ?? 12}&output=embed`
        : undefined;

    const directionsUrl =
      cleanOrigin && cleanDest
        ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(cleanOrigin)}&destination=${encodeURIComponent(cleanDest)}`
        : cleanDest
        ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(cleanDest)}`
        : fullHref;

    return {
      originalUrl: orig,
      resolvedUrl: fullHref,
      isShortUrl: false,
      kind: "directions",
      placeName: routeLabel,
      subtitle: "Route in Google Maps",
      lat,
      lng,
      zoom,
      origin: cleanOrigin || undefined,
      destination: cleanDest || undefined,
      embedUrl,
      directionsUrl,
    };
  };

  const dirMatch = pathname.match(/\/maps\/dir\/([^/]*)(?:\/([^/]*))?/i);
  if (dirMatch) {
    const originRaw = dirMatch[1] ? safeDecode(dirMatch[1]) : "";
    const destRaw = dirMatch[2] ? safeDecode(dirMatch[2]) : "";
    const dirInfo = buildDirectionsInfo(originRaw, destRaw);
    if (dirInfo) return dirInfo;
  }

  const originParam =
    parsed.searchParams.get("origin") || parsed.searchParams.get("saddr") || "";
  const destParamForDir =
    parsed.searchParams.get("destination") || parsed.searchParams.get("daddr") || "";
  const isDirRoute =
    /\/maps\/dir\/?$/i.test(pathname) ||
    Boolean(parsed.searchParams.get("saddr") && parsed.searchParams.get("daddr")) ||
    Boolean(parsed.searchParams.get("origin") && parsed.searchParams.get("destination"));
  if (isDirRoute && (originParam || destParamForDir)) {
    const dirInfo = buildDirectionsInfo(
      safeDecode(originParam),
      safeDecode(destParamForDir)
    );
    if (dirInfo) return dirInfo;
  }

  // 2. /maps/place/<Place Name>/...
  const placeMatch = pathname.match(/\/maps\/place\/([^/]+)/i);
  if (placeMatch?.[1]) {
    const placeName = cleanPlaceLabel(safeDecode(placeMatch[1]));
    const embedQuery =
      placeName && lat !== undefined && lng !== undefined
        ? `${placeName} @${lat},${lng}`
        : placeName || `${lat},${lng}`;
    const z = zoom ?? 15;
    const embedUrl = `https://maps.google.com/maps?q=${encodeURIComponent(
      lat !== undefined && lng !== undefined ? `${lat},${lng}` : embedQuery
    )}&z=${z}&output=embed`;

    const destination =
      placeName || (lat !== undefined && lng !== undefined ? `${lat},${lng}` : "");
    const directionsUrl = destination
      ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`
      : fullHref;

    return {
      originalUrl: orig,
      resolvedUrl: fullHref,
      isShortUrl: false,
      kind: "place",
      placeName: placeName || "Saved Place",
      subtitle:
        lat !== undefined && lng !== undefined
          ? formatCoordinates(lat, lng)
          : "Google Maps",
      lat,
      lng,
      zoom: z,
      embedUrl,
      directionsUrl,
    };
  }

  // 3. /maps/search/<query>/...
  const searchMatch = pathname.match(/\/maps\/search\/([^/]+)/i);
  if (searchMatch?.[1]) {
    const query = cleanPlaceLabel(safeDecode(searchMatch[1]));
    const queryCoords = parseLatLngPair(query);
    if (queryCoords) {
      const z = zoom ?? 15;
      return {
        originalUrl: orig,
        resolvedUrl: fullHref,
        isShortUrl: false,
        kind: "coordinates",
        placeName: formatCoordinates(queryCoords.lat, queryCoords.lng),
        subtitle: "Pinned location",
        lat: queryCoords.lat,
        lng: queryCoords.lng,
        zoom: z,
        embedUrl: `https://maps.google.com/maps?q=${queryCoords.lat},${queryCoords.lng}&z=${z}&output=embed`,
        directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${queryCoords.lat},${queryCoords.lng}`,
      };
    }

    const z = zoom ?? 13;
    return {
      originalUrl: orig,
      resolvedUrl: fullHref,
      isShortUrl: false,
      kind: "search",
      placeName: query,
      subtitle:
        lat !== undefined && lng !== undefined
          ? formatCoordinates(lat, lng)
          : "Google Maps search",
      lat,
      lng,
      zoom: z,
      embedUrl: `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=${z}&output=embed`,
      directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`,
    };
  }

  // 4. Query parameter ?q= / ?query= / ?destination=
  const destParam = parsed.searchParams.get("destination");
  const textQuery = qParam || destParam;
  if (textQuery && textQuery.trim()) {
    const cleaned = cleanPlaceLabel(safeDecode(textQuery));
    const qCoords = parseLatLngPair(cleaned);
    if (qCoords) {
      const z = zoom ?? 15;
      return {
        originalUrl: orig,
        resolvedUrl: fullHref,
        isShortUrl: false,
        kind: "coordinates",
        placeName: formatCoordinates(qCoords.lat, qCoords.lng),
        subtitle: "Pinned location",
        lat: qCoords.lat,
        lng: qCoords.lng,
        zoom: z,
        embedUrl: `https://maps.google.com/maps?q=${qCoords.lat},${qCoords.lng}&z=${z}&output=embed`,
        directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${qCoords.lat},${qCoords.lng}`,
      };
    }

    const z = zoom ?? 14;
    return {
      originalUrl: orig,
      resolvedUrl: fullHref,
      isShortUrl: false,
      kind: "place",
      placeName: cleaned,
      subtitle:
        lat !== undefined && lng !== undefined
          ? formatCoordinates(lat, lng)
          : "Google Maps",
      lat,
      lng,
      zoom: z,
      embedUrl: `https://maps.google.com/maps?q=${encodeURIComponent(cleaned)}&z=${z}&output=embed`,
      directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(cleaned)}`,
    };
  }

  // 5. Bare coordinates in URL (@lat,lng,zoomz)
  if (lat !== undefined && lng !== undefined) {
    const z = zoom ?? 14;
    return {
      originalUrl: orig,
      resolvedUrl: fullHref,
      isShortUrl: false,
      kind: "coordinates",
      placeName: formatCoordinates(lat, lng),
      subtitle: "Map pin",
      lat,
      lng,
      zoom: z,
      embedUrl: `https://maps.google.com/maps?q=${lat},${lng}&z=${z}&output=embed`,
      directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
    };
  }

  return {
    originalUrl: orig,
    resolvedUrl: fullHref,
    isShortUrl: false,
    kind: "generic",
    placeName: "Google Maps",
    subtitle: "Open map",
    directionsUrl: fullHref,
  };
}

/**
 * Builds a single Google Maps multi-stop route URL connecting multiple places in order.
 */
export function buildMultiStopRouteUrl(places: GoogleMapsPlaceInfo[]): string | null {
  const destinations = places
    .map((p) => {
      if (p.destination) return p.destination;
      if (p.lat !== undefined && p.lng !== undefined) return `${p.lat},${p.lng}`;
      if (p.placeName && p.placeName !== "Google Maps Location" && p.placeName !== "Google Maps") {
        return p.placeName;
      }
      return null;
    })
    .filter((x): x is string => Boolean(x));

  if (destinations.length < 2) return null;

  const origin = destinations[0];
  const destination = destinations[destinations.length - 1];
  const waypoints = destinations.slice(1, -1);

  const params = new URLSearchParams({
    api: "1",
    origin,
    destination,
  });
  if (waypoints.length > 0) {
    params.set("waypoints", waypoints.join("|"));
  }
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
