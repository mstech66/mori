export type ContentSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string };

const URL_REGEX = /(?:https?:\/\/|(?<![\w.])www\.)[^\s<>"'`]+/gi;
const TRAILING_PUNCTUATION_REGEX = /[.,;:!?]+$/;

/**
 * Splits note text into plain text and clickable http(s) link segments
 * while preserving every character in order.
 */
export function parseTextWithLinks(text: string): ContentSegment[] {
  if (!text) return [];

  const segments: ContentSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_REGEX)) {
    const matchIndex = match.index ?? 0;
    const rawMatch = match[0];

    let cleanUrl = rawMatch.replace(TRAILING_PUNCTUATION_REGEX, "");

    // Strip unmatched trailing closing brackets/parens from prose like "(https://example.com)"
    while (cleanUrl.endsWith(")") || cleanUrl.endsWith("]")) {
      const openChar = cleanUrl.endsWith(")") ? "(" : "[";
      const closeChar = cleanUrl.endsWith(")") ? ")" : "]";
      const openCount = cleanUrl.split(openChar).length - 1;
      const closeCount = cleanUrl.split(closeChar).length - 1;
      if (closeCount > openCount) {
        cleanUrl = cleanUrl.slice(0, -1);
      } else {
        break;
      }
    }

    cleanUrl = cleanUrl.replace(TRAILING_PUNCTUATION_REGEX, "");

    if (!cleanUrl) continue;

    if (matchIndex > lastIndex) {
      segments.push({
        type: "text",
        value: text.slice(lastIndex, matchIndex),
      });
    }

    const href = /^https?:\/\//i.test(cleanUrl)
      ? cleanUrl
      : `https://${cleanUrl}`;

    segments.push({
      type: "link",
      value: cleanUrl,
      href,
    });

    lastIndex = matchIndex + cleanUrl.length;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: "text",
      value: text.slice(lastIndex),
    });
  }

  return segments;
}

/**
 * Extracts a clean display hostname from a URL (e.g. "https://www.github.com/foo" -> "github.com").
 */
export function getLinkDomain(href: string): string {
  try {
    const parsed = new URL(href);
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return href;
  }
}

const MULTI_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "gov.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.in",
  "net.in",
  "org.in",
  "co.jp",
  "co.nz",
  "com.br",
  "co.za",
]);

/**
 * Extracts a short display hostname from a URL (e.g. "https://contoso.sharepoint.com/foo" -> "sharepoint.com").
 */
export function getShortLinkDomain(href: string): string {
  const host = getLinkDomain(href).toLowerCase();
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${lastTwo}`;
  }
  return lastTwo;
}

/**
 * Validates that a string is a safe http(s) URL.
 */
export function isValidHttpUrl(href: string): boolean {
  try {
    const parsed = new URL(href);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
