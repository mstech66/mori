import { isValidHttpUrl } from "@/lib/links";
import {
  pointsToSmoothSvgPath,
  ScrapbookConnector,
  ScrapbookElement,
  ScrapbookPlacement,
  ScrapbookSticky,
  ScrapbookStroke,
} from "@/lib/scrapbookLayout";

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 2.5;
export const MIN_CARD_WIDTH = 200;
export const MAX_CARD_WIDTH = 860;
export const MIN_TEXT_WRAP_WIDTH = 44;
export const MIN_TEXT_SCALE = 0.4;
export const MAX_TEXT_SCALE = 6;
export const BASE_TEXT_FONT_SIZE = 18;
export const TEXT_PAD_X = 16; // px-2 on left and right
export const DRAG_THRESHOLD_PX = 5;

export type ScaleCornerId = "tl" | "tr" | "bl" | "br";
export type WrapSideId = "l" | "r";

export const TEXT_SCALE_CORNERS: ReadonlyArray<{
  id: ScaleCornerId;
  label: string;
  posClass: string;
  signX: 1 | -1;
  signY: 1 | -1;
  anchorX: 0.5 | -0.5;
  anchorY: 0.5 | -0.5;
  baseCursorDeg: number;
}> = [
  {
    id: "tl",
    label: "Scale text from top-left corner",
    posClass: "-top-2.5 -left-2.5",
    signX: -1,
    signY: -1,
    anchorX: 0.5,
    anchorY: 0.5,
    baseCursorDeg: 45,
  },
  {
    id: "tr",
    label: "Scale text from top-right corner",
    posClass: "-top-2.5 -right-2.5",
    signX: 1,
    signY: -1,
    anchorX: -0.5,
    anchorY: 0.5,
    baseCursorDeg: 135,
  },
  {
    id: "br",
    label: "Scale text from bottom-right corner",
    posClass: "-bottom-2.5 -right-2.5",
    signX: 1,
    signY: 1,
    anchorX: -0.5,
    anchorY: -0.5,
    baseCursorDeg: 45,
  },
  {
    id: "bl",
    label: "Scale text from bottom-left corner",
    posClass: "-bottom-2.5 -left-2.5",
    signX: -1,
    signY: 1,
    anchorX: 0.5,
    anchorY: -0.5,
    baseCursorDeg: 135,
  },
];

export const TEXT_WRAP_SIDES: ReadonlyArray<{
  id: WrapSideId;
  label: string;
  posClass: string;
  signX: 1 | -1;
  anchorX: 0.5 | -0.5;
}> = [
  {
    id: "l",
    label: "Adjust text wrap width from left",
    posClass: "-left-2.5",
    signX: -1,
    anchorX: 0.5,
  },
  {
    id: "r",
    label: "Adjust text wrap width from right",
    posClass: "-right-2.5",
    signX: 1,
    anchorX: -0.5,
  },
];

export function getResizeCursor(baseDeg: number, rotationDeg: number): string {
  const angle = (((baseDeg + rotationDeg) % 180) + 180) % 180;
  if (angle < 22.5 || angle >= 157.5) return "ew-resize";
  if (angle < 67.5) return "nwse-resize";
  if (angle < 112.5) return "ns-resize";
  return "nesw-resize";
}

export const ELEMENT_LABELS: Record<ScrapbookElement["kind"], string> = {
  text: "Note",
  sticky: "Sticky",
  code: "Code",
  table: "Table",
  checklist: "Checklist",
  map: "Map",
  flight: "Flight",
  image: "Photo",
  link: "Link",
};

export const STICKY_COLORS = [
  "#fef08a",
  "#bbf7d0",
  "#bfdbfe",
  "#fbcfe8",
  "#fed7aa",
  "#e9d5ff",
] as const;

