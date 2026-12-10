import { parseInlineSegments } from "./noteContent";

export type HeadingStyle = "body" | "h1" | "h2" | "h3";
export type FontSizeKey = "sm" | "base" | "lg" | "xl";
export type HighlightColorKey =
  | "none"
  | "yellow"
  | "green"
  | "blue"
  | "pink"
  | "purple"
  | "orange";
export type FontColorKey =
  | "default"
  | "gray"
  | "red"
  | "orange"
  | "amber"
  | "green"
  | "blue"
  | "purple"
  | "pink";

export const HEADING_OPTIONS: {
  id: HeadingStyle;
  label: string;
  shortLabel: string;
  previewClass: string;
}[] = [
  { id: "h1", label: "Title", shortLabel: "H1", previewClass: "text-lg font-bold" },
  { id: "h2", label: "Heading", shortLabel: "H2", previewClass: "text-base font-bold" },
  { id: "h3", label: "Subheading", shortLabel: "H3", previewClass: "text-sm font-semibold" },
  { id: "body", label: "Body", shortLabel: "Body", previewClass: "text-xs font-normal" },
];

export const FONT_SIZE_OPTIONS: {
  id: FontSizeKey;
  label: string;
  px: string;
  cardPx: string;
}[] = [
  { id: "sm", label: "Small", px: "13px", cardPx: "12px" },
  { id: "base", label: "Normal", px: "15px", cardPx: "14px" },
  { id: "lg", label: "Large", px: "18px", cardPx: "16px" },
  { id: "xl", label: "Huge", px: "22px", cardPx: "19px" },
];

export const HIGHLIGHT_COLORS: Record<
  Exclude<HighlightColorKey, "none">,
  { label: string; lightBg: string; darkBg: string; swatch: string }
> = {
  yellow: {
    label: "Yellow",
    lightBg: "rgba(253, 224, 71, 0.58)",
    darkBg: "rgba(250, 204, 21, 0.34)",
    swatch: "#fde047",
  },
  green: {
    label: "Green",
    lightBg: "rgba(134, 239, 172, 0.52)",
    darkBg: "rgba(74, 222, 128, 0.30)",
    swatch: "#86efac",
  },
  blue: {
    label: "Blue",
    lightBg: "rgba(147, 197, 253, 0.52)",
    darkBg: "rgba(96, 165, 250, 0.32)",
    swatch: "#93c5fd",
  },
  pink: {
    label: "Pink",
    lightBg: "rgba(249, 168, 212, 0.52)",
    darkBg: "rgba(244, 114, 182, 0.32)",
    swatch: "#f9a8d4",
  },
  purple: {
    label: "Purple",
    lightBg: "rgba(216, 180, 254, 0.52)",
    darkBg: "rgba(192, 132, 252, 0.32)",
    swatch: "#d8b4fe",
  },
  orange: {
    label: "Orange",
    lightBg: "rgba(253, 186, 116, 0.55)",
    darkBg: "rgba(251, 146, 60, 0.32)",
    swatch: "#fdba74",
  },
};

export const FONT_COLORS: Record<
  Exclude<FontColorKey, "default">,
  { label: string; light: string; dark: string }
> = {
  gray: { label: "Gray", light: "#57534e", dark: "#a8a29e" },
  red: { label: "Red", light: "#dc2626", dark: "#fca5a5" },
  orange: { label: "Orange", light: "#ea580c", dark: "#fdba74" },
  amber: { label: "Amber", light: "#b45309", dark: "#fcd34d" },
  green: { label: "Green", light: "#15803d", dark: "#86efac" },
  blue: { label: "Blue", light: "#1d4ed8", dark: "#93c5fd" },
  purple: { label: "Purple", light: "#7e22ce", dark: "#d8b4fe" },
  pink: { label: "Pink", light: "#be185d", dark: "#f9a8d4" },
};

export function getHighlightBg(key: string, isDark: boolean): string | undefined {
  const entry = HIGHLIGHT_COLORS[key as Exclude<HighlightColorKey, "none">];
  if (!entry) return undefined;
  return isDark ? entry.darkBg : entry.lightBg;
}

export function getFontColorHex(key: string, isDark: boolean): string | undefined {
  const entry = FONT_COLORS[key as Exclude<FontColorKey, "default">];
  if (!entry) return undefined;
  return isDark ? entry.dark : entry.light;
}

