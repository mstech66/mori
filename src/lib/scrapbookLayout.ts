import {
  FlightData,
  NoteBlock,
  NoteChecklistItem,
  serializeFlightData,
  serializeTableToMarkdown,
} from "./noteContent";
import { isValidHttpUrl } from "./links";
import { isGoogleMapsUrl } from "./googleMaps";

export interface ScrapbookPlacement {
  x: number;
  y: number;
  w: number;
  h?: number;
  z: number;
  rotation?: number;
  scale?: number;
  fixedW?: boolean;
  locked?: boolean;
  align?: "left" | "center" | "right";
  bold?: boolean;
  textColor?: string;
  highlight?: string;
}

export interface ScrapbookSticky {
  id: string;
  text: string;
  color: string;
}

export interface ScrapbookConnector {
  id: string;
  fromKey: string;
  toKey: string;
  color?: string;
  dashed?: boolean;
  arrow?: boolean;
}

export interface ScrapbookViewport {
  x: number;
  y: number;
  zoom: number;
}

export type ScrapbookStrokeTool = "pen" | "highlighter";

export interface ScrapbookStroke {
  id: string;
  tool: ScrapbookStrokeTool;
  color: string;
  size: number;
  points: [number, number][];
}

export interface ScrapbookLayout {
  version: 1;
  viewport?: ScrapbookViewport;
  items: Record<string, ScrapbookPlacement>;
  strokes?: ScrapbookStroke[];
  stickies?: ScrapbookSticky[];
  connectors?: ScrapbookConnector[];
  showGrid?: boolean;
}

export type ScrapbookElement =
  | { key: string; kind: "text"; text: string; blockIndex: number }
  | {
      key: string;
      kind: "sticky";
      id: string;
      text: string;
      color: string;
    }
  | {
      key: string;
      kind: "code";
      language: string;
      title?: string;
      code: string;
      blockIndex: number;
    }
  | {
      key: string;
      kind: "table";
      headers: string[];
      rows: string[][];
      blockIndex: number;
    }
  | {
      key: string;
      kind: "checklist";
      items: NoteChecklistItem[];
      blockIndex: number;
    }
  | { key: string; kind: "map"; url: string; blockIndex: number }
  | { key: string; kind: "flight"; data: FlightData; blockIndex: number }
  | { key: string; kind: "image"; imageUrl: string; imageIndex: number }
  | { key: string; kind: "link"; url: string; blockIndex?: number };

const SCRAPBOOK_FENCE_REGEX =
  /(?:^|\r?\n)```scrapbook[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*(?=\r?\n|$)/g;

const SCRAPBOOK_STRIP_REGEX =
  /(?:^|\r?\n)```scrapbook[ \t]*\r?\n[\s\S]*?\r?\n```[ \t]*(?=\r?\n|$)/g;

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Strips any hidden ```scrapbook metadata fenced blocks from note content.
 */
export function stripScrapbookBlock(content: string | null | undefined): string {
  if (!content) return "";
  return content.replace(SCRAPBOOK_STRIP_REGEX, "").replace(/\r?\n$/, "");
}

function isValidPlacement(raw: unknown): raw is ScrapbookPlacement {
  if (!raw || typeof raw !== "object") return false;
  const p = raw as Record<string, unknown>;
  return (
    typeof p.x === "number" &&
    Number.isFinite(p.x) &&
    typeof p.y === "number" &&
    Number.isFinite(p.y) &&
    typeof p.w === "number" &&
    Number.isFinite(p.w) &&
    p.w >= 40 &&
    typeof p.z === "number" &&
    Number.isFinite(p.z)
  );
}

function isValidStroke(raw: unknown): raw is ScrapbookStroke {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as Record<string, unknown>;
  if (typeof s.id !== "string" || !s.id) return false;
  if (s.tool !== "pen" && s.tool !== "highlighter") return false;
  if (typeof s.color !== "string" || !s.color) return false;
  if (typeof s.size !== "number" || !Number.isFinite(s.size) || s.size <= 0) {
    return false;
  }
  if (!Array.isArray(s.points) || s.points.length === 0) return false;
  return s.points.every(
    (pt) =>
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === "number" &&
      Number.isFinite(pt[0]) &&
      typeof pt[1] === "number" &&
      Number.isFinite(pt[1])
  );
}

