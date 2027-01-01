"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  buildScrapbookElements,
  pointsToSmoothSvgPath,
  ScrapbookElement,
  ScrapbookLayout,
  ScrapbookPlacement,
} from "@/lib/scrapbookLayout";
import { parseContentToBlocks } from "@/lib/noteContent";
import { parseGoogleMapsUrl } from "@/lib/googleMaps";
import { getLinkDomain } from "@/lib/links";
import { getNoteSurfaceStyle } from "@/lib/notePaper";
import ScrapbookIcon from "./ScrapbookIcon";

interface ScrapbookCardPreviewProps {
  body: string;
  images: string[];
  linkUrls: string[];
  layout: ScrapbookLayout;
  noteColor: string;
  isDark: boolean;
}

function estimatePreviewHeight(el: ScrapbookElement): number {
  switch (el.kind) {
    case "image":
      return 240;
    case "flight":
      return 190;
    case "map":
      return 220;
    case "table":
      return Math.min(280, 76 + el.rows.length * 36);
    case "code":
      return Math.min(240, 66 + el.code.split(/\r?\n/).length * 20);
    case "checklist":
      return 48 + el.items.length * 30;
    case "link":
      return 84;
    case "sticky":
      return 190;
    case "text":
    default:
      return Math.min(220, 38 + Math.max(1, el.text.split(/\r?\n/).length) * 24);
  }
}

const PREVIEW_HEIGHT = 158;

