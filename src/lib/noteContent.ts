import { isValidHttpUrl, parseTextWithLinks } from "./links";
import { isGoogleMapsUrl } from "./googleMaps";

export type TableData = {
  headers: string[];
  rows: string[][];
};

export type ChecklistItem = {
  checked: boolean;
  text: string;
};

export interface FlightData {
  passenger?: string;
  airline?: string;
  flightNumber: string;
  from: string;
  to: string;
  date?: string;
  departureTime?: string;
  arrivalTime?: string;
  duration?: string;
  terminal?: string;
  gate?: string;
  seat?: string;
  pnr?: string;
}

export function createEmptyFlightData(): FlightData {
  return {
    passenger: "",
    airline: "",
    flightNumber: "",
    from: "",
    to: "",
    date: "",
    departureTime: "",
    arrivalTime: "",
    duration: "",
    terminal: "",
    gate: "",
    seat: "",
    pnr: "",
  };
}

export function parseFlightData(raw: string): FlightData | null {
  try {
    const parsed = JSON.parse(raw.trim());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const str = (key: string) =>
      typeof obj[key] === "string" ? (obj[key] as string) : "";
    return {
      passenger: str("passenger"),
      airline: str("airline"),
      flightNumber: str("flightNumber"),
      from: str("from"),
      to: str("to"),
      date: str("date"),
      departureTime: str("departureTime"),
      arrivalTime: str("arrivalTime"),
      duration: str("duration"),
      terminal: str("terminal"),
      gate: str("gate"),
      seat: str("seat"),
      pnr: str("pnr"),
    };
  } catch {
    return null;
  }
}

export function serializeFlightData(data: FlightData): string {
  const clean: Record<string, string> = {};
  const keys: (keyof FlightData)[] = [
    "passenger",
    "airline",
    "flightNumber",
    "from",
    "to",
    "date",
    "departureTime",
    "arrivalTime",
    "duration",
    "terminal",
    "gate",
    "seat",
    "pnr",
  ];
  for (const k of keys) {
    const v = (data[k] ?? "").trim();
    if (v) clean[k] = v;
  }
  return JSON.stringify(clean);
}

export type NoteContentSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string }
  | { type: "inline-code"; value: string; raw?: string }
  | { type: "code-block"; language: string; title?: string; code: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "checklist"; items: ChecklistItem[] }
  | { type: "map"; url: string }
  | { type: "flight"; data: FlightData };

// Matches fenced code blocks: ```lang title="..."\n...\n``` (or longer backtick fences when code contains ```)
// Supports optional language identifier, optional title metadata, and CRLF/LF line endings.
const FENCED_CODE_BLOCK_REGEX =
  /(^|\r?\n)(`{3,})([a-zA-Z0-9_+-]*)(?:[ \t]+([^\r\n]*))?[ \t]*\r?\n([\s\S]*?)\r?\n\2(?=\r?\n|$)/g;

function parseCodeFenceTitle(meta: string | undefined): string | undefined {
  if (!meta) return undefined;
  const m = meta.match(/title="((?:[^"\\]|\\.)*)"/);
  if (!m) return undefined;
  const unescaped = m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\").trim();
  return unescaped || undefined;
}

// Matches single-line inline code spans wrapped in `...` or ``...``
const INLINE_CODE_REGEX = /(``?)([^`\r\n]+?)\1/g;

export type InlineContentSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string }
  | { type: "inline-code"; value: string; raw?: string };

/**
 * Splits a non-code text chunk into text, link, and inline-code segments.
 */
export function parseInlineSegments(text: string): InlineContentSegment[] {
  if (!text) return [];

  const segments: InlineContentSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_CODE_REGEX)) {
    const matchIndex = match.index ?? 0;
    const codeValue = match[2];

    if (matchIndex > lastIndex) {
      const plainBefore = text.slice(lastIndex, matchIndex);
      for (const seg of parseTextWithLinks(plainBefore)) {
        segments.push(seg);
      }
    }

    segments.push({
      type: "inline-code",
      value: codeValue,
      raw: match[0],
    });

    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    for (const seg of parseTextWithLinks(text.slice(lastIndex))) {
      segments.push(seg);
    }
  }

  return segments;
}

function isMarkdownTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.includes("|") &&
    /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?::?-{3,}:?\s*\|?)?$/.test(trimmed)
  );
}

function splitMarkdownTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
    } else if (ch === "|") {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function normalizeTableData(
  headers: string[],
  rows: string[][]
): TableData {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length), 1);
  const pad = (row: string[]) =>
    Array.from({ length: colCount }, (_, idx) => row[idx] ?? "");
  return {
    headers: pad(headers),
    rows: rows.map(pad),
  };
}

const CHECKLIST_LINE_REGEX = /^\s*[-*]\s+\[([ xX])\]\s?(.*)$/;

/**
 * If a line contains only a single Google Maps URL (ignoring surrounding whitespace),
 * returns its normalized href; otherwise returns null.
 */
function extractStandaloneGoogleMapsUrl(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const segments = parseTextWithLinks(trimmed);
  if (segments.length !== 1 || segments[0].type !== "link") return null;
  const href = segments[0].href.replace(/\*+$/, "");
  return isGoogleMapsUrl(href) ? href : null;
}

/**
 * Splits a non-code-block chunk into Markdown table, checklist, map, and inline-parsed text segments.
 */
function parseNonCodeContent(text: string): NoteContentSegment[] {
  if (!text) return [];

  const lines = text.split(/\r?\n/);
  const segments: NoteContentSegment[] = [];
  let textLines: string[] = [];

  const flushTextLines = (hasFollowingBlock: boolean) => {
    if (textLines.length === 0) return;
    const joined = textLines.join("\n") + (hasFollowingBlock ? "\n" : "");
    segments.push(...parseInlineSegments(joined));
    textLines = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const standaloneMapUrl = extractStandaloneGoogleMapsUrl(lines[i]);
    if (standaloneMapUrl) {
      flushTextLines(true);
      segments.push({
        type: "map",
        url: standaloneMapUrl,
      });
    } else if (
      i + 1 < lines.length &&
      lines[i].includes("|") &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      flushTextLines(true);
      const headers = splitMarkdownTableRow(lines[i]);
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim() !== "" && lines[j].includes("|")) {
        rows.push(splitMarkdownTableRow(lines[j]));
        j += 1;
      }
      const normalized = normalizeTableData(headers, rows);
      segments.push({
        type: "table",
        headers: normalized.headers,
        rows: normalized.rows,
      });
      i = j - 1;
    } else if (CHECKLIST_LINE_REGEX.test(lines[i])) {
      flushTextLines(true);
      const items: ChecklistItem[] = [];
      let j = i;
      while (j < lines.length) {
        const m = lines[j].match(CHECKLIST_LINE_REGEX);
        if (!m) break;
        items.push({
          checked: m[1].toLowerCase() === "x",
          text: m[2] ?? "",
        });
        j += 1;
      }
      segments.push({
        type: "checklist",
        items,
      });
      i = j - 1;
    } else {
      textLines.push(lines[i]);
    }
  }

  flushTextLines(false);
  return segments;
}

/**
 * Parses note content into structured segments supporting fenced code blocks
 * (```lang ... ```), Markdown tables, inline code snippets (`...`), clickable links, and plain text.
 */