/**
 * Converts a sequence of world-space points into a smooth quadratic Bezier SVG path.
 */
export function pointsToSmoothSvgPath(points: [number, number][]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const [x, y] = points[0];
    return `M ${x} ${y} L ${x + 0.01} ${y + 0.01}`;
  }
  if (points.length === 2) {
    const [x0, y0] = points[0];
    const [x1, y1] = points[1];
    return `M ${x0} ${y0} L ${x1} ${y1}`;
  }

  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    const midX = round1((x + nx) / 2);
    const midY = round1((y + ny) / 2);
    d += ` Q ${x} ${y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

/**
 * Returns true if a world-space point (px, py) lies within `radius` of a stroke.
 */
export function doesPointHitStroke(
  px: number,
  py: number,
  stroke: ScrapbookStroke,
  extraRadius = 10
): boolean {
  const threshold = Math.max(stroke.size / 2, 4) + extraRadius;
  const thresholdSq = threshold * threshold;
  const pts = stroke.points;

  if (pts.length === 0) return false;
  if (pts.length === 1) {
    const dx = px - pts[0][0];
    const dy = py - pts[0][1];
    return dx * dx + dy * dy <= thresholdSq;
  }

  // Fast bounding-box rejection before scanning individual segments
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0];
    const y = pts[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (
    px < minX - threshold ||
    px > maxX + threshold ||
    py < minY - threshold ||
    py > maxY + threshold
  ) {
    return false;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const abx = bx - ax;
    const aby = by - ay;
    const lenSq = abx * abx + aby * aby;
    let t = 0;
    if (lenSq > 0.0001) {
      t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
    }
    const cx = ax + abx * t;
    const cy = ay + aby * t;
    const dx = px - cx;
    const dy = py - cy;
    if (dx * dx + dy * dy <= thresholdSq) {
      return true;
    }
  }
  return false;
}

function isValidSticky(raw: unknown): raw is ScrapbookSticky {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as Record<string, unknown>;
  return (
    typeof s.id === "string" &&
    s.id.length > 0 &&
    typeof s.text === "string" &&
    typeof s.color === "string" &&
    s.color.length > 0
  );
}

function isValidConnector(raw: unknown): raw is ScrapbookConnector {
  if (!raw || typeof raw !== "object") return false;
  const c = raw as Record<string, unknown>;
  return (
    typeof c.id === "string" &&
    c.id.length > 0 &&
    typeof c.fromKey === "string" &&
    c.fromKey.length > 0 &&
    typeof c.toKey === "string" &&
    c.toKey.length > 0 &&
    c.fromKey !== c.toKey
  );
}

function sanitizePlacement(val: ScrapbookPlacement): ScrapbookPlacement {
  return {
    x: round1(val.x),
    y: round1(val.y),
    w: round1(val.w),
    ...(typeof val.h === "number" && Number.isFinite(val.h) && val.h > 40
      ? { h: round1(val.h) }
      : {}),
    z: Math.round(val.z),
    ...(typeof val.rotation === "number" &&
    Number.isFinite(val.rotation) &&
    val.rotation !== 0
      ? { rotation: round1(val.rotation) }
      : {}),
    ...(typeof val.scale === "number" &&
    Number.isFinite(val.scale) &&
    val.scale > 0.25 &&
    val.scale <= 6 &&
    Math.abs(val.scale - 1) > 0.005
      ? { scale: Math.round(val.scale * 100) / 100 }
      : {}),
    ...(val.fixedW === true ? { fixedW: true } : {}),
    ...(val.locked === true ? { locked: true } : {}),
    ...(val.align === "center" || val.align === "right"
      ? { align: val.align }
      : {}),
    ...(val.bold === true ? { bold: true } : {}),
    ...(typeof val.textColor === "string" && val.textColor.trim().length > 0
      ? { textColor: val.textColor.trim() }
      : {}),
    ...(typeof val.highlight === "string" && val.highlight.trim().length > 0
      ? { highlight: val.highlight.trim() }
      : {}),
  };
}

/**
 * Helper to check whether a layout has any saved placements, stickies, connectors, or doodle strokes.
 */
export function hasScrapbookContent(layout: ScrapbookLayout | null | undefined): boolean {
  if (!layout) return false;
  return (
    Object.keys(layout.items).length > 0 ||
    (Array.isArray(layout.strokes) && layout.strokes.length > 0) ||
    (Array.isArray(layout.stickies) && layout.stickies.length > 0) ||
    (Array.isArray(layout.connectors) && layout.connectors.length > 0)
  );
}

/**
 * Extracts the editable note body and any persisted Scrapbook layout metadata.
 */
export function extractScrapbookLayout(content: string | null | undefined): {
  body: string;
  layout: ScrapbookLayout | null;
} {
  if (!content) {
    return { body: "", layout: null };
  }

  let latestRawJson: string | null = null;
  for (const match of content.matchAll(SCRAPBOOK_FENCE_REGEX)) {
    latestRawJson = match[1] ?? null;
  }

  if (latestRawJson === null) {
    return { body: content, layout: null };
  }

  const body = content
    .replace(SCRAPBOOK_FENCE_REGEX, "")
    .replace(/\r?\n+$/, "");

  try {
    const parsed = JSON.parse(latestRawJson.trim()) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return { body, layout: null };
    }

    const rawItems = parsed.items;
    const items: Record<string, ScrapbookPlacement> = {};
    if (rawItems && typeof rawItems === "object" && !Array.isArray(rawItems)) {
      for (const [key, val] of Object.entries(
        rawItems as Record<string, unknown>
      )) {
        if (isValidPlacement(val)) {
          items[key] = sanitizePlacement(val);
        }
      }
    }

    let viewport: ScrapbookViewport | undefined;
    if (parsed.viewport && typeof parsed.viewport === "object") {
      const vp = parsed.viewport as Record<string, unknown>;
      if (
        typeof vp.x === "number" &&
        Number.isFinite(vp.x) &&
        typeof vp.y === "number" &&
        Number.isFinite(vp.y) &&
        typeof vp.zoom === "number" &&
        Number.isFinite(vp.zoom) &&
        vp.zoom >= 0.25 &&
        vp.zoom <= 3
      ) {
        viewport = {
          x: round1(vp.x),
          y: round1(vp.y),
          zoom: Math.round(vp.zoom * 1000) / 1000,
        };
      }
    }

    const strokes: ScrapbookStroke[] = [];
    if (Array.isArray(parsed.strokes)) {
      for (const rawStroke of parsed.strokes) {
        if (isValidStroke(rawStroke)) {
          strokes.push({
            id: rawStroke.id,
            tool: rawStroke.tool,
            color: rawStroke.color,
            size: round1(rawStroke.size),
            points: rawStroke.points.map(([x, y]) => [round1(x), round1(y)]),
          });
        }
      }
    }

    const stickies: ScrapbookSticky[] = [];
    if (Array.isArray(parsed.stickies)) {
      for (const rawSticky of parsed.stickies) {
        if (isValidSticky(rawSticky)) {
          stickies.push({
            id: rawSticky.id,
            text: rawSticky.text,
            color: rawSticky.color,
          });
        }
      }
    }

    const connectors: ScrapbookConnector[] = [];
    if (Array.isArray(parsed.connectors)) {
      for (const rawConn of parsed.connectors) {
        if (isValidConnector(rawConn)) {
          connectors.push({
            id: rawConn.id,
            fromKey: rawConn.fromKey,
            toKey: rawConn.toKey,
            ...(typeof rawConn.color === "string" && rawConn.color
              ? { color: rawConn.color }
              : {}),
            ...(rawConn.dashed === true ? { dashed: true } : {}),
            ...(rawConn.arrow === false ? { arrow: false } : {}),
          });
        }
      }
    }

    if (
      Object.keys(items).length === 0 &&
      strokes.length === 0 &&
      stickies.length === 0 &&
      connectors.length === 0
    ) {
      return { body, layout: null };
    }

    return {
      body,
      layout: {
        version: 1,
        ...(viewport ? { viewport } : {}),
        items,
        ...(strokes.length > 0 ? { strokes } : {}),
        ...(stickies.length > 0 ? { stickies } : {}),
        ...(connectors.length > 0 ? { connectors } : {}),
        ...(parsed.showGrid === false ? { showGrid: false } : {}),
      },
    };
  } catch {
    return { body, layout: null };
  }
}

/**
 * Merges a Scrapbook layout back into note content as a compact fenced metadata block.
 */
export function mergeScrapbookLayout(
  body: string,
  layout: ScrapbookLayout | null
): string {
  const cleanBody = stripScrapbookBlock(body);
  if (!hasScrapbookContent(layout) || !layout) {
    return cleanBody;
  }

  const compactItems: Record<string, ScrapbookPlacement> = {};
  for (const [key, val] of Object.entries(layout.items)) {
    compactItems[key] = sanitizePlacement(val);
  }

  const compactStrokes: ScrapbookStroke[] = (layout.strokes ?? [])
    .filter((s) => s.points.length > 0)
    .map((s) => ({
      id: s.id,
      tool: s.tool,
      color: s.color,
      size: round1(s.size),
      points: s.points.map(([x, y]) => [round1(x), round1(y)]),
    }));

  const compactStickies: ScrapbookSticky[] = (layout.stickies ?? []).map((s) => ({
    id: s.id,
    text: s.text,
    color: s.color,
  }));

  const compactConnectors: ScrapbookConnector[] = (layout.connectors ?? [])
    .filter((c) => c.fromKey !== c.toKey)
    .map((c) => ({
      id: c.id,
      fromKey: c.fromKey,
      toKey: c.toKey,
      ...(c.color ? { color: c.color } : {}),
      ...(c.dashed === true ? { dashed: true } : {}),
      ...(c.arrow === false ? { arrow: false } : {}),
    }));

  const payload: ScrapbookLayout = {
    version: 1,
    ...(layout.viewport
      ? {
          viewport: {
            x: round1(layout.viewport.x),
            y: round1(layout.viewport.y),
            zoom: Math.round(layout.viewport.zoom * 1000) / 1000,
          },
        }
      : {}),
    items: compactItems,
    ...(compactStrokes.length > 0 ? { strokes: compactStrokes } : {}),
    ...(compactStickies.length > 0 ? { stickies: compactStickies } : {}),
    ...(compactConnectors.length > 0 ? { connectors: compactConnectors } : {}),
    ...(layout.showGrid === false ? { showGrid: false } : {}),
  };

  const fence = `\`\`\`scrapbook\n${JSON.stringify(payload)}\n\`\`\``;
  return cleanBody.length > 0 ? `${cleanBody}\n${fence}` : fence;
}