const ScrapbookCardPreview: React.FC<ScrapbookCardPreviewProps> = ({
  body,
  images,
  linkUrls,
  layout,
  noteColor,
  isDark,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState(250);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 20) setBoxWidth(w);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const elements = useMemo(() => {
    const blocks = parseContentToBlocks(body);
    const base = buildScrapbookElements(blocks, images, linkUrls);
    const stickies: ScrapbookElement[] = (layout.stickies ?? []).map((s) => ({
      key: `sticky:${s.id}`,
      kind: "sticky",
      id: s.id,
      text: s.text,
      color: s.color,
    }));
    return stickies.length > 0 ? [...base, ...stickies] : base;
  }, [body, images, linkUrls, layout.stickies]);

  const strokes = useMemo(() => layout.strokes ?? [], [layout.strokes]);
  const connectors = useMemo(() => layout.connectors ?? [], [layout.connectors]);

  const transform = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const el of elements) {
      const p: ScrapbookPlacement | undefined = layout.items[el.key];
      if (!p) continue;
      const h = p.h ?? estimatePreviewHeight(el);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + p.w);
      maxY = Math.max(maxY, p.y + h);
    }

    for (const s of strokes) {
      for (const [x, y] of s.points) {
        minX = Math.min(minX, x - s.size);
        minY = Math.min(minY, y - s.size);
        maxX = Math.max(maxX, x + s.size);
        maxY = Math.max(maxY, y + s.size);
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
      return { x: boxWidth / 2, y: PREVIEW_HEIGHT / 2, scale: 0.25 };
    }

    const pad = 28;
    const contentW = Math.max(120, maxX - minX);
    const contentH = Math.max(100, maxY - minY);
    const scale = Math.min(
      (boxWidth - pad) / contentW,
      (PREVIEW_HEIGHT - pad) / contentH,
      0.5
    );
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return {
      x: boxWidth / 2 - cx * scale,
      y: PREVIEW_HEIGHT / 2 - cy * scale,
      scale,
    };
  }, [elements, layout.items, strokes, boxWidth]);

  const dotColor = isDark
    ? "rgba(255, 255, 255, 0.16)"
    : "rgba(28, 25, 23, 0.13)";

  const renderMiniElement = (el: ScrapbookElement, p: ScrapbookPlacement) => {
    const h = p.h ?? estimatePreviewHeight(el);

    switch (el.kind) {
      case "flight":
        return (
          <div
            style={{ height: Math.min(h, 195) }}
            className={`w-full rounded-[22px] overflow-hidden grid grid-cols-[70%_30%] shadow-md ${
              isDark
                ? "bg-[#222526] text-white border border-white/10"
                : "bg-[#1c1f21] text-white border border-black/10"
            }`}
          >
            <div className="p-5 flex flex-col justify-between border-r border-dashed border-white/25">
              <div className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-medium">
                {el.data.airline || "Boarding Pass"}
              </div>
              <div className="flex items-center gap-3 text-[34px] font-bold tracking-tight leading-none">
                <span>{(el.data.from || "DEP").slice(0, 3).toUpperCase()}</span>
                <span className="text-white/40 text-[22px]">→</span>
                <span>{(el.data.to || "ARR").slice(0, 3).toUpperCase()}</span>
              </div>
              <div className="flex items-center gap-4 text-[13px] text-white/70 font-medium tabular-nums">
                <span>{el.data.flightNumber || "—"}</span>
                {el.data.departureTime && <span>{el.data.departureTime}</span>}
              </div>
            </div>
            <div className="p-4 flex flex-col items-center justify-between bg-white/[0.03]">
              <div className="text-[11px] uppercase tracking-wider text-white/45">
                Seat
              </div>
              <div className="text-[28px] font-bold leading-none tabular-nums">
                {el.data.seat || "—"}
              </div>
              <div className="w-full h-7 rounded-sm opacity-75 bg-[repeating-linear-gradient(90deg,white_0,white_3px,transparent_3px,transparent_6px)]" />
            </div>
          </div>
        );

      case "map": {
        const info = parseGoogleMapsUrl(el.url, el.url);
        return (
          <div
            style={{ height: Math.min(h, 224) }}
            className="relative w-full rounded-[24px] overflow-hidden bg-[#263238] border border-white/10 shadow-md"
          >
            {/* Subtle stylized map grid & route */}
            <svg
              viewBox="0 0 340 220"
              className="absolute inset-0 w-full h-full"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M0 55 L340 40 M0 120 L340 135 M0 180 L340 165 M75 0 L65 220 M165 0 L185 220 M265 0 L255 220"
                stroke="rgba(255,255,255,0.09)"
                strokeWidth="7"
                fill="none"
              />
              <path
                d="M90 165 C140 140, 155 95, 225 78"
                stroke="#60a5fa"
                strokeWidth="10"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="90" cy="165" r="10" fill="#34d399" />
              <circle cx="225" cy="78" r="11" fill="#f87171" />
            </svg>
            <div className="absolute top-4 left-4 right-14 px-4 py-2 rounded-2xl bg-stone-900/85 border border-white/15 text-white">
              <div className="text-[18px] font-semibold leading-tight truncate">
                {info?.placeName || "Map"}
              </div>
              <div className="text-[11px] text-emerald-300 mt-0.5 truncate">
                Route in Google Maps
              </div>
            </div>
          </div>
        );
      }

      case "image":
        return (
          <div className="w-full rounded-[20px] overflow-hidden shadow-md bg-black/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={el.imageUrl}
              alt=""
              draggable={false}
              className="w-full h-auto max-h-[260px] object-cover block"
            />
          </div>
        );

      case "code":
        return (
          <div
            className={`w-full rounded-[18px] overflow-hidden border shadow-sm ${
              isDark
                ? "bg-black/40 border-white/15 text-white/90"
                : "bg-stone-900/90 border-black/15 text-stone-100"
            }`}
          >
            <div className="px-4 py-2 border-b border-white/10 flex items-center gap-2 text-[12px] text-white/60">
              <span className="font-mono">&lt;/&gt;</span>
              <span className="truncate">{el.title || el.language || "Code"}</span>
            </div>
            <pre className="p-4 m-0 font-mono text-[13px] leading-relaxed text-white/85 whitespace-pre-wrap line-clamp-4 overflow-hidden">
              {el.code || " "}
            </pre>
          </div>
        );

      case "table":
        return (
          <div
            className={`w-full rounded-[18px] overflow-hidden border shadow-sm ${
              isDark
                ? "bg-black/35 border-white/15 text-white/90"
                : "bg-white/75 border-stone-900/10 text-stone-800"
            }`}
          >
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className={isDark ? "bg-white/10" : "bg-stone-900/[0.06]"}>
                  {el.headers.slice(0, 4).map((hdr, idx) => (
                    <th
                      key={idx}
                      className="px-3 py-2 text-left font-semibold truncate border-r last:border-r-0 border-current/10"
                    >
                      {hdr || "—"}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {el.rows.slice(0, 3).map((row, ri) => (
                  <tr key={ri} className="border-t border-current/10">
                    {el.headers.slice(0, 4).map((_, ci) => (
                      <td
                        key={ci}
                        className="px-3 py-1.5 truncate border-r last:border-r-0 border-current/10 opacity-80"
                      >
                        {row[ci] ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case "checklist":
        return (
          <div
            className={`w-full rounded-[20px] border p-4 space-y-2.5 shadow-sm ${
              isDark
                ? "bg-black/30 border-white/15 text-white/90"
                : "bg-white/60 border-stone-900/10 text-stone-900"
            }`}
          >
            {el.items.slice(0, 4).map((item) => (
              <div key={item.id} className="flex items-center gap-2.5">
                <span
                  className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                    item.checked
                      ? isDark
                        ? "bg-white/80 border-white/80"
                        : "bg-stone-800 border-stone-800"
                      : isDark
                      ? "border-white/40"
                      : "border-stone-700/40"
                  }`}
                />
                <span
                  className={`text-[14px] leading-tight truncate ${
                    item.checked ? "line-through opacity-45" : ""
                  }`}
                >
                  {item.text || "Item"}
                </span>
              </div>
            ))}
          </div>
        );

      case "link":
        return (
          <div
            className={`w-full rounded-[18px] border px-4 py-3 flex items-center gap-3 shadow-sm ${
              isDark
                ? "bg-white/10 border-white/15 text-white"
                : "bg-white/65 border-stone-900/10 text-stone-900"
            }`}
          >
            <div
              className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center text-[15px] font-bold ${
                isDark ? "bg-white/15 text-white" : "bg-stone-900/10 text-stone-700"
              }`}
            >
              {(getLinkDomain(el.url) || "L").charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold truncate">
                {getLinkDomain(el.url)}
              </div>
            </div>
          </div>
        );

      case "sticky":
        return (
          <div
            style={{ backgroundColor: el.color, minHeight: Math.min(h, 190) }}
            className="w-full rounded-[18px] p-4 shadow-[0_8px_18px_rgba(0,0,0,0.16)] border border-black/[0.08] text-stone-900 text-[16px] font-medium leading-snug whitespace-pre-wrap break-words"
          >
            {el.text || "Note"}
          </div>
        );

      case "text":
      default: {
        const textScale = p.scale ?? 1;
        return (
          <div
            style={{
              fontSize: `${Math.round(18 * textScale * 10) / 10}px`,
              textAlign: p.align ?? "left",
              color: p.textColor || undefined,
              fontWeight: p.bold ? 700 : 500,
              backgroundColor: p.highlight || undefined,
            }}
            className={`leading-snug tracking-[-0.015em] line-clamp-3 break-words rounded-[4px] ${
              p.highlight ? "px-1.5 py-0.5" : ""
            } ${
              !p.textColor
                ? isDark
                  ? "text-white/95"
                  : "text-stone-900"
                : ""
            }`}
          >
            {el.text}
          </div>
        );
      }
    }
  };

  const surfaceStyle = getNoteSurfaceStyle(noteColor, 320);
  const showGrid = layout.showGrid !== false;
  const composedStyle: React.CSSProperties = {
    height: PREVIEW_HEIGHT,
    ...surfaceStyle,
  };

  if (showGrid) {
    if (surfaceStyle.backgroundImage) {
      composedStyle.backgroundImage = `radial-gradient(${dotColor} 1px, transparent 1px), ${surfaceStyle.backgroundImage}`;
      composedStyle.backgroundSize = `12px 12px, ${surfaceStyle.backgroundSize || "320px 320px"}`;
      composedStyle.backgroundRepeat = `repeat, ${surfaceStyle.backgroundRepeat || "repeat"}`;
      if (surfaceStyle.backgroundBlendMode) {
        composedStyle.backgroundBlendMode = `normal, ${surfaceStyle.backgroundBlendMode}`;
      }
    } else {
      composedStyle.backgroundImage = `radial-gradient(${dotColor} 1px, transparent 1px)`;
      composedStyle.backgroundSize = "12px 12px";
    }
  }

  return (
    <div
      ref={containerRef}
      style={composedStyle}
      className="relative w-full overflow-hidden pointer-events-none select-none"
    >
      <div
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          transformOrigin: "0 0",
        }}
        className="absolute top-0 left-0 w-0 h-0"
      >
        {/* Highlighter doodles behind cards */}
        {strokes.some((s) => s.tool === "highlighter") && (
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
            {strokes
              .filter((s) => s.tool === "highlighter")
              .map((s) => (
                <path
                  key={s.id}
                  d={pointsToSmoothSvgPath(s.points)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.size}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={isDark ? 0.34 : 0.36}
                />
              ))}
          </svg>
        )}

        {/* Connector arrows behind cards */}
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
            {connectors.map((conn) => {
              const fromP = layout.items[conn.fromKey];
              const toP = layout.items[conn.toKey];
              const fromEl = elements.find((e) => e.key === conn.fromKey);
              const toEl = elements.find((e) => e.key === conn.toKey);
              if (!fromP || !toP || !fromEl || !toEl) return null;
              const x1 = fromP.x + fromP.w / 2;
              const y1 = fromP.y + (fromP.h ?? estimatePreviewHeight(fromEl)) / 2;
              const x2 = toP.x + toP.w / 2;
              const y2 = toP.y + (toP.h ?? estimatePreviewHeight(toEl)) / 2;
              return (
                <line
                  key={conn.id}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={
                    conn.color ||
                    (isDark ? "rgba(255,255,255,0.55)" : "rgba(28,25,23,0.45)")
                  }
                  strokeWidth={2.5}
                  strokeDasharray={conn.dashed ? "8 6" : undefined}
                  strokeLinecap="round"
                />
              );
            })}
          </svg>
        )}

        {/* Placed board items */}
        {elements.map((el) => {
          const p = layout.items[el.key];
          if (!p) return null;
          const rot = p.rotation ?? 0;
          return (
            <div
              key={el.key}
              style={{
                transform:
                  rot !== 0
                    ? `translate(${p.x}px, ${p.y}px) rotate(${rot}deg)`
                    : `translate(${p.x}px, ${p.y}px)`,
                ...(el.kind === "text" && !p.fixedW
                  ? { width: "fit-content", maxWidth: `${p.w}px` }
                  : { width: `${p.w}px` }),
                zIndex: p.z,
              }}
              className="absolute top-0 left-0"
            >
              {renderMiniElement(el, p)}
            </div>
          );
        })}

        {/* Pen doodles above cards */}
        {strokes.some((s) => s.tool === "pen") && (
          <svg
            width={1}
            height={1}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              overflow: "visible",
              zIndex: 10000,
            }}
            aria-hidden="true"
          >
            {strokes
              .filter((s) => s.tool === "pen")
              .map((s) => (
                <path
                  key={s.id}
                  d={pointsToSmoothSvgPath(s.points)}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={s.size}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
          </svg>
        )}
      </div>

      {/* Subtle Scrapbook badge */}
      <div
        className={`absolute bottom-2 left-2.5 w-6 h-6 rounded-full border flex items-center justify-center ${
          isDark
            ? "bg-black/45 border-white/15 text-white/85"
            : "bg-white/75 border-black/10 text-stone-700"
        }`}
      >
        <ScrapbookIcon size={13} strokeWidth={1.65} />
      </div>
    </div>
  );
};

export default ScrapbookCardPreview;
