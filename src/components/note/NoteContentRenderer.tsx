"use client";

import React, { useState } from "react";
import { Check, ContentCopyOutlined } from "@mui/icons-material";
import { parseNoteContent, NoteContentSegment } from "@/lib/noteContent";

interface NoteContentRendererProps {
  content: string;
  isDark: boolean;
  variant?: "card" | "modal";
  className?: string;
}

const CodeBlockView: React.FC<{
  language: string;
  code: string;
  isDark: boolean;
  variant: "card" | "modal";
}> = ({ language, code, isDark, variant }) => {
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
    return (
      <div
        className={`my-1.5 first:mt-0.5 last:mb-0 rounded-[12px] overflow-hidden border shadow-xs ${
          isDark
            ? "bg-black/25 border-white/15 text-white/95 dark:bg-black/40 dark:text-stone-100"
            : "bg-white/60 border-stone-900/[0.09] text-stone-800 dark:bg-stone-900/[0.86] dark:border-black/15 dark:text-stone-100"
        }`}
      >
        {language && (
          <div
            className={`px-2.5 py-1 border-b text-[9.5px] font-mono font-medium uppercase tracking-wider select-none ${
              isDark
                ? "border-white/10 bg-white/[0.05] text-white/65 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-stone-400"
                : "border-stone-900/[0.07] bg-stone-900/[0.035] text-stone-500 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-stone-400"
            }`}
          >
            {language}
          </div>
        )}
        <pre className="m-0 px-3 py-2.5 max-h-[140px] overflow-hidden whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] font-mono text-[11px] leading-[1.5]">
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
        <span className="text-[10.5px] font-mono font-semibold uppercase tracking-wider">
          {language || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label="Copy code snippet"
          className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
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
      <pre className="p-3 m-0 overflow-x-auto text-[12.5px] sm:text-[13px] leading-relaxed font-mono whitespace-pre [tab-size:2]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const renderInlineSegment = (
  segment: Exclude<NoteContentSegment, { type: "code-block" }>,
  index: number,
  isDark: boolean,
  variant: "card" | "modal"
) => {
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

  if (segment.type === "link" && variant === "modal") {
    return (
      <a
        key={index}
        href={segment.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={`cursor-pointer underline underline-offset-2 decoration-1 transition-colors ${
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
  className = "",
}) => {
  const segments = parseNoteContent(content);

  return (
    <div className={className}>
      {segments.map((segment, index) =>
        segment.type === "code-block" ? (
          <CodeBlockView
            key={index}
            language={segment.language}
            code={segment.code}
            isDark={isDark}
            variant={variant}
          />
        ) : (
          renderInlineSegment(segment, index, isDark, variant)
        )
      )}
    </div>
  );
};

export default NoteContentRenderer;