/**
 * Builds stable, arrangeable scrapbook elements from a note's blocks, images, and link previews.
 */
export function buildScrapbookElements(
  blocks: NoteBlock[],
  images: string[],
  linkUrls: string[]
): ScrapbookElement[] {
  const elements: ScrapbookElement[] = [];
  const keyCounts = new Map<string, number>();

  const uniqueKey = (base: string): string => {
    const count = (keyCounts.get(base) ?? 0) + 1;
    keyCounts.set(base, count);
    return count === 1 ? base : `${base}#${count}`;
  };

  images.forEach((imageUrl, imageIndex) => {
    if (!imageUrl) return;
    elements.push({
      key: uniqueKey(`img:${hashString(imageUrl)}`),
      kind: "image",
      imageUrl,
      imageIndex,
    });
  });

  let textIdx = 0;
  let tableIdx = 0;
  let codeIdx = 0;
  let checklistIdx = 0;

  const standaloneLinkBlockIndices = new Map<string, number>();

  blocks.forEach((block, blockIndex) => {
    if (block.type === "text") {
      const trimmed = block.text.trim();
      if (trimmed.length === 0) return;
      // Avoid creating both a bare URL text card and a duplicate Link preview card
      if (!/\s/.test(trimmed) && isValidHttpUrl(trimmed) && !isGoogleMapsUrl(trimmed)) {
        if (!standaloneLinkBlockIndices.has(trimmed)) {
          standaloneLinkBlockIndices.set(trimmed, blockIndex);
        }
        return;
      }
      elements.push({
        key: uniqueKey(`txt:${textIdx++}`),
        kind: "text",
        text: block.text,
        blockIndex,
      });
    } else if (block.type === "code") {
      elements.push({
        key: uniqueKey(`code:${codeIdx++}`),
        kind: "code",
        language: block.language,
        ...(block.title ? { title: block.title } : {}),
        code: block.code,
        blockIndex,
      });
    } else if (block.type === "table") {
      elements.push({
        key: uniqueKey(`tbl:${tableIdx++}`),
        kind: "table",
        headers: block.headers,
        rows: block.rows,
        blockIndex,
      });
    } else if (block.type === "checklist") {
      if (block.items.length === 0) return;
      elements.push({
        key: uniqueKey(`chk:${checklistIdx++}`),
        kind: "checklist",
        items: block.items,
        blockIndex,
      });
    } else if (block.type === "map") {
      if (!block.url.trim()) return;
      elements.push({
        key: uniqueKey(`map:${hashString(block.url.trim())}`),
        kind: "map",
        url: block.url.trim(),
        blockIndex,
      });
    } else if (block.type === "flight") {
      const sig = `${block.data.flightNumber}|${block.data.from}|${block.data.to}|${block.data.date ?? ""}`;
      elements.push({
        key: uniqueKey(`flt:${hashString(sig)}`),
        kind: "flight",
        data: block.data,
        blockIndex,
      });
    }
  });

  for (const url of linkUrls) {
    if (!url) continue;
    elements.push({
      key: uniqueKey(`lnk:${hashString(url)}`),
      kind: "link",
      url,
      ...(standaloneLinkBlockIndices.has(url)
        ? { blockIndex: standaloneLinkBlockIndices.get(url) }
        : {}),
    });
  }

  return elements;
}

