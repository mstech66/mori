"use client";

import React, { useState } from "react";
import {
  Check,
  Code,
  ContentCopyOutlined,
  TableChartOutlined,
} from "@mui/icons-material";
import { ScribbleText } from "@/components/tasks/ScribbleStrike";
import {
  ChecklistItem,
  copyTableToClipboard,
  parseNoteContent,
  NoteContentSegment,
} from "@/lib/noteContent";
import {
  getFontColorHex,
  getFontSizePx,
  getHighlightBg,
  parseRichInline,
  RichInlineNode,
  splitHeadingPrefix,
} from "@/lib/richText";
import { getShortLinkDomain } from "@/lib/links";
import { isGoogleMapsUrl } from "@/lib/googleMaps";
import InlineMapCard, { InlineMapPill } from "./InlineMapCard";
import InlineFlightCard from "./InlineFlightCard";
import FlightTicketDeck from "./FlightTicketDeck";

interface NoteContentRendererProps {
  content: string;
  isDark: boolean;
  variant?: "card" | "modal";
  bleedBlocks?: boolean;
  bleedNoteColor?: string;
  fontScale?: number;
  compactLinks?: boolean;
  className?: string;
}

const CodeBlockView: React.FC<{
  language: string;
  title?: string;
  code: string;
  isDark: boolean;
  variant: "card" | "modal";
  bleed?: boolean;
  bleedLast?: boolean;
  bleedNoteColor?: string;
}> = ({
  language,
  title,
  code,
  isDark,
  variant,
  bleed = false,
  bleedLast = false,
  bleedNoteColor,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in some contexts
    }
  };

  if (variant === "card") {
    const trimmedCode = code.replace(/\n+$/, "");
    const opaqueBgClass =
      bleed && bleedNoteColor
        ? isDark
          ? "bg-[color-mix(in_srgb,var(--note-tint)_75%,black)] border-white/15 text-white/95 dark:bg-[color-mix(in_srgb,var(--note-tint)_60%,black)] dark:text-stone-100"
          : "bg-[color-mix(in_srgb,var(--note-tint)_40%,white)] border-stone-900/[0.09] text-stone-800 dark:bg-[color-mix(in_srgb,var(--note-tint)_14%,#1c1917)] dark:border-black/15 dark:text-stone-100"
        : isDark
        ? "bg-black/25 border-white/15 text-white/95 dark:bg-black/40 dark:text-stone-100"
        : "bg-white/60 border-stone-900/[0.09] text-stone-800 dark:bg-stone-900/[0.86] dark:border-black/15 dark:text-stone-100";

    return (
      <div
        style={
          bleed && bleedNoteColor
            ? ({ "--note-tint": bleedNoteColor } as React.CSSProperties)
            : undefined
        }
        className={`${
          bleed
            ? `${
                bleedLast ? "flex-1" : "flex-shrink-0 border-b"
              } rounded-none border-x-0 border-t ${
                bleedLast ? "border-b-0" : ""
              }`
            : "my-1.5 first:mt-0.5 last:mb-0 rounded-[12px] border shadow-xs"
        } overflow-hidden ${opaqueBgClass}`}
      >
        {(title || language) && (
          <div
            className={`px-3 py-1 border-b flex items-center justify-between gap-2 text-[10px] font-medium select-none ${
              isDark
                ? "border-white/10 bg-white/[0.05] text-white/75 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-stone-300"
                : "border-stone-900/[0.07] bg-stone-900/[0.035] text-stone-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-stone-300"
            }`}
          >
            <span className="truncate">{title || language}</span>
            {title && language && (
              <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider opacity-60">
                {language}
              </span>
            )}
          </div>
        )}
        <pre
          className={`m-0 px-3 sm:px-4 ${
            bleed && !bleedLast ? "py-2 max-h-[88px]" : "py-2.5"
          } ${
            bleed ? "" : "max-h-[140px]"
          } overflow-hidden whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] font-mono text-[11px] leading-[1.5]`}
        >
          <code>{trimmedCode}</code>
        </pre>
      </div>
    );
  }

  return (
    <div
      className={`my-2 rounded-xl overflow-hidden border ${
        isDark
          ? "bg-black/25 border-white/15 text-white/95 dark:bg-black/45 dark:text-stone-100"
          : "bg-white/60 border-stone-900/[0.09] text-stone-800 dark:bg-stone-900/[0.88] dark:border-black/15 dark:text-stone-100"
      }`}
    >
      <div
        className={`flex items-center justify-between px-3 py-1.5 border-b select-none ${
          isDark
            ? "border-white/10 bg-white/[0.04] text-white/65 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-stone-400"
            : "border-stone-900/[0.08] bg-stone-900/[0.035] text-stone-500 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-stone-400"
        }`}
      >
        <div
          className={`flex items-center gap-1.5 min-w-0 text-[11.5px] font-medium ${
            isDark
              ? "text-white/75 dark:text-stone-300"
              : "text-stone-600 dark:text-stone-300"
          }`}
        >
          <Code className="!text-[14px] opacity-70 shrink-0" />
          {title && language && (
            <span className="shrink-0 uppercase text-[10px] font-mono opacity-60">
              {language}
            </span>
          )}
          <span className="truncate">{title || language || "Code"}</span>
          <span
            className={`text-[11px] font-normal tabular-nums whitespace-nowrap truncate ${
              isDark
                ? "text-white/45 dark:text-stone-500"
                : "text-stone-400 dark:text-stone-500"
            }`}
          >
            · {code ? code.split(/\r?\n/).length : 0}{" "}
            {(code ? code.split(/\r?\n/).length : 0) === 1 ? "line" : "lines"},{" "}
            {code.length} {code.length === 1 ? "char" : "chars"}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label="Copy code snippet"
          className={`flex items-center gap-1 px-2.5 py-0.5 shrink-0 rounded-full text-[11px] font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
            copied
              ? isDark
                ? "bg-emerald-500/20 text-emerald-200 dark:text-emerald-300"
                : "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
              : isDark
              ? "hover:bg-white/10 text-white/75 hover:text-white dark:text-stone-300 dark:hover:text-white"
              : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900 dark:hover:bg-white/10 dark:text-stone-300 dark:hover:text-white"
          }`}
        >
          {copied ? (
            <>
              <Check className="!text-[13px]" />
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
      <pre
        className={`p-3 m-0 text-[12.5px] sm:text-[13px] leading-relaxed font-mono whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] ${
          isDark ? "mori-scrollbar-dark" : "mori-scrollbar"
        }`}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
};

const TableBlockView: React.FC<{
  headers: string[];
  rows: string[][];
  isDark: boolean;
  variant: "card" | "modal";
  bleed?: boolean;
  bleedLast?: boolean;
  bleedNoteColor?: string;
}> = ({
  headers,
  rows,
  isDark,
  variant,
  bleed = false,
  bleedLast = false,
  bleedNoteColor,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyTableToClipboard(headers, rows);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  if (variant === "card") {
    const opaqueBgClass =
      bleed && bleedNoteColor
        ? isDark
          ? "bg-[color-mix(in_srgb,var(--note-tint)_75%,black)] border-white/15 text-white/95 dark:bg-[color-mix(in_srgb,var(--note-tint)_60%,black)] dark:text-stone-100"
          : "bg-[color-mix(in_srgb,var(--note-tint)_40%,white)] border-stone-900/[0.09] text-stone-800 dark:bg-[color-mix(in_srgb,var(--note-tint)_14%,#1c1917)] dark:border-black/15 dark:text-stone-100"
        : isDark
        ? "bg-black/25 border-white/15 text-white/95 dark:bg-black/40 dark:text-stone-100"
        : "bg-white/60 border-stone-900/[0.09] text-stone-800 dark:bg-stone-900/[0.86] dark:border-black/15 dark:text-stone-100";

    return (
      <div
        style={
          bleed && bleedNoteColor
            ? ({ "--note-tint": bleedNoteColor } as React.CSSProperties)
            : undefined
        }
        className={`${
          bleed
            ? `${
                bleedLast ? "flex-1" : "flex-shrink-0 border-b max-h-[96px]"
              } rounded-none border-x-0 border-t ${
                bleedLast ? "border-b-0" : ""
              }`
            : "my-1.5 first:mt-0.5 last:mb-0 rounded-[12px] border shadow-xs max-h-[140px]"
        } overflow-hidden ${opaqueBgClass}`}
      >
        <div className="w-full overflow-hidden">
          <table className="w-full border-collapse text-left text-[10.5px] leading-[1.35]">
            <thead>
              <tr
                className={
                  isDark
                    ? "bg-white/[0.06] border-b border-white/10"
                    : "bg-stone-900/[0.04] border-b border-stone-900/[0.08] dark:bg-white/[0.06] dark:border-white/10"
                }
              >
                {headers.map((header, idx) => (
                  <th
                    key={idx}
                    className={`${
                      bleed ? "px-3 sm:px-3.5" : "px-2"
                    } py-1.5 font-semibold truncate max-w-[110px] border-r last:border-r-0 ${
                      isDark
                        ? "border-white/10"
                        : "border-stone-900/[0.08] dark:border-white/10"
                    }`}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, bleed ? 7 : 4).map((row, rowIdx) => (
                <tr
                  key={rowIdx}
                  className={`border-b last:border-b-0 ${
                    isDark
                      ? "border-white/10"
                      : "border-stone-900/[0.07] dark:border-white/10"
                  }`}
                >
                  {headers.map((_, colIdx) => (
                    <td
                      key={colIdx}
                      className={`${
                        bleed ? "px-3 sm:px-3.5" : "px-2"
                      } py-1 truncate max-w-[110px] border-r last:border-r-0 ${
                        isDark
                          ? "border-white/10"
                          : "border-stone-900/[0.07] dark:border-white/10"
                      }`}
                    >
                      {row[colIdx] ?? ""}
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
    <div
      className={`my-2 rounded-xl overflow-hidden border ${
        isDark
          ? "bg-black/25 border-white/15 text-white/95 dark:bg-black/45 dark:text-stone-100"
          : "bg-white/60 border-stone-900/[0.09] text-stone-800 dark:bg-stone-900/[0.88] dark:border-black/15 dark:text-stone-100"
      }`}
    >
      <div
        className={`flex items-center justify-between px-3 py-1.5 border-b select-none ${
          isDark
            ? "border-white/10 bg-white/[0.04] text-white/65 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-stone-400"
            : "border-stone-900/[0.08] bg-stone-900/[0.035] text-stone-500 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-stone-400"
        }`}
      >
        <div className="flex items-center gap-1.5 text-[11.5px] font-medium">
          <TableChartOutlined className="!text-[14px] opacity-70" />
          <span>Table</span>
          <span
            className={`text-[11px] font-normal tabular-nums ${
              isDark
                ? "text-white/45 dark:text-stone-500"
                : "text-stone-400 dark:text-stone-500"
            }`}
          >
            · {rows.length + 1} {rows.length + 1 === 1 ? "row" : "rows"},{" "}
            {headers.length} {headers.length === 1 ? "col" : "cols"}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label="Copy table"
          className={`flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
            copied
              ? isDark
                ? "bg-emerald-500/20 text-emerald-200 dark:text-emerald-300"
                : "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
              : isDark
              ? "hover:bg-white/10 text-white/75 hover:text-white dark:text-stone-300 dark:hover:text-white"
              : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900 dark:hover:bg-white/10 dark:text-stone-300 dark:hover:text-white"
          }`}
        >
          {copied ? (
            <>
              <Check className="!text-[13px]" />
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
      <div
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
                  : "bg-stone-900/[0.04] border-b border-stone-900/[0.08] dark:bg-white/[0.05] dark:border-white/10"
              }
            >
              {headers.map((header, idx) => (
                <th
                  key={idx}
                  className={`px-3 py-2 font-semibold border-r last:border-r-0 ${
                    isDark
                      ? "border-white/10"
                      : "border-stone-900/[0.08] dark:border-white/10"
                  }`}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIdx) => (
              <tr
                key={rowIdx}
                className={`border-b last:border-b-0 ${
                  isDark
                    ? "border-white/10"
                    : "border-stone-900/[0.07] dark:border-white/10"
                }`}
              >
                {headers.map((_, colIdx) => (
                  <td
                    key={colIdx}
                    className={`px-3 py-1.5 border-r last:border-r-0 ${
                      isDark
                        ? "border-white/10"
                        : "border-stone-900/[0.07] dark:border-white/10"
                    }`}
                  >
                    {row[colIdx] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const ChecklistBlockView: React.FC<{
  items: ChecklistItem[];
  isDark: boolean;
  variant: "card" | "modal";
}> = ({ items, isDark, variant }) => (
  <div
    className={
      variant === "card" ? "space-y-1 my-0.5" : "space-y-1.5 my-1.5"
    }
  >
    {items.map((item, idx) => (
      <div key={idx} className="flex items-start gap-2">
        <span
          aria-hidden="true"
          className={`mt-[3px] w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
            item.checked
              ? isDark
                ? "bg-white/90 border-white/90 text-stone-900"
                : "bg-stone-800 border-stone-800 text-white"
              : isDark
              ? "border-white/45 bg-transparent"
              : "border-stone-800/45 bg-transparent"
          }`}
        >
          {item.checked && (
            <svg
              viewBox="0 0 16 16"
              className="w-2.5 h-2.5 overflow-visible pointer-events-none"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M3.2 8.4L6.5 11.7L12.8 4.6"
                stroke="currentColor"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
        <span className="min-w-0 break-words">
          <ScribbleText
            struck={item.checked && item.text.length > 0}
            className={
              item.checked
                ? isDark
                  ? "text-white/45"
                  : "text-stone-600/70"
                : ""
            }
          >
            {item.text || "\u00A0"}
          </ScribbleText>
        </span>
      </div>
    ))}
  </div>
);

const renderRichNodes = (
  nodes: RichInlineNode[],
  isDark: boolean,
  variant: "card" | "modal",
  keyPrefix: string,
  fontScale?: number,
  compactLinks?: boolean
): React.ReactNode =>
  nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (node.type) {
      case "bold":
        return (
          <strong key={key} className="font-bold">
            {renderRichNodes(node.children, isDark, variant, key, fontScale, compactLinks)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic">
            {renderRichNodes(node.children, isDark, variant, key, fontScale, compactLinks)}
          </em>
        );
      case "highlight": {
        const bg = getHighlightBg(node.color, isDark);
        return (
          <mark
            key={key}
            style={{ backgroundColor: bg, color: "inherit" }}
            className="rounded-[3px] px-[2px]"
          >
            {renderRichNodes(node.children, isDark, variant, key, fontScale, compactLinks)}
          </mark>
        );
      }
      case "font-color": {
        const color = getFontColorHex(node.color, isDark);
        return (
          <span key={key} style={color ? { color } : undefined}>
            {renderRichNodes(node.children, isDark, variant, key, fontScale, compactLinks)}
          </span>
        );
      }
      case "font-size": {
        const fontSize = getFontSizePx(node.size, variant === "card");
        const scaledFontSize =
          fontSize && fontScale !== undefined && Math.abs(fontScale - 1) > 0.005
            ? `${Math.round(parseFloat(fontSize) * fontScale * 10) / 10}px`
            : fontSize;
        return (
          <span
            key={key}
            style={
              scaledFontSize
                ? { fontSize: scaledFontSize, lineHeight: 1.45 }
                : undefined
            }
          >
            {renderRichNodes(node.children, isDark, variant, key, fontScale, compactLinks)}
          </span>
        );
      }
      case "inline-code":
        return (
          <code
            key={key}
            className={`font-mono rounded-md border ${
              variant === "card"
                ? "text-[0.88em] px-1 py-[1px]"
                : "text-[0.87em] px-1.5 py-0.5"
            } ${
              isDark
                ? "bg-white/15 border-white/10 text-white"
                : "bg-black/[0.07] border-black/[0.07] text-stone-900"
            }`}
          >
            {node.value}
          </code>
        );
      case "link":
        if (isGoogleMapsUrl(node.href)) {
          return (
            <InlineMapPill
              key={key}
              url={node.href}
              isDark={isDark}
              variant={variant}
            />
          );
        }
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className={
              compactLinks
                ? `inline-flex items-center px-1.5 py-[1px] rounded-full text-[10px] font-medium no-underline transition-opacity hover:opacity-80 ${
                    isDark
                      ? "bg-white/15 text-white/90"
                      : "bg-black/[0.08] text-stone-800"
                  }`
                : `cursor-pointer break-words underline underline-offset-2 decoration-1 transition-colors ${
                    isDark
                      ? "text-sky-200 hover:text-white"
                      : "text-blue-700 hover:text-blue-900"
                  }`
            }
          >
            {compactLinks ? getShortLinkDomain(node.href) : node.value}
          </a>
        );
      case "text":
      default:
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
    }
  });

const HEADING_CARD_CLASSES = {
  h1: "text-[16px] sm:text-[17px] font-bold leading-snug tracking-tight mt-1 mb-0.5",
  h2: "text-[14.5px] sm:text-[15px] font-bold leading-snug mt-0.5 mb-0.5",
  h3: "text-[13.5px] sm:text-[14px] font-semibold leading-snug mt-0.5",
} as const;

const HEADING_MODAL_CLASSES = {
  h1: "text-[22px] sm:text-2xl font-bold leading-tight tracking-tight mt-1.5 mb-0.5",
  h2: "text-[18px] sm:text-xl font-bold leading-snug mt-1 mb-0.5",
  h3: "text-[16px] sm:text-[17px] font-semibold leading-snug mt-0.5",
} as const;

const HEADING_EM_SCALE = {
  h1: 1.333,
  h2: 1.111,
  h3: 0.944,
} as const;

const renderInlineSegment = (
  segment: Exclude<NoteContentSegment, { type: "code-block" | "table" }>,
  index: number,
  isDark: boolean,
  variant: "card" | "modal",
  fontScale?: number,
  compactLinks?: boolean
) => {
  if (segment.type === "map") {
    return (
      <InlineMapCard
        key={index}
        url={segment.url}
        isDark={isDark}
        variant={variant}
      />
    );
  }
  if (segment.type === "flight") {
    return (
      <InlineFlightCard
        key={index}
        data={segment.data}
        isDark={isDark}
        variant={variant}
      />
    );
  }
  if (segment.type === "checklist") {
    return (
      <ChecklistBlockView
        key={index}
        items={segment.items}
        isDark={isDark}
        variant={variant}
      />
    );
  }
  if (segment.type === "inline-code") {
    return (
      <code
        key={index}
        className={`font-mono rounded-md border ${
          variant === "card"
            ? "text-[0.88em] px-1 py-[1px]"
            : "text-[0.87em] px-1.5 py-0.5"
        } ${
          isDark
            ? "bg-white/15 border-white/10 text-white"
            : "bg-black/[0.07] border-black/[0.07] text-stone-900"
        }`}
      >
        {segment.value}
      </code>
    );
  }

  if (segment.type === "link") {
    if (isGoogleMapsUrl(segment.href)) {
      return (
        <InlineMapPill
          key={index}
          url={segment.href}
          isDark={isDark}
          variant={variant}
        />
      );
    }
    return (
      <a
        key={index}
        href={segment.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={
          compactLinks
            ? `inline-flex items-center px-1.5 py-[1px] rounded-full text-[10px] font-medium no-underline transition-opacity hover:opacity-80 ${
                isDark
                  ? "bg-white/15 text-white/90"
                  : "bg-black/[0.08] text-stone-800"
              }`
            : `cursor-pointer break-words underline underline-offset-2 decoration-1 transition-colors ${
                isDark
                  ? "text-sky-200 hover:text-white"
                  : "text-blue-700 hover:text-blue-900"
              }`
        }
      >
        {compactLinks ? getShortLinkDomain(segment.href) : segment.value}
      </a>
    );
  }

  const lines = segment.value.split("\n");
  const hasHeading = lines.some(
    (l) => l.startsWith("# ") || l.startsWith("## ") || l.startsWith("### ")
  );

  if (!hasHeading) {
    return (
      <span
        key={index}
        className={
          variant === "card"
            ? "whitespace-pre-line break-words"
            : "whitespace-pre-wrap break-words"
        }
      >
        {renderRichNodes(parseRichInline(segment.value), isDark, variant, `seg-${index}`, fontScale, compactLinks)}
      </span>
    );
  }

  const headingClasses =
    variant === "card" ? HEADING_CARD_CLASSES : HEADING_MODAL_CLASSES;

  return (
    <span
      key={index}
      className={
        variant === "card"
          ? "whitespace-pre-line break-words"
          : "whitespace-pre-wrap break-words"
      }
    >
      {lines.map((line, lineIdx) => {
        const { heading, content } = splitHeadingPrefix(line);
        const nodes = parseRichInline(content);
        if (heading !== "body") {
          return (
            <span
              key={lineIdx}
              style={
                fontScale !== undefined
                  ? {
                      fontSize: `${Math.round(18 * HEADING_EM_SCALE[heading] * fontScale * 10) / 10}px`,
                    }
                  : undefined
              }
              className={`block ${headingClasses[heading]}`}
            >
              {renderRichNodes(nodes, isDark, variant, `seg-${index}-${lineIdx}`, fontScale, compactLinks)}
            </span>
          );
        }
        return (
          <React.Fragment key={lineIdx}>
            {renderRichNodes(nodes, isDark, variant, `seg-${index}-${lineIdx}`, fontScale, compactLinks)}
            {lineIdx < lines.length - 1 ? "\n" : null}
          </React.Fragment>
        );
      })}
    </span>
  );
};

const NoteContentRenderer: React.FC<NoteContentRendererProps> = ({
  content,
  isDark,
  variant = "modal",
  bleedBlocks = false,
  bleedNoteColor,
  fontScale,
  compactLinks = false,
  className = "",
}) => {
  const segments = parseNoteContent(content);

  if (variant === "card" && bleedBlocks) {
    type InlineSeg = Exclude<
      NoteContentSegment,
      { type: "code-block" | "table" | "map" | "flight" }
    >;
    const groups: Array<
      | {
          kind: "block";
          segment: Extract<
            NoteContentSegment,
            { type: "code-block" | "table" | "map" | "flight" }
          >;
        }
      | { kind: "inline"; segments: InlineSeg[] }
    > = [];

    for (const seg of segments) {
      if (
        seg.type === "code-block" ||
        seg.type === "table" ||
        seg.type === "map" ||
        seg.type === "flight"
      ) {
        groups.push({ kind: "block", segment: seg });
      } else {
        const last = groups[groups.length - 1];
        if (last && last.kind === "inline") {
          last.segments.push(seg);
        } else {
          groups.push({ kind: "inline", segments: [seg] });
        }
      }
    }

    return (
      <div className={`flex flex-col min-h-full font-content ${className}`}>
        {groups.map((group, groupIdx) => {
          const isLast = groupIdx === groups.length - 1;
          if (group.kind === "block") {
            if (group.segment.type === "code-block") {
              return (
                <CodeBlockView
                  key={groupIdx}
                  language={group.segment.language}
                  title={group.segment.title}
                  code={group.segment.code}
                  isDark={isDark}
                  variant={variant}
                  bleed
                  bleedLast={isLast}
                  bleedNoteColor={bleedNoteColor}
                />
              );
            }
            if (group.segment.type === "map") {
              return (
                <InlineMapCard
                  key={groupIdx}
                  url={group.segment.url}
                  isDark={isDark}
                  variant={variant}
                  bleed
                />
              );
            }
            if (group.segment.type === "flight") {
              return (
                <InlineFlightCard
                  key={groupIdx}
                  data={group.segment.data}
                  isDark={isDark}
                  variant={variant}
                  bleed
                  bleedNoteColor={bleedNoteColor}
                />
              );
            }
            return (
              <TableBlockView
                key={groupIdx}
                headers={group.segment.headers}
                rows={group.segment.rows}
                isDark={isDark}
                variant={variant}
                bleed
                bleedLast={isLast}
                bleedNoteColor={bleedNoteColor}
              />
            );
          }

          // Skip trailing blank-only text groups so bleed maps/blocks sit flush
          const hasVisibleContent = group.segments.some((s) =>
            s.type === "text" ? s.value.trim().length > 0 : true
          );
          if (!hasVisibleContent) return null;

          return (
            <div
              key={groupIdx}
              className={`flex-shrink-0 px-3 sm:px-4 ${
                groupIdx > 0 ? "pt-2" : ""
              } ${isLast ? "pb-3 sm:pb-4" : "pb-2"}`}
            >
              {group.segments.map((seg, segIdx) =>
                renderInlineSegment(seg, segIdx, isDark, variant, fontScale, compactLinks)
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`font-content ${className}`}>
      {segments.map((segment, index) => {
        if (segment.type === "code-block") {
          return (
            <CodeBlockView
              key={index}
              language={segment.language}
              title={segment.title}
              code={segment.code}
              isDark={isDark}
              variant={variant}
            />
          );
        }
        if (segment.type === "table") {
          return (
            <TableBlockView
              key={index}
              headers={segment.headers}
              rows={segment.rows}
              isDark={isDark}
              variant={variant}
            />
          );
        }
        if (segment.type === "flight" && variant === "modal") {
          const isBlankText = (seg: NoteContentSegment | undefined) =>
            seg?.type === "text" && seg.value.trim().length === 0;

          // Skip subsequent consecutive flights (ignoring blank-only text separators)
          let prevNonBlank = index - 1;
          while (prevNonBlank >= 0 && isBlankText(segments[prevNonBlank])) {
            prevNonBlank--;
          }
          if (prevNonBlank >= 0 && segments[prevNonBlank]?.type === "flight") {
            return null;
          }

          const flightItems: Array<{
            id: string;
            data: Extract<NoteContentSegment, { type: "flight" }>["data"];
          }> = [{ id: `flight-${index}`, data: segment.data }];
          let cursor = index + 1;
          while (cursor < segments.length) {
            let probe = cursor;
            while (probe < segments.length && isBlankText(segments[probe])) {
              probe++;
            }
            const candidate = segments[probe];
            if (candidate && candidate.type === "flight") {
              flightItems.push({ id: `flight-${probe}`, data: candidate.data });
              cursor = probe + 1;
            } else {
              break;
            }
          }

          if (flightItems.length > 1) {
            return (
              <FlightTicketDeck
                key={index}
                items={flightItems}
                isDark={isDark}
                className="my-2"
              />
            );
          }
        }
        return renderInlineSegment(segment, index, isDark, variant, fontScale, compactLinks);
      })}
    </div>
  );
};

export default NoteContentRenderer;
