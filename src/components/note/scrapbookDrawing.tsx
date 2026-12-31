"use client";

import React from "react";
import { ScrapbookStroke, ScrapbookViewport } from "@/lib/scrapbookLayout";
import { getCachedStrokePath } from "./scrapbookHelpers";

interface StrokeSvgLayerProps {
  strokes: ScrapbookStroke[];
  zIndex: number;
  strokeOpacity?: number;
}

export const StrokeSvgLayer = React.memo<StrokeSvgLayerProps>(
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

export interface DirtyRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function drawSmoothStrokeOnCanvas(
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

export const ROTATE_CORNERS = [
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

export function getRotateCursor(deg: number): string {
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

export const UndoIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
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

export const RedoIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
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
