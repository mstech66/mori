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
        className={`my-1.5 rounded-[10px] px-2.5 py-2 font-mono text-[10.5px] leading-[1.45] overflow-hidden border ${
          isDark
            ? "bg-black/25 border-white/10 text-white/90"
            : "bg-stone-900/[0.055] border-stone-900/[0.08] text-stone-800"
        }`}
      >
        {language && (
          <div
            className={`text-[9px] font-semibold uppercase tracking-wider mb-1 select-none ${
              isDark ? "text-white/50" : "text-stone-500"
            }`}
          >
            {language}
          </div>
        )}
        <pre className="m-0 max-h-[120px] overflow-hidden whitespace-pre [tab-size:2] font-mono [mask-image:linear-gradient(to_right,black_84%,transparent_100%)]">
          <code>{trimmedCode}</code>
        </pre>
      </div>
    );
  }

  return (
    <div
      className={`my-2 rounded-xl overflow-hidden border ${
        isDark
          ? "bg-black/30 border-white/15 text-white/95"
          : "bg-stone-900/[0.06] border-black/10 text-stone-900"
      }`}
    >
      <div
        className={`flex items-center justify-between px-3 py-1.5 border-b select-none ${
          isDark
            ? "bg-white/[0.04] border-white/10 text-white/60"
            : "bg-black/[0.03] border-black/[0.07] text-stone-500"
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
                ? "bg-emerald-500/20 text-emerald-200"
                : "bg-emerald-600/15 text-emerald-800"
              : isDark
              ? "hover:bg-white/10 text-white/70 hover:text-white"
              : "hover:bg-black/[0.07] text-stone-600 hover:text-stone-900"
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
