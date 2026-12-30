"use client";

import React, { useEffect, useRef } from "react";
import {
  editableDomToNoteText,
  FONT_COLORS,
  FONT_SIZE_OPTIONS,
  FontColorKey,
  FontSizeKey,
  getFontColorHex,
  getFontSizePx,
  getHighlightBg,
  HEADING_OPTIONS,
  HeadingStyle,
  HIGHLIGHT_COLORS,
  HighlightColorKey,
  noteTextToEditableHtml,
} from "@/lib/richText";

export interface ActiveFormatState {
  bold: boolean;
  italic: boolean;
  heading: HeadingStyle;
  highlight: HighlightColorKey;
  fontColor: FontColorKey;
  fontSize: FontSizeKey;
}

export const DEFAULT_FORMAT_STATE: ActiveFormatState = {
  bold: false,
  italic: false,
  heading: "body",
  highlight: "none",
  fontColor: "default",
  fontSize: "base",
};

export function getCaretOffsetInEditable(root: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.endContainer)) return 0;

  const preRange = document.createRange();
  preRange.selectNodeContents(root);
  preRange.setEnd(range.endContainer, range.endOffset);

  const fragment = preRange.cloneContents();
  const temp = document.createElement("div");
  temp.appendChild(fragment);
  return editableDomToNoteText(temp).length;
}

export function setCaretAtEndOfEditable(root: HTMLElement) {
  root.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function getSelectedTextInEditable(root: HTMLElement): string {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return "";
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return "";
  return sel.toString();
}

export function readActiveFormattingState(
  root: HTMLElement | null
): ActiveFormatState {
  if (!root || typeof window === "undefined") return DEFAULT_FORMAT_STATE;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
    return DEFAULT_FORMAT_STATE;
  }

  let bold = false;
  let italic = false;
  try {
    bold = document.queryCommandState("bold");
    italic = document.queryCommandState("italic");
  } catch {
    // queryCommandState may throw in some edge cases
  }

  let heading: HeadingStyle = "body";
  let highlight: HighlightColorKey = "none";
  let fontColor: FontColorKey = "default";
  let fontSize: FontSizeKey = "base";

  let cur: Node | null = sel.anchorNode;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const el = cur as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === "h1" || tag === "h2" || tag === "h3") {
        heading = tag;
      }
      if (tag === "strong" || tag === "b") bold = true;
      if (tag === "em" || tag === "i") italic = true;
      if (tag === "mark" && highlight === "none") {
        const hl = el.getAttribute("data-hl") as HighlightColorKey | null;
        if (hl && hl !== "none") highlight = hl;
      }
      if (tag === "span") {
        const fc = el.getAttribute("data-fc") as FontColorKey | null;
        if (fc && fontColor === "default") fontColor = fc;
        const fs = el.getAttribute("data-fs") as FontSizeKey | null;
        if (fs && fontSize === "base") fontSize = fs;
      }
    }
    cur = cur.parentNode;
  }

  return { bold, italic, heading, highlight, fontColor, fontSize };
}

function findLineBlockElement(root: HTMLElement, node: Node | null): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur.nodeType === Node.ELEMENT_NODE) {
      const tag = (cur as HTMLElement).tagName.toLowerCase();
      if (
        (tag === "div" || tag === "p" || tag === "h1" || tag === "h2" || tag === "h3") &&
        cur.parentNode === root
      ) {
        return cur as HTMLElement;
      }
    }
    cur = cur.parentNode;
  }
  return null;
}