export function getDefaultElementWidth(kind: ScrapbookElement["kind"]): number {
  switch (kind) {
    case "table":
      return 440;
    case "code":
      return 400;
    case "flight":
      return 380;
    case "map":
      return 340;
    case "image":
      return 300;
    case "link":
      return 310;
    case "checklist":
      return 290;
    case "sticky":
      return 200;
    case "text":
    default:
      return 320;
  }
}

function estimateElementHeight(el: ScrapbookElement): number {
  switch (el.kind) {
    case "image":
      return 260;
    case "flight":
      return 210;
    case "map":
      return 190;
    case "link":
      return 110;
    case "sticky":
      return 200;
    case "table":
      return Math.min(340, 88 + el.rows.length * 38);
    case "code": {
      const lines = el.code.split(/\r?\n/).length;
      return Math.min(360, 72 + lines * 20);
    }
    case "checklist":
      return 56 + el.items.length * 32;
    case "text": {
      const lines = Math.max(
        el.text.split(/\r?\n/).length,
        Math.ceil(el.text.length / 42)
      );
      return Math.min(360, 48 + lines * 22);
    }
  }
}

/**
 * Generates a balanced initial scrapbook arrangement centered near (0, 0).
 */
export function computeAutoLayout(
  elements: ScrapbookElement[],
  targetWidth = 1060
): Record<string, ScrapbookPlacement> {
  const result: Record<string, ScrapbookPlacement> = {};
  if (elements.length === 0) return result;

  const colCount =
    elements.length === 1
      ? 1
      : elements.length === 2
      ? 2
      : targetWidth < 680
      ? 1
      : elements.length <= 4
      ? 2
      : 3;

  const gap = 28;
  const colHeights = new Array<number>(colCount).fill(0);
  const colWidths = new Array<number>(colCount).fill(320);

  // Measure widest card per column first
  const assigned: Array<{ el: ScrapbookElement; col: number; w: number; h: number }> = [];
  for (const el of elements) {
    let bestCol = 0;
    for (let c = 1; c < colCount; c++) {
      if (colHeights[c] < colHeights[bestCol]) {
        bestCol = c;
      }
    }
    const w = getDefaultElementWidth(el.kind);
    const h = estimateElementHeight(el);
    colWidths[bestCol] = Math.max(colWidths[bestCol], w);
    colHeights[bestCol] += h + gap;
    assigned.push({ el, col: bestCol, w, h });
  }

  const totalWidth =
    colWidths.reduce((sum, w) => sum + w, 0) + Math.max(0, colCount - 1) * gap;
  const colX: number[] = [];
  let cursorX = -totalWidth / 2;
  for (let c = 0; c < colCount; c++) {
    colX.push(cursorX);
    cursorX += colWidths[c] + gap;
  }

  const maxColHeight = Math.max(...colHeights) - gap;
  const colY = new Array<number>(colCount).fill(-maxColHeight / 2);

  assigned.forEach(({ el, col, w, h }, idx) => {
    const x = colX[col] + (colWidths[col] - w) / 2;
    const y = colY[col];
    result[el.key] = {
      x: round1(x),
      y: round1(y),
      w,
      z: idx + 1,
    };
    colY[col] += h + gap;
  });

  return result;
}