export function parseNoteContent(text: string): NoteContentSegment[] {
  if (!text) return [];

  const segments: NoteContentSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(FENCED_CODE_BLOCK_REGEX)) {
    const matchIndex = match.index ?? 0;
    const leadingNewline = match[1] || "";
    const language = (match[3] || "").trim();
    const title = parseCodeFenceTitle(match[4]);
    const code = match[5] ?? "";

    const blockStart = matchIndex + leadingNewline.length;

    if (blockStart > lastIndex) {
      segments.push(...parseNonCodeContent(text.slice(lastIndex, blockStart)));
    }

    if (language.toLowerCase() === "scrapbook") {
      // Hidden scrapbook canvas layout metadata — never render or parse as a visible block
    } else if (language.toLowerCase() === "flight") {
      const flightData = parseFlightData(code);
      if (flightData) {
        segments.push({ type: "flight", data: flightData });
      } else {
        segments.push({
          type: "code-block",
          language,
          ...(title ? { title } : {}),
          code,
        });
      }
    } else {
      segments.push({
        type: "code-block",
        language,
        ...(title ? { title } : {}),
        code,
      });
    }

    lastIndex = matchIndex + match[0].length;
    // Consume one trailing newline right after closing ``` so the block
    // doesn't leave an extra blank line before following text.
    if (text[lastIndex] === "\r" && text[lastIndex + 1] === "\n") {
      lastIndex += 2;
    } else if (text[lastIndex] === "\n") {
      lastIndex += 1;
    }
  }

  if (lastIndex < text.length) {
    segments.push(...parseNonCodeContent(text.slice(lastIndex)));
  }

  return segments;
}

/**
 * Returns true if the note content contains any fenced code block or inline code snippet.
 */
export function hasCodeContent(text: string): boolean {
  if (!text) return false;
  return parseNoteContent(text).some(
    (seg) => seg.type === "code-block" || seg.type === "inline-code"
  );
}

const MAX_EXTRACTED_LINKS = 6;

/**
 * Extracts unique http(s) URLs from note content (plain text and checklists),
 * ignoring fenced code blocks and inline code spans.
 */
export function extractUrlsFromNoteContent(
  text: string | null | undefined,
  maxLinks = MAX_EXTRACTED_LINKS
): string[] {
  if (!text) return [];
  const urls: string[] = [];
  const seen = new Set<string>();

  const pushHref = (href: string) => {
    if (urls.length >= maxLinks) return;
    // Strip trailing rich-text formatting markers like `**` or `]]` if adjacent
    const cleaned = href.replace(/\*+$/, "");
    if (!isValidHttpUrl(cleaned)) return;
    // Google Maps links render directly inline as rounded rectangular cards
    if (isGoogleMapsUrl(cleaned)) return;
    if (seen.has(cleaned)) return;
    seen.add(cleaned);
    urls.push(cleaned);
  };

  for (const seg of parseNoteContent(text)) {
    if (urls.length >= maxLinks) break;
    if (seg.type === "link") {
      pushHref(seg.href);
    } else if (seg.type === "checklist") {
      for (const item of seg.items) {
        if (urls.length >= maxLinks) break;
        for (const inline of parseTextWithLinks(item.text)) {
          if (inline.type === "link") {
            pushHref(inline.href);
          }
        }
      }
    }
  }

  return urls;
}

export type NoteChecklistItem = {
  id: string;
  checked: boolean;
  text: string;
};

export type NoteBlock =
  | { id: string; type: "text"; text: string }
  | { id: string; type: "code"; language: string; title?: string; code: string }
  | { id: string; type: "table"; headers: string[]; rows: string[][] }
  | { id: string; type: "checklist"; items: NoteChecklistItem[] }
  | { id: string; type: "map"; url: string }
  | { id: string; type: "flight"; data: FlightData };

let blockCounter = 0;
export function createBlockId(): string {
  blockCounter += 1;
  return `blk-${Date.now()}-${blockCounter}`;
}

/**
 * Converts a serialized Markdown note string into an ordered list of
 * editable text, code, and table blocks.
 */
