"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Dialog } from "@mui/material";
import { getNotePaperLabel, getNoteSurfaceStyle } from "@/lib/notePaper";
import {
  CloudUploadOutlined,
  AddRounded,
  AutoFixHighRounded,
  CenterFocusStrongOutlined,
  CheckRounded,
  CloseRounded,
  CodeRounded,
  ContentCopyOutlined,
  DeleteOutlineRounded,
  DownloadOutlined,
  DragIndicatorRounded,
  DrawRounded,
  EastRounded,
  EditOutlined,
  FlightTakeoffRounded,
  FlipToBackRounded,
  FlipToFrontRounded,
  FormatAlignCenterRounded,
  FormatAlignLeftRounded,
  FormatAlignRightRounded,
  FormatBoldRounded,
  GridViewRounded,
  ImageOutlined,
  LinkOutlined,
  LocationOnOutlined,
  LockOpenOutlined,
  LockOutlined,
  NotesRounded,
  RemoveRounded,
  StickyNote2Outlined,
  TableChartOutlined,
  TextFieldsRounded,
  ZoomInRounded,
} from "@mui/icons-material";
import {
  computeAutoLayout,
  doesPointHitStroke,
  getDefaultElementWidth,
  pointsToSmoothSvgPath,
  reconcileScrapbookLayout,
  ScrapbookConnector,
  ScrapbookElement,
  ScrapbookLayout,
  ScrapbookPlacement,
  ScrapbookSticky,
  ScrapbookStroke,
  ScrapbookStrokeTool,
  ScrapbookViewport,
  serializeScrapbookBlockForRender,
} from "@/lib/scrapbookLayout";
import {
  copyTableToClipboard,
  createBlockId,
  createEmptyFlightData,
  detectCodeSnippetFromPaste,
  FlightData,
  NoteBlock,
  NoteChecklistItem,
  parseTableFromClipboard,
  prettifyCodeSnippet,
  TableData,
} from "@/lib/noteContent";
import { isValidHttpUrl } from "@/lib/links";
import { isGoogleMapsUrl } from "@/lib/googleMaps";
import NoteContentRenderer from "./NoteContentRenderer";
import InlineMapCard from "./InlineMapCard";
import InlineFlightCard from "./InlineFlightCard";
import LinkPreviewList from "./LinkPreviewList";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import { triggerHaptic } from "@/lib/haptics";

export type ScrapbookAddAction =
  | { kind: "text"; text: string }
  | { kind: "checklist"; items?: NoteChecklistItem[] }
  | { kind: "code"; language?: string; title?: string; code?: string }
  | { kind: "table"; table?: TableData }
  | { kind: "flight"; data?: FlightData }
  | { kind: "map"; url: string }
  | { kind: "link"; url: string }
  | { kind: "imageUrl"; url: string };

interface ScrapbookCanvasProps {
  open: boolean;
  onClose: () => void;
  onSwitchToNoteView: () => void;
  title: string;
  onTitleChange: (nextTitle: string) => void;
  color: string;
  colors: readonly string[];
  onColorChange: (nextColor: string) => void;
  isDark: boolean;
  elements: ScrapbookElement[];
  savedLayout: ScrapbookLayout | null;
  onSaveLayout: (nextLayout: ScrapbookLayout) => void;
  onAddElement: (action: ScrapbookAddAction) => void;
  onUploadImages: (files: FileList | File[]) => void;
  onUpdateBlock: (blockIndex: number, updater: (block: NoteBlock) => NoteBlock) => void;
  onDeleteElement: (el: ScrapbookElement) => void;
  onDeleteElements?: (
    els: ScrapbookElement[]
  ) => { undo: () => void; redo: () => void } | void;
  onDeleteScrapbook?: () => void;
  onOpenImageFullscreen?: (imageIndex: number) => void;
}

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.5;
const MIN_CARD_WIDTH = 200;
const MAX_CARD_WIDTH = 860;
const MIN_TEXT_WRAP_WIDTH = 44;
const MIN_TEXT_SCALE = 0.4;
const MAX_TEXT_SCALE = 6;
const BASE_TEXT_FONT_SIZE = 18;
const TEXT_PAD_X = 16; // px-2 on left and right
const DRAG_THRESHOLD_PX = 5;

type ScaleCornerId = "tl" | "tr" | "bl" | "br";
type WrapSideId = "l" | "r";

const TEXT_SCALE_CORNERS: ReadonlyArray<{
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

const TEXT_WRAP_SIDES: ReadonlyArray<{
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

function getResizeCursor(baseDeg: number, rotationDeg: number): string {
  const angle = (((baseDeg + rotationDeg) % 180) + 180) % 180;
  if (angle < 22.5 || angle >= 157.5) return "ew-resize";
  if (angle < 67.5) return "nwse-resize";
  if (angle < 112.5) return "ns-resize";
  return "nesw-resize";
}

const ELEMENT_LABELS: Record<ScrapbookElement["kind"], string> = {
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

const STICKY_COLORS = [
  "#fef08a",
  "#bbf7d0",
  "#bfdbfe",
  "#fbcfe8",
  "#fed7aa",
  "#e9d5ff",
] as const;

const TEXT_COLOR_LIGHT = ["#1c1917", "#dc2626", "#2563eb", "#15803d", "#9333ea"];
const TEXT_COLOR_DARK = ["#f5f5f4", "#fca5a5", "#93c5fd", "#86efac", "#d8b4fe"];
const TEXT_HL_LIGHT = [
  "rgba(253, 224, 71, 0.55)",
  "rgba(134, 239, 172, 0.5)",
  "rgba(147, 197, 253, 0.5)",
  "rgba(249, 168, 212, 0.5)",
];
const TEXT_HL_DARK = [
  "rgba(250, 204, 21, 0.34)",
  "rgba(74, 222, 128, 0.3)",
  "rgba(96, 165, 250, 0.32)",
  "rgba(244, 114, 182, 0.32)",
];

interface SnapGuide {
  orientation: "v" | "h";
  pos: number;
  start: number;
  end: number;
}

interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function makeConnectorId(): string {
  return `cn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function getBoxEdgePoint(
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

function drawRoundedRectPath(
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

function wrapCanvasText(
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

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function normalizeHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("a, button, input, textarea, select, [data-no-drag='true']")
  );
}

type QuickPromptMode = null | "map" | "link";

interface DraftFreeformText {
  x: number;
  y: number;
  w: number;
  z: number;
  value: string;
}

function isDarkHexColor(hexColor?: string): boolean {
  if (!hexColor) return false;
  const hex = hexColor.replace("#", "");
  let r = 0;
  let g = 0;
  let b = 0;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length >= 6) {
    r = parseInt(hex.substring(0, 2), 16);
    g = parseInt(hex.substring(2, 4), 16);
    b = parseInt(hex.substring(4, 6), 16);
  }
  return (r * 299 + g * 587 + b * 114) / 1000 < 155;
}

function isImageUrlString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("data:image/")) return true;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  return /\.(?:jpe?g|png|gif|webp|avif|svg)(?:[?#]|$)/i.test(trimmed);
}

function extractImageSrcFromHtml(html: string): string | null {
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

type ToolMode = "select" | "pen" | "highlighter" | "eraser" | "connect";

interface HistorySnapshot {
  items: Record<string, ScrapbookPlacement>;
  strokes: ScrapbookStroke[];
  stickies: ScrapbookSticky[];
  connectors: ScrapbookConnector[];
  onUndo?: () => void;
  onRedo?: () => void;
}

const LIGHT_INK_COLORS = ["#1c1917", "#2563eb", "#dc2626", "#16a34a", "#d97706"];
const DARK_INK_COLORS = ["#f5f5f4", "#60a5fa", "#f87171", "#4ade80", "#fbbf24"];
const PEN_SIZES = [2.5, 4.5, 8];
const HIGHLIGHTER_SIZES = [14, 22, 32];

const strokePathCache = new WeakMap<ScrapbookStroke, string>();

function getCachedStrokePath(stroke: ScrapbookStroke): string {
  let d = strokePathCache.get(stroke);
  if (d === undefined) {
    d = pointsToSmoothSvgPath(stroke.points);
    strokePathCache.set(stroke, d);
  }
  return d;
}

interface StrokeSvgLayerProps {
  strokes: ScrapbookStroke[];
  zIndex: number;
  strokeOpacity?: number;
}

const StrokeSvgLayer = React.memo<StrokeSvgLayerProps>(
  ({ strokes, zIndex, strokeOpacity }) => {
    if (strokes.length === 0) return null;
    return (
      <svg
        width={1}
        height={1}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          overflow: "visible",
          pointerEvents: "none",
          zIndex,
        }}
        aria-hidden="true"
      >
        {strokes.map((s) => (
          <path
            key={s.id}
            d={getCachedStrokePath(s)}
            fill="none"
            stroke={s.color}
            strokeWidth={s.size}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity={strokeOpacity}
          />
        ))}
      </svg>
    );
  }
);
StrokeSvgLayer.displayName = "StrokeSvgLayer";

interface DirtyRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function drawSmoothStrokeOnCanvas(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  points: [number, number][],
  predicted: [number, number][] | null,
  color: string,
  size: number,
  vp: ScrapbookViewport,
  prevDirty: DirtyRect | null
): DirtyRect | null {
  if (prevDirty) {
    ctx.clearRect(prevDirty.x, prevDirty.y, prevDirty.w, prevDirty.h);
  }
  const predLen = predicted ? predicted.length : 0;
  const totalLen = points.length + predLen;
  if (totalLen === 0) return null;

  const zoom = vp.zoom;
  const ox = vp.x;
  const oy = vp.y;
  const lineWidth = Math.max(0.5, size * zoom);
  const pad = Math.ceil(lineWidth / 2 + 4);

  const getX = (idx: number) =>
    (idx < points.length ? points[idx][0] : predicted![idx - points.length][0]) *
      zoom +
    ox;
  const getY = (idx: number) =>
    (idx < points.length ? points[idx][1] : predicted![idx - points.length][1]) *
      zoom +
    oy;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < totalLen; i++) {
    const sx = getX(i);
    const sy = getY(i);
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }

  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const x0 = getX(0);
  const y0 = getY(0);
  if (totalLen === 1) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + 0.01, y0 + 0.01);
  } else if (totalLen === 2) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(getX(1), getY(1));
  } else {
    ctx.moveTo(x0, y0);
    for (let i = 1; i < totalLen - 1; i++) {
      const cx = getX(i);
      const cy = getY(i);
      const nx = getX(i + 1);
      const ny = getY(i + 1);
      ctx.quadraticCurveTo(cx, cy, (cx + nx) / 2, (cy + ny) / 2);
    }
    ctx.lineTo(getX(totalLen - 1), getY(totalLen - 1));
  }
  ctx.stroke();

  const dx = Math.max(0, Math.floor(minX - pad));
  const dy = Math.max(0, Math.floor(minY - pad));
  const dr = Math.min(cssW, Math.ceil(maxX + pad));
  const db = Math.min(cssH, Math.ceil(maxY + pad));
  if (dr <= dx || db <= dy) return null;
  return { x: dx, y: dy, w: dr - dx, h: db - dy };
}

const ROTATE_CORNERS = [
  {
    id: "tl",
    label: "Rotate from top-left corner",
    posClass: "-top-9 -left-9",
    cursorBaseDeg: 0,
  },
  {
    id: "tr",
    label: "Rotate from top-right corner",
    posClass: "-top-9 -right-9",
    cursorBaseDeg: 90,
  },
  {
    id: "br",
    label: "Rotate from bottom-right corner",
    posClass: "-bottom-9 -right-9",
    cursorBaseDeg: 180,
  },
  {
    id: "bl",
    label: "Rotate from bottom-left corner",
    posClass: "-bottom-9 -left-9",
    cursorBaseDeg: 270,
  },
] as const;

const rotateCursorCache = new Map<number, string>();

function getRotateCursor(deg: number): string {
  const snapped = ((Math.round(deg / 15) * 15) % 360 + 360) % 360;
  let cached = rotateCursorCache.get(snapped);
  if (!cached) {
    const d =
      "M6.5 16.5 A10 10 0 0 1 16.5 6.5 M4 13.5 L6.5 16.5 L9 13.5 M13.5 4 L16.5 6.5 L13.5 9";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${snapped} 12 12) translate(1.5 1.5)"><path d="${d}" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#18181b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
    cached = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, grab`;
    rotateCursorCache.set(snapped, cached);
  }
  return cached;
}

const UndoIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);

const RedoIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.85"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </svg>
);