/**
 * Reconciles a saved layout with current note elements, preserving existing
 * positions and cleanly placing any newly added elements.
 */
export function reconcileScrapbookLayout(
  elements: ScrapbookElement[],
  saved: ScrapbookLayout | null,
  targetWidth = 1060
): ScrapbookLayout {
  if (!saved || Object.keys(saved.items).length === 0) {
    return {
      version: 1,
      items: computeAutoLayout(elements, targetWidth),
    };
  }

  const items: Record<string, ScrapbookPlacement> = {};
  const missing: ScrapbookElement[] = [];
  let maxZ = 0;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const existing = saved.items[el.key];
    if (existing) {
      items[el.key] = { ...existing };
      maxZ = Math.max(maxZ, existing.z);
      maxX = Math.max(maxX, existing.x + existing.w);
      minY = Math.min(minY, existing.y);
      maxY = Math.max(maxY, existing.y + estimateElementHeight(el));
    } else {
      missing.push(el);
    }
  }

  if (missing.length > 0) {
    const hasExisting = Object.keys(items).length > 0;
    if (!hasExisting) {
      return {
        version: 1,
        items: computeAutoLayout(elements, targetWidth),
      };
    }

    const gap = 28;
    const baseX = Number.isFinite(maxX) ? maxX + gap : 0;
    let cursorY = Number.isFinite(minY) ? minY : 0;
    for (const el of missing) {
      const w = getDefaultElementWidth(el.kind);
      const h = estimateElementHeight(el);
      maxZ += 1;
      items[el.key] = {
        x: round1(baseX),
        y: round1(cursorY),
        w,
        z: maxZ,
      };
      cursorY += h + gap;
    }
  }

  return {
    version: 1,
    ...(saved.viewport ? { viewport: saved.viewport } : {}),
    items,
    ...(saved.strokes && saved.strokes.length > 0 ? { strokes: saved.strokes } : {}),
    ...(saved.stickies && saved.stickies.length > 0 ? { stickies: saved.stickies } : {}),
    ...(saved.connectors && saved.connectors.length > 0
      ? { connectors: saved.connectors }
      : {}),
    ...(saved.showGrid === false ? { showGrid: false } : {}),
  };
}

/**
 * Helper to serialize a single code or table block back to Markdown for NoteContentRenderer.
 */
export function serializeScrapbookBlockForRender(el: ScrapbookElement): string {
  if (el.kind === "text") return el.text;
  if (el.kind === "table") return serializeTableToMarkdown(el.headers, el.rows);
  if (el.kind === "code") {
    let maxRun = 0;
    const matches = el.code.match(/`+/g);
    if (matches) {
      for (const m of matches) {
        if (m.length > maxRun) maxRun = m.length;
      }
    }
    const fence = "`".repeat(Math.max(3, maxRun + 1));
    const cleanTitle = el.title?.replace(/[\r\n]+/g, " ").trim();
    const titleMeta = cleanTitle
      ? ` title="${cleanTitle.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
      : "";
    return `${fence}${el.language}${titleMeta}\n${el.code}\n${fence}`;
  }
  if (el.kind === "flight") {
    return `\`\`\`flight\n${serializeFlightData(el.data)}\n\`\`\``;
  }
  if (el.kind === "map") return el.url;
  return "";
}