export function getFontSizePx(key: string, card = false): string | undefined {
  const found = FONT_SIZE_OPTIONS.find((opt) => opt.id === key);
  if (!found) return undefined;
  return card ? found.cardPx : found.px;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export type RichInlineNode =
  | { type: "text"; value: string }
  | { type: "bold"; children: RichInlineNode[] }
  | { type: "italic"; children: RichInlineNode[] }
  | { type: "highlight"; color: Exclude<HighlightColorKey, "none">; children: RichInlineNode[] }
  | { type: "font-color"; color: Exclude<FontColorKey, "default">; children: RichInlineNode[] }
  | { type: "font-size"; size: FontSizeKey; children: RichInlineNode[] }
  | { type: "inline-code"; value: string; raw?: string }
  | { type: "link"; value: string; href: string };

const RICH_TOKEN_REGEX =
  /(<mark\s+data-hl="([a-z]+)">([\s\S]*?)<\/mark>|<span\s+data-fc="([a-z]+)">([\s\S]*?)<\/span>|<span\s+data-fs="(sm|base|lg|xl)">([\s\S]*?)<\/span>|\*\*([^\r\n*](?:[\s\S]*?[^\r\n*])?)\*\*|\*([^\r\n*](?:[\s\S]*?[^\r\n*])?)\*)/;

/**
 * Parses a single line (without heading prefix) into nested rich inline nodes,
 * preserving links and inline code spans.
 */
export function parseRichInline(text: string): RichInlineNode[] {
  if (!text) return [];
  const nodes: RichInlineNode[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    // Preserve inline-code and links first if they appear before any rich token
    const richMatch = remaining.match(RICH_TOKEN_REGEX);
    if (!richMatch || richMatch.index === undefined) {
      for (const seg of parseInlineSegments(remaining)) {
        if (seg.type === "inline-code") {
          nodes.push({ type: "inline-code", value: seg.value, raw: seg.raw });
        } else if (seg.type === "link") {
          nodes.push({ type: "link", value: seg.value, href: seg.href });
        } else {
          nodes.push({ type: "text", value: seg.value });
        }
      }
      break;
    }

    const matchIdx = richMatch.index;
    if (matchIdx > 0) {
      const before = remaining.slice(0, matchIdx);
      for (const seg of parseInlineSegments(before)) {
        if (seg.type === "inline-code") {
          nodes.push({ type: "inline-code", value: seg.value, raw: seg.raw });
        } else if (seg.type === "link") {
          nodes.push({ type: "link", value: seg.value, href: seg.href });
        } else {
          nodes.push({ type: "text", value: seg.value });
        }
      }
    }

    const fullMatch = richMatch[0];
    if (richMatch[2] && richMatch[3] !== undefined) {
      const hlKey = richMatch[2] as Exclude<HighlightColorKey, "none">;
      if (HIGHLIGHT_COLORS[hlKey]) {
        nodes.push({
          type: "highlight",
          color: hlKey,
          children: parseRichInline(richMatch[3]),
        });
      } else {
        nodes.push({ type: "text", value: richMatch[3] });
      }
    } else if (richMatch[4] && richMatch[5] !== undefined) {
      const fcKey = richMatch[4] as Exclude<FontColorKey, "default">;
      if (FONT_COLORS[fcKey]) {
        nodes.push({
          type: "font-color",
          color: fcKey,
          children: parseRichInline(richMatch[5]),
        });
      } else {
        nodes.push({ type: "text", value: richMatch[5] });
      }
    } else if (richMatch[6] && richMatch[7] !== undefined) {
      const fsKey = richMatch[6] as FontSizeKey;
      nodes.push({
        type: "font-size",
        size: fsKey,
        children: parseRichInline(richMatch[7]),
      });
    } else if (richMatch[8] !== undefined) {
      nodes.push({
        type: "bold",
        children: parseRichInline(richMatch[8]),
      });
    } else if (richMatch[9] !== undefined) {
      nodes.push({
        type: "italic",
        children: parseRichInline(richMatch[9]),
      });
    }

    remaining = remaining.slice(matchIdx + fullMatch.length);
  }

  return nodes;
}

export function splitHeadingPrefix(line: string): {
  heading: HeadingStyle;
  content: string;
} {
  if (line.startsWith("### ")) {
    return { heading: "h3", content: line.slice(4) };
  }
  if (line.startsWith("## ")) {
    return { heading: "h2", content: line.slice(3) };
  }
  if (line.startsWith("# ")) {
    return { heading: "h1", content: line.slice(2) };
  }
  return { heading: "body", content: line };
}

function richNodesToHtml(nodes: RichInlineNode[], isDark: boolean): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case "text":
          return escapeHtmlText(node.value);
        case "bold":
          return `<strong>${richNodesToHtml(node.children, isDark)}</strong>`;
        case "italic":
          return `<em>${richNodesToHtml(node.children, isDark)}</em>`;
        case "highlight": {
          const bg = getHighlightBg(node.color, isDark) ?? "rgba(253, 224, 71, 0.58)";
          return `<mark data-hl="${node.color}" style="background-color:${bg};color:inherit;border-radius:3px;padding:0 2px;">${richNodesToHtml(node.children, isDark)}</mark>`;
        }
        case "font-color": {
          const hex = getFontColorHex(node.color, isDark);
          return `<span data-fc="${node.color}"${
            hex ? ` style="color:${hex};"` : ""
          }>${richNodesToHtml(node.children, isDark)}</span>`;
        }
        case "font-size": {
          const px = getFontSizePx(node.size, false);
          return `<span data-fs="${node.size}"${
            px ? ` style="font-size:${px};line-height:1.45;"` : ""
          }>${richNodesToHtml(node.children, isDark)}</span>`;
        }
        case "inline-code":
          return `<code data-inline-code="true">${escapeHtmlText(node.value)}</code>`;
        case "link":
          return `<a href="${escapeHtmlText(node.href)}" target="_blank" rel="noopener noreferrer">${escapeHtmlText(node.value)}</a>`;
      }
    })
    .join("");
}

