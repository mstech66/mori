"use client";

import React from "react";
import { Check, ContentCopyOutlined } from "@mui/icons-material";
import { parseTextWithLinks } from "@/lib/links";

function InlineCopyButton({
  value,
  copyKey,
  copiedValue,
  onCopy,
}: {
  value: string;
  copyKey: string;
  copiedValue: string | null;
  onCopy: (value: string, key: string) => void;
}) {
  const isCopied = copiedValue === copyKey;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onCopy(value, copyKey);
      }}
      aria-label={isCopied ? "Copied" : `Copy ${value}`}
      title={isCopied ? "Copied!" : `Copy "${value}"`}
      className={`inline-flex items-center justify-center w-5 h-5 ml-1 rounded-md align-middle transition-colors cursor-pointer ${
        isCopied
          ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
          : "bg-black/[0.06] hover:bg-black/[0.12] dark:bg-white/10 dark:hover:bg-white/20 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white"
      }`}
    >
      {isCopied ? (
        <Check className="!text-[11px]" />
      ) : (
        <ContentCopyOutlined className="!text-[11px]" />
      )}
    </button>
  );
}

function renderInlineWithLinks(
  text: string,
  keyPrefix: string,
  copiedValue: string | null,
  onCopy: (value: string, key: string) => void
): React.ReactNode {
  const segments = parseTextWithLinks(text);
  return segments.map((seg, idx) =>
    seg.type === "link" ? (
      <span key={`${keyPrefix}-${idx}`} className="inline">
        <a
          href={seg.href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 text-purple-700 dark:text-purple-300 hover:opacity-80 break-all"
        >
          {seg.value}
        </a>
        <InlineCopyButton
          value={seg.href}
          copyKey={`link-${keyPrefix}-${idx}`}
          copiedValue={copiedValue}
          onCopy={onCopy}
        />
      </span>
    ) : (
      <React.Fragment key={`${keyPrefix}-${idx}`}>{seg.value}</React.Fragment>
    )
  );
}

/**
 * Renders an AI ask response with inline links, bold highlights, code spans,
 * and one-click copy buttons for each.
 */
export function renderFormattedAnswer(
  text: string,
  copiedValue: string | null,
  onCopy: (value: string, key: string) => void
): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      const inner = part.slice(2, -2);
      const hasLink = parseTextWithLinks(inner).some((s) => s.type === "link");
      if (hasLink) {
        return (
          <strong
            key={idx}
            className="font-semibold text-stone-950 dark:text-white"
          >
            {renderInlineWithLinks(inner, `b-${idx}`, copiedValue, onCopy)}
          </strong>
        );
      }
      const cleanCopy = inner.trim().replace(/[.,;:!?]+$/, "").trim();
      return (
        <span key={idx} className="inline">
          <strong className="font-semibold text-stone-950 dark:text-white">
            {inner}
          </strong>
          {cleanCopy && (
            <InlineCopyButton
              value={cleanCopy}
              copyKey={`bold-${idx}`}
              copiedValue={copiedValue}
              onCopy={onCopy}
            />
          )}
        </span>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      const code = part.slice(1, -1);
      return (
        <span key={idx} className="inline">
          <code className="font-mono text-[0.9em] px-1.5 py-0.5 rounded-md bg-black/[0.07] dark:bg-white/12 text-stone-900 dark:text-stone-100">
            {code}
          </code>
          <InlineCopyButton
            value={code}
            copyKey={`code-${idx}`}
            copiedValue={copiedValue}
            onCopy={onCopy}
          />
        </span>
      );
    }
    return (
      <React.Fragment key={idx}>
        {renderInlineWithLinks(part, `t-${idx}`, copiedValue, onCopy)}
      </React.Fragment>
    );
  });
}