export function parseContentToBlocks(content: string): NoteBlock[] {
  if (!content) {
    return [{ id: createBlockId(), type: "text", text: "" }];
  }

  const segments = parseNoteContent(content);
  const blocks: NoteBlock[] = [];
  let textBuffer = "";

  const flushText = (stripTrailingNewline: boolean) => {
    let value = textBuffer;
    if (stripTrailingNewline) {
      value = value.replace(/\r?\n$/, "");
    }
    if (value.length > 0) {
      blocks.push({ id: createBlockId(), type: "text", text: value });
    }
    textBuffer = "";
  };

  for (const seg of segments) {
    if (seg.type === "code-block") {
      flushText(true);
      blocks.push({
        id: createBlockId(),
        type: "code",
        language: seg.language,
        ...(seg.title ? { title: seg.title } : {}),
        code: seg.code,
      });
    } else if (seg.type === "table") {
      flushText(true);
      blocks.push({
        id: createBlockId(),
        type: "table",
        headers: seg.headers,
        rows: seg.rows,
      });
    } else if (seg.type === "checklist") {
      flushText(true);
      blocks.push({
        id: createBlockId(),
        type: "checklist",
        items: seg.items.map((item) => ({
          id: createBlockId(),
          checked: item.checked,
          text: item.text,
        })),
      });
    } else if (seg.type === "map") {
      flushText(true);
      blocks.push({
        id: createBlockId(),
        type: "map",
        url: seg.url,
      });
    } else if (seg.type === "flight") {
      flushText(true);
      blocks.push({
        id: createBlockId(),
        type: "flight",
        data: seg.data,
      });
    } else if (seg.type === "inline-code") {
      textBuffer += seg.raw ?? `\`${seg.value}\``;
    } else {
      textBuffer += seg.value;
    }
  }

  flushText(false);

  if (blocks.length === 0) {
    blocks.push({ id: createBlockId(), type: "text", text: "" });
  }

  return blocks;
}