/**
 * Converts serialized note text into semantic HTML for the contentEditable editor.
 */
export function noteTextToEditableHtml(text: string, isDark: boolean): string {
  if (!text) return "<div><br></div>";

  const lines = text.split("\n");
  return lines
    .map((line) => {
      const { heading, content } = splitHeadingPrefix(line);
      const inner = content ? richNodesToHtml(parseRichInline(content), isDark) : "<br>";
      if (heading === "h1") return `<h1>${inner}</h1>`;
      if (heading === "h2") return `<h2>${inner}</h2>`;
      if (heading === "h3") return `<h3>${inner}</h3>`;
      return `<div>${inner}</div>`;
    })
    .join("");
}

function serializeChildNodes(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === "br") return "\n";

  const inner = Array.from(el.childNodes).map(serializeChildNodes).join("");

  if (tag === "code" && el.getAttribute("data-inline-code") === "true") {
    return `\`${inner}\``;
  }
  if (tag === "strong" || tag === "b") {
    return inner ? `**${inner}**` : "";
  }
  if (tag === "em" || tag === "i") {
    return inner ? `*${inner}*` : "";
  }
  if (tag === "mark") {
    const hl = el.getAttribute("data-hl") || "yellow";
    return inner ? `<mark data-hl="${hl}">${inner}</mark>` : "";
  }
  if (tag === "span") {
    const fc = el.getAttribute("data-fc");
    const fs = el.getAttribute("data-fs");
    let out = inner;
    if (!out) return "";
    if (fc && FONT_COLORS[fc as Exclude<FontColorKey, "default">]) {
      out = `<span data-fc="${fc}">${out}</span>`;
    }
    if (fs && (fs === "sm" || fs === "base" || fs === "lg" || fs === "xl")) {
      out = `<span data-fs="${fs}">${out}</span>`;
    }
    return out;
  }

  return inner;
}

/**
 * Serializes a contentEditable root element back into Markdown + rich inline tags.
 */
export function editableDomToNoteText(root: HTMLElement): string {
  const lines: string[] = [];
  let inlineBuffer = "";

  const flushInline = () => {
    if (inlineBuffer.length > 0) {
      lines.push(inlineBuffer);
      inlineBuffer = "";
    }
  };

  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const txt = (child.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
      inlineBuffer += txt;
      continue;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();

    const isBlock =
      tag === "div" || tag === "p" || tag === "h1" || tag === "h2" || tag === "h3";

    if (!isBlock) {
      if (tag === "br") {
        lines.push(inlineBuffer);
        inlineBuffer = "";
      } else {
        inlineBuffer += serializeChildNodes(el);
      }
      continue;
    }

    flushInline();

    // Check if this block only contains a single <br> (empty line)
    const onlyBr =
      el.childNodes.length === 1 &&
      el.childNodes[0].nodeType === Node.ELEMENT_NODE &&
      (el.childNodes[0] as HTMLElement).tagName.toLowerCase() === "br";

    const rawContent = onlyBr
      ? ""
      : Array.from(el.childNodes)
          .map(serializeChildNodes)
          .join("")
          .replace(/\n+$/, "");

    if (tag === "h1") {
      lines.push(`# ${rawContent}`);
    } else if (tag === "h2") {
      lines.push(`## ${rawContent}`);
    } else if (tag === "h3") {
      lines.push(`### ${rawContent}`);
    } else {
      lines.push(rawContent);
    }
  }

  flushInline();

  return lines.join("\n");
}