export const TEXT_COLOR_LIGHT = ["#1c1917", "#dc2626", "#2563eb", "#15803d", "#9333ea"];
export const TEXT_COLOR_DARK = ["#f5f5f4", "#fca5a5", "#93c5fd", "#86efac", "#d8b4fe"];
export const TEXT_HL_LIGHT = [
  "rgba(253, 224, 71, 0.55)",
  "rgba(134, 239, 172, 0.5)",
  "rgba(147, 197, 253, 0.5)",
  "rgba(249, 168, 212, 0.5)",
];
export const TEXT_HL_DARK = [
  "rgba(250, 204, 21, 0.34)",
  "rgba(74, 222, 128, 0.3)",
  "rgba(96, 165, 250, 0.32)",
  "rgba(244, 114, 182, 0.32)",
];

export interface SnapGuide {
  orientation: "v" | "h";
  pos: number;
  start: number;
  end: number;
}

export interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function makeConnectorId(): string {
  return `cn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function getBoxEdgePoint(
  cx: number,
  cy: number,
  w: number,
  h: number,
  tx: number,
  ty: number
): [number, number] {
  const dx = tx - cx;
  const dy = ty - cy;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return [cx, cy];
  const hw = w / 2 + 4;
  const hh = h / 2 + 4;
  const scaleX = Math.abs(dx) > 0.001 ? hw / Math.abs(dx) : Infinity;
  const scaleY = Math.abs(dy) > 0.001 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(1, Math.min(scaleX, scaleY));
  return [cx + dx * t, cy + dy * t];
}

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  const paragraphs = text.split(/\r?\n/);
  for (const para of paragraphs) {
    if (!para) {
      lines.push("");
      continue;
    }
    const words = para.split(/(\s+)/);
    let current = "";
    for (const part of words) {
      const test = current + part;
      if (ctx.measureText(test).width > maxWidth && current.trim().length > 0) {
        lines.push(current.trimEnd());
        current = part.trimStart();
      } else {
        current = test;
      }
    }
    if (current.length > 0) lines.push(current.trimEnd());
  }
  return lines.length > 0 ? lines : [""];
}

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function normalizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("a, button, input, textarea, select, [data-no-drag='true']")
  );
}

export type QuickPromptMode = null | "map" | "link";

export interface DraftFreeformText {
  x: number;
  y: number;
  w: number;
  z: number;
  value: string;
}

export function isImageUrlString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("data:image/")) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return /\.(?:jpe?g|png|gif|webp|avif|svg)(?:[?#]|$)/i.test(trimmed);
}

export function extractImageSrcFromHtml(html: string): string | null {
  if (!html || !/<img[\s>]/i.test(html) || typeof DOMParser === "undefined") {
    return null;
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  const img = doc.querySelector("img");
  const src = img?.getAttribute("src")?.trim();
  if (!src) return null;
  if (src.startsWith("data:image/") || isValidHttpUrl(src)) {
    return src;
  }
  return null;
}

export type ToolMode = "select" | "pen" | "highlighter" | "eraser" | "connect";

export interface HistorySnapshot {
  items: Record<string, ScrapbookPlacement>;
  strokes: ScrapbookStroke[];
  stickies: ScrapbookSticky[];
  connectors: ScrapbookConnector[];
  onUndo?: () => void;
  onRedo?: () => void;
}

export const LIGHT_INK_COLORS = ["#1c1917", "#2563eb", "#dc2626", "#16a34a", "#d97706"];
export const DARK_INK_COLORS = ["#f5f5f4", "#60a5fa", "#f87171", "#4ade80", "#fbbf24"];
export const PEN_SIZES = [2.5, 4.5, 8];
export const HIGHLIGHTER_SIZES = [14, 22, 32];

const strokePathCache = new WeakMap<ScrapbookStroke, string>();

export function getCachedStrokePath(stroke: ScrapbookStroke): string {
  let d = strokePathCache.get(stroke);
  if (d === undefined) {
    d = pointsToSmoothSvgPath(stroke.points);
    strokePathCache.set(stroke, d);
  }
  return d;
}
