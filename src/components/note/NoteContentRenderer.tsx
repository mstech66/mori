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

interface NoteContentRendererProps {
  content: string;
  isDark: boolean;
  variant?: "card" | "modal";
  bleedBlocks?: boolean;
  bleedNoteColor?: string;
  className?: string;
}

const CodeBlockView: React.FC<{
  language: string;
  code: string;
  isDark: boolean;
  variant: "card" | "modal";
  bleed?: boolean;
  bleedLast?: boolean;
  bleedNoteColor?: string;
}> = ({
  language,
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
        {language && (
          <div
            className={`px-3 py-1 border-b text-[9.5px] font-mono font-medium uppercase tracking-wider select-none ${
              isDark
                ? "border-white/10 bg-white/[0.05] text-white/65 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-stone-400"
                : "border-stone-900/[0.07] bg-stone-900/[0.035] text-stone-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-stone-400"
            }`}
          >
            {language}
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
          className={`flex items-center gap-1.5 text-[11.5px] font-medium ${
            isDark
              ? "text-white/75 dark:text-stone-300"
              : "text-stone-600 dark:text-stone-300"
          }`}
        >
          <Code className="!text-[14px] opacity-70" />
          <span>{language || "Code"}</span>
          <span
            className={`text-[11px] font-normal tabular-nums ${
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

const renderInlineSegment = (
  segment: Exclude<NoteContentSegment, { type: "code-block" | "table" }>,
  index: number,
  isDark: boolean,
  variant: "card" | "modal"
) => {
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
    return (
      <a
        key={index}
        href={segment.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={`cursor-pointer break-words underline underline-offset-2 decoration-1 transition-colors ${
          isDark
            ? "text-sky-200 hover:text-white"
            : "text-blue-700 hover:text-blue-900"
        }`}
      >
        {segment.value}
      </a>
    );
  }

  return (
    <span
      key={index}
      className={
        variant === "card"
          ? "whitespace-pre-line break-words"
          : "whitespace-pre-wrap break-words"
      }
    >
      {segment.value}
    </span>
  );
};

const NoteContentRenderer: React.FC<NoteContentRendererProps> = ({
  content,
  isDark,
  variant = "modal",
  bleedBlocks = false,
  bleedNoteColor,
  className = "",
}) => {
  const segments = parseNoteContent(content);

  if (variant === "card" && bleedBlocks) {
    type InlineSeg = Exclude<
      NoteContentSegment,
      { type: "code-block" | "table" }
    >;
    const groups: Array<
      | { kind: "block"; segment: Extract<NoteContentSegment, { type: "code-block" | "table" }> }
      | { kind: "inline"; segments: InlineSeg[] }
    > = [];

    for (const seg of segments) {
      if (seg.type === "code-block" || seg.type === "table") {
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
                  code={group.segment.code}
                  isDark={isDark}
                  variant={variant}
                  bleed
                  bleedLast={isLast}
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

          return (
            <div
              key={groupIdx}
              style={
                bleedNoteColor ? { backgroundColor: bleedNoteColor } : undefined
              }
              className={`flex-shrink-0 px-3 sm:px-4 ${
                groupIdx > 0 ? "pt-2" : ""
              } ${isLast ? "pb-3 sm:pb-4" : "pb-2"}`}
            >
              {group.segments.map((seg, segIdx) =>
                renderInlineSegment(seg, segIdx, isDark, variant)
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
        return renderInlineSegment(segment, index, isDark, variant);
      })}
    </div>
  );
};

export default NoteContentRenderer;