function escapeMarkdownTableCell(cell: string): string {
  return cell.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * Serializes a table into a GFM Markdown pipe table.
 */
export function serializeTableToMarkdown(
  headers: string[],
  rows: string[][]
): string {
  const safeHeaders = headers.length > 0 ? headers : [""];
  const headerLine =
    "| " + safeHeaders.map(escapeMarkdownTableCell).join(" | ") + " |";
  const sepLine = "| " + safeHeaders.map(() => "---").join(" | ") + " |";
  const rowLines = rows.map(
    (row) =>
      "| " +
      safeHeaders
        .map((_, idx) => escapeMarkdownTableCell(row[idx] ?? ""))
        .join(" | ") +
      " |"
  );
  return [headerLine, sepLine, ...rowLines].join("\n");
}

function getCodeFence(code: string): string {
  let maxRun = 0;
  const matches = code.match(/`+/g);
  if (matches) {
    for (const m of matches) {
      if (m.length > maxRun) maxRun = m.length;
    }
  }
  return "`".repeat(Math.max(3, maxRun + 1));
}

/**
 * Serializes editable text, code, and table blocks back into a Markdown note string.
 */
export function serializeBlocksToContent(blocks: NoteBlock[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    if (block.type === "code") {
      const fence = getCodeFence(block.code);
      const cleanTitle = block.title?.replace(/[\r\n]+/g, " ").trim();
      const titleMeta = cleanTitle
        ? ` title="${cleanTitle.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
        : "";
      parts.push(`${fence}${block.language}${titleMeta}\n${block.code}\n${fence}`);
    } else if (block.type === "table") {
      parts.push(serializeTableToMarkdown(block.headers, block.rows));
    } else if (block.type === "checklist") {
      const lines = block.items.map(
        (item) => `- [${item.checked ? "x" : " "}] ${item.text}`
      );
      if (lines.length > 0) {
        parts.push(lines.join("\n"));
      }
    } else if (block.type === "map") {
      if (block.url.trim()) {
        parts.push(block.url.trim());
      }
    } else if (block.type === "flight") {
      parts.push(`\`\`\`flight\n${serializeFlightData(block.data)}\n\`\`\``);
    } else if (block.text.length > 0) {
      parts.push(block.text);
    }
  }

  return parts.join("\n");
}

/**
 * Serializes a table to tab-separated values (TSV) for spreadsheet/plain-text copy.
 */
export function serializeTableToTSV(
  headers: string[],
  rows: string[][]
): string {
  return [headers, ...rows]
    .map((row) =>
      row.map((cell) => cell.replace(/[\t\r\n]+/g, " ")).join("\t")
    )
    .join("\n");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Serializes a table to an HTML <table> string for rich clipboard copy.
 */
export function serializeTableToHTML(
  headers: string[],
  rows: string[][]
): string {
  const ths = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const trs = rows
    .map(
      (row) =>
        `<tr>${headers
          .map((_, idx) => `<td>${escapeHtml(row[idx] ?? "")}</td>`)
          .join("")}</tr>`
    )
    .join("");
  return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}

/**
 * Copies a table to the clipboard in both HTML and plain-text (TSV) formats.
 */
export async function copyTableToClipboard(
  headers: string[],
  rows: string[][]
): Promise<boolean> {
  const tsv = serializeTableToTSV(headers, rows);
  const html = serializeTableToHTML(headers, rows);

  try {
    if (
      typeof ClipboardItem !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === "function"
    ) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([tsv], { type: "text/plain" }),
        }),
      ]);
      return true;
    }
    await navigator.clipboard.writeText(tsv);
    return true;
  } catch {
    try {
      await navigator.clipboard.writeText(tsv);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Extracts a table from clipboard data if the user pasted an HTML table,
 * a Markdown pipe table, or tab-separated spreadsheet data (TSV).
 */
export function parseTableFromClipboard(
  clipboardData: DataTransfer | null
): TableData | null {
  if (!clipboardData) return null;

  const html = clipboardData.getData("text/html");
  if (html && /<table[\s>]/i.test(html) && typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const table = doc.querySelector("table");
    if (table) {
      const trs = Array.from(table.querySelectorAll("tr"));
      const extracted: string[][] = [];
      for (const tr of trs) {
        const directCells = Array.from(
          tr.querySelectorAll(":scope > th, :scope > td")
        );
        const cells =
          directCells.length > 0
            ? directCells
            : Array.from(tr.querySelectorAll("th, td"));
        if (cells.length === 0) continue;

        const row: string[] = [];
        for (const cell of cells) {
          const text = (cell.textContent ?? "").replace(/\s+/g, " ").trim();
          row.push(text);
          const colSpan = Number(cell.getAttribute("colspan") || "1");
          if (Number.isFinite(colSpan) && colSpan > 1) {
            for (let c = 1; c < colSpan; c++) {
              row.push("");
            }
          }
        }
        extracted.push(row);
      }

      if (extracted.length > 0 && Math.max(...extracted.map((r) => r.length)) > 0) {
        return normalizeTableData(extracted[0], extracted.slice(1));
      }
    }
  }

  const plain = clipboardData.getData("text/plain");
  if (!plain || !plain.trim()) return null;

  const trimmedLines = plain.replace(/^(?:\r?\n)+|(?:\r?\n)+$/g, "").split(/\r?\n/);

  // Markdown pipe table (must be a pure table paste)
  if (
    trimmedLines.length >= 2 &&
    trimmedLines[0].includes("|") &&
    isMarkdownTableSeparator(trimmedLines[1])
  ) {
    const allTableLines = trimmedLines
      .slice(2)
      .every((line) => line.trim() !== "" && line.includes("|"));
    if (allTableLines) {
      const headers = splitMarkdownTableRow(trimmedLines[0]);
      const rows = trimmedLines.slice(2).map(splitMarkdownTableRow);
      return normalizeTableData(headers, rows);
    }
  }

  // Tab-separated values (e.g. from Excel, Sheets, or terminal)
  const nonEmptyLines = trimmedLines.filter((line) => line.trim().length > 0);
  if (
    nonEmptyLines.length >= 2 &&
    nonEmptyLines.every((line) => line.includes("\t"))
  ) {
    const tsvRows = nonEmptyLines.map((line) =>
      line.split("\t").map((cell) => cell.trim())
    );
    const maxCols = Math.max(...tsvRows.map((r) => r.length));
    if (maxCols >= 2) {
      return normalizeTableData(tsvRows[0], tsvRows.slice(1));
    }
  }

  return null;
}

export interface DetectedCodeSnippet {
  language: string;
  code: string;
}

const FENCED_PASTE_REGEX = /^```([a-zA-Z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/;

/**
 * Conservatively detects whether pasted plain text is a code snippet (or fenced
 * code block) so the editor can wrap it in a code block automatically.
 * Avoids false positives on plain multi-line prose, lists, and URLs.
 */
export function detectCodeSnippetFromPaste(
  rawText: string
): DetectedCodeSnippet | null {
  if (!rawText) return null;
  const normalized = rawText.replace(/\r\n/g, "\n");
  const trimmed = normalized.trim();
  if (!trimmed || trimmed.length < 6) return null;

  // 1. Explicit fenced code block: ```lang\n...\n```
  const fencedMatch = trimmed.match(FENCED_PASTE_REGEX);
  if (fencedMatch) {
    return {
      language: (fencedMatch[1] || "").trim(),
      code: fencedMatch[2],
    };
  }

  // Never treat a bare URL or email as code
  if (/^(https?:\/\/\S+|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(trimmed)) {
    return null;
  }

  const lines = normalized.replace(/^\n+|\n+$/g, "").split("\n");
  const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length === 0) return null;

  // 2. Valid JSON object or array (multi-line or structured)
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    if (nonEmptyLines.length >= 2 || trimmed.includes(":")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (typeof parsed === "object" && parsed !== null) {
          return { language: "json", code: trimmed };
        }
      } catch {
        // Not valid JSON; continue to general heuristics
      }
    }
  }

  // 3. HTML / XML / JSX tag block (multi-line)
  if (
    nonEmptyLines.length >= 2 &&
    /^<[a-zA-Z][\w:-]*(\s|>|\/)/.test(trimmed) &&
    /<\/[a-zA-Z][\w:-]*>|\/>/.test(trimmed)
  ) {
    return { language: "html", code: trimmed };
  }

  // 4. SQL statements
  if (
    /^(SELECT\b[\s\S]+\bFROM\b|INSERT\s+INTO\b|UPDATE\b[\s\S]+\bSET\b|DELETE\s+FROM\b|CREATE\s+(TABLE|INDEX|VIEW)\b|ALTER\s+TABLE\b)/i.test(
      trimmed
    )
  ) {
    return { language: "sql", code: trimmed };
  }

  // 5. Single-line unmistakable code / CLI command
  if (nonEmptyLines.length === 1) {
    const line = nonEmptyLines[0].trim();
    const isSingleLineCode =
      /^(import\s+.+\s+from\s+['"]|export\s+(default\s+)?(const|let|function|class|type|interface)\b)/.test(
        line
      ) ||
      /^(const|let|var)\s+[a-zA-Z_$][\w$]*\s*=\s*.+;$/.test(line) ||
      /^(curl\s+-|docker\s+(run|build|compose|exec)\b|kubectl\s+|git\s+(commit|checkout|rebase|cherry-pick|reset)\b|npm\s+run\b|pnpm\s+)/.test(
        line
      );

    if (isSingleLineCode) {
      return { language: "", code: line };
    }
    return null;
  }

  // 6. Multi-line general code scoring
  let score = 0;
  let proseLineCount = 0;

  const strongKeywordRegex =
    /^\s*(import\s+|export\s+|const\s+|let\s+|var\s+|function\s+|async\s+function\b|class\s+|interface\s+|type\s+\w+\s*=|return\b|def\s+\w+\s*\(|fn\s+\w+\s*\(|pub\s+fn\b|func\s+\w+\s*\(|package\s+\w+|#include\s*<|#!\/)/;
  const syntaxTokenRegex = /(=>|===|!==|::|->|\{\s*$|\}\s*[,;)]?\s*$|;\s*$)/;
  const indentedRegex = /^(?: {2,}|\t)\S/;
  const commentLineRegex = /^\s*(\/\/|\/\*|\*\/)/;
  const shellLineRegex =
    /^\s*(\$\s+)?(curl|npm|pnpm|yarn|npx|git|docker|kubectl|pip|python|node|cd|mkdir|rm|cp|mv|export)\s+/;

  for (const line of nonEmptyLines) {
    const t = line.trim();
    if (strongKeywordRegex.test(line)) score += 2;
    if (syntaxTokenRegex.test(line)) score += 1.5;
    if (indentedRegex.test(line)) score += 0.75;
    if (commentLineRegex.test(line)) score += 1;
    if (shellLineRegex.test(line)) score += 1.5;

    // Detect natural-language prose lines (multiple words, ends with sentence punctuation, no code operators)
    const wordCount = t.split(/\s+/).length;
    if (
      wordCount >= 4 &&
      /[.!?]$/.test(t) &&
      !/[{}();=<>[\]`]/.test(t) &&
      !strongKeywordRegex.test(line)
    ) {
      proseLineCount += 1;
    }
  }

  // Guardrail: if majority of lines look like natural prose, don't wrap as code
  if (proseLineCount > nonEmptyLines.length / 2) {
    return null;
  }

  if (score >= 3) {
    return {
      language: "",
      code: normalized.replace(/^\n+|\n+$/g, ""),
    };
  }

  return null;
}