export function applyHeadingToSelection(
  root: HTMLElement,
  style: HeadingStyle,
  onSync: () => void
) {
  root.focus();
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const targetTag = style === "body" ? "div" : style;
  let lineEl = findLineBlockElement(root, range.startContainer);

  if (!lineEl) {
    // Wrap loose inline nodes in root into a single div first
    const wrapper = document.createElement(targetTag);
    while (root.firstChild) {
      wrapper.appendChild(root.firstChild);
    }
    if (!wrapper.firstChild) wrapper.appendChild(document.createElement("br"));
    root.appendChild(wrapper);
    const nextRange = document.createRange();
    nextRange.selectNodeContents(wrapper);
    nextRange.collapse(false);
    sel.removeAllRanges();
    sel.addRange(nextRange);
    onSync();
    return;
  }

  if (lineEl.tagName.toLowerCase() === targetTag) {
    onSync();
    return;
  }

  // Save caret offset within lineEl
  const pre = document.createRange();
  pre.selectNodeContents(lineEl);
  pre.setEnd(range.endContainer, range.endOffset);
  const offset = pre.toString().length;

  const nextEl = document.createElement(targetTag);
  while (lineEl.firstChild) {
    nextEl.appendChild(lineEl.firstChild);
  }
  if (!nextEl.firstChild) {
    nextEl.appendChild(document.createElement("br"));
  }
  lineEl.replaceWith(nextEl);

  // Restore caret inside nextEl
  const walker = document.createTreeWalker(nextEl, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let placed = false;
  let textNode = walker.nextNode();
  while (textNode) {
    const len = textNode.textContent?.length ?? 0;
    if (remaining <= len) {
      const r = document.createRange();
      r.setStart(textNode, remaining);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      placed = true;
      break;
    }
    remaining -= len;
    textNode = walker.nextNode();
  }
  if (!placed) {
    const r = document.createRange();
    r.selectNodeContents(nextEl);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  onSync();
}

function unwrapMatchingElements(container: HTMLElement, predicate: (el: HTMLElement) => boolean) {
  const all = Array.from(container.querySelectorAll("*"));
  for (const node of all) {
    if (node instanceof HTMLElement && predicate(node)) {
      const parent = node.parentNode;
      if (!parent) continue;
      while (node.firstChild) {
        parent.insertBefore(node.firstChild, node);
      }
      parent.removeChild(node);
    }
  }
}

function wrapRangeWithElement(
  root: HTMLElement,
  range: Range,
  createWrapper: () => HTMLElement,
  stripPredicate: (el: HTMLElement) => boolean
) {
  const sel = window.getSelection();
  if (!sel) return;

  if (range.collapsed) {
    // If collapsed inside an existing matching element, update or unwrap it
    let cur: Node | null = range.startContainer;
    while (cur && cur !== root) {
      if (cur instanceof HTMLElement && stripPredicate(cur)) {
        const replacement = createWrapper();
        while (cur.firstChild) {
          replacement.appendChild(cur.firstChild);
        }
        cur.replaceWith(replacement);
        const r = document.createRange();
        r.selectNodeContents(replacement);
        r.collapse(false);
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }
      cur = cur.parentNode;
    }
    return;
  }

  const contents = range.extractContents();
  const temp = document.createElement("div");
  temp.appendChild(contents);
  unwrapMatchingElements(temp, stripPredicate);

  const wrapper = createWrapper();
  while (temp.firstChild) {
    wrapper.appendChild(temp.firstChild);
  }

  range.insertNode(wrapper);
  const nextRange = document.createRange();
  nextRange.selectNodeContents(wrapper);
  sel.removeAllRanges();
  sel.addRange(nextRange);
}

function findMatchingAncestor(
  root: HTMLElement,
  node: Node | null,
  isMatch: (el: HTMLElement) => boolean
): HTMLElement | null {
  let cur: Node | null = node;
  while (cur && cur !== root) {
    if (cur instanceof HTMLElement && isMatch(cur)) return cur;
    cur = cur.parentNode;
  }
  return null;
}

function removeWrapperFromSelection(
  root: HTMLElement,
  range: Range,
  isMatch: (el: HTMLElement) => boolean
) {
  const sel = window.getSelection();

  if (range.collapsed) {
    const ancestor = findMatchingAncestor(root, range.startContainer, isMatch);
    if (!ancestor || !ancestor.parentNode) return;
    const parent = ancestor.parentNode;
    let lastInserted: Node | null = null;
    while (ancestor.firstChild) {
      lastInserted = ancestor.firstChild;
      parent.insertBefore(ancestor.firstChild, ancestor);
    }
    parent.removeChild(ancestor);
    if (sel && lastInserted) {
      const r = document.createRange();
      r.selectNodeContents(lastInserted);
      r.collapse(false);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    return;
  }

  const ancestor = findMatchingAncestor(
    root,
    range.commonAncestorContainer,
    isMatch
  );

  if (ancestor && ancestor.parentNode) {
    const parent = ancestor.parentNode;
    const afterRange = document.createRange();
    afterRange.setStart(range.endContainer, range.endOffset);
    afterRange.setEnd(ancestor, ancestor.childNodes.length);
    const afterFrag = afterRange.extractContents();

    const selectedFrag = range.extractContents();
    const temp = document.createElement("div");
    temp.appendChild(selectedFrag);
    unwrapMatchingElements(temp, isMatch);

    const insertedNodes: Node[] = [];
    const insertRef = ancestor.nextSibling;
    while (temp.firstChild) {
      const node = temp.firstChild;
      insertedNodes.push(node);
      parent.insertBefore(node, insertRef);
    }

    if ((afterFrag.textContent ?? "").length > 0) {
      const afterClone = ancestor.cloneNode(false) as HTMLElement;
      afterClone.appendChild(afterFrag);
      parent.insertBefore(afterClone, insertRef);
    }

    if ((ancestor.textContent ?? "").length === 0) {
      parent.removeChild(ancestor);
    }

    if (sel && insertedNodes.length > 0) {
      const nextRange = document.createRange();
      nextRange.setStartBefore(insertedNodes[0]);
      nextRange.setEndAfter(insertedNodes[insertedNodes.length - 1]);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }
    return;
  }

  const contents = range.extractContents();
  const temp = document.createElement("div");
  temp.appendChild(contents);
  unwrapMatchingElements(temp, isMatch);
  const frag = document.createDocumentFragment();
  while (temp.firstChild) frag.appendChild(temp.firstChild);
  range.insertNode(frag);
}

export function applyHighlightToSelection(
  root: HTMLElement,
  color: HighlightColorKey,
  isDark: boolean,
  savedRange: Range | null,
  onSync: () => void
) {
  root.focus();
  const sel = window.getSelection();
  if (!sel) return;
  if (savedRange && root.contains(savedRange.commonAncestorContainer)) {
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
  if (sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;

  const isMark = (el: HTMLElement) => el.tagName.toLowerCase() === "mark";

  if (color === "none") {
    removeWrapperFromSelection(root, range, isMark);
    onSync();
    return;
  }

  const bg = getHighlightBg(color, isDark) ?? "rgba(253, 224, 71, 0.58)";
  wrapRangeWithElement(
    root,
    range,
    () => {
      const mark = document.createElement("mark");
      mark.setAttribute("data-hl", color);
      mark.style.backgroundColor = bg;
      mark.style.color = "inherit";
      mark.style.borderRadius = "3px";
      mark.style.padding = "0 2px";
      return mark;
    },
    isMark
  );
  onSync();
}

export function applyFontColorToSelection(
  root: HTMLElement,
  color: FontColorKey,
  isDark: boolean,
  savedRange: Range | null,
  onSync: () => void
) {
  root.focus();
  const sel = window.getSelection();
  if (!sel) return;
  if (savedRange && root.contains(savedRange.commonAncestorContainer)) {
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
  if (sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;

  const isFontColor = (el: HTMLElement) =>
    el.tagName.toLowerCase() === "span" && el.hasAttribute("data-fc");

  if (color === "default") {
    removeWrapperFromSelection(root, range, isFontColor);
    onSync();
    return;
  }

  const hex = getFontColorHex(color, isDark);
  wrapRangeWithElement(
    root,
    range,
    () => {
      const span = document.createElement("span");
      span.setAttribute("data-fc", color);
      if (hex) span.style.color = hex;
      return span;
    },
    isFontColor
  );
  onSync();
}

export function applyFontSizeToSelection(
  root: HTMLElement,
  size: FontSizeKey,
  savedRange: Range | null,
  onSync: () => void
) {
  root.focus();
  const sel = window.getSelection();
  if (!sel) return;
  if (savedRange && root.contains(savedRange.commonAncestorContainer)) {
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
  if (sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;

  const isFontSize = (el: HTMLElement) =>
    el.tagName.toLowerCase() === "span" && el.hasAttribute("data-fs");

  if (size === "base") {
    removeWrapperFromSelection(root, range, isFontSize);
    onSync();
    return;
  }

  const px = getFontSizePx(size, false);
  wrapRangeWithElement(
    root,
    range,
    () => {
      const span = document.createElement("span");
      span.setAttribute("data-fs", size);
      if (px) {
        span.style.fontSize = px;
        span.style.lineHeight = "1.45";
      }
      return span;
    },
    isFontSize
  );
  onSync();
}

interface RichTextBlockProps {
  id?: string;
  text: string;
  isDark: boolean;
  placeholder: string;
  minHeightClass?: string;
  editorRef: (el: HTMLDivElement | null) => void;
  onTextChange: (nextText: string, caretOffset: number) => void;
  onFocus: () => void;
  onBlur?: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onPaste: (e: React.ClipboardEvent<HTMLDivElement>) => void;
  onSelectionChange: () => void;
  onBeforeFormat?: () => void;
}

export const RichTextBlock: React.FC<RichTextBlockProps> = ({
  id,
  text,
  isDark,
  placeholder,
  minHeightClass = "min-h-[24px]",
  editorRef,
  onTextChange,
  onFocus,
  onBlur,
  onKeyDown,
  onPaste,
  onSelectionChange,
  onBeforeFormat,
}) => {
  const localRef = useRef<HTMLDivElement | null>(null);
  const lastTextRef = useRef<string | null>(null);
  const lastDarkRef = useRef<boolean>(isDark);

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;
    if (lastTextRef.current !== text || lastDarkRef.current !== isDark) {
      el.innerHTML = noteTextToEditableHtml(text, isDark);
      lastTextRef.current = text;
      lastDarkRef.current = isDark;
    }
  }, [text, isDark]);

  const syncFromDom = () => {
    const el = localRef.current;
    if (!el) return;
    const nextText = editableDomToNoteText(el);
    lastTextRef.current = nextText;
    const caret = getCaretOffsetInEditable(el);
    onTextChange(nextText, caret);
    onSelectionChange();
  };

  const handleInternalKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const el = localRef.current;
    if (el && (e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "b") {
        e.preventDefault();
        onBeforeFormat?.();
        document.execCommand("bold");
        syncFromDom();
        return;
      }
      if (k === "i") {
        e.preventDefault();
        onBeforeFormat?.();
        document.execCommand("italic");
        syncFromDom();
        return;
      }
      if (k === "h" && e.shiftKey) {
        e.preventDefault();
        onBeforeFormat?.();
        const state = readActiveFormattingState(el);
        applyHighlightToSelection(
          el,
          state.highlight === "none" ? "yellow" : "none",
          isDark,
          null,
          syncFromDom
        );
        return;
      }
    }

    // Markdown heading shortcuts on Space: `# `, `## `, `### `
    if (e.key === " " && el) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
        const lineEl = findLineBlockElement(el, sel.anchorNode);
        const lineText = lineEl?.textContent ?? "";
        if (lineEl && (lineText === "#" || lineText === "##" || lineText === "###")) {
          e.preventDefault();
          onBeforeFormat?.();
          const style: HeadingStyle =
            lineText === "#" ? "h1" : lineText === "##" ? "h2" : "h3";
          lineEl.innerHTML = "<br>";
          const r = document.createRange();
          r.selectNodeContents(lineEl);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
          applyHeadingToSelection(el, style, syncFromDom);
          return;
        }
      }
    }

    // Pressing Enter inside a heading drops to a normal body line on the next line
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && el) {
      const sel = window.getSelection();
      const lineEl = sel ? findLineBlockElement(el, sel.anchorNode) : null;
      if (lineEl && /^h[123]$/i.test(lineEl.tagName)) {
        setTimeout(() => {
          const afterSel = window.getSelection();
          const newLine = afterSel ? findLineBlockElement(el, afterSel.anchorNode) : null;
          if (newLine && newLine !== lineEl && /^h[123]$/i.test(newLine.tagName)) {
            applyHeadingToSelection(el, "body", syncFromDom);
          } else {
            syncFromDom();
          }
        }, 0);
      }
    }

    onKeyDown(e);
  };

  return (
    <div className="relative w-full">
      {text.length === 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 text-base sm:text-[15px] leading-relaxed select-none ${
            isDark ? "text-white/40" : "text-stone-500/60"
          }`}
        >
          {placeholder}
        </span>
      )}
      <div
        ref={(el) => {
          localRef.current = el;
          editorRef(el);
        }}
        id={id}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        onFocus={() => {
          onFocus();
          onSelectionChange();
        }}
        onBlur={onBlur}
        onInput={syncFromDom}
        onKeyDown={handleInternalKeyDown}
        onKeyUp={onSelectionChange}
        onMouseUp={onSelectionChange}
        onTouchEnd={onSelectionChange}
        onPaste={onPaste}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          const anchor = target?.closest("a");
          if (anchor && anchor.href) {
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed) {
              e.preventDefault();
              window.open(anchor.href, "_blank", "noopener,noreferrer");
            }
          }
        }}
        className={`w-full ${minHeightClass} outline-none border-0 p-0 m-0 text-base sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words [&_h1]:text-[22px] sm:[&_h1]:text-2xl [&_h1]:font-medium [&_h1]:leading-tight [&_h1]:tracking-[-0.025em] [&_h1]:my-1 [&_h2]:text-[18px] sm:[&_h2]:text-xl [&_h2]:font-medium [&_h2]:leading-snug [&_h2]:tracking-[-0.02em] [&_h2]:my-0.5 [&_h3]:text-[16px] sm:[&_h3]:text-[17px] [&_h3]:font-medium [&_h3]:leading-snug [&_h3]:tracking-[-0.015em] [&_h3]:my-0.5 [&_strong]:font-bold [&_em]:italic [&_code]:font-mono [&_code]:text-[0.87em] [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:rounded-md [&_a]:cursor-pointer ${
          isDark
            ? "text-white/95 caret-white selection:bg-white/25 [&_code]:bg-white/15 [&_a]:text-sky-200 [&_a]:underline"
            : "text-stone-800 caret-stone-900 selection:bg-stone-900/15 [&_code]:bg-black/[0.07] [&_a]:text-blue-700 [&_a]:underline"
        }`}
      />
    </div>
  );
};

interface RichStylePopoverProps {
  isDark: boolean;
  noteColor?: string;
  formatState: ActiveFormatState;
  onHeadingChange: (style: HeadingStyle) => void;
  onFontSizeChange: (size: FontSizeKey) => void;
  onToggleBold: () => void;
  onToggleItalic: () => void;
  onHighlightChange: (color: HighlightColorKey) => void;
  onFontColorChange: (color: FontColorKey) => void;
}

export const RichStylePopover: React.FC<RichStylePopoverProps> = ({
  isDark,
  noteColor,
  formatState,
  onHeadingChange,
  onFontSizeChange,
  onToggleBold,
  onToggleItalic,
  onHighlightChange,
  onFontColorChange,
}) => {
  return (
    <div
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
      style={noteColor ? { backgroundColor: noteColor } : undefined}
      className={`w-[244px] sm:w-[228px] p-2.5 rounded-[20px] border space-y-2.5 ${
        noteColor
          ? isDark
            ? "border-white/15 text-white"
            : "border-black/10 text-stone-900"
          : isDark
          ? "bg-stone-900/95 border-white/15 text-white"
          : "bg-white/95 border-black/10 text-stone-800"
      }`}
    >
      {/* Heading / Text Style */}
      <div className="space-y-0.5">
        <div className="px-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider opacity-50">
          Style
        </div>
        {HEADING_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onHeadingChange(opt.id)}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left transition-colors cursor-pointer ${
              formatState.heading === opt.id
                ? isDark
                  ? "bg-white text-stone-900"
                  : "bg-stone-900 text-white"
                : isDark
                ? "hover:bg-white/10"
                : "hover:bg-black/[0.06]"
            }`}
          >
            <span className={opt.previewClass}>{opt.label}</span>
            <span className="text-[10px] opacity-55 font-mono">
              {opt.shortLabel}
            </span>
          </button>
        ))}
      </div>

      {/* Font Size */}
      <div
        className={`pt-2 border-t ${
          isDark ? "border-white/10" : "border-black/[0.08]"
        }`}
      >
        <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider opacity-50">
          Size
        </div>
        <div className="grid grid-cols-4 gap-1">
          {FONT_SIZE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onFontSizeChange(opt.id)}
              className={`py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                formatState.fontSize === opt.id
                  ? isDark
                    ? "bg-white text-stone-900 font-semibold"
                    : "bg-stone-900 text-white font-semibold"
                  : isDark
                  ? "bg-white/[0.07] hover:bg-white/15"
                  : "bg-black/[0.04] hover:bg-black/[0.08]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile-only inline controls (Bold, Italic, Highlight, Font Color) */}
      <div
        className={`sm:hidden pt-2 border-t space-y-2 ${
          isDark ? "border-white/10" : "border-black/[0.08]"
        }`}
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleBold}
            className={`flex-1 h-8 rounded-lg flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
              formatState.bold
                ? isDark
                  ? "bg-white text-stone-900"
                  : "bg-stone-900 text-white"
                : isDark
                ? "bg-white/[0.08] hover:bg-white/15"
                : "bg-black/[0.05] hover:bg-black/[0.1]"
            }`}
          >
            <span className="text-[13px] font-extrabold leading-none">B</span>
            <span>Bold</span>
          </button>
          <button
            type="button"
            onClick={onToggleItalic}
            className={`flex-1 h-8 rounded-lg flex items-center justify-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
              formatState.italic
                ? isDark
                  ? "bg-white text-stone-900"
                  : "bg-stone-900 text-white"
                : isDark
                ? "bg-white/[0.08] hover:bg-white/15"
                : "bg-black/[0.05] hover:bg-black/[0.1]"
            }`}
          >
            <span className="text-[14px] italic font-semibold leading-none">
              I
            </span>
            <span>Italic</span>
          </button>
        </div>

        <div>
          <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider opacity-50">
            Highlight
          </div>
          <div className="grid grid-cols-7 gap-1">
            <button
              type="button"
              onClick={() => onHighlightChange("none")}
              title="No highlight"
              className={`h-6 rounded-md border text-[9px] font-bold cursor-pointer ${
                formatState.highlight === "none" ? "ring-2 ring-stone-500" : ""
              } ${
                isDark
                  ? "border-white/20 text-white/80"
                  : "border-black/15 text-stone-700"
              }`}
            >
              ✕
            </button>
            {Object.entries(HIGHLIGHT_COLORS).map(([key, val]) => (
              <button
                key={key}
                type="button"
                onClick={() => onHighlightChange(key as HighlightColorKey)}
                aria-label={`Highlight ${val.label}`}
                style={{ backgroundColor: val.swatch }}
                className={`h-6 rounded-md border border-black/15 cursor-pointer ${
                  formatState.highlight === key
                    ? isDark
                      ? "ring-2 ring-white"
                      : "ring-2 ring-stone-900"
                    : ""
                }`}
              />
            ))}
          </div>
        </div>

        <div>
          <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wider opacity-50">
            Text Color
          </div>
          <div className="grid grid-cols-5 gap-1">
            <button
              type="button"
              onClick={() => onFontColorChange("default")}
              className={`h-6 rounded-md border text-[10px] font-bold cursor-pointer ${
                formatState.fontColor === "default" ? "ring-2 ring-stone-500" : ""
              } ${
                isDark ? "border-white/20 text-white" : "border-black/15 text-stone-800"
              }`}
            >
              A
            </button>
            {Object.entries(FONT_COLORS).map(([key, val]) => (
              <button
                key={key}
                type="button"
                onClick={() => onFontColorChange(key as FontColorKey)}
                style={{ color: isDark ? val.dark : val.light }}
                className={`h-6 rounded-md border text-[11px] font-bold cursor-pointer ${
                  isDark
                    ? "border-white/15 bg-white/[0.06]"
                    : "border-black/10 bg-black/[0.03]"
                } ${
                  formatState.fontColor === key
                    ? isDark
                      ? "ring-2 ring-white"
                      : "ring-2 ring-stone-900"
                    : ""
                }`}
              >
                A
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
