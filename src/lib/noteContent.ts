import { parseTextWithLinks } from "./links";

export type NoteContentSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string; href: string }
  | { type: "inline-code"; value: string; raw?: string }
  | { type: "code-block"; language: string; code: string };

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

/**
 * Parses note content into structured segments supporting fenced code blocks
 * (```lang ... ```), inline code snippets (`...`), clickable links, and plain text.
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
      segments.push(...parseInlineSegments(text.slice(lastIndex, blockStart)));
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
    segments.push(...parseInlineSegments(text.slice(lastIndex)));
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

export type NoteBlock =
  | { id: string; type: "text"; text: string }
  | { id: string; type: "code"; language: string; code: string };

let blockCounter = 0;
export function createBlockId(): string {
  blockCounter += 1;
  return `blk-${Date.now()}-${blockCounter}`;
}

/**
 * Converts a serialized Markdown note string into an ordered list of
 * editable text and code blocks.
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

/**
 * Serializes editable text and code blocks back into a Markdown note string.
 */
export function serializeBlocksToContent(blocks: NoteBlock[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    if (block.type === "code") {
      parts.push(`\`\`\`${block.language}\n${block.code}\n\`\`\``);
    } else if (block.text.length > 0) {
      parts.push(block.text);
    }
  }

  return parts.join("\n");
}
