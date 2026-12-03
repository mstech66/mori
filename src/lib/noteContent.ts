import { parseTextWithLinks } from "./links";

export type TableData = {
  headers: string[];
  rows: string[][];
};

export type ChecklistItem = {
  checked: boolean;
  text: string;
};

export type NoteContentSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string }
  | { type: "inline-code"; value: string; raw?: string }
  | { type: "code-block"; language: string; code: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "checklist"; items: ChecklistItem[] };

// Matches fenced code blocks: ```lang\n...\n```
// Supports optional language identifier and CRLF/LF line endings.
const FENCED_CODE_BLOCK_REGEX =
  /(^|\r?\n)```([a-zA-Z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)\r?\n```(?=\r?\n|$)/g;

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
 * Splits a non-code-block chunk into Markdown table, checklist, and inline-parsed text segments.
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
    if (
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
    const language = (match[2] || "").trim();
    const code = match[3] ?? "";

    const blockStart = matchIndex + leadingNewline.length;

    if (blockStart > lastIndex) {
      segments.push(...parseNonCodeContent(text.slice(lastIndex, blockStart)));
    }

    segments.push({
      type: "code-block",
      language,
      code,
    });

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

export type NoteChecklistItem = {
  id: string;
  checked: boolean;
  text: string;
};

export type NoteBlock =
  | { id: string; type: "text"; text: string }
  | { id: string; type: "code"; language: string; code: string }
  | { id: string; type: "table"; headers: string[]; rows: string[][] }
  | { id: string; type: "checklist"; items: NoteChecklistItem[] };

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

/**
 * Serializes editable text, code, and table blocks back into a Markdown note string.
 */
export function serializeBlocksToContent(blocks: NoteBlock[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    if (block.type === "code") {
      parts.push(`\`\`\`${block.language}\n${block.code}\n\`\`\``);
    } else if (block.type === "table") {
      parts.push(serializeTableToMarkdown(block.headers, block.rows));
    } else if (block.type === "checklist") {
      const lines = block.items.map(
        (item) => `- [${item.checked ? "x" : " "}] ${item.text}`
      );
      if (lines.length > 0) {
        parts.push(lines.join("\n"));
      }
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