const ScrapbookCanvas: React.FC<ScrapbookCanvasProps> = ({
  open,
  onClose,
  onSwitchToNoteView,
  title,
  onTitleChange,
  color,
  colors,
  onColorChange,
  isDark,
  elements,
  savedLayout,
  onSaveLayout,
  onAddElement,
  onUploadImages,
  onUpdateBlock,
  onDeleteElement,
  onDeleteElements,
  onDeleteScrapbook,
  onOpenImageFullscreen,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawOverlayRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const wasOpenRef = useRef(false);

  const [items, setItems] = useState<Record<string, ScrapbookPlacement>>({});
  const [strokes, setStrokes] = useState<ScrapbookStroke[]>([]);
  const [stickies, setStickies] = useState<ScrapbookSticky[]>([]);
  const [connectors, setConnectors] = useState<ScrapbookConnector[]>([]);
  const [toolMode, setToolMode] = useState<ToolMode>("select");
  const [selectedInkIndex, setSelectedInkIndex] = useState(0);
  const [sizeIndex, setSizeIndex] = useState(1);
  const [viewport, setViewport] = useState<ScrapbookViewport>({
    x: 0,
    y: 0,
    zoom: 1,
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const selectedKeysRef = useRef<Set<string>>(new Set());
  const [connectFromKey, setConnectFromKey] = useState<string | null>(null);
  const [selectedConnectorId, setSelectedConnectorId] = useState<string | null>(
    null
  );
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [itemSizes, setItemSizes] = useState<
    Record<string, { w: number; h: number }>
  >({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [activeDragKey, setActiveDragKey] = useState<string | null>(null);
  const [activeRotateKey, setActiveRotateKey] = useState<string | null>(null);
  const [activeScaleKey, setActiveScaleKey] = useState<string | null>(null);
  const activeWrapAnchorRef = useRef<{
    key: string;
    anchorWorldX: number;
    anchorWorldY: number;
    ax: 0.5 | -0.5;
    ay: 0.5 | -0.5;
    cos: number;
    sin: number;
  } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [prettifiedKey, setPrettifiedKey] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragCounterRef = useRef(0);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showDots, setShowDots] = useState(true);
  const showDotsRef = useRef(true);
  const colorButtonRef = useRef<HTMLButtonElement | null>(null);
  const colorPopoverRef = useRef<HTMLDivElement | null>(null);
  const deleteButtonRef = useRef<HTMLButtonElement | null>(null);
  const [promptMode, setPromptMode] = useState<QuickPromptMode>(null);
  const [promptValue, setPromptValue] = useState("");
  const [promptError, setPromptError] = useState("");
  const [draftText, setDraftText] = useState<DraftFreeformText | null>(null);
  const draftTextRef = useRef<DraftFreeformText | null>(null);
  const draftTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingDraftPlacementRef = useRef<{
    x: number;
    y: number;
    w: number;
    z: number;
    prevKeys: Set<string>;
  } | null>(null);

  useEffect(() => {
    draftTextRef.current = draftText;
  }, [draftText]);

  const itemsRef = useRef(items);
  const strokesRef = useRef(strokes);
  const stickiesRef = useRef(stickies);
  const connectorsRef = useRef(connectors);
  const pendingDuplicatePlacementRef = useRef<{
    x: number;
    y: number;
    w: number;
    h?: number;
    z: number;
    rotation?: number;
    scale?: number;
    fixedW?: boolean;
    align?: "left" | "center" | "right";
    bold?: boolean;
    textColor?: string;
    highlight?: string;
    prevKeys: Set<string>;
  } | null>(null);
  const activeStrokeRef = useRef<ScrapbookStroke | null>(null);
  const activePenPointerIdRef = useRef<number | null>(null);
  const canvasDirtyRectRef = useRef<DirtyRect | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 1,
    height: 1,
    dpr: 1,
  });
  const pendingCanvasClearRef = useRef(false);
  const viewportRef = useRef(viewport);
  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [prevOpen, setPrevOpen] = useState(false);
  const [enteringKeys, setEnteringKeys] = useState<Set<string>>(() => new Set());
  const markEnteringKeys = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    setEnteringKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    window.setTimeout(() => {
      setEnteringKeys((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Set(prev);
        for (const k of keys) {
          if (next.delete(k)) changed = true;
        }
        return changed ? next : prev;
      });
    }, 420);
  }, []);
  const isCompactViewport = useSyncExternalStore(
    (cb) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mq = window.matchMedia("(max-width: 900px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(max-width: 900px)").matches),
    () => false
  );
  const pendingInitialFitRef = useRef(false);
  const pendingSpawnRef = useRef<{
    kind: ScrapbookElement["kind"];
    prevKeys: Set<string>;
    autoEdit?: boolean;
    at?: { x: number; y: number };
  } | null>(null);
  const spawnCountRef = useRef(0);

  // Track active touch points for mobile two-finger pinch zoom & pan
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startMidWorldX: number;
    startMidWorldY: number;
  } | null>(null);

  const allElements = useMemo<ScrapbookElement[]>(() => {
    if (stickies.length === 0) return elements;
    const stickyEls: ScrapbookElement[] = stickies.map((s) => ({
      key: `sticky:${s.id}`,
      kind: "sticky",
      id: s.id,
      text: s.text,
      color: s.color,
    }));
    return [...elements, ...stickyEls];
  }, [elements, stickies]);

  const setSingleSelection = useCallback((key: string | null) => {
    setSelectedConnectorId(null);
    setSelectedKey(key);
    const next = key ? new Set([key]) : new Set<string>();
    selectedKeysRef.current = next;
    setSelectedKeys(next);
  }, []);

  const setMultiSelection = useCallback((keys: Set<string>) => {
    setSelectedConnectorId(null);
    const copy = new Set(keys);
    selectedKeysRef.current = copy;
    setSelectedKeys(copy);
    if (copy.size === 1) {
      setSelectedKey(Array.from(copy)[0]);
    } else {
      setSelectedKey(null);
    }
  }, []);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  useEffect(() => {
    stickiesRef.current = stickies;
  }, [stickies]);

  useEffect(() => {
    connectorsRef.current = connectors;
  }, [connectors]);

  useEffect(() => {
    selectedKeysRef.current = selectedKeys;
  }, [selectedKeys]);

  // Keep measured card dimensions in React state when connectors are present so SVG arrowheads hug card edges
  const hasConnectors = connectors.length > 0;
  useEffect(() => {
    if (!open || !hasConnectors) return;
    const raf = requestAnimationFrame(() => {
      let changed = false;
      const next: Record<string, { w: number; h: number }> = {};
      for (const [k, el] of itemRefs.current.entries()) {
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        if (w > 0 && h > 0) {
          next[k] = { w, h };
        }
      }
      setItemSizes((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (prevKeys.length !== nextKeys.length) {
          changed = true;
        } else {
          for (const k of nextKeys) {
            const p = prev[k];
            const n = next[k];
            if (!p || Math.abs(p.w - n.w) > 1 || Math.abs(p.h - n.h) > 1) {
              changed = true;
              break;
            }
          }
        }
        return changed ? next : prev;
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [open, hasConnectors, items, allElements]);

  useEffect(() => {
    viewportRef.current = viewport;
  }, [viewport]);

  useEffect(() => {
    showDotsRef.current = showDots;
  }, [showDots]);

  // Suppress native link/button click immediately following a real drag
  const suppressNextClickRef = useRef(false);

  const cloneItems = (
    src: Record<string, ScrapbookPlacement>
  ): Record<string, ScrapbookPlacement> => {
    const out: Record<string, ScrapbookPlacement> = {};
    for (const [k, v] of Object.entries(src)) {
      out[k] = { ...v };
    }
    return out;
  };

  const cloneStrokes = (src: ScrapbookStroke[]): ScrapbookStroke[] =>
    src.map((s) => ({
      ...s,
      points: s.points.map(([x, y]) => [x, y] as [number, number]),
    }));

  const cloneStickies = (src: ScrapbookSticky[]): ScrapbookSticky[] =>
    src.map((s) => ({ ...s }));

  const cloneConnectors = (src: ScrapbookConnector[]): ScrapbookConnector[] =>
    src.map((c) => ({ ...c }));

  const captureSnapshot = useCallback(
    (
      srcItems?: Record<string, ScrapbookPlacement>,
      srcStrokes?: ScrapbookStroke[],
      srcStickies?: ScrapbookSticky[],
      srcConnectors?: ScrapbookConnector[]
    ): HistorySnapshot => ({
      items: cloneItems(srcItems ?? itemsRef.current),
      strokes: cloneStrokes(srcStrokes ?? strokesRef.current),
      stickies: cloneStickies(srcStickies ?? stickiesRef.current),
      connectors: cloneConnectors(srcConnectors ?? connectorsRef.current),
    }),
    []
  );

  const syncHistoryState = useCallback(() => {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }, []);

  const pushUndo = useCallback(
    (
      snapshot: Record<string, ScrapbookPlacement> | HistorySnapshot,
      strokesOverride?: ScrapbookStroke[]
    ) => {
      const isHistorySnapshot = (
        val: Record<string, ScrapbookPlacement> | HistorySnapshot
      ): val is HistorySnapshot =>
        "items" in val &&
        "strokes" in val &&
        Array.isArray((val as HistorySnapshot).strokes);
      const entry: HistorySnapshot = isHistorySnapshot(snapshot)
        ? {
            items: cloneItems(snapshot.items),
            strokes: cloneStrokes(snapshot.strokes),
            stickies: cloneStickies(snapshot.stickies ?? stickiesRef.current),
            connectors: cloneConnectors(
              snapshot.connectors ?? connectorsRef.current
            ),
            ...(snapshot.onUndo ? { onUndo: snapshot.onUndo } : {}),
            ...(snapshot.onRedo ? { onRedo: snapshot.onRedo } : {}),
          }
        : {
            items: cloneItems(snapshot),
            strokes: cloneStrokes(strokesOverride ?? strokesRef.current),
            stickies: cloneStickies(stickiesRef.current),
            connectors: cloneConnectors(connectorsRef.current),
          };
      undoStackRef.current = [...undoStackRef.current.slice(-29), entry];
      redoStackRef.current = [];
      syncHistoryState();
    },
    [syncHistoryState]
  );

  const commitLayout = useCallback(
    (
      nextItems: Record<string, ScrapbookPlacement>,
      nextViewport?: ScrapbookViewport,
      nextStrokes?: ScrapbookStroke[],
      nextShowDots?: boolean,
      nextStickies?: ScrapbookSticky[],
      nextConnectors?: ScrapbookConnector[]
    ) => {
      const vp = nextViewport ?? viewportRef.current;
      const strokeList = nextStrokes ?? strokesRef.current;
      const stickyList = nextStickies ?? stickiesRef.current;
      const connectorList = nextConnectors ?? connectorsRef.current;
      const gridVisible = nextShowDots ?? showDotsRef.current;
      onSaveLayout({
        version: 1,
        viewport: {
          x: round1(vp.x),
          y: round1(vp.y),
          zoom: Math.round(vp.zoom * 1000) / 1000,
        },
        items: nextItems,
        ...(strokeList.length > 0 ? { strokes: strokeList } : {}),
        ...(stickyList.length > 0 ? { stickies: stickyList } : {}),
        ...(connectorList.length > 0 ? { connectors: connectorList } : {}),
        ...(gridVisible === false ? { showGrid: false } : {}),
      });
    },
    [onSaveLayout]
  );

  const fitToScreen = useCallback(
    (targetItems?: Record<string, ScrapbookPlacement>) => {
      const map = targetItems ?? itemsRef.current;
      const strokeList = strokesRef.current;
      const stage = stageRef.current;
      const vw =
        stage?.clientWidth ??
        (typeof window !== "undefined" ? window.innerWidth : 1024);
      const vh =
        stage?.clientHeight ??
        (typeof window !== "undefined" ? window.innerHeight : 768);

      const keys = Object.keys(map);
      if (keys.length === 0 && strokeList.length === 0) {
        const nextVp = { x: vw / 2, y: vh / 2, zoom: 1 };
        viewportRef.current = nextVp;
        setViewport(nextVp);
        return;
      }

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const key of keys) {
        const p = map[key];
        const domEl = itemRefs.current.get(key);
        const measuredW = domEl && domEl.offsetWidth > 0 ? domEl.offsetWidth : p.w;
        const measuredH = domEl && domEl.offsetHeight > 0 ? domEl.offsetHeight : 180;
        const rot = ((p.rotation ?? 0) * Math.PI) / 180;
        if (rot !== 0) {
          const cx = p.x + measuredW / 2;
          const cy = p.y + measuredH / 2;
          const absCos = Math.abs(Math.cos(rot));
          const absSin = Math.abs(Math.sin(rot));
          const effW = measuredW * absCos + measuredH * absSin;
          const effH = measuredW * absSin + measuredH * absCos;
          minX = Math.min(minX, cx - effW / 2);
          minY = Math.min(minY, cy - effH / 2);
          maxX = Math.max(maxX, cx + effW / 2);
          maxY = Math.max(maxY, cy + effH / 2);
        } else {
          minX = Math.min(minX, p.x);
          minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x + measuredW);
          maxY = Math.max(maxY, p.y + Math.max(measuredH, 40));
        }
      }

      for (const s of strokeList) {
        const pad = Math.max(4, s.size / 2);
        for (const [x, y] of s.points) {
          minX = Math.min(minX, x - pad);
          minY = Math.min(minY, y - pad);
          maxX = Math.max(maxX, x + pad);
          maxY = Math.max(maxY, y + pad);
        }
      }

      if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
        const nextVp = { x: vw / 2, y: vh / 2, zoom: 1 };
        viewportRef.current = nextVp;
        setViewport(nextVp);
        return;
      }

      const contentW = Math.max(100, maxX - minX);
      const contentH = Math.max(100, maxY - minY);
      const padX = vw < 640 ? 28 : 96;
      const padY = vw < 640 ? 110 : 120;
      const fitZoom = clampZoom(
        Math.min((vw - padX * 2) / contentW, (vh - padY * 2) / contentH, 1.05)
      );

      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;
      const nextVp: ScrapbookViewport = {
        x: round1(vw / 2 - centerX * fitZoom),
        y: round1(vh / 2 - centerY * fitZoom),
        zoom: Math.round(fitZoom * 1000) / 1000,
      };
      viewportRef.current = nextVp;
      setViewport(nextVp);
    },
    []
  );

  // Reset state synchronously on open transition (avoids effect cascading renders)
  if (open && !prevOpen) {
    setPrevOpen(true);
    setCanUndo(false);
    setCanRedo(false);
    setSelectedKey(null);
    setSelectedKeys(new Set());
    setConnectFromKey(null);
    setSelectedConnectorId(null);
    setSnapGuides([]);
    setMarquee(null);
    setEditingKey(null);
    setActiveDragKey(null);
    setIsPanning(false);
    setColorMenuOpen(false);
    setConfirmDelete(false);
    setPromptMode(null);
    setPromptValue("");
    setPromptError("");
    setDraftText(null);

    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const initialStickies = savedLayout?.stickies ?? [];
    const combinedElements: ScrapbookElement[] = [
      ...elements,
      ...initialStickies.map(
        (s): ScrapbookElement => ({
          key: `sticky:${s.id}`,
          kind: "sticky",
          id: s.id,
          text: s.text,
          color: s.color,
        })
      ),
    ];
    const reconciled = reconcileScrapbookLayout(combinedElements, savedLayout, vw);
    setItems(reconciled.items);
    setStrokes(savedLayout?.strokes ?? []);
    setStickies(initialStickies);
    setConnectors(savedLayout?.connectors ?? []);
    setShowDots(savedLayout?.showGrid !== false);
    setToolMode("select");
    setViewport(savedLayout?.viewport ?? { x: vw / 2, y: vh / 2, zoom: 1 });
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      undoStackRef.current = [];
      redoStackRef.current = [];
      touchPointersRef.current.clear();
      pinchStateRef.current = null;
      pendingSpawnRef.current = null;
      spawnCountRef.current = 0;
      pendingInitialFitRef.current = !savedLayout?.viewport;

      if (pendingInitialFitRef.current) {
        pendingInitialFitRef.current = false;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            fitToScreen(itemsRef.current);
          });
        });
      }
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
    }
  }, [open, savedLayout, fitToScreen]);

  // Close color palette when clicking outside
  useEffect(() => {
    if (!colorMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        colorButtonRef.current?.contains(target) ||
        colorPopoverRef.current?.contains(target)
      ) {
        return;
      }
      setColorMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [colorMenuOpen]);

  // Auto-dismiss delete confirmation after 3.5s or clicking outside
  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(false), 3500);
    const handlePointerDown = (e: PointerEvent) => {
      if (deleteButtonRef.current?.contains(e.target as Node)) return;
      setConfirmDelete(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [confirmDelete]);

  // Focus quick-prompt input when opened
  useEffect(() => {
    if (!promptMode) return;
    const raf = requestAnimationFrame(() => {
      promptInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [promptMode]);

  // Auto-focus the Apple Freeform-style draft text box when spawned
  const hasDraftText = Boolean(draftText);
  useEffect(() => {
    if (!hasDraftText) return;
    const raf = requestAnimationFrame(() => {
      const el = draftTextareaRef.current;
      if (el) {
        el.focus();
        el.style.height = "auto";
        el.style.height = `${Math.max(40, el.scrollHeight)}px`;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [hasDraftText]);

  const estimateCardHeight = useCallback((kind: ScrapbookElement["kind"]): number => {
    switch (kind) {
      case "image":
        return 240;
      case "flight":
        return 210;
      case "map":
        return 224;
      case "table":
        return 170;
      case "code":
        return 140;
      case "checklist":
        return 104;
      case "link":
        return 92;
      case "sticky":
        return 200;
      case "text":
      default:
        return 56;
    }
  }, []);

  const findOpenWorldSpot = useCallback(
    (
      w: number,
      estH: number,
      extraOccupied: Array<{ x: number; y: number; w: number; h: number }> = []
    ): { x: number; y: number; needsPan: boolean } => {
      const stage = stageRef.current;
      const vw = stage?.clientWidth ?? 1024;
      const vh = stage?.clientHeight ?? 768;
      const vp = viewportRef.current;
      const pad = 22;

      const occupied: Array<{ x: number; y: number; w: number; h: number }> = [
        ...extraOccupied,
      ];
      let maxBottom = -Infinity;
      let minLeft = Infinity;
      for (const [key, p] of Object.entries(itemsRef.current)) {
        const domEl = itemRefs.current.get(key);
        const h = domEl ? domEl.offsetHeight : 160;
        occupied.push({ x: p.x, y: p.y, w: p.w, h });
        maxBottom = Math.max(maxBottom, p.y + h);
        minLeft = Math.min(minLeft, p.x);
      }

      const overlaps = (cx: number, cy: number): boolean =>
        occupied.some(
          (r) =>
            cx < r.x + r.w + pad &&
            cx + w + pad > r.x &&
            cy < r.y + r.h + pad &&
            cy + estH + pad > r.y
        );

      const baseCX = (vw / 2 - vp.x) / vp.zoom - w / 2;
      const baseCY = (vh / 2 - vp.y) / vp.zoom - estH / 2;

      if (!overlaps(baseCX, baseCY)) {
        return { x: round1(baseCX), y: round1(baseCY), needsPan: false };
      }

      const minVisX = (24 - vp.x) / vp.zoom;
      const maxVisX = (vw - 24 - vp.x) / vp.zoom - w;
      const minVisY = (84 - vp.y) / vp.zoom;
      const maxVisY = (vh - 96 - vp.y) / vp.zoom - estH;

      // Scan expanding rings of candidate spots inside the current visible viewport
      const stepX = Math.max(88, Math.round(w * 0.48));
      const stepY = Math.max(68, Math.round(estH * 0.55));
      for (let ring = 1; ring <= 4; ring++) {
        for (let oy = -ring; oy <= ring; oy++) {
          for (let ox = -ring; ox <= ring; ox++) {
            if (Math.abs(ox) !== ring && Math.abs(oy) !== ring) continue;
            const cx = baseCX + ox * stepX;
            const cy = baseCY + oy * stepY;
            if (
              cx >= minVisX &&
              cx <= maxVisX &&
              cy >= minVisY &&
              cy <= maxVisY &&
              !overlaps(cx, cy)
            ) {
              return { x: round1(cx), y: round1(cy), needsPan: false };
            }
          }
        }
      }

      // Viewport is full — place cleanly below existing content and pan to show it
      const fallbackX = Number.isFinite(minLeft) ? minLeft : baseCX;
      const fallbackY = Number.isFinite(maxBottom) ? maxBottom + 32 : baseCY;
      return {
        x: round1(fallbackX),
        y: round1(fallbackY),
        needsPan: true,
      };
    },
    []
  );

  // Reconcile newly added or deleted elements cleanly in open canvas space
  const elementKeysSignature = useMemo(
    () => allElements.map((e) => e.key).join("|"),
    [allElements]
  );

  useEffect(() => {
    if (!open || !wasOpenRef.current) return;
    const currentKeys = Object.keys(itemsRef.current);
    const needed = allElements.map((e) => e.key);
    const matches =
      currentKeys.length === needed.length &&
      needed.every((k) => Boolean(itemsRef.current[k]));
    if (matches) return;

    const pendingDup = pendingDuplicatePlacementRef.current;
    if (pendingDup) {
      const added = allElements.filter((e) => !pendingDup.prevKeys.has(e.key));
      if (added.length > 0) {
        pendingDuplicatePlacementRef.current = null;
        const nextItems = cloneItems(itemsRef.current);
        const neededSet = new Set(needed);
        for (const k of Object.keys(nextItems)) {
          if (!neededSet.has(k)) delete nextItems[k];
        }
        const firstAdded = added[0];
        nextItems[firstAdded.key] = {
          x: pendingDup.x,
          y: pendingDup.y,
          w: pendingDup.w,
          ...(pendingDup.h !== undefined ? { h: pendingDup.h } : {}),
          z: pendingDup.z,
          ...(pendingDup.rotation !== undefined
            ? { rotation: pendingDup.rotation }
            : {}),
          ...(pendingDup.scale !== undefined ? { scale: pendingDup.scale } : {}),
          ...(pendingDup.fixedW === true ? { fixedW: true } : {}),
          ...(pendingDup.align ? { align: pendingDup.align } : {}),
          ...(pendingDup.bold === true ? { bold: true } : {}),
          ...(pendingDup.textColor ? { textColor: pendingDup.textColor } : {}),
          ...(pendingDup.highlight ? { highlight: pendingDup.highlight } : {}),
        };
        itemsRef.current = nextItems;
        setItems(nextItems);
        commitLayout(nextItems);
        setSingleSelection(firstAdded.key);
        markEnteringKeys([firstAdded.key]);
        return;
      }
    }

    const pendingDraft = pendingDraftPlacementRef.current;
    if (pendingDraft) {
      const added = allElements.filter((e) => !pendingDraft.prevKeys.has(e.key));
      if (added.length > 0) {
        pendingDraftPlacementRef.current = null;
        const nextItems = cloneItems(itemsRef.current);
        const neededSet = new Set(needed);
        for (const k of Object.keys(nextItems)) {
          if (!neededSet.has(k)) delete nextItems[k];
        }
        const firstAdded = added[0];
        nextItems[firstAdded.key] = {
          x: pendingDraft.x,
          y: pendingDraft.y,
          w: pendingDraft.w,
          z: pendingDraft.z,
        };
        itemsRef.current = nextItems;
        setItems(nextItems);
        commitLayout(nextItems);
        setSingleSelection(firstAdded.key);
        return;
      }
    }

    const pending = pendingSpawnRef.current;
    if (pending) {
      const added = allElements.filter((e) => !pending.prevKeys.has(e.key));
      if (added.length > 0) {
        pendingSpawnRef.current = null;
        const stage = stageRef.current;
        const vw = stage?.clientWidth ?? 1024;
        const vh = stage?.clientHeight ?? 768;
        const vp = viewportRef.current;
        const centerWorldX =
          pending.at?.x ?? (vw / 2 - vp.x) / vp.zoom;
        const centerWorldY =
          pending.at?.y ?? (vh / 2 - vp.y) / vp.zoom;

        const nextItems = cloneItems(itemsRef.current);
        // Remove keys that no longer exist
        const neededSet = new Set(needed);
        for (const k of Object.keys(nextItems)) {
          if (!neededSet.has(k)) delete nextItems[k];
        }

        let maxZ = 0;
        for (const v of Object.values(nextItems)) {
          if (v.z > maxZ) maxZ = v.z;
        }

        let lastAddedKey: string | null = null;
        let lastPlacedRect: { x: number; y: number; w: number; h: number } | null =
          null;
        let shouldPanToLast = false;
        const newlyPlacedRects: Array<{ x: number; y: number; w: number; h: number }> =
          [];

        added.forEach((el, idx) => {
          const w = getDefaultElementWidth(el.kind);
          const estH = estimateCardHeight(el.kind);
          maxZ += 1;

          if (pending.at) {
            const stagger = idx * 24;
            const px = round1(centerWorldX - w / 2 + stagger);
            const py = round1(centerWorldY - 40 + stagger);
            nextItems[el.key] = { x: px, y: py, w, z: maxZ };
            lastPlacedRect = { x: px, y: py, w, h: estH };
          } else {
            const spot = findOpenWorldSpot(w, estH, newlyPlacedRects);
            nextItems[el.key] = { x: spot.x, y: spot.y, w, z: maxZ };
            newlyPlacedRects.push({ x: spot.x, y: spot.y, w, h: estH });
            lastPlacedRect = { x: spot.x, y: spot.y, w, h: estH };
            if (spot.needsPan) shouldPanToLast = true;
          }
          lastAddedKey = el.key;
        });
        spawnCountRef.current += added.length;

        let nextVp: ScrapbookViewport | undefined;
        if (shouldPanToLast && lastPlacedRect) {
          const r = lastPlacedRect as { x: number; y: number; w: number; h: number };
          nextVp = {
            x: round1(vw / 2 - (r.x + r.w / 2) * vp.zoom),
            y: round1(vh / 2 - (r.y + r.h / 2) * vp.zoom),
            zoom: vp.zoom,
          };
          viewportRef.current = nextVp;
          setViewport(nextVp);
        }

        itemsRef.current = nextItems;
        setItems(nextItems);
        commitLayout(nextItems, nextVp);
        markEnteringKeys(added.map((el) => el.key));
        if (lastAddedKey) {
          setSingleSelection(lastAddedKey);
          if (pending.autoEdit) {
            setEditingKey(lastAddedKey);
          }
        }
        return;
      }
    }

    const vw = stageRef.current?.clientWidth ?? 1024;
    const reconciled = reconcileScrapbookLayout(
      allElements,
      {
        version: 1,
        viewport: viewportRef.current,
        items: itemsRef.current,
        strokes: strokesRef.current,
        stickies: stickiesRef.current,
        connectors: connectorsRef.current,
        ...(showDotsRef.current === false ? { showGrid: false } : {}),
      },
      vw
    );
    itemsRef.current = reconciled.items;
    setItems(reconciled.items);
    commitLayout(reconciled.items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elementKeysSignature, open]);

  const commitDraftText = useCallback(() => {
    const draft = draftTextRef.current;
    if (!draft) return;
    draftTextRef.current = null;
    setDraftText(null);
    const trimmed = draft.value.replace(/\s+$/, "");
    if (!trimmed.trim()) return;

    pendingDraftPlacementRef.current = {
      x: draft.x,
      y: draft.y,
      w: draft.w,
      z: draft.z,
      prevKeys: new Set(elements.map((e) => e.key)),
    };
    onAddElement({ kind: "text", text: trimmed });
    triggerHaptic("light");
  }, [elements, onAddElement]);

  const spawnFreeformText = useCallback(
    (atWorld?: { x: number; y: number }) => {
      if (draftTextRef.current) {
        commitDraftText();
      }
      setPromptMode(null);
      setColorMenuOpen(false);
      setSelectedKey(null);
      setEditingKey(null);

      const stage = stageRef.current;
      const vw = stage?.clientWidth ?? 1024;
      const vh = stage?.clientHeight ?? 768;
      const vp = viewportRef.current;
      const w = 260;
      const estH = 56;

      let spawnX: number;
      let spawnY: number;

      if (atWorld) {
        spawnX = atWorld.x - 16;
        spawnY = atWorld.y - 20;
      } else {
        const spot = findOpenWorldSpot(w, estH);
        spawnX = spot.x;
        spawnY = spot.y;
        if (spot.needsPan) {
          const nextVp: ScrapbookViewport = {
            x: round1(vw / 2 - (spot.x + w / 2) * vp.zoom),
            y: round1(vh / 2 - (spot.y + estH / 2) * vp.zoom),
            zoom: vp.zoom,
          };
          viewportRef.current = nextVp;
          setViewport(nextVp);
        }
        spawnCountRef.current += 1;
      }

      let maxZ = 0;
      for (const v of Object.values(itemsRef.current)) {
        if (v.z > maxZ) maxZ = v.z;
      }

      setDraftText({
        x: round1(spawnX),
        y: round1(spawnY),
        w,
        z: maxZ + 100,
        value: "",
      });
      triggerHaptic("light");
    },
    [commitDraftText, findOpenWorldSpot]
  );

  const handleDeleteClick = () => {
    if (!onDeleteScrapbook) return;
    if (!confirmDelete) {
      triggerHaptic("warning");
      setConfirmDelete(true);
      return;
    }
    setConfirmDelete(false);
    onDeleteScrapbook();
  };

  const handleClose = useCallback(() => {
    if (draftTextRef.current) {
      commitDraftText();
    }
    setPromptMode(null);
    setEditingKey(null);
    if (Object.keys(itemsRef.current).length > 0) {
      commitLayout(itemsRef.current, viewportRef.current);
    }
    onClose();
  }, [commitDraftText, commitLayout, onClose]);

  const handleSwitchToNote = useCallback(() => {
    if (draftTextRef.current) {
      commitDraftText();
    }
    setPromptMode(null);
    setEditingKey(null);
    if (Object.keys(itemsRef.current).length > 0) {
      commitLayout(itemsRef.current, viewportRef.current);
    }
    onSwitchToNoteView();
  }, [commitDraftText, commitLayout, onSwitchToNoteView]);

  const queueAddElement = useCallback(
    (
      action: ScrapbookAddAction,
      autoEdit = false,
      at?: { x: number; y: number }
    ) => {
      pendingSpawnRef.current = {
        kind: action.kind === "imageUrl" ? "image" : action.kind,
        prevKeys: new Set(elements.map((e) => e.key)),
        autoEdit,
        at,
      };
      onAddElement(action);
      triggerHaptic("light");
    },
    [elements, onAddElement]
  );

  const ingestDataTransfer = useCallback(
    (data: DataTransfer | null, at?: { x: number; y: number }): boolean => {
      if (!data) return false;

      // 1. Image files from clipboard or dragged from disk / iPad Photos / phone
      const imageFiles: File[] = [];
      if (data.items && data.items.length > 0) {
        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) imageFiles.push(file);
          }
        }
      }
      if (imageFiles.length === 0 && data.files && data.files.length > 0) {
        for (let i = 0; i < data.files.length; i++) {
          const file = data.files[i];
          if (file.type.startsWith("image/")) {
            imageFiles.push(file);
          }
        }
      }
      if (imageFiles.length > 0) {
        pendingSpawnRef.current = {
          kind: "image",
          prevKeys: new Set(elements.map((el) => el.key)),
          at,
        };
        onUploadImages(imageFiles);
        triggerHaptic("light");
        return true;
      }

      // 2. HTML / Markdown / TSV table
      const table = parseTableFromClipboard(data);
      if (table) {
        queueAddElement({ kind: "table", table }, false, at);
        return true;
      }

      // 3. Dragged/copied web image via HTML <img>
      const htmlImgSrc = extractImageSrcFromHtml(data.getData("text/html"));
      const plainRaw = data.getData("text/plain")?.trim() ?? "";
      const uriListRaw = data.getData("text/uri-list")?.trim() ?? "";
      const firstUri = uriListRaw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l && !l.startsWith("#"));

      if (htmlImgSrc && (!plainRaw || isImageUrlString(plainRaw) || plainRaw === htmlImgSrc)) {
        queueAddElement({ kind: "imageUrl", url: htmlImgSrc }, false, at);
        return true;
      }

      const candidateUrl = firstUri || (!/\s/.test(plainRaw) ? plainRaw : "");
      if (candidateUrl) {
        if (isImageUrlString(candidateUrl)) {
          queueAddElement({ kind: "imageUrl", url: candidateUrl }, false, at);
          return true;
        }
        const normalized = normalizeHttpUrl(candidateUrl);
        if (
          (/^https?:\/\//i.test(candidateUrl) || /^www\./i.test(candidateUrl)) &&
          isValidHttpUrl(normalized)
        ) {
          if (isGoogleMapsUrl(normalized)) {
            queueAddElement({ kind: "map", url: normalized }, false, at);
          } else {
            queueAddElement({ kind: "link", url: normalized }, false, at);
          }
          return true;
        }
      }

      if (!plainRaw) {
        if (htmlImgSrc) {
          queueAddElement({ kind: "imageUrl", url: htmlImgSrc }, false, at);
          return true;
        }
        return false;
      }

      // 4. Code snippet detection
      const detectedCode = detectCodeSnippetFromPaste(plainRaw);
      if (detectedCode) {
        queueAddElement(
          {
            kind: "code",
            language: detectedCode.language,
            code: detectedCode.code,
          },
          false,
          at
        );
        return true;
      }

      // 5. Fallback: plain text as Apple Freeform frameless text
      queueAddElement({ kind: "text", text: plainRaw }, false, at);
      return true;
    },
    [elements, onUploadImages, queueAddElement]
  );

  // Global paste (Ctrl+V / Cmd+V) when Scrapbook is open and not typing inside an input
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const active = document.activeElement;
      const inInput =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);
      if (inInput) return;

      if (ingestDataTransfer(e.clipboardData)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("paste", onPaste, true);
    return () => window.removeEventListener("paste", onPaste, true);
  }, [open, ingestDataTransfer]);

  const handleStageDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (!isDragOver) setIsDragOver(true);
  };

  const handleStageDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = "copy";
    }
    if (!isDragOver) setIsDragOver(true);
  };

  const handleStageDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleStageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragOver(false);

    const stage = stageRef.current;
    let at: { x: number; y: number } | undefined;
    if (stage) {
      const rect = stage.getBoundingClientRect();
      const vp = viewportRef.current;
      at = {
        x: (e.clientX - rect.left - vp.x) / vp.zoom,
        y: (e.clientY - rect.top - vp.y) / vp.zoom,
      };
    }

    ingestDataTransfer(e.dataTransfer, at);
  };

  const handleTriggerFileUpload = useCallback(() => {
    setPromptMode(null);
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      pendingSpawnRef.current = {
        kind: "image",
        prevKeys: new Set(elements.map((el) => el.key)),
      };
      onUploadImages(files);
    }
    e.target.value = "";
  };

  const openQuickPrompt = (mode: Exclude<QuickPromptMode, null>) => {
    setPromptMode(mode);
    setPromptValue("");
    setPromptError("");
  };

  const handleSubmitPrompt = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!promptMode) return;
    const raw = promptValue.trim();
    if (!raw) {
      setPromptError("Paste a URL first.");
      return;
    }

    const normalized = normalizeHttpUrl(raw);
    if (!isValidHttpUrl(normalized)) {
      setPromptError("Please enter a valid http(s) URL.");
      return;
    }

    if (promptMode === "map") {
      if (!isGoogleMapsUrl(normalized)) {
        setPromptError("Please paste a Google Maps link.");
        return;
      }
      queueAddElement({ kind: "map", url: normalized });
    } else if (promptMode === "link") {
      if (isGoogleMapsUrl(normalized)) {
        queueAddElement({ kind: "map", url: normalized });
      } else {
        queueAddElement({ kind: "link", url: normalized });
      }
    }

    setPromptMode(null);
    setPromptValue("");
    setPromptError("");
  };

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    const currentSnap = captureSnapshot();
    redoStackRef.current = [
      ...redoStackRef.current.slice(-29),
      {
        ...currentSnap,
        ...(prev.onRedo ? { onRedo: prev.onRedo } : {}),
        ...(prev.onUndo ? { onUndo: prev.onUndo } : {}),
      },
    ];
    prev.onUndo?.();
    itemsRef.current = prev.items;
    strokesRef.current = prev.strokes;
    stickiesRef.current = prev.stickies;
    connectorsRef.current = prev.connectors;
    setItems(prev.items);
    setStrokes(prev.strokes);
    setStickies(prev.stickies);
    setConnectors(prev.connectors);
    commitLayout(
      prev.items,
      undefined,
      prev.strokes,
      undefined,
      prev.stickies,
      prev.connectors
    );
    syncHistoryState();
    triggerHaptic("light");
  }, [captureSnapshot, commitLayout, syncHistoryState]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    const currentSnap = captureSnapshot();
    undoStackRef.current = [
      ...undoStackRef.current.slice(-29),
      {
        ...currentSnap,
        ...(next.onUndo ? { onUndo: next.onUndo } : {}),
        ...(next.onRedo ? { onRedo: next.onRedo } : {}),
      },
    ];
    next.onRedo?.();
    itemsRef.current = next.items;
    strokesRef.current = next.strokes;
    stickiesRef.current = next.stickies;
    connectorsRef.current = next.connectors;
    setItems(next.items);
    setStrokes(next.strokes);
    setStickies(next.stickies);
    setConnectors(next.connectors);
    commitLayout(
      next.items,
      undefined,
      next.strokes,
      undefined,
      next.stickies,
      next.connectors
    );
    syncHistoryState();
    triggerHaptic("light");
  }, [captureSnapshot, commitLayout, syncHistoryState]);

  const handleDeleteElementsWithUndo = useCallback(
    (targetEls: ScrapbookElement[]) => {
      const unlocked = targetEls.filter(
        (el) => !itemsRef.current[el.key]?.locked
      );
      if (unlocked.length === 0) return;

      const preSnap = captureSnapshot();
      const removedKeys = new Set(unlocked.map((el) => el.key));
      const removedStickyIds = new Set(
        unlocked.filter((el) => el.kind === "sticky").map((el) => el.id)
      );
      const nonSticky = unlocked.filter((el) => el.kind !== "sticky");

      const nextStickies =
        removedStickyIds.size > 0
          ? stickiesRef.current.filter((s) => !removedStickyIds.has(s.id))
          : stickiesRef.current;
      const nextConnectors = connectorsRef.current.filter(
        (c) => !removedKeys.has(c.fromKey) && !removedKeys.has(c.toKey)
      );
      const nextItems = cloneItems(itemsRef.current);
      for (const k of removedKeys) {
        delete nextItems[k];
      }

      const contentHistory =
        nonSticky.length > 0 && onDeleteElements
          ? onDeleteElements(nonSticky)
          : undefined;
      if (nonSticky.length > 0 && !onDeleteElements) {
        for (const el of nonSticky) {
          onDeleteElement(el);
        }
      }

      pushUndo({
        ...preSnap,
        ...(contentHistory ? { onUndo: contentHistory.undo, onRedo: contentHistory.redo } : {}),
      });
      itemsRef.current = nextItems;
      stickiesRef.current = nextStickies;
      connectorsRef.current = nextConnectors;
      setItems(nextItems);
      setStickies(nextStickies);
      setConnectors(nextConnectors);
      setSingleSelection(null);
      setEditingKey(null);
      commitLayout(
        nextItems,
        undefined,
        undefined,
        undefined,
        nextStickies,
        nextConnectors
      );
      triggerHaptic("warning");
    },
    [
      captureSnapshot,
      onDeleteElements,
      onDeleteElement,
      pushUndo,
      setSingleSelection,
      commitLayout,
    ]
  );

  const handleDuplicateElement = useCallback(
    (el: ScrapbookElement) => {
      const p = itemsRef.current[el.key];
      if (!p) return;

      let maxZ = 0;
      for (const v of Object.values(itemsRef.current)) {
        if (v.z > maxZ) maxZ = v.z;
      }

      if (el.kind === "sticky") {
        const preSnap = captureSnapshot();
        const newId = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const newKey = `sticky:${newId}`;
        const nextStickies = [
          ...stickiesRef.current,
          { id: newId, text: el.text, color: el.color },
        ];
        const nextItems = {
          ...itemsRef.current,
          [newKey]: {
            ...p,
            x: round1(p.x + 28),
            y: round1(p.y + 28),
            z: maxZ + 1,
            locked: undefined,
          },
        };
        delete nextItems[newKey].locked;
        pushUndo(preSnap);
        stickiesRef.current = nextStickies;
        itemsRef.current = nextItems;
        setStickies(nextStickies);
        setItems(nextItems);
        setSingleSelection(newKey);
        commitLayout(nextItems, undefined, undefined, undefined, nextStickies);
        triggerHaptic("light");
        return;
      }

      pendingDuplicatePlacementRef.current = {
        x: round1(p.x + 28),
        y: round1(p.y + 28),
        w: p.w,
        ...(p.h !== undefined ? { h: p.h } : {}),
        z: maxZ + 1,
        ...(p.rotation !== undefined ? { rotation: p.rotation } : {}),
        ...(p.scale !== undefined ? { scale: p.scale } : {}),
        ...(p.fixedW === true ? { fixedW: true } : {}),
        ...(p.align ? { align: p.align } : {}),
        ...(p.bold === true ? { bold: true } : {}),
        ...(p.textColor ? { textColor: p.textColor } : {}),
        ...(p.highlight ? { highlight: p.highlight } : {}),
        prevKeys: new Set(allElements.map((it) => it.key)),
      };

      switch (el.kind) {
        case "text":
          onAddElement({ kind: "text", text: el.text });
          break;
        case "checklist":
          onAddElement({ kind: "checklist", items: el.items });
          break;
        case "code":
          onAddElement({
            kind: "code",
            language: el.language,
            title: el.title,
            code: el.code,
          });
          break;
        case "table":
          onAddElement({
            kind: "table",
            table: { headers: el.headers, rows: el.rows },
          });
          break;
        case "flight":
          onAddElement({ kind: "flight", data: el.data });
          break;
        case "map":
          onAddElement({ kind: "map", url: el.url });
          break;
        case "link":
          onAddElement({ kind: "link", url: el.url });
          break;
        case "image":
          onAddElement({ kind: "imageUrl", url: el.imageUrl });
          break;
      }
      triggerHaptic("light");
    },
    [
      allElements,
      captureSnapshot,
      onAddElement,
      pushUndo,
      setSingleSelection,
      commitLayout,
    ]
  );

  const handleSpawnSticky = useCallback(() => {
    if (draftTextRef.current) {
      commitDraftText();
    }
    setPromptMode(null);
    setColorMenuOpen(false);
    setToolMode("select");
    setConnectFromKey(null);

    const w = 200;
    const estH = 200;
    const spot = findOpenWorldSpot(w, estH);
    const stage = stageRef.current;
    const vw = stage?.clientWidth ?? 1024;
    const vh = stage?.clientHeight ?? 768;
    const vp = viewportRef.current;

    let maxZ = 0;
    for (const v of Object.values(itemsRef.current)) {
      if (v.z > maxZ) maxZ = v.z;
    }

    const preSnap = captureSnapshot();
    const id = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const key = `sticky:${id}`;
    const stickyColor =
      STICKY_COLORS[stickiesRef.current.length % STICKY_COLORS.length];
    const nextStickies = [
      ...stickiesRef.current,
      { id, text: "", color: stickyColor },
    ];
    const nextItems = {
      ...itemsRef.current,
      [key]: { x: spot.x, y: spot.y, w, z: maxZ + 1 },
    };

    let nextVp: ScrapbookViewport | undefined;
    if (spot.needsPan) {
      nextVp = {
        x: round1(vw / 2 - (spot.x + w / 2) * vp.zoom),
        y: round1(vh / 2 - (spot.y + estH / 2) * vp.zoom),
        zoom: vp.zoom,
      };
      viewportRef.current = nextVp;
      setViewport(nextVp);
    }

    pushUndo(preSnap);
    stickiesRef.current = nextStickies;
    itemsRef.current = nextItems;
    setStickies(nextStickies);
    setItems(nextItems);
    setSingleSelection(key);
    setEditingKey(key);
    commitLayout(nextItems, nextVp, undefined, undefined, nextStickies);
    triggerHaptic("light");
  }, [
    captureSnapshot,
    commitDraftText,
    commitLayout,
    findOpenWorldSpot,
    pushUndo,
    setSingleSelection,
  ]);

  const handleUpdateSticky = useCallback(
    (id: string, patch: Partial<Pick<ScrapbookSticky, "text" | "color">>) => {
      const nextStickies = stickiesRef.current.map((s) =>
        s.id === id ? { ...s, ...patch } : s
      );
      stickiesRef.current = nextStickies;
      setStickies(nextStickies);
      commitLayout(itemsRef.current, undefined, undefined, undefined, nextStickies);
    },
    [commitLayout]
  );

  const handleDeleteConnector = useCallback(
    (connectorId: string) => {
      const preSnap = captureSnapshot();
      const nextConnectors = connectorsRef.current.filter(
        (c) => c.id !== connectorId
      );
      pushUndo(preSnap);
      connectorsRef.current = nextConnectors;
      setConnectors(nextConnectors);
      setSelectedConnectorId((prev) => (prev === connectorId ? null : prev));
      commitLayout(
        itemsRef.current,
        undefined,
        undefined,
        undefined,
        undefined,
        nextConnectors
      );
      triggerHaptic("warning");
    },
    [captureSnapshot, pushUndo, commitLayout]
  );

  const handleToggleConnectorDashed = useCallback(
    (connectorId: string) => {
      const preSnap = captureSnapshot();
      const nextConnectors = connectorsRef.current.map((c) =>
        c.id === connectorId ? { ...c, dashed: !c.dashed } : c
      );
      pushUndo(preSnap);
      connectorsRef.current = nextConnectors;
      setConnectors(nextConnectors);
      commitLayout(
        itemsRef.current,
        undefined,
        undefined,
        undefined,
        undefined,
        nextConnectors
      );
      triggerHaptic("light");
    },
    [captureSnapshot, pushUndo, commitLayout]
  );

  const handleExportPng = useCallback(async () => {
    if (isExporting) return;
    const map = itemsRef.current;
    const strokeList = strokesRef.current;
    const connList = connectorsRef.current;
    const keys = Object.keys(map);
    if (keys.length === 0 && strokeList.length === 0) return;

    setIsExporting(true);
    try {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      const measuredSizes = new Map<string, { w: number; h: number }>();
      for (const key of keys) {
        const p = map[key];
        const domEl = itemRefs.current.get(key);
        const w = domEl && domEl.offsetWidth > 0 ? domEl.offsetWidth : p.w;
        const h = domEl && domEl.offsetHeight > 0 ? domEl.offsetHeight : 140;
        measuredSizes.set(key, { w, h });
        const rot = ((p.rotation ?? 0) * Math.PI) / 180;
        const cx = p.x + w / 2;
        const cy = p.y + h / 2;
        const effW = w * Math.abs(Math.cos(rot)) + h * Math.abs(Math.sin(rot));
        const effH = w * Math.abs(Math.sin(rot)) + h * Math.abs(Math.cos(rot));
        minX = Math.min(minX, cx - effW / 2);
        minY = Math.min(minY, cy - effH / 2);
        maxX = Math.max(maxX, cx + effW / 2);
        maxY = Math.max(maxY, cy + effH / 2);
      }
      for (const s of strokeList) {
        const pad = Math.max(4, s.size / 2);
        for (const [x, y] of s.points) {
          minX = Math.min(minX, x - pad);
          minY = Math.min(minY, y - pad);
          maxX = Math.max(maxX, x + pad);
          maxY = Math.max(maxY, y + pad);
        }
      }

      const margin = 56;
      const contentW = Math.max(200, maxX - minX + margin * 2);
      const contentH = Math.max(200, maxY - minY + margin * 2);
      const scale = Math.min(2, 3200 / Math.max(contentW, contentH));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(contentW * scale);
      canvas.height = Math.round(contentH * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.scale(scale, scale);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, contentW, contentH);

      if (showDotsRef.current) {
        ctx.fillStyle = isDark
          ? "rgba(255,255,255,0.14)"
          : "rgba(28,25,23,0.12)";
        const step = 26;
        for (let gx = step / 2; gx < contentW; gx += step) {
          for (let gy = step / 2; gy < contentH; gy += step) {
            ctx.beginPath();
            ctx.arc(gx, gy, 1.25, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      const ox = -minX + margin;
      const oy = -minY + margin;

      const drawStrokeList = (list: ScrapbookStroke[], alpha: number) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const s of list) {
          if (s.points.length === 0) continue;
          ctx.beginPath();
          ctx.strokeStyle = s.color;
          ctx.lineWidth = s.size;
          ctx.moveTo(s.points[0][0] + ox, s.points[0][1] + oy);
          for (let i = 1; i < s.points.length - 1; i++) {
            const [x, y] = s.points[i];
            const [nx, ny] = s.points[i + 1];
            ctx.quadraticCurveTo(x + ox, y + oy, (x + nx) / 2 + ox, (y + ny) / 2 + oy);
          }
          const last = s.points[s.points.length - 1];
          ctx.lineTo(last[0] + ox, last[1] + oy);
          ctx.stroke();
        }
        ctx.restore();
      };

      // Connectors behind cards
      for (const conn of connList) {
        const fromP = map[conn.fromKey];
        const toP = map[conn.toKey];
        const fromSz = measuredSizes.get(conn.fromKey);
        const toSz = measuredSizes.get(conn.toKey);
        if (!fromP || !toP || !fromSz || !toSz) continue;
        const fcx = fromP.x + fromSz.w / 2 + ox;
        const fcy = fromP.y + fromSz.h / 2 + oy;
        const tcx = toP.x + toSz.w / 2 + ox;
        const tcy = toP.y + toSz.h / 2 + oy;
        const [x1, y1] = getBoxEdgePoint(fcx, fcy, fromSz.w, fromSz.h, tcx, tcy);
        const [x2, y2] = getBoxEdgePoint(tcx, tcy, toSz.w, toSz.h, fcx, fcy);
        const strokeColor =
          conn.color || (isDark ? "rgba(255,255,255,0.6)" : "rgba(28,25,23,0.5)");
        ctx.save();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.25;
        if (conn.dashed) ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (conn.arrow !== false) {
          ctx.setLineDash([]);
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const headLen = 10;
          ctx.fillStyle = strokeColor;
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(
            x2 - headLen * Math.cos(angle - Math.PI / 6),
            y2 - headLen * Math.sin(angle - Math.PI / 6)
          );
          ctx.lineTo(
            x2 - headLen * Math.cos(angle + Math.PI / 6),
            y2 - headLen * Math.sin(angle + Math.PI / 6)
          );
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      drawStrokeList(
        strokeList.filter((s) => s.tool === "highlighter"),
        isDark ? 0.34 : 0.36
      );

      // Sort elements by z-order
      const sorted = [...allElements]
        .filter((el) => Boolean(map[el.key]))
        .sort((a, b) => (map[a.key]?.z ?? 0) - (map[b.key]?.z ?? 0));

      for (const el of sorted) {
        const p = map[el.key];
        const sz = measuredSizes.get(el.key) ?? { w: p.w, h: 120 };
        const cx = p.x + sz.w / 2 + ox;
        const cy = p.y + sz.h / 2 + oy;
        ctx.save();
        ctx.translate(cx, cy);
        if (p.rotation) ctx.rotate((p.rotation * Math.PI) / 180);
        const lx = -sz.w / 2;
        const ly = -sz.h / 2;

        if (el.kind === "text") {
          const fs = round1(BASE_TEXT_FONT_SIZE * (p.scale ?? 1));
          const lineH = fs * 1.35;
          if (p.highlight) {
            ctx.fillStyle = p.highlight;
            drawRoundedRectPath(ctx, lx, ly, sz.w, sz.h, 8);
            ctx.fill();
          }
          ctx.font = `${p.bold ? 700 : 500} ${fs}px system-ui, -apple-system, sans-serif`;
          ctx.fillStyle = p.textColor || (isDark ? "#f5f5f4" : "#1c1917");
          ctx.textBaseline = "top";
          const align = p.align ?? "left";
          ctx.textAlign = align;
          const lines = wrapCanvasText(ctx, el.text, Math.max(20, sz.w - 16));
          const tx =
            align === "center" ? 0 : align === "right" ? sz.w / 2 - 8 : lx + 8;
          lines.forEach((line, i) => {
            ctx.fillText(line, tx, ly + 4 + i * lineH);
          });
        } else if (el.kind === "sticky") {
          ctx.fillStyle = el.color;
          drawRoundedRectPath(ctx, lx, ly, sz.w, sz.h, 8);
          ctx.fill();
          ctx.strokeStyle = "rgba(0,0,0,0.08)";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.font = "500 15px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = "#1c1917";
          ctx.textBaseline = "top";
          ctx.textAlign = "left";
          const lines = wrapCanvasText(
            ctx,
            el.text || "",
            Math.max(24, sz.w - 28)
          );
          lines.forEach((line, i) => {
            ctx.fillText(line, lx + 14, ly + 14 + i * 21);
          });
        } else if (el.kind === "image") {
          drawRoundedRectPath(ctx, lx, ly, sz.w, sz.h, 16);
          ctx.save();
          ctx.clip();
          try {
            const img = new Image();
            img.crossOrigin = "anonymous";
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve();
              img.onerror = () => reject(new Error("img"));
              img.src = el.imageUrl;
            });
            ctx.drawImage(img, lx, ly, sz.w, sz.h);
          } catch {
            ctx.fillStyle = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
            ctx.fillRect(lx, ly, sz.w, sz.h);
          }
          ctx.restore();
        } else {
          ctx.fillStyle = isDark ? "rgba(24,24,27,0.85)" : "rgba(255,255,255,0.78)";
          drawRoundedRectPath(ctx, lx, ly, sz.w, sz.h, 16);
          ctx.fill();
          ctx.strokeStyle = isDark ? "rgba(255,255,255,0.16)" : "rgba(28,25,23,0.1)";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.font = "600 13px system-ui, -apple-system, sans-serif";
          ctx.fillStyle = isDark ? "#f5f5f4" : "#1c1917";
          ctx.textBaseline = "top";
          ctx.textAlign = "left";
          const label =
            el.kind === "code"
              ? el.code
              : el.kind === "checklist"
              ? el.items.map((it) => `${it.checked ? "☑" : "☐"} ${it.text}`).join("\n")
              : el.kind === "table"
              ? [el.headers.join("  |  "), ...el.rows.map((r) => r.join("  |  "))].join("\n")
              : el.kind === "flight"
              ? `${el.data.from || "DEP"} → ${el.data.to || "ARR"}  ${el.data.flightNumber || ""}`
              : el.kind === "map"
              ? `Map: ${el.url}`
              : el.url;
          const lines = wrapCanvasText(ctx, label, Math.max(40, sz.w - 28));
          lines.slice(0, Math.max(1, Math.floor((sz.h - 20) / 19))).forEach((line, i) => {
            ctx.fillText(line, lx + 14, ly + 12 + i * 19);
          });
        }

        ctx.restore();
      }

      drawStrokeList(
        strokeList.filter((s) => s.tool === "pen"),
        1
      );

      const url = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      const safeName = (title.trim() || "scrapbook")
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, "-")
        .replace(/^-|-$/g, "");
      link.download = `${safeName || "scrapbook"}.png`;
      link.href = url;
      link.click();
      triggerHaptic("light");
    } finally {
      setIsExporting(false);
    }
  }, [allElements, color, isDark, isExporting, title]);

  const handleAutoArrange = useCallback(() => {
    if (allElements.length === 0) return;
    pushUndo(itemsRef.current);
    const vw = stageRef.current?.clientWidth ?? 1024;
    const next = computeAutoLayout(allElements, vw);
    itemsRef.current = next;
    setItems(next);
    setSingleSelection(null);
    setEditingKey(null);
    triggerHaptic("medium");
    requestAnimationFrame(() => {
      fitToScreen(next);
      commitLayout(next, viewportRef.current);
    });
  }, [allElements, pushUndo, fitToScreen, commitLayout, setSingleSelection]);

  const zoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const vp = viewportRef.current;
      const nextZoom = Math.round(clampZoom(nextZoomRaw) * 1000) / 1000;
      if (nextZoom === vp.zoom) return;

      const sx = (clientX ?? rect.left + rect.width / 2) - rect.left;
      const sy = (clientY ?? rect.top + rect.height / 2) - rect.top;
      const worldX = (sx - vp.x) / vp.zoom;
      const worldY = (sy - vp.y) / vp.zoom;

      const nextVp: ScrapbookViewport = {
        x: round1(sx - worldX * nextZoom),
        y: round1(sy - worldY * nextZoom),
        zoom: nextZoom,
      };
      viewportRef.current = nextVp;
      setViewport(nextVp);
    },
    []
  );

  // Wheel pan + Ctrl/Cmd+Wheel cursor-centered zoom
  useEffect(() => {
    if (!open) return;
    const stage = stageRef.current;
    if (!stage) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        const target = e.target;
        if (target instanceof Element) {
          const scrollable = target.closest(
            "[data-card-scroll='true'], textarea"
          );
          if (
            scrollable instanceof HTMLElement &&
            (scrollable.scrollWidth > scrollable.clientWidth ||
              scrollable.scrollHeight > scrollable.clientHeight)
          ) {
            return;
          }
        }
      }

      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.1 : 0.91;
        zoomAtPoint(viewportRef.current.zoom * factor, e.clientX, e.clientY);
      } else {
        const vp = viewportRef.current;
        const nextVp: ScrapbookViewport = {
          x: round1(vp.x - e.deltaX),
          y: round1(vp.y - e.deltaY),
          zoom: vp.zoom,
        };
        viewportRef.current = nextVp;
        setViewport(nextVp);
      }
    };

    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [open, zoomAtPoint]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const inInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if (e.key === "Escape") {
        if (draftTextRef.current) {
          e.preventDefault();
          e.stopPropagation();
          commitDraftText();
          return;
        }
        if (confirmDelete) {
          e.preventDefault();
          e.stopPropagation();
          setConfirmDelete(false);
          return;
        }
        if (colorMenuOpen) {
          e.preventDefault();
          e.stopPropagation();
          setColorMenuOpen(false);
          return;
        }
        if (promptMode) {
          e.preventDefault();
          e.stopPropagation();
          setPromptMode(null);
          return;
        }
        if (editingKey) {
          e.preventDefault();
          e.stopPropagation();
          setEditingKey(null);
          return;
        }
        if (toolMode !== "select") {
          e.preventDefault();
          e.stopPropagation();
          setConnectFromKey(null);
          setToolMode("select");
          return;
        }
        if (selectedConnectorId) {
          e.preventDefault();
          e.stopPropagation();
          setSelectedConnectorId(null);
          return;
        }
        if (selectedKey || selectedKeysRef.current.size > 0) {
          e.preventDefault();
          e.stopPropagation();
          setSingleSelection(null);
          return;
        }
        return;
      }

      if (inInput) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedConnectorId) {
          e.preventDefault();
          handleDeleteConnector(selectedConnectorId);
          return;
        }
        const activeSet = selectedKeysRef.current;
        if (activeSet.size > 0) {
          e.preventDefault();
          const targets = allElements.filter((el) => activeSet.has(el.key));
          if (targets.length > 0) {
            handleDeleteElementsWithUndo(targets);
          }
          return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === "f") {
          e.preventDefault();
          fitToScreen();
          return;
        }
        if (lower === "t") {
          e.preventDefault();
          setToolMode("select");
          setConnectFromKey(null);
          spawnFreeformText();
          return;
        }
        if (lower === "s") {
          e.preventDefault();
          handleSpawnSticky();
          return;
        }
        if (lower === "d") {
          e.preventDefault();
          setSingleSelection(null);
          setEditingKey(null);
          setConnectFromKey(null);
          setToolMode((prev) => (prev === "pen" ? "select" : "pen"));
          return;
        }
        if (lower === "e") {
          e.preventDefault();
          setSingleSelection(null);
          setEditingKey(null);
          setConnectFromKey(null);
          setToolMode((prev) => (prev === "eraser" ? "select" : "eraser"));
          return;
        }
      }

      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "d" && !e.shiftKey) {
          if (selectedKey) {
            const targetEl = allElements.find((el) => el.key === selectedKey);
            if (targetEl) {
              e.preventDefault();
              handleDuplicateElement(targetEl);
            }
          }
          return;
        }
        if (k === "a" && !e.shiftKey) {
          const allKeys = Object.keys(itemsRef.current);
          if (allKeys.length > 0) {
            e.preventDefault();
            setMultiSelection(new Set(allKeys));
          }
          return;
        }
        if (k === "z" && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((k === "z" && e.shiftKey) || k === "y") {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (k === "0") {
          e.preventDefault();
          zoomAtPoint(1);
          return;
        }
      }

      if (
        selectedKeysRef.current.size > 0 &&
        (e.key === "ArrowUp" ||
          e.key === "ArrowDown" ||
          e.key === "ArrowLeft" ||
          e.key === "ArrowRight")
      ) {
        const step = e.shiftKey ? 20 : 6;
        const dx =
          e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy =
          e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        let changed = false;
        const next = cloneItems(itemsRef.current);
        for (const k of selectedKeysRef.current) {
          const p = next[k];
          if (!p || p.locked) continue;
          next[k] = {
            ...p,
            x: round1(p.x + dx),
            y: round1(p.y + dy),
          };
          changed = true;
        }
        if (!changed) return;
        e.preventDefault();
        itemsRef.current = next;
        setItems(next);
        commitLayout(next);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    open,
    confirmDelete,
    colorMenuOpen,
    promptMode,
    editingKey,
    toolMode,
    selectedKey,
    selectedConnectorId,
    allElements,
    commitDraftText,
    fitToScreen,
    spawnFreeformText,
    handleSpawnSticky,
    handleDuplicateElement,
    handleDeleteElementsWithUndo,
    handleDeleteConnector,
    setSingleSelection,
    setMultiSelection,
    handleUndo,
    handleRedo,
    zoomAtPoint,
    commitLayout,
  ]);

  const bringToFront = useCallback(
    (key: string, base?: Record<string, ScrapbookPlacement>) => {
      const src = base ?? itemsRef.current;
      const p = src[key];
      if (!p) return src;
      let maxZ = 0;
      for (const v of Object.values(src)) {
        if (v.z > maxZ) maxZ = v.z;
      }
      if (p.z === maxZ) return src;
      return {
        ...src,
        [key]: { ...p, z: maxZ + 1 },
      };
    },
    []
  );

  const updateSelectedCard = useCallback(
    (
      updater: (
        p: ScrapbookPlacement,
        all: Record<string, ScrapbookPlacement>
      ) => ScrapbookPlacement
    ) => {
      if (!selectedKey) return;
      const cur = itemsRef.current[selectedKey];
      if (!cur) return;
      pushUndo(itemsRef.current);
      const next = {
        ...itemsRef.current,
        [selectedKey]: updater(cur, itemsRef.current),
      };
      itemsRef.current = next;
      setItems(next);
      commitLayout(next);
      triggerHaptic("light");
    },
    [selectedKey, pushUndo, commitLayout]
  );

  // Canvas background pointer events (pan + two-finger pinch zoom)
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointersRef.current.size === 2) {
        const pts = Array.from(touchPointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const stage = stageRef.current;
        if (stage && dist > 10) {
          const rect = stage.getBoundingClientRect();
          const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
          const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
          const vp = viewportRef.current;
          pinchStateRef.current = {
            startDist: dist,
            startZoom: vp.zoom,
            startMidWorldX: (midX - vp.x) / vp.zoom,
            startMidWorldY: (midY - vp.y) / vp.zoom,
          };
          setIsPanning(true);
        }
        return;
      }
    }

    if (
      e.target !== e.currentTarget &&
      !(
        e.target instanceof Element &&
        e.target.getAttribute("data-canvas-bg") === "true"
      )
    ) {
      return;
    }

    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (draftTextRef.current) {
      commitDraftText();
    }
    if (toolMode === "connect") {
      setConnectFromKey(null);
      setToolMode("select");
      return;
    }

    // Shift + drag draws a marquee selection box
    if (e.shiftKey && e.pointerType === "mouse") {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const vp = viewportRef.current;
      const startWX = (e.clientX - rect.left - vp.x) / vp.zoom;
      const startWY = (e.clientY - rect.top - vp.y) / vp.zoom;
      setMarquee({ x1: startWX, y1: startWY, x2: startWX, y2: startWY });
      const prevKeys = new Set(selectedKeysRef.current);

      const onMove = (ev: PointerEvent) => {
        const curVP = viewportRef.current;
        const curWX = (ev.clientX - rect.left - curVP.x) / curVP.zoom;
        const curWY = (ev.clientY - rect.top - curVP.y) / curVP.zoom;
        setMarquee({ x1: startWX, y1: startWY, x2: curWX, y2: curWY });

        const minX = Math.min(startWX, curWX);
        const maxX = Math.max(startWX, curWX);
        const minY = Math.min(startWY, curWY);
        const maxY = Math.max(startWY, curWY);
        const hit = new Set(prevKeys);
        for (const [k, p] of Object.entries(itemsRef.current)) {
          const domEl = itemRefs.current.get(k);
          const w = domEl && domEl.offsetWidth > 0 ? domEl.offsetWidth : p.w;
          const h = domEl && domEl.offsetHeight > 0 ? domEl.offsetHeight : 120;
          if (p.x < maxX && p.x + w > minX && p.y < maxY && p.y + h > minY) {
            hit.add(k);
          }
        }
        setMultiSelection(hit);
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        setMarquee(null);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      return;
    }

    setSingleSelection(null);
    setEditingKey(null);
    setIsPanning(true);

    const startX = e.clientX;
    const startY = e.clientY;
    const startVp = { ...viewportRef.current };

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerType === "touch" && touchPointersRef.current.has(ev.pointerId)) {
        touchPointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }
      if (pinchStateRef.current && touchPointersRef.current.size === 2) {
        const pts = Array.from(touchPointersRef.current.values());
        const stage = stageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
        const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
        const pinch = pinchStateRef.current;
        const nextZoom =
          Math.round(
            clampZoom(pinch.startZoom * (dist / pinch.startDist)) * 1000
          ) / 1000;
        const nextVp: ScrapbookViewport = {
          x: round1(midX - pinch.startMidWorldX * nextZoom),
          y: round1(midY - pinch.startMidWorldY * nextZoom),
          zoom: nextZoom,
        };
        viewportRef.current = nextVp;
        setViewport(nextVp);
        return;
      }

      const nextVp: ScrapbookViewport = {
        x: round1(startVp.x + (ev.clientX - startX)),
        y: round1(startVp.y + (ev.clientY - startY)),
        zoom: startVp.zoom,
      };
      viewportRef.current = nextVp;
      setViewport(nextVp);
    };

    const onUp = (ev: PointerEvent) => {
      touchPointersRef.current.delete(ev.pointerId);
      if (touchPointersRef.current.size < 2) {
        pinchStateRef.current = null;
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setIsPanning(false);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleStagePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    touchPointersRef.current.delete(e.pointerId);
    if (touchPointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
  };

  // Drag a card smoothly in world coordinates
  const handleCardPointerDown = (
    key: string,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (isInteractiveTarget(e.target)) return;

    if (e.pointerType === "touch") {
      touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointersRef.current.size >= 2) {
        return;
      }
    }

    e.stopPropagation();
    const startItem = itemsRef.current[key];
    if (!startItem) return;

    // Connector arrow creation mode
    if (toolMode === "connect") {
      e.preventDefault();
      if (!connectFromKey) {
        setConnectFromKey(key);
        setSingleSelection(key);
        triggerHaptic("light");
      } else if (connectFromKey === key) {
        setConnectFromKey(null);
      } else {
        const exists = connectorsRef.current.some(
          (c) =>
            (c.fromKey === connectFromKey && c.toKey === key) ||
            (c.fromKey === key && c.toKey === connectFromKey)
        );
        if (!exists) {
          const preSnap = captureSnapshot();
          const newConn: ScrapbookConnector = {
            id: makeConnectorId(),
            fromKey: connectFromKey,
            toKey: key,
          };
          const nextConnectors = [...connectorsRef.current, newConn];
          pushUndo(preSnap);
          connectorsRef.current = nextConnectors;
          setConnectors(nextConnectors);
          setSelectedConnectorId(newConn.id);
          commitLayout(
            itemsRef.current,
            undefined,
            undefined,
            undefined,
            undefined,
            nextConnectors
          );
          triggerHaptic("medium");
        }
        setConnectFromKey(null);
        setToolMode("select");
      }
      return;
    }

    // Shift-click toggles item in multi-selection
    if (e.shiftKey && e.pointerType === "mouse") {
      const nextSet = new Set(selectedKeysRef.current);
      if (nextSet.has(key)) nextSet.delete(key);
      else nextSet.add(key);
      setMultiSelection(nextSet);
      if (editingKey) setEditingKey(null);
      return;
    }

    // Preserve multi-selection when dragging a member of the group
    const isInMulti =
      selectedKeysRef.current.size > 1 && selectedKeysRef.current.has(key);
    if (!isInMulti) {
      setSingleSelection(key);
    }
    if (editingKey && editingKey !== key) {
      setEditingKey(null);
    }

    // Locked items stay selectable (to unlock), but cannot be dragged
    if (startItem.locked) return;

    const dragKeys = isInMulti
      ? Array.from(selectedKeysRef.current).filter(
          (k) => itemsRef.current[k] && !itemsRef.current[k].locked
        )
      : [key];

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startPositions: Record<string, { x: number; y: number }> = {};
    for (const k of dragKeys) {
      startPositions[k] = {
        x: itemsRef.current[k].x,
        y: itemsRef.current[k].y,
      };
    }
    const primaryDom = itemRefs.current.get(key);
    const primaryW =
      primaryDom && primaryDom.offsetWidth > 0
        ? primaryDom.offsetWidth
        : startItem.w;
    const primaryH =
      primaryDom && primaryDom.offsetHeight > 0 ? primaryDom.offsetHeight : 120;

    // Precompute other items' alignment targets (edges & centers)
    const dragKeySet = new Set(dragKeys);
    const otherRects: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const [k, p] of Object.entries(itemsRef.current)) {
      if (dragKeySet.has(k)) continue;
      const domEl = itemRefs.current.get(k);
      otherRects.push({
        x: p.x,
        y: p.y,
        w: domEl && domEl.offsetWidth > 0 ? domEl.offsetWidth : p.w,
        h: domEl && domEl.offsetHeight > 0 ? domEl.offsetHeight : 120,
      });
    }

    const zoom = viewportRef.current.zoom;
    const snapThreshold = 6 / zoom;
    let moved = false;
    const preDragSnapshot = cloneItems(itemsRef.current);

    if (!isInMulti) {
      const raised = bringToFront(key, itemsRef.current);
      if (raised !== itemsRef.current) {
        itemsRef.current = raised;
        setItems(raised);
      }
    }

    const onMove = (ev: PointerEvent) => {
      if (touchPointersRef.current.size >= 2) {
        onUp(ev);
        return;
      }
      const dxScreen = ev.clientX - startClientX;
      const dyScreen = ev.clientY - startClientY;
      if (!moved && Math.hypot(dxScreen, dyScreen) < DRAG_THRESHOLD_PX) {
        return;
      }
      if (!moved) {
        moved = true;
        setActiveDragKey(key);
      }

      let dxWorld = dxScreen / zoom;
      let dyWorld = dyScreen / zoom;
      const guides: SnapGuide[] = [];

      // Smart alignment snap guides (hold Alt to bypass)
      if (!ev.altKey && otherRects.length > 0) {
        const px = startPositions[key].x + dxWorld;
        const py = startPositions[key].y + dyWorld;
        const myXs = [px, px + primaryW / 2, px + primaryW];
        const myYs = [py, py + primaryH / 2, py + primaryH];

        let bestDx: number | null = null;
        let bestAbsDx = snapThreshold;
        let bestVGuide: SnapGuide | null = null;

        let bestDy: number | null = null;
        let bestAbsDy = snapThreshold;
        let bestHGuide: SnapGuide | null = null;

        for (const r of otherRects) {
          const rXs = [r.x, r.x + r.w / 2, r.x + r.w];
          for (const mx of myXs) {
            for (const rx of rXs) {
              const diff = rx - mx;
              const abs = Math.abs(diff);
              if (abs < bestAbsDx) {
                bestAbsDx = abs;
                bestDx = diff;
                bestVGuide = {
                  orientation: "v",
                  pos: rx,
                  start: Math.min(py, r.y) - 24,
                  end: Math.max(py + primaryH, r.y + r.h) + 24,
                };
              }
            }
          }
          const rYs = [r.y, r.y + r.h / 2, r.y + r.h];
          for (const my of myYs) {
            for (const ry of rYs) {
              const diff = ry - my;
              const abs = Math.abs(diff);
              if (abs < bestAbsDy) {
                bestAbsDy = abs;
                bestDy = diff;
                bestHGuide = {
                  orientation: "h",
                  pos: ry,
                  start: Math.min(px, r.x) - 24,
                  end: Math.max(px + primaryW, r.x + r.w) + 24,
                };
              }
            }
          }
        }

        if (bestDx !== null && bestVGuide) {
          dxWorld += bestDx;
          guides.push(bestVGuide);
        }
        if (bestDy !== null && bestHGuide) {
          dyWorld += bestDy;
          guides.push(bestHGuide);
        }
      }

      setSnapGuides(guides);

      const nextItems = cloneItems(itemsRef.current);
      for (const k of dragKeys) {
        const cur = nextItems[k];
        if (!cur) continue;
        nextItems[k] = {
          ...cur,
          x: round1(startPositions[k].x + dxWorld),
          y: round1(startPositions[k].y + dyWorld),
        };
      }
      itemsRef.current = nextItems;
      setItems(nextItems);
    };

    const onUp = (ev: PointerEvent) => {
      touchPointersRef.current.delete(ev.pointerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setActiveDragKey(null);
      setSnapGuides([]);

      if (moved) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);
        pushUndo(preDragSnapshot);
        commitLayout(itemsRef.current);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  // Rotate card freely around its center from any of the four corners
  const handleCardRotateDown = (
    key: string,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();

    const startItem = itemsRef.current[key];
    const cardEl = itemRefs.current.get(key);
    if (!startItem || !cardEl || startItem.locked) return;

    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic events
    }

    const rect = cardEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const startAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX);
    const startRotation = startItem.rotation ?? 0;
    const preRotateSnapshot = cloneItems(itemsRef.current);
    let rotated = false;
    let lastSnapped: number | null = null;

    setSelectedKey(key);
    setActiveRotateKey(key);

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const curAngle = Math.atan2(ev.clientY - centerY, ev.clientX - centerX);
      const deltaDeg = ((curAngle - startAngle) * 180) / Math.PI;
      let nextDeg = ((((startRotation + deltaDeg + 180) % 360) + 360) % 360) - 180;

      let snappedTo: number | null = null;
      if (ev.shiftKey) {
        nextDeg = Math.round(nextDeg / 15) * 15;
        if (nextDeg === -180) nextDeg = 180;
        snappedTo = nextDeg;
      } else {
        for (const snap of [0, 90, -90, 180, -180]) {
          if (Math.abs(nextDeg - snap) <= 3.5) {
            nextDeg = snap === -180 ? 180 : snap;
            snappedTo = nextDeg;
            break;
          }
        }
      }

      if (snappedTo !== null && snappedTo !== lastSnapped) {
        triggerHaptic("light");
      }
      lastSnapped = snappedTo;

      nextDeg = round1(nextDeg);
      if (nextDeg === (itemsRef.current[key]?.rotation ?? 0)) return;
      rotated = true;
      const cur = itemsRef.current[key];
      if (!cur) return;
      const nextItems = {
        ...itemsRef.current,
        [key]: { ...cur, rotation: nextDeg },
      };
      itemsRef.current = nextItems;
      setItems(nextItems);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      handleEl.removeEventListener("pointermove", onMove);
      handleEl.removeEventListener("pointerup", onUp);
      handleEl.removeEventListener("pointercancel", onUp);
      handleEl.removeEventListener("lostpointercapture", onUp);
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
      setActiveRotateKey(null);
      if (rotated) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);
        pushUndo(preRotateSnapshot);
        commitLayout(itemsRef.current);
      }
    };

    handleEl.addEventListener("pointermove", onMove);
    handleEl.addEventListener("pointerup", onUp);
    handleEl.addEventListener("pointercancel", onUp);
    handleEl.addEventListener("lostpointercapture", onUp);
  };

  // Keep top anchor exact after wrapping changes height on a rotated text box
  useLayoutEffect(() => {
    const anchor = activeWrapAnchorRef.current;
    if (!anchor) return;
    const cardEl = itemRefs.current.get(anchor.key);
    const cur = itemsRef.current[anchor.key];
    if (!cardEl || !cur) return;
    const w = cardEl.offsetWidth;
    const h = cardEl.offsetHeight;
    if (w <= 0 || h <= 0) return;
    const rotAnchorX = anchor.ax * w * anchor.cos - anchor.ay * h * anchor.sin;
    const rotAnchorY = anchor.ax * w * anchor.sin + anchor.ay * h * anchor.cos;
    const nextX = round1(anchor.anchorWorldX - rotAnchorX - w / 2);
    const nextY = round1(anchor.anchorWorldY - rotAnchorY - h / 2);
    if (Math.abs(nextX - cur.x) <= 0.25 && Math.abs(nextY - cur.y) <= 0.25) {
      return;
    }
    const nextItems = {
      ...itemsRef.current,
      [anchor.key]: { ...cur, x: nextX, y: nextY },
    };
    itemsRef.current = nextItems;
    setItems(nextItems);
  }, [items]);

  // Resize card width (or proportionally scale font size + width for freeform text from any corner)
  const handleCardResizeDown = (
    el: ScrapbookElement,
    e: React.PointerEvent<HTMLDivElement>,
    corner: ScaleCornerId = "br"
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();

    const key = el.key;
    const startItem = itemsRef.current[key];
    if (!startItem || startItem.locked) return;

    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic events
    }

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const startItemWidth = startItem.w;
    const startScale = startItem.scale ?? 1;
    const startFixedW = startItem.fixedW === true;
    const zoom = viewportRef.current.zoom;
    const cardEl = itemRefs.current.get(key);
    const startWidth = Math.max(
      24,
      cardEl ? cardEl.offsetWidth : startItem.w
    );
    const startHeight = Math.max(
      18,
      cardEl ? cardEl.offsetHeight : 36
    );
    const rad = ((startItem.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const isText = el.kind === "text";

    const cornerSpec =
      TEXT_SCALE_CORNERS.find((c) => c.id === corner) ?? TEXT_SCALE_CORNERS[2];
    const startCenterX = startItem.x + startWidth / 2;
    const startCenterY = startItem.y + startHeight / 2;
    const startAnchorOffsetX = cornerSpec.anchorX * startWidth;
    const startAnchorOffsetY = cornerSpec.anchorY * startHeight;
    const anchorWorldX =
      startCenterX + startAnchorOffsetX * cos - startAnchorOffsetY * sin;
    const anchorWorldY =
      startCenterY + startAnchorOffsetX * sin + startAnchorOffsetY * cos;

    const preResizeSnapshot = cloneItems(itemsRef.current);
    let resized = false;

    setSelectedKey(key);
    if (isText) {
      setActiveScaleKey(key);
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dxScreen = ev.clientX - startClientX;
      const dyScreen = ev.clientY - startClientY;
      const cur = itemsRef.current[key];
      if (!cur) return;

      if (isText) {
        const dLocalX = (dxScreen * cos + dyScreen * sin) / zoom;
        const dLocalY = (-dxScreen * sin + dyScreen * cos) / zoom;
        const diagLen = Math.hypot(startWidth, startHeight);
        const proj =
          (dLocalX * cornerSpec.signX * startWidth +
            dLocalY * cornerSpec.signY * startHeight) /
          diagLen;
        const rawRatio = Math.max(0.05, (diagLen + proj) / diagLen);
        const nextScale =
          Math.round(
            Math.min(
              MAX_TEXT_SCALE,
              Math.max(MIN_TEXT_SCALE, startScale * rawRatio)
            ) * 100
          ) / 100;
        const appliedRatio = nextScale / startScale;
        const startInnerW = Math.max(12, startItemWidth - TEXT_PAD_X);
        const nextW = Math.ceil(
          Math.max(MIN_TEXT_WRAP_WIDTH, TEXT_PAD_X + startInnerW * appliedRatio)
        );
        const nextVisualW = startFixedW ? nextW : startWidth * appliedRatio;
        const nextVisualH = startHeight * appliedRatio;
        const rotAnchorX =
          cornerSpec.anchorX * nextVisualW * cos -
          cornerSpec.anchorY * nextVisualH * sin;
        const rotAnchorY =
          cornerSpec.anchorX * nextVisualW * sin +
          cornerSpec.anchorY * nextVisualH * cos;
        const nextX = round1(anchorWorldX - rotAnchorX - nextVisualW / 2);
        const nextY = round1(anchorWorldY - rotAnchorY - nextVisualH / 2);

        if (
          nextScale === (cur.scale ?? 1) &&
          nextW === cur.w &&
          nextX === cur.x &&
          nextY === cur.y
        ) {
          return;
        }
        resized = true;
        const nextItem: ScrapbookPlacement = {
          ...cur,
          x: nextX,
          y: nextY,
          w: nextW,
          ...(Math.abs(nextScale - 1) > 0.005 ? { scale: nextScale } : {}),
        };
        if (Math.abs(nextScale - 1) <= 0.005) {
          delete nextItem.scale;
        }
        const nextItems = {
          ...itemsRef.current,
          [key]: nextItem,
        };
        itemsRef.current = nextItems;
        setItems(nextItems);
        return;
      }

      const dx = (dxScreen * cos + dyScreen * sin) / zoom;
      const nextW = Math.round(
        Math.min(MAX_CARD_WIDTH, Math.max(MIN_CARD_WIDTH, startItemWidth + dx))
      );
      if (nextW === cur.w) return;
      resized = true;
      const nextItems = {
        ...itemsRef.current,
        [key]: { ...cur, w: nextW },
      };
      itemsRef.current = nextItems;
      setItems(nextItems);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      handleEl.removeEventListener("pointermove", onMove);
      handleEl.removeEventListener("pointerup", onUp);
      handleEl.removeEventListener("pointercancel", onUp);
      handleEl.removeEventListener("lostpointercapture", onUp);
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
      if (isText) {
        setActiveScaleKey(null);
      }
      if (resized) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);
        pushUndo(preResizeSnapshot);
        commitLayout(itemsRef.current);
      }
    };

    handleEl.addEventListener("pointermove", onMove);
    handleEl.addEventListener("pointerup", onUp);
    handleEl.addEventListener("pointercancel", onUp);
    handleEl.addEventListener("lostpointercapture", onUp);
  };

  // Drag left or right edge pill on freeform text to wrap/unwrap independently of font size
  const handleTextWrapDown = (
    key: string,
    side: WrapSideId,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    e.stopPropagation();

    const startItem = itemsRef.current[key];
    if (!startItem || startItem.locked) return;

    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic events
    }

    const sideSpec =
      TEXT_WRAP_SIDES.find((s) => s.id === side) ?? TEXT_WRAP_SIDES[1];
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const cardEl = itemRefs.current.get(key);
    const startScale = startItem.scale ?? 1;
    const minWrapW = Math.max(
      MIN_TEXT_WRAP_WIDTH,
      Math.round(TEXT_PAD_X + BASE_TEXT_FONT_SIZE * startScale * 0.75)
    );
    const startWidth = Math.max(
      minWrapW,
      cardEl ? cardEl.offsetWidth : startItem.w
    );
    const startHeight = Math.max(
      18,
      cardEl ? cardEl.offsetHeight : 36
    );
    const maxWrapWidth = Math.max(
      MAX_CARD_WIDTH * 2,
      Math.round(MAX_CARD_WIDTH * 2 * startScale),
      Math.round(startWidth * 2)
    );
    const zoom = viewportRef.current.zoom;
    const rad = ((startItem.rotation ?? 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // Pin opposite top corner so line 1 never jumps while wrapping/unwrapping
    const anchorX = sideSpec.anchorX;
    const anchorY: -0.5 = -0.5;
    const startCenterX = startItem.x + startWidth / 2;
    const startCenterY = startItem.y + startHeight / 2;
    const startAnchorOffsetX = anchorX * startWidth;
    const startAnchorOffsetY = anchorY * startHeight;
    const anchorWorldX =
      startCenterX + startAnchorOffsetX * cos - startAnchorOffsetY * sin;
    const anchorWorldY =
      startCenterY + startAnchorOffsetX * sin + startAnchorOffsetY * cos;

    activeWrapAnchorRef.current = {
      key,
      anchorWorldX,
      anchorWorldY,
      ax: anchorX,
      ay: anchorY,
      cos,
      sin,
    };

    const preWrapSnapshot = cloneItems(itemsRef.current);
    let wrapped = false;
    setSelectedKey(key);

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dxScreen = ev.clientX - startClientX;
      const dyScreen = ev.clientY - startClientY;
      const dLocalX = (dxScreen * cos + dyScreen * sin) / zoom;
      const nextW = Math.round(
        Math.min(
          maxWrapWidth,
          Math.max(minWrapW, startWidth + sideSpec.signX * dLocalX)
        )
      );
      const cur = itemsRef.current[key];
      if (!cur || (nextW === cur.w && cur.fixedW === true)) return;
      wrapped = true;
      const curH = cardEl ? cardEl.offsetHeight : startHeight;
      const rotAnchorX = anchorX * nextW * cos - anchorY * curH * sin;
      const rotAnchorY = anchorX * nextW * sin + anchorY * curH * cos;
      const nextX = round1(anchorWorldX - rotAnchorX - nextW / 2);
      const nextY = round1(anchorWorldY - rotAnchorY - curH / 2);
      const nextItems = {
        ...itemsRef.current,
        [key]: { ...cur, x: nextX, y: nextY, w: nextW, fixedW: true },
      };
      itemsRef.current = nextItems;
      setItems(nextItems);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      handleEl.removeEventListener("pointermove", onMove);
      handleEl.removeEventListener("pointerup", onUp);
      handleEl.removeEventListener("pointercancel", onUp);
      handleEl.removeEventListener("lostpointercapture", onUp);
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
      activeWrapAnchorRef.current = null;
      if (wrapped) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 50);
        pushUndo(preWrapSnapshot);
        commitLayout(itemsRef.current);
      }
    };

    handleEl.addEventListener("pointermove", onMove);
    handleEl.addEventListener("pointerup", onUp);
    handleEl.addEventListener("pointercancel", onUp);
    handleEl.addEventListener("lostpointercapture", onUp);
  };

  const inkPalette = isDark ? DARK_INK_COLORS : LIGHT_INK_COLORS;
  const activeInkColor = inkPalette[selectedInkIndex] ?? inkPalette[0];

  const clearLiveCanvas = useCallback(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas) {
      canvasDirtyRectRef.current = null;
      return;
    }
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;
    const { width, height } = canvasSizeRef.current;
    ctx.clearRect(0, 0, width, height);
    canvasDirtyRectRef.current = null;
  }, []);

  const isDrawMode =
    toolMode === "pen" || toolMode === "highlighter" || toolMode === "eraser";

  // Size the DPR-scaled live ink canvas whenever Draw mode is active or viewport resizes
  useEffect(() => {
    if (!open || !isDrawMode) {
      activeStrokeRef.current = null;
      activePenPointerIdRef.current = null;
      pendingCanvasClearRef.current = false;
      clearLiveCanvas();
      return;
    }
    const stage = stageRef.current;
    const canvas = activeCanvasRef.current;
    if (!stage || !canvas) return;

    const syncCanvasSize = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      canvasSizeRef.current = { width, height, dpr };
      const backingW = Math.max(1, Math.round(width * dpr));
      const backingH = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== backingW || canvas.height !== backingH) {
        canvas.width = backingW;
        canvas.height = backingH;
      }
      const ctx = canvas.getContext("2d", { alpha: true });
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      canvasDirtyRectRef.current = null;
    };

    syncCanvasSize();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncCanvasSize);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [open, isDrawMode, clearLiveCanvas]);

  // Clear the live canvas synchronously after the committed SVG stroke mounts (prevents 1-frame blink)
  useLayoutEffect(() => {
    if (pendingCanvasClearRef.current && !activeStrokeRef.current) {
      pendingCanvasClearRef.current = false;
      clearLiveCanvas();
    }
  }, [strokes, clearLiveCanvas]);

  // Attach non-passive touch listeners to prevent iPadOS Safari gesture/callout delay on Pencil/touch drawing
  useEffect(() => {
    if (!open || !isDrawMode) return;
    const el = drawOverlayRef.current;
    if (!el) return;
    const preventTouch = (ev: TouchEvent) => {
      if (ev.cancelable) ev.preventDefault();
    };
    el.addEventListener("touchstart", preventTouch, { passive: false });
    el.addEventListener("touchmove", preventTouch, { passive: false });
    return () => {
      el.removeEventListener("touchstart", preventTouch);
      el.removeEventListener("touchmove", preventTouch);
    };
  }, [open, isDrawMode]);

  const highlighterStrokes = useMemo(
    () => strokes.filter((s) => s.tool === "highlighter"),
    [strokes]
  );
  const penStrokes = useMemo(
    () => strokes.filter((s) => s.tool === "pen"),
    [strokes]
  );

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") {
      // Palm rejection: ignore touch events while an Apple Pencil stroke is active
      if (activePenPointerIdRef.current !== null) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPointersRef.current.size === 2) {
        // Cancel in-progress touch stroke so two-finger pinch/pan works seamlessly
        activeStrokeRef.current = null;
        pendingCanvasClearRef.current = false;
        clearLiveCanvas();
        handleStagePointerDown(e);
        return;
      }
    }
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const stage = stageRef.current;
    if (!stage) return;
    e.preventDefault();
    e.stopPropagation();

    const overlayEl = e.currentTarget;
    const isPen = e.pointerType === "pen";
    if (isPen) {
      activePenPointerIdRef.current = e.pointerId;
    }

    try {
      overlayEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer ID
    }

    // Cache stage origin once per stroke (avoids layout thrashing inside pointermove)
    const rect = stage.getBoundingClientRect();
    const rectLeft = rect.left;
    const rectTop = rect.top;

    const toWorld = (clientX: number, clientY: number): [number, number] => {
      const vp = viewportRef.current;
      return [
        round1((clientX - rectLeft - vp.x) / vp.zoom),
        round1((clientY - rectTop - vp.y) / vp.zoom),
      ];
    };

    const pointerId = e.pointerId;

    if (toolMode === "eraser") {
      const preSnapshot = captureSnapshot();
      let erasedAny = false;
      const eraseAt = (clientX: number, clientY: number) => {
        const [wx, wy] = toWorld(clientX, clientY);
        const radius = 12 / viewportRef.current.zoom;
        const cur = strokesRef.current;
        const next = cur.filter((s) => !doesPointHitStroke(wx, wy, s, radius));
        if (next.length !== cur.length) {
          erasedAny = true;
          strokesRef.current = next;
          setStrokes(next);
        }
      };

      eraseAt(e.clientX, e.clientY);

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (ev.pointerType === "touch" && touchPointersRef.current.size >= 2) {
          return;
        }
        const coalesced =
          typeof ev.getCoalescedEvents === "function"
            ? ev.getCoalescedEvents()
            : [];
        if (coalesced.length > 0) {
          for (let i = 0; i < coalesced.length; i++) {
            eraseAt(coalesced[i].clientX, coalesced[i].clientY);
          }
        } else {
          eraseAt(ev.clientX, ev.clientY);
        }
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (isPen && activePenPointerIdRef.current === pointerId) {
          activePenPointerIdRef.current = null;
        }
        touchPointersRef.current.delete(ev.pointerId);
        overlayEl.removeEventListener("pointermove", onMove);
        overlayEl.removeEventListener("pointerup", onUp);
        overlayEl.removeEventListener("pointercancel", onUp);
        overlayEl.removeEventListener("lostpointercapture", onUp);
        try {
          if (overlayEl.hasPointerCapture(pointerId)) {
            overlayEl.releasePointerCapture(pointerId);
          }
        } catch {
          // Ignore
        }
        if (erasedAny) {
          pushUndo(preSnapshot);
          commitLayout(itemsRef.current, undefined, strokesRef.current);
        }
      };

      overlayEl.addEventListener("pointermove", onMove);
      overlayEl.addEventListener("pointerup", onUp);
      overlayEl.addEventListener("pointercancel", onUp);
      overlayEl.addEventListener("lostpointercapture", onUp);
      return;
    }

    // Pen or Highlighter drawing — renders imperatively on the live canvas with zero React re-renders
    const strokeTool: ScrapbookStrokeTool =
      toolMode === "highlighter" ? "highlighter" : "pen";
    const strokeSize =
      strokeTool === "highlighter"
        ? HIGHLIGHTER_SIZES[sizeIndex] ?? HIGHLIGHTER_SIZES[1]
        : PEN_SIZES[sizeIndex] ?? PEN_SIZES[1];
    const startPt = toWorld(e.clientX, e.clientY);
    const strokeId = `stk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const initial: ScrapbookStroke = {
      id: strokeId,
      tool: strokeTool,
      color: activeInkColor,
      size: strokeSize,
      points: [startPt],
    };
    const replacedActive = activeStrokeRef.current !== null;
    activeStrokeRef.current = initial;

    if (pendingCanvasClearRef.current || replacedActive) {
      pendingCanvasClearRef.current = false;
      clearLiveCanvas();
    }

    const canvas = activeCanvasRef.current;
    const ctx = canvas ? canvas.getContext("2d", { alpha: true }) : null;
    if (ctx) {
      const { width, height, dpr } = canvasSizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      canvasDirtyRectRef.current = drawSmoothStrokeOnCanvas(
        ctx,
        width,
        height,
        initial.points,
        null,
        initial.color,
        initial.size,
        viewportRef.current,
        canvasDirtyRectRef.current
      );
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (ev.pointerType === "touch") {
        if (activePenPointerIdRef.current !== null) return;
        if (touchPointersRef.current.has(ev.pointerId)) {
          touchPointersRef.current.set(ev.pointerId, {
            x: ev.clientX,
            y: ev.clientY,
          });
        }
        if (touchPointersRef.current.size >= 2) return;
      }

      const cur = activeStrokeRef.current;
      if (!cur || cur !== initial) return;

      const vp = viewportRef.current;
      const minDist = 1.4 / vp.zoom;
      const pts = cur.points;

      const coalesced =
        typeof ev.getCoalescedEvents === "function"
          ? ev.getCoalescedEvents()
          : [];
      const sourceEvents = coalesced.length > 0 ? coalesced : [ev];

      let addedPoint = false;
      for (let i = 0; i < sourceEvents.length; i++) {
        const se = sourceEvents[i];
        const wx = round1((se.clientX - rectLeft - vp.x) / vp.zoom);
        const wy = round1((se.clientY - rectTop - vp.y) / vp.zoom);
        const last = pts[pts.length - 1];
        if (Math.hypot(wx - last[0], wy - last[1]) >= minDist) {
          pts.push([wx, wy]);
          addedPoint = true;
        }
      }

      // Ephemeral predicted points reduce perceived Apple Pencil lag (never saved)
      let predicted: [number, number][] | null = null;
      if (typeof ev.getPredictedEvents === "function") {
        const predEvents = ev.getPredictedEvents();
        if (predEvents.length > 0) {
          predicted = [];
          for (let i = 0; i < predEvents.length; i++) {
            const pe = predEvents[i];
            predicted.push([
              round1((pe.clientX - rectLeft - vp.x) / vp.zoom),
              round1((pe.clientY - rectTop - vp.y) / vp.zoom),
            ]);
          }
        }
      }

      if (ctx && (addedPoint || predicted)) {
        const { width, height } = canvasSizeRef.current;
        canvasDirtyRectRef.current = drawSmoothStrokeOnCanvas(
          ctx,
          width,
          height,
          pts,
          predicted,
          cur.color,
          cur.size,
          vp,
          canvasDirtyRectRef.current
        );
      }
    };

    const cleanup = () => {
      if (isPen && activePenPointerIdRef.current === pointerId) {
        activePenPointerIdRef.current = null;
      }
      touchPointersRef.current.delete(pointerId);
      overlayEl.removeEventListener("pointermove", onMove);
      overlayEl.removeEventListener("pointerup", onUp);
      overlayEl.removeEventListener("pointercancel", onCancel);
      overlayEl.removeEventListener("lostpointercapture", onUp);
      try {
        if (overlayEl.hasPointerCapture(pointerId)) {
          overlayEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
    };

    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (activeStrokeRef.current !== initial) return;
      activeStrokeRef.current = null;
      pendingCanvasClearRef.current = false;
      clearLiveCanvas();
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (activeStrokeRef.current !== initial) return;
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      if (finished && finished.points.length > 0) {
        // Capture exact lift point for crisp endings on quick flicks
        const vp = viewportRef.current;
        const [endX, endY] = toWorld(ev.clientX, ev.clientY);
        const last = finished.points[finished.points.length - 1];
        if (Math.hypot(endX - last[0], endY - last[1]) >= 0.5 / vp.zoom) {
          finished.points.push([endX, endY]);
        }
        pendingCanvasClearRef.current = true;
        pushUndo(captureSnapshot());
        const nextStrokes = [...strokesRef.current, finished];
        strokesRef.current = nextStrokes;
        setStrokes(nextStrokes);
        commitLayout(itemsRef.current, undefined, nextStrokes);
      } else {
        clearLiveCanvas();
      }
    };

    overlayEl.addEventListener("pointermove", onMove);
    overlayEl.addEventListener("pointerup", onUp);
    overlayEl.addEventListener("pointercancel", onCancel);
    overlayEl.addEventListener("lostpointercapture", onUp);
  };

  // Subtle dot-grid synced to viewport pan/zoom
  const dotSpacing = Math.max(14, 26 * viewport.zoom);
  const dotColor = isDark
    ? "rgba(255, 255, 255, 0.14)"
    : "rgba(28, 25, 23, 0.12)";
  const bgStyle: React.CSSProperties = {
    backgroundColor: color,
    ...(showDots
      ? {
          backgroundImage: `radial-gradient(${dotColor} 1.25px, transparent 1.25px)`,
          backgroundSize: `${dotSpacing}px ${dotSpacing}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }
      : {}),
  };

  const pillClass = isDark
    ? "bg-white/[0.08] text-white border-white/[0.14] backdrop-blur-md"
    : "bg-black/[0.045] text-stone-900 border-black/[0.08] backdrop-blur-md";

  const surfacePopoverClass = isDark
    ? "text-white border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.42)]"
    : "text-stone-900 border-black/10 shadow-[0_14px_34px_rgba(0,0,0,0.14)]";

  const iconBtnClass = isDark
    ? "hover:bg-white/15 active:bg-white/20 text-white/90 disabled:opacity-30"
    : "hover:bg-black/[0.08] active:bg-black/[0.12] text-stone-800 disabled:opacity-30";

  const roundBtnBase = isDark
    ? "mori-liquid-icon-dark p-0 leading-none [&_svg]:block [&_svg]:shrink-0 disabled:opacity-35 disabled:pointer-events-none"
    : "mori-liquid-icon-subtle p-0 leading-none [&_svg]:block [&_svg]:shrink-0 disabled:opacity-35 disabled:pointer-events-none";

  const roundBtnActive = isDark
    ? "mori-liquid-icon-active-dark p-0 leading-none [&_svg]:block [&_svg]:shrink-0"
    : "mori-liquid-icon-active p-0 leading-none [&_svg]:block [&_svg]:shrink-0";

  const fieldClass = isDark
    ? "bg-black/25 border-white/15 text-white placeholder:text-white/40 focus:border-white/40"
    : "bg-black/[0.04] border-black/10 text-stone-900 placeholder:text-stone-400 focus:border-stone-700/40";

  const canInlineEdit = (kind: ScrapbookElement["kind"]) =>
    kind === "text" ||
    kind === "sticky" ||
    kind === "checklist" ||
    kind === "code" ||
    kind === "table";

  const renderElementContent = (
    el: ScrapbookElement,
    isEditing: boolean,
    placementScale = 1,
    isFixedWidth = false,
    placement?: ScrapbookPlacement
  ) => {
    switch (el.kind) {
      case "image":
        return (
          <div className="relative group/img overflow-hidden rounded-[18px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={el.imageUrl}
              alt="Scrapbook photo"
              draggable={false}
              className="w-full h-auto max-h-[520px] object-cover block select-none rounded-[18px]"
            />
            {onOpenImageFullscreen && (
              <button
                type="button"
                data-no-drag="true"
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) return;
                  onOpenImageFullscreen(el.imageIndex);
                }}
                aria-label="Inspect photo"
                title="View fullscreen"
                className="absolute bottom-2.5 right-2.5 w-8 h-8 rounded-full bg-black/55 hover:bg-black/75 text-white border border-white/20 backdrop-blur-md flex items-center justify-center opacity-0 group-hover/img:opacity-100 [@media(hover:none)]:opacity-90 transition-opacity cursor-pointer"
              >
                <ZoomInRounded className="!text-[18px]" />
              </button>
            )}
          </div>
        );

      case "map":
        return (
          <InlineMapCard
            url={el.url}
            isDark={isDark}
            variant="modal"
            className="!my-0"
          />
        );

      case "flight":
        return (
          <InlineFlightCard
            data={el.data}
            isDark={isDark}
            variant="modal"
            disableGpuCache
            onChange={(nextFlight: FlightData) =>
              onUpdateBlock(el.blockIndex, (b) =>
                b.type === "flight" ? { ...b, data: nextFlight } : b
              )
            }
            className="!my-0"
          />
        );

      case "link":
        return (
          <LinkPreviewList
            urls={[el.url]}
            isDark={isDark}
            variant="modal"
            className="!my-0"
            rightSlot={
              <div
                data-drag-handle="true"
                title="Drag to move link"
                aria-label="Drag to move link"
                className={`shrink-0 w-7 h-10 flex items-center justify-center rounded-lg cursor-grab active:cursor-grabbing touch-none transition-colors ${
                  isDark
                    ? "text-white/40 hover:text-white/80 hover:bg-white/[0.08]"
                    : "text-stone-700/45 hover:text-stone-900/85 hover:bg-black/[0.05]"
                }`}
              >
                <DragIndicatorRounded className="!text-[18px]" />
              </div>
            }
          />
        );

      case "checklist": {
        const doneCount = el.items.filter((it) => it.checked).length;
        const totalCount = el.items.length;
        const progressPct =
          totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

        const addChecklistItem = () =>
          onUpdateBlock(el.blockIndex, (b) =>
            b.type === "checklist"
              ? {
                  ...b,
                  items: [
                    ...b.items,
                    { id: createBlockId(), checked: false, text: "" },
                  ],
                }
              : b
          );

        const headerEl = (
          <div className="mb-2.5 select-none">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span
                className={`text-[10.5px] font-semibold uppercase tracking-[0.08em] ${
                  isDark ? "text-white/50" : "text-stone-600/75"
                }`}
              >
                Checklist
              </span>
              {totalCount > 0 && (
                <span
                  className={`text-[10.5px] font-medium tabular-nums ${
                    doneCount === totalCount && totalCount > 0
                      ? isDark
                        ? "text-emerald-300"
                        : "text-emerald-700"
                      : isDark
                      ? "text-white/45"
                      : "text-stone-600/65"
                  }`}
                >
                  {doneCount} / {totalCount}
                </span>
              )}
            </div>
            {totalCount > 0 && (
              <div
                className={`h-[2px] w-full rounded-full overflow-hidden ${
                  isDark ? "bg-white/10" : "bg-stone-900/[0.08]"
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out ${
                    doneCount === totalCount
                      ? isDark
                        ? "bg-emerald-400"
                        : "bg-emerald-600"
                      : isDark
                      ? "bg-white/70"
                      : "bg-stone-900/65"
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}
          </div>
        );

        if (isEditing) {
          return (
            <div data-no-drag="true" className="px-4 py-3.5">
              {headerEl}
              <div
                className={`divide-y ${
                  isDark ? "divide-white/[0.07]" : "divide-stone-900/[0.06]"
                }`}
              >
                {el.items.map((item) => (
                  <div
                    key={item.id}
                    className="group/row flex items-center gap-2.5 py-1.5"
                  >
                    <TaskCheckbox
                      checked={item.checked}
                      onToggle={() =>
                        onUpdateBlock(el.blockIndex, (b) =>
                          b.type === "checklist"
                            ? {
                                ...b,
                                items: b.items.map((it) =>
                                  it.id === item.id
                                    ? { ...it, checked: !it.checked }
                                    : it
                                ),
                              }
                            : b
                        )
                      }
                      ariaLabel={item.checked ? "Uncheck item" : "Check item"}
                      onDarkSurface={isDark}
                      tone="ink"
                      size="sm"
                      className="!w-[16px] !h-[16px] [&_svg]:!w-2.5 [&_svg]:!h-2.5 shrink-0"
                    />
                    <input
                      type="text"
                      value={item.text}
                      placeholder="Write a task..."
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addChecklistItem();
                        }
                      }}
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateBlock(el.blockIndex, (b) =>
                          b.type === "checklist"
                            ? {
                                ...b,
                                items: b.items.map((it) =>
                                  it.id === item.id ? { ...it, text: val } : it
                                ),
                              }
                            : b
                        );
                      }}
                      className={`flex-1 min-w-0 bg-transparent border-0 outline-none p-0 text-[13.5px] font-medium leading-[1.35] ${
                        item.checked
                          ? isDark
                            ? "text-white/45 line-through placeholder:text-white/30"
                            : "text-stone-500/70 line-through placeholder:text-stone-500/45"
                          : isDark
                          ? "text-white/95 placeholder:text-white/35"
                          : "text-stone-900 placeholder:text-stone-500/50"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBlock(el.blockIndex, (b) =>
                          b.type === "checklist"
                            ? {
                                ...b,
                                items: b.items.filter((it) => it.id !== item.id),
                              }
                            : b
                        )
                      }
                      aria-label="Remove item"
                      className={`w-5 h-5 p-0 leading-none rounded-full flex items-center justify-center shrink-0 cursor-pointer opacity-0 group-hover/row:opacity-100 focus:opacity-100 transition-opacity ${iconBtnClass}`}
                    >
                      <svg
                        viewBox="0 0 12 12"
                        className="block w-[10px] h-[10px] shrink-0"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={addChecklistItem}
                className={`mt-1.5 pt-1.5 flex items-center gap-2.5 w-full text-left text-[12.5px] font-medium leading-none cursor-pointer transition-opacity opacity-65 hover:opacity-100 ${
                  isDark ? "text-white" : "text-stone-700"
                }`}
              >
                <span
                  className={`w-[16px] h-[16px] p-0 leading-none rounded-full flex items-center justify-center shrink-0 border border-dashed ${
                    isDark ? "border-white/35" : "border-stone-700/35"
                  }`}
                >
                  <svg
                    viewBox="0 0 12 12"
                    className="block w-[9px] h-[9px] shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 2.5v7M2.5 6h7" />
                  </svg>
                </span>
                <span className="leading-none">Add item</span>
              </button>
            </div>
          );
        }

        return (
          <div className="px-4 py-3.5">
            {headerEl}
            <div
              className={`divide-y ${
                isDark ? "divide-white/[0.07]" : "divide-stone-900/[0.06]"
              }`}
            >
              {el.items.map((item) => (
                <div key={item.id} className="flex items-center gap-2.5 py-1.5">
                  <span data-no-drag="true" className="shrink-0 flex items-center">
                    <TaskCheckbox
                      checked={item.checked}
                      onToggle={() =>
                        onUpdateBlock(el.blockIndex, (b) =>
                          b.type === "checklist"
                            ? {
                                ...b,
                                items: b.items.map((it) =>
                                  it.id === item.id
                                    ? { ...it, checked: !it.checked }
                                    : it
                                ),
                              }
                            : b
                        )
                      }
                      ariaLabel={item.checked ? "Uncheck item" : "Check item"}
                      onDarkSurface={isDark}
                      tone="ink"
                      size="sm"
                      className="!w-[16px] !h-[16px] [&_svg]:!w-2.5 [&_svg]:!h-2.5 shrink-0"
                    />
                  </span>
                  <span
                    className={`text-[13.5px] font-medium leading-[1.35] break-words min-w-0 flex-1 ${
                      item.checked
                        ? isDark
                          ? "text-white/45"
                          : "text-stone-600/65"
                        : isDark
                        ? "text-white/95"
                        : "text-stone-900"
                    }`}
                  >
                    <ScribbleText struck={item.checked && item.text.length > 0}>
                      {item.text || "Untitled item"}
                    </ScribbleText>
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "table": {
        const isCopied = copiedKey === el.key;
        if (isEditing) {
          return (
            <div
              data-no-drag="true"
              className={`rounded-2xl overflow-hidden border transition-colors ${
                isDark
                  ? "bg-black/25 border-white/15 text-white/95 focus-within:border-white/30"
                  : "bg-white/60 border-stone-900/[0.1] text-stone-800 focus-within:border-stone-900/25"
              }`}
            >
              <div
                className={`flex items-center justify-between gap-2 px-3 py-1.5 border-b select-none ${
                  isDark
                    ? "border-white/10 bg-white/[0.04] text-white/65"
                    : "border-stone-900/[0.08] bg-stone-900/[0.035] text-stone-500"
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0 text-[11.5px] font-medium">
                  <TableChartOutlined className="!text-[14px] opacity-70 shrink-0" />
                  <span>Table</span>
                  <span
                    className={`text-[11px] font-normal tabular-nums whitespace-nowrap ${
                      isDark ? "text-white/45" : "text-stone-400"
                    }`}
                  >
                    · {el.rows.length + 1}{" "}
                    {el.rows.length + 1 === 1 ? "row" : "rows"},{" "}
                    {el.headers.length}{" "}
                    {el.headers.length === 1 ? "col" : "cols"}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateBlock(el.blockIndex, (b) =>
                        b.type === "table"
                          ? { ...b, rows: [...b.rows, b.headers.map(() => "")] }
                          : b
                      )
                    }
                    title="Add row"
                    className={`flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      isDark
                        ? "hover:bg-white/10 text-white/75 hover:text-white"
                        : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    <AddRounded className="!text-[13px]" />
                    <span>Row</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateBlock(el.blockIndex, (b) =>
                        b.type === "table"
                          ? {
                              ...b,
                              headers: [
                                ...b.headers,
                                `Column ${b.headers.length + 1}`,
                              ],
                              rows: b.rows.map((r) => [...r, ""]),
                            }
                          : b
                      )
                    }
                    title="Add column"
                    className={`flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      isDark
                        ? "hover:bg-white/10 text-white/75 hover:text-white"
                        : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    <AddRounded className="!text-[13px]" />
                    <span>Col</span>
                  </button>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const ok = await copyTableToClipboard(el.headers, el.rows);
                      if (ok) {
                        setCopiedKey(el.key);
                        setTimeout(
                          () => setCopiedKey((p) => (p === el.key ? null : p)),
                          1800
                        );
                      }
                    }}
                    aria-label="Copy table"
                    className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                      isCopied
                        ? isDark
                          ? "bg-emerald-500/20 text-emerald-200"
                          : "bg-emerald-600/15 text-emerald-800"
                        : isDark
                        ? "hover:bg-white/10 text-white/75 hover:text-white"
                        : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900"
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <CheckRounded className="!text-[13px]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <ContentCopyOutlined className="!text-[13px]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div
                data-card-scroll="true"
                className={`w-full overflow-x-auto ${
                  isDark ? "mori-scrollbar-dark" : "mori-scrollbar"
                }`}
              >
                <table className="w-full border-collapse text-left text-[12.5px] sm:text-[13px]">
                  <thead>
                    <tr
                      className={
                        isDark
                          ? "bg-white/[0.05] border-b border-white/10"
                          : "bg-stone-900/[0.04] border-b border-stone-900/[0.08]"
                      }
                    >
                      {el.headers.map((h, ci) => (
                        <th
                          key={ci}
                          className={`p-0 border-r last:border-r-0 ${
                            isDark
                              ? "border-white/10"
                              : "border-stone-900/[0.08]"
                          }`}
                        >
                          <input
                            type="text"
                            value={h}
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateBlock(el.blockIndex, (b) =>
                                b.type === "table"
                                  ? {
                                      ...b,
                                      headers: b.headers.map((cell, i) =>
                                        i === ci ? val : cell
                                      ),
                                    }
                                  : b
                              );
                            }}
                            placeholder={`Column ${ci + 1}`}
                            className="w-full min-w-[90px] bg-transparent outline-none border-0 px-3 py-2 font-semibold placeholder:opacity-40"
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {el.rows.map((row, ri) => (
                      <tr
                        key={ri}
                        className={`border-b last:border-b-0 ${
                          isDark
                            ? "border-white/10"
                            : "border-stone-900/[0.07]"
                        }`}
                      >
                        {el.headers.map((_, ci) => (
                          <td
                            key={ci}
                            className={`p-0 border-r last:border-r-0 ${
                              isDark
                                ? "border-white/10"
                                : "border-stone-900/[0.07]"
                            }`}
                          >
                            <input
                              type="text"
                              value={row[ci] ?? ""}
                              onChange={(e) => {
                                const val = e.target.value;
                                onUpdateBlock(el.blockIndex, (b) =>
                                  b.type === "table"
                                    ? {
                                        ...b,
                                        rows: b.rows.map((r, rIdx) =>
                                          rIdx === ri
                                            ? el.headers.map((__, cIdx) =>
                                                cIdx === ci ? val : r[cIdx] ?? ""
                                              )
                                            : r
                                        ),
                                      }
                                    : b
                                );
                              }}
                              className="w-full min-w-[90px] bg-transparent outline-none border-0 px-3 py-1.5"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        }

        return (
          <div data-card-scroll="true" className="overflow-x-auto [&>div>div]:!my-0">
            <NoteContentRenderer
              content={serializeScrapbookBlockForRender(el)}
              isDark={isDark}
              variant="modal"
            />
          </div>
        );
      }

      case "code": {
        const isCopied = copiedKey === el.key;
        const isPrettified = prettifiedKey === el.key;
        const lineCount = el.code ? el.code.split(/\r?\n/).length : 0;

        const handlePrettify = (e: React.MouseEvent) => {
          e.stopPropagation();
          const result = prettifyCodeSnippet(el.code, el.language);
          if (!result.changed && result.language === el.language) return;
          onUpdateBlock(el.blockIndex, (b) =>
            b.type === "code"
              ? { ...b, code: result.code, language: result.language }
              : b
          );
          setPrettifiedKey(el.key);
          setTimeout(
            () => setPrettifiedKey((p) => (p === el.key ? null : p)),
            1500
          );
          triggerHaptic("light");
        };

        const handleCopyCode = async (e: React.MouseEvent) => {
          e.stopPropagation();
          try {
            await navigator.clipboard.writeText(el.code);
            setCopiedKey(el.key);
            setTimeout(
              () => setCopiedKey((p) => (p === el.key ? null : p)),
              1800
            );
          } catch {
            // Clipboard unavailable
          }
        };

        return (
          <div
            data-no-drag={isEditing ? "true" : undefined}
            className={`rounded-2xl overflow-hidden border transition-colors ${
              isDark
                ? "bg-black/25 border-white/15 text-white/95 focus-within:border-white/30"
                : "bg-white/60 border-stone-900/[0.1] text-stone-800 focus-within:border-stone-900/25"
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 px-3 py-1.5 border-b select-none ${
                isDark
                  ? "border-white/10 bg-white/[0.04] text-white/65"
                  : "border-stone-900/[0.08] bg-stone-900/[0.035] text-stone-500"
              }`}
            >
              <div
                className={`flex items-center gap-1.5 min-w-0 flex-1 text-[11.5px] font-medium ${
                  isDark ? "text-white/75" : "text-stone-600"
                }`}
              >
                <CodeRounded className="!text-[14px] opacity-70 shrink-0" />
                {el.language && (
                  <span className="shrink-0 uppercase text-[10px] leading-none font-mono opacity-60">
                    {el.language}
                  </span>
                )}
                {isEditing ? (
                  <input
                    type="text"
                    size={1}
                    value={el.title ?? ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      onUpdateBlock(el.blockIndex, (b) =>
                        b.type === "code" ? { ...b, title: val || undefined } : b
                      );
                    }}
                    placeholder={el.language ? "Add title..." : "Code"}
                    aria-label="Code block title"
                    className={`bg-transparent outline-none border-b border-transparent focus:border-current/30 text-[11.5px] leading-none font-medium min-w-[36px] max-w-[140px] flex-1 ${
                      isDark
                        ? "text-white/90 placeholder:text-white/55"
                        : "text-stone-700 placeholder:text-stone-500"
                    }`}
                  />
                ) : (
                  <span className="truncate">
                    {el.title || el.language || "Code"}
                  </span>
                )}
                <span
                  className={`text-[11px] leading-none font-normal tabular-nums whitespace-nowrap shrink-0 ${
                    isDark ? "text-white/45" : "text-stone-400"
                  }`}
                >
                  · {lineCount} {lineCount === 1 ? "line" : "lines"},{" "}
                  {el.code.length} {el.code.length === 1 ? "char" : "chars"}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={handlePrettify}
                  aria-label={isPrettified ? "Formatted" : "Prettify code"}
                  title={isPrettified ? "Formatted" : "Prettify code"}
                  className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                    isPrettified
                      ? isDark
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "bg-emerald-600/15 text-emerald-800"
                      : isDark
                      ? "bg-white/[0.09] hover:bg-white/[0.16] text-white/80 hover:text-white"
                      : "bg-stone-900/[0.06] hover:bg-stone-900/[0.11] text-stone-700 hover:text-stone-900"
                  }`}
                >
                  {isPrettified ? (
                    <CheckRounded className="!text-[14px]" />
                  ) : (
                    <AutoFixHighRounded className="!text-[14px]" />
                  )}
                </button>
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={handleCopyCode}
                  aria-label="Copy code snippet"
                  title="Copy code"
                  className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                    isCopied
                      ? isDark
                        ? "bg-emerald-500/20 text-emerald-200"
                        : "bg-emerald-600/15 text-emerald-800"
                      : isDark
                      ? "bg-white/[0.09] hover:bg-white/[0.16] text-white/80 hover:text-white"
                      : "bg-stone-900/[0.06] hover:bg-stone-900/[0.11] text-stone-700 hover:text-stone-900"
                  }`}
                >
                  {isCopied ? (
                    <CheckRounded className="!text-[14px]" />
                  ) : (
                    <ContentCopyOutlined className="!text-[13px]" />
                  )}
                </button>
              </div>
            </div>

            {isEditing ? (
              <textarea
                autoFocus
                value={el.code}
                rows={Math.max(2, lineCount)}
                placeholder="Write or paste code..."
                spellCheck={false}
                onChange={(e) => {
                  const val = e.target.value;
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.max(56, e.currentTarget.scrollHeight)}px`;
                  onUpdateBlock(el.blockIndex, (b) =>
                    b.type === "code" ? { ...b, code: val } : b
                  );
                }}
                className={`w-full block bg-transparent border-0 outline-none resize-none p-3 m-0 text-[12.5px] sm:text-[13px] leading-relaxed font-mono [tab-size:2] ${
                  isDark
                    ? "text-white/95 placeholder:text-white/35"
                    : "text-stone-800 placeholder:text-stone-400"
                }`}
              />
            ) : (
              <pre
                className={`p-3 m-0 text-[12.5px] sm:text-[13px] leading-relaxed font-mono whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] ${
                  isDark ? "mori-scrollbar-dark" : "mori-scrollbar"
                }`}
              >
                <code>{el.code}</code>
              </pre>
            )}
          </div>
        );
      }

      case "sticky":
        return (
          <div
            style={{ backgroundColor: el.color }}
            className="w-full min-h-[180px] rounded-[18px] p-4 shadow-[0_10px_24px_-6px_rgba(0,0,0,0.22)] border border-black/[0.08] text-stone-900 flex flex-col"
          >
            {isEditing ? (
              <textarea
                data-no-drag="true"
                autoFocus
                value={el.text}
                placeholder="Write a sticky note..."
                rows={4}
                onChange={(e) => {
                  const val = e.target.value;
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.max(120, e.currentTarget.scrollHeight)}px`;
                  handleUpdateSticky(el.id, { text: val });
                }}
                onBlur={() =>
                  setEditingKey((prev) => (prev === el.key ? null : prev))
                }
                className="w-full flex-1 bg-transparent border-0 outline-none resize-none overflow-hidden text-[15px] font-medium leading-snug text-stone-900 placeholder:text-stone-900/40 caret-stone-900 p-0 m-0"
              />
            ) : (
              <div
                className={`text-[15px] font-medium leading-snug whitespace-pre-wrap break-words ${
                  el.text ? "text-stone-900" : "text-stone-900/40 italic"
                }`}
              >
                {el.text || "Double-click to write..."}
              </div>
            )}
          </div>
        );

      case "text":
      default: {
        const fontSizePx = round1(BASE_TEXT_FONT_SIZE * placementScale);
        const textAlign = placement?.align ?? "left";
        const isBold = placement?.bold === true;
        const customColor = placement?.textColor;
        const customBg = placement?.highlight;
        if (isEditing) {
          return (
            <div
              data-no-drag="true"
              style={customBg ? { backgroundColor: customBg } : undefined}
              className={`px-2 py-1 rounded-lg ${
                isFixedWidth ? "grid w-full" : "inline-grid max-w-full"
              }`}
            >
              <span
                aria-hidden="true"
                style={{
                  fontSize: `${fontSizePx}px`,
                  textAlign,
                  fontWeight: isBold ? 700 : 500,
                }}
                className="col-start-1 row-start-1 invisible whitespace-pre-wrap break-words leading-snug tracking-[-0.015em] min-w-[2ch] p-0 m-0"
              >
                {(el.text || "Text") + (el.text.endsWith("\n") ? " " : "")}
              </span>
              <textarea
                autoFocus
                value={el.text}
                rows={1}
                placeholder="Text"
                style={{
                  fontSize: `${fontSizePx}px`,
                  textAlign,
                  fontWeight: isBold ? 700 : 500,
                  color: customColor || undefined,
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateBlock(el.blockIndex, (b) =>
                    b.type === "text" ? { ...b, text: val } : b
                  );
                }}
                onBlur={() => {
                  if (!el.text.trim()) {
                    onDeleteElement(el);
                    setSingleSelection(null);
                  }
                  setEditingKey((prev) => (prev === el.key ? null : prev));
                }}
                className={`col-start-1 row-start-1 w-full h-full bg-transparent border-0 outline-none resize-none overflow-hidden leading-snug tracking-[-0.015em] p-0 m-0 ${
                  !customColor
                    ? isDark
                      ? "text-white placeholder:text-white/35 caret-white"
                      : "text-stone-900 placeholder:text-stone-900/30 caret-stone-900"
                    : ""
                }`}
              />
            </div>
          );
        }

        return (
          <div
            style={{
              fontSize: `${fontSizePx}px`,
              textAlign,
              fontWeight: isBold ? 700 : 500,
              color: customColor || undefined,
              backgroundColor: customBg || undefined,
            }}
            className={`px-2 py-1 rounded-lg leading-snug tracking-[-0.015em] ${
              !customColor
                ? isDark
                  ? "text-white/95"
                  : "text-stone-900"
                : ""
            }`}
          >
            <NoteContentRenderer
              content={el.text}
              isDark={isDark}
              variant="modal"
              fontScale={placementScale}
            />
          </div>
        );
      }
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      fullScreen
      maxWidth={false}
      PaperProps={{
        elevation: 0,
        style: {
          width: "100vw",
          height: "100dvh",
          maxWidth: "100vw",
          maxHeight: "100dvh",
          margin: 0,
          borderRadius: 0,
          ...getNoteSurfaceStyle(color, 380),
        },
        className: "overflow-hidden !rounded-none !border-0 relative select-none",
      }}
    >
      {/* Hidden file picker for adding photos directly in Scrapbook */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />

      {/* Full-viewport interactive stage */}
      <div
        ref={stageRef}
        data-canvas-bg="true"
        onPointerDown={handleStagePointerDown}
        onPointerUp={handleStagePointerUpOrCancel}
        onPointerCancel={handleStagePointerUpOrCancel}
        onDoubleClick={(e) => {
          if (
            e.target !== e.currentTarget &&
            !(
              e.target instanceof Element &&
              e.target.getAttribute("data-canvas-bg") === "true"
            )
          ) {
            return;
          }
          const stage = stageRef.current;
          if (!stage) return;
          const rect = stage.getBoundingClientRect();
          const vp = viewportRef.current;
          spawnFreeformText({
            x: (e.clientX - rect.left - vp.x) / vp.zoom,
            y: (e.clientY - rect.top - vp.y) / vp.zoom,
          });
        }}
        onDragEnter={handleStageDragEnter}
        onDragOver={handleStageDragOver}
        onDragLeave={handleStageDragLeave}
        onDrop={handleStageDrop}
        style={bgStyle}
        className={`relative isolate w-full h-full overflow-hidden touch-none ${
          isPanning ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        {/* Drag-and-drop overlay (desktop, iPad Split View, mobile drag) */}
        {isDragOver && (
          <div
            className={`pointer-events-none fixed inset-4 z-50 rounded-[28px] border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-colors ${
              isDark
                ? "border-white/55 bg-black/25 text-white"
                : "border-stone-900/45 bg-white/35 text-stone-900"
            }`}
          >
            <CloudUploadOutlined className="!text-4xl opacity-80" />
            <p className="text-sm font-semibold">
              Drop image, link, table, code, or text
            </p>
          </div>
        )}
        {/* Live ink canvas (bypasses React/SVG during Apple Pencil & touch scribbles) */}
        <canvas
          ref={activeCanvasRef}
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            zIndex: toolMode === "highlighter" ? 0 : 20,
            opacity:
              toolMode === "highlighter" ? (isDark ? 0.34 : 0.36) : 1,
            display:
              toolMode === "pen" || toolMode === "highlighter"
                ? "block"
                : "none",
          }}
        />
        {/* World space transform layer (2D translate/scale without permanent will-change so browsers re-rasterize fonts sharply when zoomed) */}
        <div
          data-canvas-bg="true"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
            transformOrigin: "0 0",
            zIndex: 1,
            ...(isPanning ? { willChange: "transform" } : {}),
          }}
          className="mori-scrapbook-world absolute top-0 left-0 w-0 h-0"
        >
          {/* Connector arrows layer (tracks cards live) */}
          {connectors.length > 0 && (
            <svg
              width={1}
              height={1}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                overflow: "visible",
                zIndex: 0,
              }}
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="mori-scrapbook-arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path
                    d="M 0 1.2 L 9 5 L 0 8.8 L 2 5 z"
                    fill={isDark ? "#e7e5e4" : "#292524"}
                  />
                </marker>
                <marker
                  id="mori-scrapbook-arrow-active"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.2 L 9 5 L 0 8.8 L 2 5 z" fill="#3b82f6" />
                </marker>
              </defs>
              {connectors.map((conn) => {
                const fromP = items[conn.fromKey];
                const toP = items[conn.toKey];
                if (!fromP || !toP) return null;
                const fromSz = itemSizes[conn.fromKey];
                const toSz = itemSizes[conn.toKey];
                const fw = fromSz ? fromSz.w : fromP.w;
                const fh = fromSz ? fromSz.h : fromP.h ?? 140;
                const tw = toSz ? toSz.w : toP.w;
                const th = toSz ? toSz.h : toP.h ?? 140;
                const fcx = fromP.x + fw / 2;
                const fcy = fromP.y + fh / 2;
                const tcx = toP.x + tw / 2;
                const tcy = toP.y + th / 2;
                const [x1, y1] = getBoxEdgePoint(fcx, fcy, fw, fh, tcx, tcy);
                const [x2, y2] = getBoxEdgePoint(tcx, tcy, tw, th, fcx, fcy);
                const isActive = selectedConnectorId === conn.id;
                const strokeColor = isActive
                  ? "#3b82f6"
                  : conn.color || (isDark ? "#e7e5e4" : "#292524");
                const hasArrow = conn.arrow !== false;
                const dx = x2 - x1;
                const dy = y2 - y1;
                const len = Math.hypot(dx, dy) || 1;
                const lineEndX = hasArrow ? x2 - (dx / len) * 2 : x2;
                const lineEndY = hasArrow ? y2 - (dy / len) * 2 : y2;
                return (
                  <g key={conn.id}>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="transparent"
                      strokeWidth={16}
                      style={{ cursor: "pointer", pointerEvents: "stroke" }}
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        setSingleSelection(null);
                        setSelectedConnectorId(conn.id);
                      }}
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={lineEndX}
                      y2={lineEndY}
                      stroke={strokeColor}
                      strokeWidth={isActive ? 2.5 : 2}
                      strokeDasharray={conn.dashed ? "7 5" : undefined}
                      strokeLinecap={conn.dashed ? "round" : "butt"}
                      style={{ pointerEvents: "none" }}
                    />
                    {hasArrow && (
                      <line
                        x1={x2 - (dx / len) * 2}
                        y1={y2 - (dy / len) * 2}
                        x2={x2}
                        y2={y2}
                        stroke="transparent"
                        strokeWidth={isActive ? 2.5 : 2}
                        markerEnd={
                          isActive
                            ? "url(#mori-scrapbook-arrow-active)"
                            : "url(#mori-scrapbook-arrow)"
                        }
                        style={{ pointerEvents: "none" }}
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          )}

          {/* Highlighter doodle layer (behind cards) */}
          <StrokeSvgLayer
            strokes={highlighterStrokes}
            zIndex={0}
            strokeOpacity={isDark ? 0.34 : 0.36}
          />

          {allElements.map((el) => {
            const p = items[el.key];
            if (!p) return null;
            const isSelected = selectedKey === el.key;
            const isMultiSelected =
              selectedKeys.size > 1 && selectedKeys.has(el.key);
            const isConnectSource =
              toolMode === "connect" && connectFromKey === el.key;
            const isLocked = p.locked === true;
            const isEditing = editingKey === el.key;
            const isDraggingThis = activeDragKey === el.key;
            const isRotatingThis = activeRotateKey === el.key;
            const isScalingThis = activeScaleKey === el.key;
            const rotation = p.rotation ?? 0;

            const isFreeformText = el.kind === "text";
            const isSticky = el.kind === "sticky";
            const isFramelessRichCard =
              el.kind === "flight" ||
              el.kind === "map" ||
              el.kind === "link" ||
              el.kind === "code" ||
              el.kind === "table" ||
              el.kind === "image" ||
              el.kind === "sticky";
            const cardRadiusClass =
              el.kind === "map"
                ? "rounded-[22px]"
                : el.kind === "image"
                ? "rounded-[18px]"
                : el.kind === "sticky"
                ? "rounded-[18px]"
                : el.kind === "table" && !isEditing
                ? "rounded-xl"
                : el.kind === "code" || el.kind === "table" || el.kind === "link"
                ? "rounded-2xl"
                : "rounded-[20px]";

            return (
              <div
                key={el.key}
                ref={(node) => {
                  if (node) itemRefs.current.set(el.key, node);
                  else itemRefs.current.delete(el.key);
                }}
                onPointerDown={(e) => handleCardPointerDown(el.key, e)}
                onDoubleClick={(e) => {
                  if (
                    isLocked ||
                    !canInlineEdit(el.kind) ||
                    isInteractiveTarget(e.target)
                  ) {
                    return;
                  }
                  e.stopPropagation();
                  setSingleSelection(el.key);
                  setEditingKey(el.key);
                }}
                onClickCapture={(e) => {
                  if (suppressNextClickRef.current) {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                style={{
                  transform:
                    rotation !== 0
                      ? `translate(${p.x}px, ${p.y}px) rotate(${rotation}deg)`
                      : `translate(${p.x}px, ${p.y}px)`,
                  ...(isFreeformText && !p.fixedW
                    ? { width: "fit-content", maxWidth: `${p.w}px` }
                    : { width: `${p.w}px` }),
                  zIndex: p.z,
                }}
                className={`group/card absolute top-0 left-0 transition-shadow duration-150 ${
                  toolMode === "connect"
                    ? "cursor-crosshair"
                    : isLocked
                    ? "cursor-default"
                    : isDraggingThis
                    ? "cursor-grabbing"
                    : "cursor-grab"
                }`}
              >
                {/* Floating toolbar above selected card */}
                {isSelected && (
                  <div
                    data-no-drag="true"
                    style={{
                      transform: `scale(${Math.min(1.5, Math.max(0.85, 1 / viewport.zoom))})`,
                      transformOrigin: "bottom left",
                    }}
                    className={`absolute -top-11 left-0 z-50 h-9 px-2 rounded-full border flex items-center gap-0.5 whitespace-nowrap ${pillClass}`}
                  >
                    <span className="text-[11px] font-semibold opacity-65 px-1.5 select-none">
                      {ELEMENT_LABELS[el.kind]}
                    </span>

                    {canInlineEdit(el.kind) && !isLocked && (
                      <>
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditingKey((prev) =>
                              prev === el.key ? null : el.key
                            )
                          }
                          title={isEditing ? "Finish editing" : "Edit content"}
                          aria-label={
                            isEditing ? "Finish editing" : "Edit content"
                          }
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            isEditing
                              ? isDark
                                ? "bg-white text-stone-900"
                                : "bg-stone-900 text-white"
                              : iconBtnClass
                          }`}
                        >
                          {isEditing ? (
                            <CheckRounded className="!text-[15px]" />
                          ) : (
                            <EditOutlined className="!text-[15px]" />
                          )}
                        </button>
                      </>
                    )}

                    {/* Inline quick styling for selected freeform text */}
                    {isFreeformText && !isLocked && (
                      <>
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedCard((cur) => ({
                              ...cur,
                              bold: cur.bold ? undefined : true,
                            }))
                          }
                          title="Bold"
                          aria-label="Toggle bold"
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            p.bold
                              ? isDark
                                ? "bg-white text-stone-900"
                                : "bg-stone-900 text-white"
                              : iconBtnClass
                          }`}
                        >
                          <FormatBoldRounded className="!text-[16px]" />
                        </button>
                        {(
                          [
                            { id: "left", Icon: FormatAlignLeftRounded, label: "Align left" },
                            { id: "center", Icon: FormatAlignCenterRounded, label: "Align center" },
                            { id: "right", Icon: FormatAlignRightRounded, label: "Align right" },
                          ] as const
                        ).map(({ id, Icon, label }) => {
                          const active = (p.align ?? "left") === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() =>
                                updateSelectedCard((cur) => ({
                                  ...cur,
                                  align: id === "left" ? undefined : id,
                                }))
                              }
                              title={label}
                              aria-label={label}
                              className={`w-6 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                active
                                  ? isDark
                                    ? "bg-white/20 text-white"
                                    : "bg-black/10 text-stone-900"
                                  : iconBtnClass
                              }`}
                            >
                              <Icon className="!text-[14px]" />
                            </button>
                          );
                        })}
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        {(isDark ? TEXT_COLOR_DARK : TEXT_COLOR_LIGHT).map(
                          (swatch) => {
                            const active = p.textColor === swatch;
                            return (
                              <button
                                key={swatch}
                                type="button"
                                onClick={() =>
                                  updateSelectedCard((cur) => ({
                                    ...cur,
                                    textColor:
                                      cur.textColor === swatch ? undefined : swatch,
                                  }))
                                }
                                aria-label={`Text color ${swatch}`}
                                title="Text color"
                                style={{ backgroundColor: swatch }}
                                className={`w-4 h-4 mx-[1px] rounded-full border shrink-0 cursor-pointer transition-transform hover:scale-110 ${
                                  active
                                    ? isDark
                                      ? "ring-2 ring-white border-transparent scale-110"
                                      : "ring-2 ring-stone-900 border-transparent scale-110"
                                    : isDark
                                    ? "border-white/30"
                                    : "border-black/20"
                                }`}
                              />
                            );
                          }
                        )}
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        {(isDark ? TEXT_HL_DARK : TEXT_HL_LIGHT).map((hl) => {
                          const active = p.highlight === hl;
                          return (
                            <button
                              key={hl}
                              type="button"
                              onClick={() =>
                                updateSelectedCard((cur) => ({
                                  ...cur,
                                  highlight: cur.highlight === hl ? undefined : hl,
                                }))
                              }
                              aria-label="Highlight color"
                              title="Highlight"
                              style={{ backgroundColor: hl }}
                              className={`w-4 h-4 mx-[1px] rounded-[4px] border shrink-0 cursor-pointer transition-transform hover:scale-110 ${
                                active
                                  ? isDark
                                    ? "ring-2 ring-white border-transparent scale-110"
                                    : "ring-2 ring-stone-900 border-transparent scale-110"
                                  : isDark
                                  ? "border-white/30"
                                  : "border-black/20"
                              }`}
                            />
                          );
                        })}
                      </>
                    )}

                    {/* Sticky note color swatches */}
                    {isSticky && !isLocked && (
                      <>
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        {STICKY_COLORS.map((sc) => {
                          const active = el.color === sc;
                          return (
                            <button
                              key={sc}
                              type="button"
                              onClick={() =>
                                handleUpdateSticky(el.id, { color: sc })
                              }
                              aria-label={`Sticky color ${sc}`}
                              title="Sticky color"
                              style={{ backgroundColor: sc }}
                              className={`w-4 h-4 mx-[1px] rounded-full border shrink-0 cursor-pointer transition-transform hover:scale-110 ${
                                active
                                  ? isDark
                                    ? "ring-2 ring-white border-transparent scale-110"
                                    : "ring-2 ring-stone-900 border-transparent scale-110"
                                  : "border-black/20"
                              }`}
                            />
                          );
                        })}
                      </>
                    )}

                    {rotation !== 0 && !isLocked && (
                      <>
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedCard((cur) => ({
                              ...cur,
                              rotation: 0,
                            }))
                          }
                          title="Reset rotation to 0°"
                          aria-label="Straighten card"
                          className={`px-2 h-7 rounded-full text-[10.5px] font-semibold tabular-nums transition-colors cursor-pointer ${iconBtnClass}`}
                        >
                          {rotation > 0 ? `+${rotation}°` : `${rotation}°`}
                        </button>
                      </>
                    )}
                    <span
                      className={`w-px h-4 mx-0.5 ${
                        isDark ? "bg-white/15" : "bg-black/10"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setConnectFromKey(el.key);
                        setToolMode("connect");
                        triggerHaptic("light");
                      }}
                      title="Draw arrow connector from this item"
                      aria-label="Connect item"
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
                    >
                      <EastRounded className="!text-[15px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicateElement(el)}
                      title="Duplicate (Ctrl+D)"
                      aria-label="Duplicate element"
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
                    >
                      <ContentCopyOutlined className="!text-[14px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedCard((cur) => {
                          const next = { ...cur };
                          if (next.locked) delete next.locked;
                          else next.locked = true;
                          return next;
                        })
                      }
                      title={isLocked ? "Unlock item" : "Lock item"}
                      aria-label={isLocked ? "Unlock item" : "Lock item"}
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isLocked
                          ? isDark
                            ? "bg-amber-400/25 text-amber-200"
                            : "bg-amber-500/20 text-amber-900"
                          : iconBtnClass
                      }`}
                    >
                      {isLocked ? (
                        <LockOutlined className="!text-[15px]" />
                      ) : (
                        <LockOpenOutlined className="!text-[15px]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedCard((cur, all) => {
                          let minZ = Infinity;
                          for (const v of Object.values(all)) {
                            if (v.z < minZ) minZ = v.z;
                          }
                          return { ...cur, z: Math.max(0, minZ - 1) };
                        })
                      }
                      title="Send to back"
                      aria-label="Send to back"
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
                    >
                      <FlipToBackRounded className="!text-[15px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedCard((cur, all) => {
                          let maxZ = 0;
                          for (const v of Object.values(all)) {
                            if (v.z > maxZ) maxZ = v.z;
                          }
                          return { ...cur, z: maxZ + 1 };
                        })
                      }
                      title="Bring to front"
                      aria-label="Bring to front"
                      className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
                    >
                      <FlipToFrontRounded className="!text-[15px]" />
                    </button>
                    {!isLocked && (
                      <>
                        <span
                          className={`w-px h-4 mx-0.5 ${
                            isDark ? "bg-white/15" : "bg-black/10"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteElementsWithUndo([el])}
                          title="Remove element (Delete)"
                          aria-label="Remove element"
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            isDark
                              ? "hover:bg-red-500/25 text-white/80 hover:text-red-200"
                              : "hover:bg-red-500/15 text-stone-700 hover:text-red-600"
                          }`}
                        >
                          <DeleteOutlineRounded className="!text-[15px]" />
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Card surface */}
                <div
                  className={`relative transition-all duration-150 ${
                    enteringKeys.has(el.key) ? "animate-mori-canvas-enter" : ""
                  } ${
                    isFreeformText
                      ? `rounded-xl bg-transparent border border-dashed ${
                          isConnectSource
                            ? "border-sky-500 ring-2 ring-sky-400/70"
                            : isMultiSelected
                            ? "border-sky-500 ring-2 ring-sky-400/60"
                            : isSelected || isEditing
                            ? isDark
                              ? "border-white/55 ring-1 ring-white/25"
                              : "border-stone-900/45 ring-1 ring-stone-900/15"
                            : isDark
                            ? "border-transparent hover:border-white/25"
                            : "border-transparent hover:border-stone-900/20"
                        }`
                      : `${cardRadiusClass} ${
                          isFramelessRichCard
                            ? "bg-transparent border-0"
                            : isDark
                            ? "border bg-black/25 border-white/15"
                            : "border bg-white/45 border-stone-900/[0.09]"
                        } ${
                          isConnectSource
                            ? "ring-2 ring-sky-500"
                            : isMultiSelected
                            ? "ring-2 ring-sky-400/80"
                            : isSelected
                            ? isDark
                              ? "ring-2 ring-white/85"
                              : "ring-2 ring-stone-900/85"
                            : isDraggingThis
                            ? "shadow-[0_24px_56px_-12px_rgba(0,0,0,0.35)]"
                            : !isFramelessRichCard
                            ? isDark
                              ? "shadow-[0_8px_24px_-8px_rgba(0,0,0,0.45)] hover:border-white/30"
                              : "shadow-[0_8px_24px_-8px_rgba(0,0,0,0.12)] hover:border-black/20"
                            : ""
                        }`
                  }`}
                >
                  {isLocked && (
                    <div
                      aria-label="Locked"
                      className={`pointer-events-none absolute -top-2 -right-2 z-30 w-5 h-5 rounded-full flex items-center justify-center border shadow-sm ${
                        isDark
                          ? "bg-stone-900 border-white/30 text-amber-200"
                          : "bg-white border-black/15 text-amber-700"
                      }`}
                    >
                      <LockOutlined className="!text-[11px]" />
                    </div>
                  )}

                  {renderElementContent(
                    el,
                    isEditing,
                    p.scale ?? 1,
                    p.fixedW === true,
                    p
                  )}

                  {/* Live angle indicator while rotating */}
                  {isRotatingThis && (
                    <div
                      data-no-drag="true"
                      style={{
                        transform: `translate(-50%, -50%) rotate(${-rotation}deg) scale(${Math.min(1.5, Math.max(0.85, 1 / viewport.zoom))})`,
                      }}
                      className={`pointer-events-none absolute top-1/2 left-1/2 z-30 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums border shadow-sm ${pillClass}`}
                    >
                      {rotation > 0 ? `+${rotation}°` : `${rotation}°`}
                    </div>
                  )}

                  {/* Live scale indicator while scaling text */}
                  {isScalingThis && isFreeformText && (
                    <div
                      data-no-drag="true"
                      style={{
                        transform: `translate(-50%, -50%) rotate(${-rotation}deg) scale(${Math.min(1.5, Math.max(0.85, 1 / viewport.zoom))})`,
                      }}
                      className={`pointer-events-none absolute top-1/2 left-1/2 z-30 px-2.5 py-1 rounded-full text-[12px] font-semibold tabular-nums border shadow-sm whitespace-nowrap ${pillClass}`}
                    >
                      {Math.round((p.scale ?? 1) * 100)}%
                    </div>
                  )}

                  {/* Invisible corner rotation hit zones (strictly outside corners so scale dots stay clean) */}
                  {!isLocked &&
                    ROTATE_CORNERS.map((corner) => (
                      <div
                        key={corner.id}
                        data-no-drag="true"
                        onPointerDown={(e) => handleCardRotateDown(el.key, e)}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          if ((itemsRef.current[el.key]?.rotation ?? 0) === 0)
                            return;
                          pushUndo(itemsRef.current);
                          const next = {
                            ...itemsRef.current,
                            [el.key]: {
                              ...itemsRef.current[el.key],
                              rotation: 0,
                            },
                          };
                          itemsRef.current = next;
                          setItems(next);
                          commitLayout(next);
                          triggerHaptic("light");
                        }}
                        aria-label={corner.label}
                        style={{
                          cursor: isRotatingThis
                            ? "grabbing"
                            : getRotateCursor(corner.cursorBaseDeg + rotation),
                        }}
                        className={`absolute ${corner.posClass} z-10 w-7 h-7 touch-none`}
                      />
                    ))}

                  {/* Freeform text handles: left & right pills wrap/unwrap width; all 4 corners scale proportionally */}
                  {!isLocked && isFreeformText ? (
                    <>
                      {TEXT_WRAP_SIDES.map((side) => (
                        <div
                          key={side.id}
                          data-no-drag="true"
                          onPointerDown={(e) =>
                            handleTextWrapDown(el.key, side.id, e)
                          }
                          aria-label={side.label}
                          title="Drag to wrap or unwrap text"
                          style={{ cursor: getResizeCursor(0, rotation) }}
                          className={`absolute top-1/2 -translate-y-1/2 ${side.posClass} z-20 w-5 h-7 max-h-[calc(100%-16px)] flex items-center justify-center touch-none transition-opacity ${
                            isSelected
                              ? "opacity-95 hover:opacity-100"
                              : "opacity-0 group-hover/card:opacity-65 hover:!opacity-100"
                          }`}
                        >
                          <span
                            className={`w-[4px] h-4 max-h-full rounded-full border shadow-sm ${
                              isDark
                                ? "bg-white border-stone-900/40"
                                : "bg-stone-900 border-white/60"
                            }`}
                          />
                        </div>
                      ))}

                      {TEXT_SCALE_CORNERS.map((corner) => (
                        <div
                          key={corner.id}
                          data-no-drag="true"
                          onPointerDown={(e) =>
                            handleCardResizeDown(el, e, corner.id)
                          }
                          aria-label={corner.label}
                          title="Drag corner to scale text"
                          style={{
                            cursor: getResizeCursor(
                              corner.baseCursorDeg,
                              rotation
                            ),
                          }}
                          className={`absolute ${corner.posClass} z-20 w-5 h-5 rounded-full flex items-center justify-center touch-none transition-opacity ${
                            isSelected
                              ? "opacity-100"
                              : "opacity-0 group-hover/card:opacity-100"
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-full border-2 shadow-sm ${
                              isDark
                                ? "bg-stone-900 border-white"
                                : "bg-white border-stone-900"
                            }`}
                          />
                        </div>
                      ))}
                    </>
                  ) : !isLocked ? (
                    /* Width resize handle (bottom-right corner for cards) */
                    <div
                      data-no-drag="true"
                      onPointerDown={(e) => handleCardResizeDown(el, e, "br")}
                      aria-label="Resize card width"
                      title="Drag to resize"
                      style={{ cursor: getResizeCursor(45, rotation) }}
                      className={`absolute -bottom-2 -right-2 z-20 w-6 h-6 rounded-full flex items-center justify-center touch-none transition-opacity ${
                        isSelected
                          ? "opacity-100"
                          : "opacity-0 group-hover/card:opacity-100"
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full border-2 shadow-sm ${
                          isDark
                            ? "bg-stone-900 border-white"
                            : "bg-white border-stone-900"
                        }`}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
          {/* Apple Freeform-style inline draft text box right on the canvas */}
          {draftText && (
            <div
              data-no-drag="true"
              style={{
                transform: `translate(${draftText.x}px, ${draftText.y}px)`,
                width: `${draftText.w}px`,
                zIndex: draftText.z,
              }}
              className="absolute top-0 left-0"
            >
              <div
                className={`rounded-xl px-3 py-2 border-2 transition-shadow animate-mori-canvas-enter ${
                  isDark
                    ? "border-sky-400 bg-white/[0.08] shadow-[0_0_0_4px_rgba(56,189,248,0.18)]"
                    : "border-blue-500 bg-white/70 shadow-[0_0_0_4px_rgba(59,130,246,0.16)]"
                }`}
              >
              <textarea
                ref={draftTextareaRef}
                value={draftText.value}
                rows={1}
                placeholder="Type here..."
                onChange={(e) => {
                  const val = e.target.value;
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.height = `${Math.max(32, e.currentTarget.scrollHeight)}px`;
                  setDraftText((prev) => (prev ? { ...prev, value: val } : null));
                }}
                onBlur={commitDraftText}
                style={{ fontSize: `${BASE_TEXT_FONT_SIZE}px` }}
                className={`w-full bg-transparent border-0 outline-none resize-none overflow-hidden font-medium leading-snug tracking-[-0.015em] p-0 m-0 ${
                  isDark
                    ? "text-white placeholder:text-white/55 caret-sky-400"
                    : "text-stone-900 placeholder:text-stone-700/50 caret-blue-600"
                }`}
              />
              </div>
            </div>
          )}
          {/* Smart alignment snap guides */}
          {snapGuides.length > 0 && (
            <svg
              width={1}
              height={1}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                overflow: "visible",
                pointerEvents: "none",
                zIndex: 10001,
              }}
              aria-hidden="true"
            >
              {snapGuides.map((g, i) =>
                g.orientation === "v" ? (
                  <line
                    key={i}
                    x1={g.pos}
                    y1={g.start}
                    x2={g.pos}
                    y2={g.end}
                    stroke="#3b82f6"
                    strokeWidth={1 / viewport.zoom}
                    strokeDasharray={`${4 / viewport.zoom} ${4 / viewport.zoom}`}
                  />
                ) : (
                  <line
                    key={i}
                    x1={g.start}
                    y1={g.pos}
                    x2={g.end}
                    y2={g.pos}
                    stroke="#3b82f6"
                    strokeWidth={1 / viewport.zoom}
                    strokeDasharray={`${4 / viewport.zoom} ${4 / viewport.zoom}`}
                  />
                )
              )}
            </svg>
          )}

          {/* Marquee selection rectangle (Shift + drag) */}
          {marquee && (
            <div
              style={{
                transform: `translate(${Math.min(marquee.x1, marquee.x2)}px, ${Math.min(marquee.y1, marquee.y2)}px)`,
                width: `${Math.abs(marquee.x2 - marquee.x1)}px`,
                height: `${Math.abs(marquee.y2 - marquee.y1)}px`,
                zIndex: 10002,
              }}
              className="pointer-events-none absolute top-0 left-0 rounded-md border border-sky-500 bg-sky-400/15"
            />
          )}

          {/* Pen doodle layer (above cards so annotations stay crisp across elements) */}
          <StrokeSvgLayer strokes={penStrokes} zIndex={10000} />
        </div>

        {/* Full-viewport drawing & erasing capture overlay when Draw mode is active */}
        {isDrawMode && (
          <div
            ref={drawOverlayRef}
            data-no-drag="true"
            onPointerDown={handleDrawPointerDown}
            onPointerUp={handleStagePointerUpOrCancel}
            onPointerCancel={handleStagePointerUpOrCancel}
            style={{
              touchAction: "none",
              WebkitTouchCallout: "none",
              WebkitUserSelect: "none",
            }}
            className={`fixed inset-0 z-30 select-none ${
              toolMode === "eraser" ? "cursor-cell" : "cursor-crosshair"
            }`}
          />
        )}

        {/* Empty state */}
        {allElements.length === 0 && !draftText && strokes.length === 0 && (
          <div
            data-canvas-bg="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
          >
            <div
              className={`pointer-events-auto max-w-sm rounded-[24px] border px-6 py-5 text-center ${pillClass}`}
            >
              <GridViewRounded className="!text-3xl opacity-50 mb-2" />
              <p className="text-sm font-semibold">Blank scrapbook canvas</p>
              <p
                className={`text-xs mt-1 leading-relaxed ${
                  isDark ? "text-white/65" : "text-stone-600"
                }`}
              >
                Use the rounded buttons above to add text, checklists, tables,
                code, flights, maps, links, or photos and arrange them freely.
              </p>
            </div>
          </div>
        )}

        {/* Top Floating Header — frameless NoteModal-style tonal circular controls, locked 3-col desktop grid */}
        <div
          data-no-drag="true"
          style={
            isCompactViewport
              ? {
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  paddingTop: "max(0.75rem, env(safe-area-inset-top))",
                }
              : {
                  display: "grid",
                  gridTemplateColumns: "1fr auto 1fr",
                  alignItems: "center",
                  gap: 12,
                  paddingTop: "max(0.9rem, env(safe-area-inset-top))",
                }
          }
          className="pointer-events-none fixed top-0 left-0 right-0 z-40 px-2.5 sm:px-6"
        >
          {/* Mobile Row 1: Title + Right Controls */}
          {isCompactViewport ? (
            <div className="flex items-center justify-between gap-2 w-full">
              <div
                className={`pointer-events-auto flex items-center gap-2 flex-1 min-w-0 ${
                  isDark ? "text-white" : "text-stone-900"
                }`}
              >
                <input
                  type="text"
                  value={title}
                  onChange={(e) => onTitleChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Scrapbook"
                  aria-label="Scrapbook title"
                  className={`w-full min-w-0 bg-transparent outline-none border-b border-transparent focus:border-current/30 text-[16px] font-display font-medium tracking-[-0.02em] truncate p-0 transition-colors ${
                    isDark
                      ? "text-white placeholder:text-white/45"
                      : "text-stone-900 placeholder:text-stone-600/55"
                  }`}
                />
              </div>

              <div className="pointer-events-auto flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  aria-label="Undo arrangement"
                  title="Undo (Ctrl+Z)"
                  className={`h-8 w-8 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                    confirmDelete ? "hidden" : "flex"
                  } ${roundBtnBase}`}
                >
                  <UndoIcon size={15} />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  aria-label="Redo arrangement"
                  title="Redo (Ctrl+Shift+Z)"
                  className={`h-8 w-8 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                    confirmDelete ? "hidden" : "flex"
                  } ${roundBtnBase}`}
                >
                  <RedoIcon size={15} />
                </button>
                <button
                  type="button"
                  onClick={handleAutoArrange}
                  disabled={elements.length === 0}
                  aria-label="Auto arrange items"
                  title="Auto arrange"
                  className={`h-8 w-8 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                    confirmDelete ? "hidden" : "flex"
                  } ${roundBtnBase}`}
                >
                  <GridViewRounded className="!text-[15px]" />
                </button>
                <button
                  type="button"
                  ref={colorButtonRef}
                  onClick={() => {
                    setPromptMode(null);
                    setColorMenuOpen((prev) => !prev);
                  }}
                  aria-label="Change canvas color"
                  title="Change color"
                  className={`h-8 w-8 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                    confirmDelete ? "hidden" : "flex"
                  } ${colorMenuOpen ? roundBtnActive : roundBtnBase}`}
                >
                  <span
                    style={getNoteSurfaceStyle(color, 96)}
                    className={`w-[18px] h-[18px] rounded-full border ${
                      isDark ? "border-white/40" : "border-black/25"
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={handleSwitchToNote}
                  aria-label="Open linear note view"
                  title="Switch to note view"
                  className={`h-8 w-8 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                    confirmDelete ? "hidden" : "flex"
                  } ${roundBtnBase}`}
                >
                  <NotesRounded className="!text-[16px]" />
                </button>
                {onDeleteScrapbook && (
                  <button
                    ref={deleteButtonRef}
                    type="button"
                    data-delete-note-btn="true"
                    onClick={handleDeleteClick}
                    aria-label={
                      confirmDelete
                        ? "Confirm delete scrapbook"
                        : "Delete scrapbook"
                    }
                    title={
                      confirmDelete
                        ? "Click again to confirm delete"
                        : "Delete scrapbook"
                    }
                    className={`h-8 min-w-8 shrink-0 rounded-full flex items-center justify-center overflow-hidden border transition-[max-width,min-width,padding,background-color,border-color,color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none cursor-pointer ${
                      confirmDelete
                        ? "max-w-[104px] px-2.5 bg-red-500 border-red-500 text-white shadow-sm"
                        : isDark
                        ? "w-8 max-w-8 mori-liquid-icon-dark hover:text-red-200"
                        : "w-8 max-w-8 mori-liquid-icon-subtle hover:text-red-600"
                    }`}
                  >
                    <DeleteOutlineRounded className="!text-[16px] shrink-0" />
                    <span
                      aria-hidden={!confirmDelete}
                      className={`text-[11px] font-semibold whitespace-nowrap overflow-hidden transition-[max-width,opacity,margin-left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        confirmDelete
                          ? "max-w-[56px] opacity-100 ml-1"
                          : "max-w-0 opacity-0 ml-0"
                      }`}
                    >
                      Delete?
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close scrapbook"
                  title="Done (Esc)"
                  className={`h-8 w-8 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
                >
                  <CloseRounded className="!text-[17px]" />
                </button>
              </div>
            </div>
          ) : (
            <div
              style={{ justifySelf: "start", maxWidth: "min(28vw, 340px)" }}
              className={`pointer-events-auto flex items-center gap-2 min-w-0 ${
                isDark ? "text-white" : "text-stone-900"
              }`}
            >
              <div className="inline-grid items-center min-w-[48px] max-w-full">
                <span
                  aria-hidden="true"
                  className="col-start-1 row-start-1 invisible whitespace-pre text-[19px] font-display font-medium tracking-[-0.025em] pr-1 truncate"
                >
                  {title || "Scrapbook"}
                </span>
                <input
                  type="text"
                  size={1}
                  value={title}
                  onChange={(e) => onTitleChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="Scrapbook"
                  aria-label="Scrapbook title"
                  title="Click to edit title"
                  className={`col-start-1 row-start-1 w-full min-w-0 bg-transparent outline-none border-b border-transparent hover:border-current/20 focus:border-current/35 text-[19px] font-display font-medium tracking-[-0.025em] pr-1 p-0 transition-colors cursor-text ${
                    isDark
                      ? "text-white placeholder:text-white/45"
                      : "text-stone-900 placeholder:text-stone-600/55"
                  }`}
                />
              </div>
              <span
                className={`text-[12px] leading-none font-medium tabular-nums shrink-0 ${
                  isDark ? "text-white/45" : "text-stone-600/65"
                }`}
              >
                {allElements.length}{" "}
                {allElements.length === 1 ? "item" : "items"}
              </span>
            </div>
          )}

          {/* Center Inline Rounded Add Buttons (no white pill wrapper) */}
          <div
            style={isCompactViewport ? undefined : { justifySelf: "center" }}
            className={
              isCompactViewport
                ? "flex items-center justify-center w-full"
                : "flex items-center justify-center"
            }
          >
            <div className="pointer-events-auto flex items-center gap-1 max-[360px]:gap-[3px] sm:gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5 px-0.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => spawnFreeformText()}
                title="Add text (T) or double-click canvas"
                aria-label="Add text"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  draftText ? roundBtnActive : roundBtnBase
                }`}
              >
                <TextFieldsRounded className="!text-[16px] sm:!text-[17px]" />
              </button>
              <button
                type="button"
                onClick={() => queueAddElement({ kind: "checklist" }, true)}
                title="Add todo list"
                aria-label="Add todo list"
                style={{ padding: 0 }}
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <svg
                  viewBox="0 0 16 16"
                  width={15}
                  height={15}
                  style={{
                    width: 15,
                    height: 15,
                    display: "block",
                    flexShrink: 0,
                    color: isDark ? "#f5f5f4" : "#292524",
                  }}
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    cx="8"
                    cy="8"
                    r="5.6"
                    stroke="currentColor"
                    strokeWidth="1.35"
                  />
                  <path
                    d="M5.4 8.15L7.15 9.9L10.65 6.2"
                    stroke="currentColor"
                    strokeWidth="1.45"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => queueAddElement({ kind: "code" }, true)}
                title="Add code block"
                aria-label="Add code block"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <CodeRounded className="!text-[16px] sm:!text-[17px]" />
              </button>
              <button
                type="button"
                onClick={() => queueAddElement({ kind: "table" }, true)}
                title="Add table"
                aria-label="Add table"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <TableChartOutlined className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => queueAddElement({ kind: "flight" })}
                title="Add boarding pass"
                aria-label="Add boarding pass"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <FlightTakeoffRounded className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => openQuickPrompt("map")}
                title="Add map or directions"
                aria-label="Add map or directions"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  promptMode === "map" ? roundBtnActive : roundBtnBase
                }`}
              >
                <LocationOnOutlined className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => openQuickPrompt("link")}
                title="Add link preview"
                aria-label="Add link preview"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  promptMode === "link" ? roundBtnActive : roundBtnBase
                }`}
              >
                <LinkOutlined className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={handleTriggerFileUpload}
                title="Upload photo"
                aria-label="Upload photo"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <ImageOutlined className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => handleSpawnSticky()}
                title="Add sticky note (S)"
                aria-label="Add sticky note"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <StickyNote2Outlined className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPromptMode(null);
                  setColorMenuOpen(false);
                  setEditingKey(null);
                  setConnectFromKey(null);
                  setToolMode((prev) =>
                    prev === "connect" ? "select" : "connect"
                  );
                }}
                title="Connect items with arrow"
                aria-label="Toggle connector arrow mode"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  toolMode === "connect" ? roundBtnActive : roundBtnBase
                }`}
              >
                <EastRounded className="!text-[15px] sm:!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPromptMode(null);
                  setColorMenuOpen(false);
                  setSingleSelection(null);
                  setEditingKey(null);
                  setConnectFromKey(null);
                  setToolMode((prev) =>
                    prev === "pen" || prev === "highlighter" || prev === "eraser"
                      ? "select"
                      : "pen"
                  );
                }}
                title="Doodle (D)"
                aria-label="Toggle doodle mode"
                className={`h-8 w-8 max-[360px]:h-[30px] max-[360px]:w-[30px] sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  isDrawMode ? roundBtnActive : roundBtnBase
                }`}
              >
                <DrawRounded className="!text-[15px] sm:!text-[16px]" />
              </button>
            </div>
          </div>

          {/* Desktop Right Controls (individual tonal circular buttons matching NoteModal) */}
          {!isCompactViewport && (
            <div
              style={{ justifySelf: "end" }}
              className="pointer-events-auto flex items-center gap-1.5 shrink-0"
            >
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label="Undo arrangement"
                title="Undo (Ctrl+Z)"
                className={`h-[34px] w-[34px] rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <UndoIcon size={16} />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                aria-label="Redo arrangement"
                title="Redo (Ctrl+Shift+Z)"
                className={`h-[34px] w-[34px] rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <RedoIcon size={16} />
              </button>
              <span
                className={`w-px h-4 mx-0.5 ${
                  isDark ? "bg-white/20" : "bg-black/15"
                }`}
              />
              <button
                type="button"
                onClick={handleAutoArrange}
                disabled={elements.length === 0}
                aria-label="Auto arrange items"
                title="Auto arrange"
                className={`h-[34px] w-[34px] rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <GridViewRounded className="!text-[16px]" />
              </button>
              <button
                type="button"
                ref={colorButtonRef}
                onClick={() => {
                  setPromptMode(null);
                  setColorMenuOpen((prev) => !prev);
                }}
                aria-label="Change canvas color"
                title="Change color"
                className={`h-[34px] w-[34px] rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  colorMenuOpen ? roundBtnActive : roundBtnBase
                }`}
              >
                <span
                  style={getNoteSurfaceStyle(color, 96)}
                  className={`w-[18px] h-[18px] rounded-full border ${
                    isDark ? "border-white/40" : "border-black/25"
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={handleSwitchToNote}
                aria-label="Open linear note view"
                title="Switch to note view"
                className={`h-[34px] w-[34px] rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <NotesRounded className="!text-[17px]" />
              </button>
              {onDeleteScrapbook && (
                <button
                  ref={deleteButtonRef}
                  type="button"
                  data-delete-note-btn="true"
                  onClick={handleDeleteClick}
                  aria-label={
                    confirmDelete
                      ? "Confirm delete scrapbook"
                      : "Delete scrapbook"
                  }
                  title={
                    confirmDelete
                      ? "Click again to confirm delete"
                      : "Delete scrapbook"
                  }
                  className={`h-[34px] min-w-[34px] shrink-0 rounded-full flex items-center justify-center overflow-hidden border transition-[max-width,min-width,padding,background-color,border-color,color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none cursor-pointer ${
                    confirmDelete
                      ? "max-w-[110px] px-2.5 bg-red-500 border-red-500 text-white shadow-sm"
                      : isDark
                      ? "w-[34px] max-w-[34px] mori-liquid-icon-dark hover:text-red-200"
                      : "w-[34px] max-w-[34px] mori-liquid-icon-subtle hover:text-red-600"
                  }`}
                >
                  <DeleteOutlineRounded className="!text-[17px] shrink-0" />
                  <span
                    aria-hidden={!confirmDelete}
                    className={`text-[11px] font-semibold whitespace-nowrap overflow-hidden transition-[max-width,opacity,margin-left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      confirmDelete
                        ? "max-w-[56px] opacity-100 ml-1"
                        : "max-w-0 opacity-0 ml-0"
                    }`}
                  >
                    Delete?
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close scrapbook"
                title="Done (Esc)"
                className={`h-[34px] w-[34px] rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${roundBtnBase}`}
              >
                <CloseRounded className="!text-[18px]" />
              </button>
            </div>
          )}
        </div>

        {/* Compact Tonal Doodle Toolbar (visible only while drawing) */}
        {isDrawMode && (
          <div
            data-no-drag="true"
            style={{
              top: isCompactViewport
                ? "max(6.85rem, calc(env(safe-area-inset-top) + 6.15rem))"
                : "max(3.95rem, calc(env(safe-area-inset-top) + 3.45rem))",
            }}
            className="fixed inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
          >
            <div
              style={{ backgroundColor: color }}
              className={`pointer-events-auto flex items-center gap-1 px-2 py-1.5 rounded-full border max-w-full overflow-x-auto no-scrollbar ${surfacePopoverClass}`}
            >
              {/* Pen */}
              <button
                type="button"
                onClick={() => setToolMode("pen")}
                title="Pen (D)"
                aria-label="Pen"
                className={`flex items-center justify-center h-7 px-2.5 rounded-full text-[11.5px] font-semibold leading-none transition-colors cursor-pointer whitespace-nowrap ${
                  toolMode === "pen"
                    ? isDark
                      ? "bg-white text-stone-900"
                      : "bg-stone-900 text-white"
                    : iconBtnClass
                }`}
              >
                Pen
              </button>
              {/* Highlighter */}
              <button
                type="button"
                onClick={() => setToolMode("highlighter")}
                title="Highlighter"
                aria-label="Highlighter"
                className={`flex items-center justify-center h-7 px-2.5 rounded-full text-[11.5px] font-semibold leading-none transition-colors cursor-pointer whitespace-nowrap ${
                  toolMode === "highlighter"
                    ? isDark
                      ? "bg-white text-stone-900"
                      : "bg-stone-900 text-white"
                    : iconBtnClass
                }`}
              >
                Highlight
              </button>
              {/* Eraser */}
              <button
                type="button"
                onClick={() => setToolMode("eraser")}
                title="Eraser (E)"
                aria-label="Eraser"
                className={`flex items-center justify-center h-7 px-2.5 rounded-full text-[11.5px] font-semibold leading-none transition-colors cursor-pointer whitespace-nowrap ${
                  toolMode === "eraser"
                    ? isDark
                      ? "bg-white text-stone-900"
                      : "bg-stone-900 text-white"
                    : iconBtnClass
                }`}
              >
                Erase
              </button>

              {toolMode !== "eraser" && (
                <>
                  <span
                    className={`w-px h-4 mx-0.5 shrink-0 ${
                      isDark ? "bg-white/20" : "bg-black/15"
                    }`}
                  />
                  {/* Ink color swatches */}
                  {inkPalette.map((swatch, idx) => {
                    const active = idx === selectedInkIndex;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setSelectedInkIndex(idx)}
                        aria-label={`Ink color ${swatch}`}
                        style={{ backgroundColor: swatch }}
                        className={`w-5 h-5 rounded-full shrink-0 border transition-transform cursor-pointer hover:scale-110 ${
                          active
                            ? isDark
                              ? "ring-2 ring-white scale-110 border-transparent"
                              : "ring-2 ring-stone-900 scale-110 border-transparent"
                            : isDark
                            ? "border-white/25"
                            : "border-black/20"
                        }`}
                      />
                    );
                  })}
                  <span
                    className={`w-px h-4 mx-0.5 shrink-0 ${
                      isDark ? "bg-white/20" : "bg-black/15"
                    }`}
                  />
                  {/* Stroke thickness */}
                  {[0, 1, 2].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSizeIndex(idx)}
                      aria-label={`Stroke size ${idx + 1}`}
                      title={["Thin", "Medium", "Thick"][idx]}
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        sizeIndex === idx
                          ? isDark
                            ? "bg-white/20"
                            : "bg-black/10"
                          : iconBtnClass
                      }`}
                    >
                      <span
                        style={{
                          width: idx === 0 ? 5 : idx === 1 ? 8 : 12,
                          height: idx === 0 ? 5 : idx === 1 ? 8 : 12,
                          backgroundColor: activeInkColor,
                        }}
                        className="rounded-full block"
                      />
                    </button>
                  ))}
                </>
              )}

              <span
                className={`w-px h-4 mx-0.5 shrink-0 ${
                  isDark ? "bg-white/20" : "bg-black/15"
                }`}
              />
              {/* Clear all doodles */}
              <button
                type="button"
                disabled={strokes.length === 0}
                onClick={() => {
                  pushUndo(captureSnapshot());
                  strokesRef.current = [];
                  setStrokes([]);
                  commitLayout(itemsRef.current, undefined, []);
                  triggerHaptic("warning");
                }}
                title="Clear all doodles"
                aria-label="Clear all doodles"
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${
                  isDark
                    ? "hover:bg-red-500/25 text-white/80 hover:text-red-200"
                    : "hover:bg-red-500/15 text-stone-700 hover:text-red-600"
                }`}
              >
                <DeleteOutlineRounded className="!text-[15px]" />
              </button>
              {/* Exit draw mode */}
              <button
                type="button"
                onClick={() => setToolMode("select")}
                title="Finish drawing (Esc)"
                aria-label="Finish drawing"
                className={`h-7 px-2.5 rounded-full text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isDark
                    ? "bg-white text-stone-900 hover:bg-stone-100"
                    : "bg-stone-900 text-white hover:bg-stone-800"
                }`}
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Note-Matched Color Palette Popover */}
        {colorMenuOpen && (
          <div
            ref={colorPopoverRef}
            data-no-drag="true"
            style={{
              top: isCompactViewport
                ? "max(3.6rem, calc(env(safe-area-inset-top) + 3.1rem))"
                : "max(3.9rem, calc(env(safe-area-inset-top) + 3.35rem))",
              right: isCompactViewport ? 14 : 24,
              width: 248,
              backgroundColor: color,
            }}
            className={`fixed z-50 p-2.5 rounded-[20px] border ${surfacePopoverClass}`}
          >
            <div className="grid grid-cols-6 gap-2">
              {colors.map((c) => {
                const isDotDark = isDarkHexColor(c);
                const isSelected = color.toLowerCase() === c.toLowerCase();
                const paperLabel = getNotePaperLabel(c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      onColorChange(c);
                    }}
                    style={getNoteSurfaceStyle(c, 96)}
                    title={paperLabel ?? undefined}
                    aria-label={
                      paperLabel
                        ? `Select ${paperLabel.toLowerCase()} background`
                        : `Select color ${c}`
                    }
                    className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-150 ease-out hover:scale-110 active:scale-95 cursor-pointer ${
                      isSelected
                        ? isDark
                          ? "ring-2 ring-white scale-105 border-transparent"
                          : "ring-2 ring-stone-900 scale-105 border-transparent"
                        : isDark
                        ? "border-white/25"
                        : "border-black/15"
                    }`}
                  >
                    {isSelected && (
                      <CheckRounded
                        className={`!text-[14px] ${
                          isDotDark ? "text-white" : "text-stone-900"
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Compact Quick-Add Popover for Map / Link / Photo URL (tinted to match note) */}
        {promptMode && (
          <div
            data-no-drag="true"
            style={{
              top: isCompactViewport
                ? "max(6.9rem, calc(env(safe-area-inset-top) + 6.2rem))"
                : "max(4.15rem, calc(env(safe-area-inset-top) + 3.6rem))",
            }}
            className="fixed inset-x-0 z-50 flex justify-center px-3 pointer-events-none"
          >
            <form
              onSubmit={handleSubmitPrompt}
              style={{ maxWidth: 420, backgroundColor: color }}
              className={`pointer-events-auto w-full rounded-[20px] border p-3 space-y-2 ${surfacePopoverClass}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  {promptMode === "map"
                    ? "Add Google Maps location"
                    : "Add link preview"}
                </span>
                <button
                  type="button"
                  onClick={() => setPromptMode(null)}
                  aria-label="Cancel"
                  className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${iconBtnClass}`}
                >
                  <CloseRounded className="!text-[14px]" />
                </button>
              </div>
              <input
                ref={promptInputRef as React.RefObject<HTMLInputElement>}
                type="text"
                inputMode="url"
                value={promptValue}
                onChange={(e) => {
                  setPromptValue(e.target.value);
                  if (promptError) setPromptError("");
                }}
                placeholder={
                  promptMode === "map"
                    ? "https://maps.google.com/..."
                    : "https://example.com/..."
                }
                className={`w-full text-[13.5px] px-3 py-2 rounded-xl border outline-none ${fieldClass}`}
              />
              {promptError && (
                <p className="text-[11px] font-medium text-red-500">
                  {promptError}
                </p>
              )}
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPromptMode(null)}
                  className={`h-8 px-3 rounded-full text-xs font-medium cursor-pointer ${iconBtnClass}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold cursor-pointer ${
                    isDark
                      ? "bg-white text-stone-900 hover:bg-stone-100"
                      : "bg-stone-900 text-white hover:bg-stone-800"
                  }`}
                >
                  Add
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Bottom-Center Floating Zoom Pill */}
        <div
          data-no-drag="true"
          className="pointer-events-none fixed bottom-0 left-0 right-0 z-40 flex items-center justify-center pb-[max(1rem,env(safe-area-inset-bottom))] px-3"
        >
          <div
            className={`pointer-events-auto flex items-center gap-0.5 h-10 px-1.5 rounded-full border ${pillClass}`}
          >
            <button
              type="button"
              onClick={() => zoomAtPoint(viewportRef.current.zoom * 0.85)}
              aria-label="Zoom out"
              title="Zoom out"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
            >
              <RemoveRounded className="!text-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => zoomAtPoint(1)}
              aria-label="Reset zoom to 100%"
              title="Reset zoom (Ctrl+0)"
              className={`min-w-[52px] h-8 px-1.5 rounded-full text-[12px] font-semibold tabular-nums transition-colors cursor-pointer ${iconBtnClass}`}
            >
              {Math.round(viewport.zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomAtPoint(viewportRef.current.zoom * 1.18)}
              aria-label="Zoom in"
              title="Zoom in"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
            >
              <AddRounded className="!text-[17px]" />
            </button>
            <span
              className={`w-px h-4 mx-0.5 ${
                isDark ? "bg-white/15" : "bg-black/10"
              }`}
            />
            <button
              type="button"
              onClick={() => fitToScreen()}
              aria-label="Fit all items on screen"
              title="Fit to screen (F)"
              className={`h-8 px-2.5 rounded-full flex items-center gap-1 text-[12px] font-semibold transition-colors cursor-pointer ${iconBtnClass}`}
            >
              <CenterFocusStrongOutlined className="!text-[16px]" />
              <span className="hidden sm:inline">Fit</span>
            </button>
            <span
              className={`w-px h-4 mx-0.5 ${
                isDark ? "bg-white/15" : "bg-black/10"
              }`}
            />
            <button
              type="button"
              onClick={() => {
                const next = !showDotsRef.current;
                showDotsRef.current = next;
                setShowDots(next);
                commitLayout(itemsRef.current, viewportRef.current, strokesRef.current, next);
                triggerHaptic("light");
              }}
              aria-label={showDots ? "Hide dot grid" : "Show dot grid"}
              aria-pressed={showDots}
              title={showDots ? "Hide dots" : "Show dots"}
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                showDots
                  ? isDark
                    ? "bg-white/15 text-white hover:bg-white/25"
                    : "bg-black/[0.08] text-stone-900 hover:bg-black/[0.12]"
                  : iconBtnClass
              }`}
            >
              <svg
                viewBox="0 0 16 16"
                width={15}
                height={15}
                fill="none"
                aria-hidden="true"
                className={showDots ? "opacity-100" : "opacity-55"}
              >
                <circle cx="3.5" cy="3.5" r="1.2" fill="currentColor" />
                <circle cx="8" cy="3.5" r="1.2" fill="currentColor" />
                <circle cx="12.5" cy="3.5" r="1.2" fill="currentColor" />
                <circle cx="3.5" cy="8" r="1.2" fill="currentColor" />
                <circle cx="8" cy="8" r="1.2" fill="currentColor" />
                <circle cx="12.5" cy="8" r="1.2" fill="currentColor" />
                <circle cx="3.5" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="8" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="12.5" cy="12.5" r="1.2" fill="currentColor" />
                {!showDots && (
                  <path
                    d="M2.5 13.5L13.5 2.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                )}
              </svg>
            </button>
            <button
              type="button"
              onClick={handleExportPng}
              disabled={
                isExporting ||
                (allElements.length === 0 && strokes.length === 0)
              }
              aria-label="Export scrapbook as PNG"
              title="Export PNG"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${iconBtnClass}`}
            >
              <DownloadOutlined className="!text-[16px]" />
            </button>
          </div>
        </div>

        {/* Multi-select / Connect-mode / Connector floating context pill */}
        {(selectedKeys.size > 1 ||
          toolMode === "connect" ||
          selectedConnectorId) && (
          <div
            data-no-drag="true"
            className="pointer-events-none fixed bottom-14 left-0 right-0 z-40 flex items-center justify-center px-3"
          >
            <div
              className={`pointer-events-auto flex items-center gap-1 h-9 px-2.5 rounded-full border text-[12px] font-semibold ${pillClass}`}
            >
              {toolMode === "connect" ? (
                <>
                  <span className="px-1">
                    {connectFromKey
                      ? "Click target item to connect"
                      : "Click starting item"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConnectFromKey(null);
                      setToolMode("select");
                    }}
                    className={`h-6 px-2 rounded-full text-[11px] cursor-pointer ${iconBtnClass}`}
                  >
                    Done
                  </button>
                </>
              ) : selectedConnectorId ? (
                <>
                  <span className="px-1 opacity-70">Arrow</span>
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleConnectorDashed(selectedConnectorId)
                    }
                    className={`h-6 px-2 rounded-full text-[11px] cursor-pointer ${iconBtnClass}`}
                  >
                    Dashed
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteConnector(selectedConnectorId)}
                    aria-label="Delete arrow"
                    className={`w-6 h-6 rounded-full flex items-center justify-center cursor-pointer ${
                      isDark
                        ? "hover:bg-red-500/25 hover:text-red-200"
                        : "hover:bg-red-500/15 hover:text-red-600"
                    }`}
                  >
                    <DeleteOutlineRounded className="!text-[14px]" />
                  </button>
                </>
              ) : (
                <>
                  <span className="px-1 tabular-nums">
                    {selectedKeys.size} selected
                  </span>
                  <span
                    className={`w-px h-4 mx-0.5 ${
                      isDark ? "bg-white/15" : "bg-black/10"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const next = cloneItems(itemsRef.current);
                      const preSnap = captureSnapshot();
                      let anyUnlocked = false;
                      for (const k of selectedKeysRef.current) {
                        if (next[k] && !next[k].locked) anyUnlocked = true;
                      }
                      for (const k of selectedKeysRef.current) {
                        if (!next[k]) continue;
                        if (anyUnlocked) next[k] = { ...next[k], locked: true };
                        else {
                          const copy = { ...next[k] };
                          delete copy.locked;
                          next[k] = copy;
                        }
                      }
                      pushUndo(preSnap);
                      itemsRef.current = next;
                      setItems(next);
                      commitLayout(next);
                    }}
                    title="Lock or unlock selection"
                    aria-label="Lock or unlock selection"
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${iconBtnClass}`}
                  >
                    <LockOutlined className="!text-[14px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targets = allElements.filter((el) =>
                        selectedKeysRef.current.has(el.key)
                      );
                      if (targets.length > 0) {
                        handleDeleteElementsWithUndo(targets);
                      }
                    }}
                    title="Delete selected (Delete)"
                    aria-label="Delete selected"
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${
                      isDark
                        ? "hover:bg-red-500/25 hover:text-red-200"
                        : "hover:bg-red-500/15 hover:text-red-600"
                    }`}
                  >
                    <DeleteOutlineRounded className="!text-[14px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSingleSelection(null)}
                    aria-label="Clear selection"
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer ${iconBtnClass}`}
                  >
                    <CloseRounded className="!text-[14px]" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};

export default ScrapbookCanvas;