export interface PrettifiedCodeResult {
  code: string;
  language: string;
  changed: boolean;
}

/**
 * Formats JSON, SQL, HTML/XML, or brace-based code snippets cleanly with 2-space
 * indentation using lightweight built-in formatters (no external parser needed).
 */
export function prettifyCodeSnippet(
  rawCode: string,
  language = ""
): PrettifiedCodeResult {
  const normalized = rawCode.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return { code: rawCode, language, changed: false };
  }

  const lang = language.trim().toLowerCase();

  // 1. JSON
  if (
    lang === "json" ||
    ((normalized.startsWith("{") && normalized.endsWith("}")) ||
      (normalized.startsWith("[") && normalized.endsWith("]")))
  ) {
    try {
      const parsed = JSON.parse(normalized);
      const formatted = JSON.stringify(parsed, null, 2);
      return {
        code: formatted,
        language: language || "json",
        changed: formatted !== rawCode,
      };
    } catch {
      // Fall through if not valid JSON
    }
  }

  // 2. SQL
  if (
    lang === "sql" ||
    /^(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|WITH)\b/i.test(
      normalized
    )
  ) {
    let sql = normalized.replace(/\s+/g, " ");
    const majorClauses = [
      "SELECT",
      "FROM",
      "WHERE",
      "INNER JOIN",
      "LEFT JOIN",
      "RIGHT JOIN",
      "FULL JOIN",
      "JOIN",
      "GROUP BY",
      "ORDER BY",
      "HAVING",
      "LIMIT",
      "OFFSET",
      "VALUES",
      "SET",
      "UNION ALL",
      "UNION",
    ];
    for (const clause of majorClauses) {
      const re = new RegExp(`\\b${clause}\\b`, "gi");
      sql = sql.replace(re, `\n${clause.toUpperCase()}`);
    }
    sql = sql.replace(/\b(AND|OR)\b/gi, (_, op: string) => `\n  ${op.toUpperCase()}`);
    const formatted = sql
      .split("\n")
      .map((l) => l.trimEnd())
      .filter((l, idx) => idx > 0 || l.length > 0)
      .join("\n")
      .trim();
    return {
      code: formatted,
      language: language || "sql",
      changed: formatted !== rawCode,
    };
  }

  // 3. HTML / XML
  if (
    lang === "html" ||
    lang === "xml" ||
    (/^<[a-zA-Z][\w:-]*(\s|>|\/)/.test(normalized) &&
      /<\/[a-zA-Z][\w:-]*>|\/>/.test(normalized))
  ) {
    const tokens = normalized
      .replace(/>\s*</g, ">\n<")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    let depth = 0;
    const out: string[] = [];
    for (const line of tokens) {
      const isClosing = /^<\//.test(line);
      const isSelfClosing =
        /\/>$/.test(line) ||
        /^<(meta|link|img|br|hr|input|source|track|wbr)\b/i.test(line) ||
        /^<([a-zA-Z][\w:-]*)[^>]*>.*<\/\1>$/.test(line);
      if (isClosing) {
        depth = Math.max(0, depth - 1);
      }
      out.push(`${"  ".repeat(depth)}${line}`);
      if (!isClosing && !isSelfClosing && /^<[a-zA-Z]/.test(line)) {
        depth += 1;
      }
    }
    const formatted = out.join("\n");
    return {
      code: formatted,
      language: language || "html",
      changed: formatted !== rawCode,
    };
  }

  // 4. Brace-based code (JS/TS/CSS/Go/Rust/Java/etc.)
  const hasBraces = normalized.includes("{") && normalized.includes("}");
  if (hasBraces) {
    // Expand compressed single-line blocks if needed, then re-indent by brace depth
    let expanded = "";
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let inLineComment = false;
    let escaped = false;

    for (let i = 0; i < normalized.length; i++) {
      const ch = normalized[i];
      const next = normalized[i + 1] ?? "";

      if (ch === "\n") {
        inLineComment = false;
        escaped = false;
        expanded += ch;
        continue;
      }

      if (inLineComment) {
        expanded += ch;
        continue;
      }

      if (escaped) {
        expanded += ch;
        escaped = false;
        continue;
      }

      if ((inSingle || inDouble || inTemplate) && ch === "\\") {
        expanded += ch;
        escaped = true;
        continue;
      }

      if (!inDouble && !inTemplate && ch === "'") {
        inSingle = !inSingle;
        expanded += ch;
        continue;
      }
      if (!inSingle && !inTemplate && ch === '"') {
        inDouble = !inDouble;
        expanded += ch;
        continue;
      }
      if (!inSingle && !inDouble && ch === "`") {
        inTemplate = !inTemplate;
        expanded += ch;
        continue;
      }

      if (!inSingle && !inDouble && !inTemplate) {
        if (ch === "/" && next === "/") {
          inLineComment = true;
          expanded += ch;
          continue;
        }
        if (ch === "{") {
          expanded += " {\n";
          continue;
        }
        if (ch === "}") {
          expanded += "\n}\n";
          continue;
        }
        if (ch === ";" && next !== "\n") {
          expanded += ";\n";
          continue;
        }
      }

      expanded += ch;
    }

    let depth = 0;
    const formattedLines: string[] = [];
    for (const rawLine of expanded.split("\n")) {
      const trimmedLine = rawLine.replace(/\t/g, "  ").trim();
      if (!trimmedLine) {
        if (
          formattedLines.length > 0 &&
          formattedLines[formattedLines.length - 1] !== ""
        ) {
          formattedLines.push("");
        }
        continue;
      }

      if (trimmedLine.startsWith("}")) {
        depth = Math.max(0, depth - 1);
      }

      const normalizedSpaces = trimmedLine.replace(/\s+\{$/, " {");
      formattedLines.push(`${"  ".repeat(depth)}${normalizedSpaces}`);

      if (normalizedSpaces.endsWith("{") && !normalizedSpaces.startsWith("//")) {
        depth += 1;
      }
    }

    const formatted = formattedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return {
      code: formatted,
      language,
      changed: formatted !== rawCode,
    };
  }

  // 5. General fallback: normalize tabs & trailing whitespace
  const formatted = normalized
    .split("\n")
    .map((line) => line.replace(/\t/g, "  ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");

  return {
    code: formatted,
    language,
    changed: formatted !== rawCode,
  };
}
