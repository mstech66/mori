"use client";

import React, {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Add,
  Check,
  ContentCopyOutlined,
  DeleteOutline,
} from "@mui/icons-material";
import {
  copyTableToClipboard,
  createBlockId,
  NoteBlock,
  parseInlineSegments,
  parseTableFromClipboard,
  TableData,
} from "@/lib/noteContent";

export interface NoteBlockEditorHandle {
  focusFirst: () => void;
  insertCodeAtActive: () => void;
}

interface NoteBlockEditorProps {
  blocks: NoteBlock[];
  onChange: (blocks: NoteBlock[]) => void;
  isDark: boolean;
  placeholder: string;
}

const NoteBlockEditor = forwardRef<NoteBlockEditorHandle, NoteBlockEditorProps>(
  ({ blocks, onChange, isDark, placeholder }, ref) => {
    const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
    const activeBlockIdRef = useRef<string | null>(blocks[0]?.id ?? null);
    const [copiedBlockId, setCopiedBlockId] = useState<string | null>(null);

    const focusBlock = (blockId: string, cursorPos?: number) => {
      requestAnimationFrame(() => {
        const el = textareaRefs.current[blockId];
        if (!el) return;
        el.focus();
        const pos = cursorPos !== undefined ? cursorPos : el.value.length;
        el.setSelectionRange(pos, pos);
      });
    };

    const insertBlockInText = (
      blockIndex: number,
      replaceFrom: number,
      replaceTo: number,
      newBlock: NoteBlock
    ) => {
      const target = blocks[blockIndex];
      if (!target || target.type !== "text") return;

      const beforeRaw = target.text.slice(0, replaceFrom);
      const afterRaw = target.text.slice(replaceTo);
      const before = beforeRaw.replace(/\r?\n$/, "");
      const after = afterRaw.replace(/^\r?\n/, "");

      const replacement: NoteBlock[] = [];
      if (before.length > 0) {
        replacement.push({ id: createBlockId(), type: "text", text: before });
      }
      replacement.push(newBlock);
      if (after.length > 0) {
        replacement.push({ id: createBlockId(), type: "text", text: after });
      }

      const nextBlocks = [
        ...blocks.slice(0, blockIndex),
        ...replacement,
        ...blocks.slice(blockIndex + 1),
      ];

      onChange(nextBlocks);
    };

    const insertCodeBlockInText = (
      blockIndex: number,
      replaceFrom: number,
      replaceTo: number,
      initialCode = "",
      language = ""
    ) => {
      const newCodeBlock: NoteBlock = {
        id: createBlockId(),
        type: "code",
        language,
        code: initialCode,
      };
      insertBlockInText(blockIndex, replaceFrom, replaceTo, newCodeBlock);
      focusBlock(newCodeBlock.id, initialCode.length);
    };

    const insertTableBlockInText = (
      blockIndex: number,
      replaceFrom: number,
      replaceTo: number,
      table: TableData
    ) => {
      const newTableBlock: NoteBlock = {
        id: createBlockId(),
        type: "table",
        headers: table.headers,
        rows: table.rows,
      };
      insertBlockInText(blockIndex, replaceFrom, replaceTo, newTableBlock);
    };

    const triggerCodeInsertForBlock = (blockIndex: number) => {
      const block = blocks[blockIndex];
      if (!block) return;

      if (block.type !== "text") {
        if (block.type === "code") {
          focusBlock(block.id);
        }
        return;
      }

      const el = textareaRefs.current[block.id];
      const start = el?.selectionStart ?? block.text.length;
      const end = el?.selectionEnd ?? block.text.length;
      const selected = block.text.slice(start, end);

      if (selected && !selected.includes("\n")) {
        const nextText =
          block.text.slice(0, start) +
          `\`${selected}\`` +
          block.text.slice(end);
        const nextBlocks = blocks.map((b, idx) =>
          idx === blockIndex ? { ...b, text: nextText } : b
        );
        onChange(nextBlocks);
        requestAnimationFrame(() => {
          const input = textareaRefs.current[block.id];
          if (input) {
            input.focus();
            input.setSelectionRange(start + 1, start + 1 + selected.length);
          }
        });
        return;
      }

      insertCodeBlockInText(blockIndex, start, end, selected);
    };

    useImperativeHandle(ref, () => ({
      focusFirst: () => {
        const first = blocks[0];
        if (first) {
          focusBlock(first.id, 0);
        }
      },
      insertCodeAtActive: () => {
        const activeId = activeBlockIdRef.current;
        const idx = activeId
          ? blocks.findIndex((b) => b.id === activeId)
          : blocks.length - 1;
        triggerCodeInsertForBlock(idx >= 0 ? idx : 0);
      },
    }));

    const updateTextBlock = (
      blockIndex: number,
      value: string,
      caret: number
    ) => {
      const block = blocks[blockIndex];
      if (!block || block.type !== "text") return;

      const lineStart = value.lastIndexOf("\n", caret - 1) + 1;
      const lineBeforeCaret = value.slice(lineStart, caret);

      // Typing `/` or `\` at the start of a line immediately enters a live code block
      if (
        (lineBeforeCaret === "/" || lineBeforeCaret === "\\") &&
        value.length > block.text.length
      ) {
        insertCodeBlockInText(blockIndex, lineStart, Math.max(lineStart, caret - 1));
        return;
      }

      const nextBlocks = blocks.map((b, idx) =>
        idx === blockIndex ? { ...b, text: value } : b
      );
      onChange(nextBlocks);
    };

    const ensureTrailingTextBlockAndFocus = (afterIndex: number) => {
      const next = blocks[afterIndex + 1];
      if (next && next.type === "text") {
        focusBlock(next.id, 0);
        return;
      }

      const newTextBlock: NoteBlock = {
        id: createBlockId(),
        type: "text",
        text: "",
      };
      const nextBlocks = [
        ...blocks.slice(0, afterIndex + 1),
        newTextBlock,
        ...blocks.slice(afterIndex + 1),
      ];
      onChange(nextBlocks);
      focusBlock(newTextBlock.id, 0);
    };

    const removeNonTextBlock = (blockIndex: number) => {
      const prev = blocks[blockIndex - 1];
      const next = blocks[blockIndex + 1];
      const nextBlocks = blocks.filter((_, idx) => idx !== blockIndex);

      if (nextBlocks.length === 0) {
        const fallback: NoteBlock = {
          id: createBlockId(),
          type: "text",
          text: "",
        };
        onChange([fallback]);
        focusBlock(fallback.id, 0);
        return;
      }

      // Merge adjacent text blocks if removing a code block leaves two text blocks together
      if (prev?.type === "text" && next?.type === "text") {
        const mergedText =
          prev.text + (prev.text && next.text ? "\n" : "") + next.text;
        const mergedBlocks = [
          ...blocks.slice(0, blockIndex - 1),
          { ...prev, text: mergedText },
          ...blocks.slice(blockIndex + 2),
        ];
        onChange(mergedBlocks);
        focusBlock(prev.id, prev.text.length);
        return;
      }

      onChange(nextBlocks);
      if (prev) {
        focusBlock(prev.id);
      } else if (next) {
        focusBlock(next.id, 0);
      }
    };

    const handleTextKeyDown = (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      blockIndex: number
    ) => {
      const block = blocks[blockIndex];
      if (!block || block.type !== "text") return;
      const textarea = e.currentTarget;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;

      // Triple backtick shortcut: ```lang + Enter or Space enters a code block
      if (e.key === "Enter" || e.key === " ") {
        const lineStart = block.text.lastIndexOf("\n", start - 1) + 1;
        const lineBeforeCaret = block.text.slice(lineStart, start);
        const fenceMatch = lineBeforeCaret.match(/^```([a-zA-Z0-9_+-]*)$/);
        if (fenceMatch && start === end) {
          e.preventDefault();
          insertCodeBlockInText(blockIndex, lineStart, start, "", fenceMatch[1]);
          return;
        }
      }

      // Ctrl/Cmd + E shortcut for code
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "e") {
        e.preventDefault();
        triggerCodeInsertForBlock(blockIndex);
        return;
      }

      // Tab indentation in text block
      if (e.key === "Tab") {
        e.preventDefault();
        const nextText =
          block.text.slice(0, start) + "  " + block.text.slice(end);
        const nextBlocks = blocks.map((b, idx) =>
          idx === blockIndex ? { ...b, text: nextText } : b
        );
        onChange(nextBlocks);
        requestAnimationFrame(() => {
          textarea.setSelectionRange(start + 2, start + 2);
        });
        return;
      }

      // Backspace at start of empty/non-first text block focuses previous code block
      if (
        e.key === "Backspace" &&
        start === 0 &&
        end === 0 &&
        blockIndex > 0
      ) {
        const prev = blocks[blockIndex - 1];
        if (prev?.type === "code") {
          e.preventDefault();
          if (block.text === "") {
            onChange(blocks.filter((_, idx) => idx !== blockIndex));
          }
          focusBlock(prev.id);
        }
      }
    };

    const handleCodeKeyDown = (
      e: React.KeyboardEvent<HTMLTextAreaElement>,
      blockIndex: number
    ) => {
      const block = blocks[blockIndex];
      if (!block || block.type !== "code") return;
      const textarea = e.currentTarget;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;

      // Exit code block with Ctrl/Cmd+Enter or Escape
      if (
        ((e.metaKey || e.ctrlKey) && e.key === "Enter") ||
        e.key === "Escape"
      ) {
        e.preventDefault();
        ensureTrailingTextBlockAndFocus(blockIndex);
        return;
      }

      // Backspace on empty code block removes it
      if (e.key === "Backspace" && block.code === "") {
        e.preventDefault();
        removeNonTextBlock(blockIndex);
        return;
      }

      // Tab / Shift+Tab indentation inside code block
      if (e.key === "Tab") {
        e.preventDefault();
        if (e.shiftKey) {
          const lineStart = block.code.lastIndexOf("\n", start - 1) + 1;
          const prefix = block.code.slice(lineStart, lineStart + 2);
          const removeLen =
            prefix === "  "
              ? 2
              : prefix.startsWith("\t") || prefix.startsWith(" ")
              ? 1
              : 0;
          if (removeLen > 0) {
            const nextCode =
              block.code.slice(0, lineStart) +
              block.code.slice(lineStart + removeLen);
            onChange(
              blocks.map((b, idx) =>
                idx === blockIndex && b.type === "code"
                  ? { ...b, code: nextCode }
                  : b
              )
            );
            requestAnimationFrame(() => {
              textarea.setSelectionRange(
                Math.max(lineStart, start - removeLen),
                Math.max(lineStart, end - removeLen)
              );
            });
          }
          return;
        }

        const nextCode =
          block.code.slice(0, start) + "  " + block.code.slice(end);
        onChange(
          blocks.map((b, idx) =>
            idx === blockIndex && b.type === "code"
              ? { ...b, code: nextCode }
              : b
          )
        );
        requestAnimationFrame(() => {
          textarea.setSelectionRange(start + 2, start + 2);
        });
      }
    };

    const markCopied = (blockId: string) => {
      setCopiedBlockId(blockId);
      setTimeout(() => {
        setCopiedBlockId((prev) => (prev === blockId ? null : prev));
      }, 1800);
    };

    const handleCopyCode = async (blockId: string, code: string) => {
      try {
        await navigator.clipboard.writeText(code);
        markCopied(blockId);
      } catch {
        // Clipboard unavailable
      }
    };

    const handleCopyTable = async (
      blockId: string,
      headers: string[],
      rows: string[][]
    ) => {
      const ok = await copyTableToClipboard(headers, rows);
      if (ok) {
        markCopied(blockId);
      }
    };

    const handleTextPaste = (
      e: React.ClipboardEvent<HTMLTextAreaElement>,
      blockIndex: number
    ) => {
      const items = e.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i++) {
          if (items[i].type.indexOf("image") !== -1) {
            return;
          }
        }
      }

      const table = parseTableFromClipboard(e.clipboardData);
      if (!table) return;

      e.preventDefault();
      e.stopPropagation();
      const textarea = e.currentTarget;
      insertTableBlockInText(
        blockIndex,
        textarea.selectionStart,
        textarea.selectionEnd,
        table
      );
    };

    const updateTableCell = (
      blockIndex: number,
      rowIndex: number,
      colIndex: number,
      value: string
    ) => {
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          if (rowIndex === -1) {
            const nextHeaders = b.headers.map((h, c) =>
              c === colIndex ? value : h
            );
            return { ...b, headers: nextHeaders };
          }
          const nextRows = b.rows.map((r, rIdx) =>
            rIdx === rowIndex
              ? r.map((cell, c) => (c === colIndex ? value : cell))
              : r
          );
          return { ...b, rows: nextRows };
        })
      );
    };

    const addTableRow = (blockIndex: number) => {
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          const emptyRow = Array.from({ length: b.headers.length }, () => "");
          return { ...b, rows: [...b.rows, emptyRow] };
        })
      );
    };

    const addTableColumn = (blockIndex: number) => {
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          return {
            ...b,
            headers: [...b.headers, `Column ${b.headers.length + 1}`],
            rows: b.rows.map((r) => [...r, ""]),
          };
        })
      );
    };

    const lastBlock = blocks[blocks.length - 1];

    return (
      <div className="w-full min-h-[140px] space-y-2 pr-0.5">
        {blocks.map((block, index) => {
          if (block.type === "code") {
            const isCopied = copiedBlockId === block.id;
            const lineCount = Math.max(2, block.code.split("\n").length);

            return (
              <div
                key={block.id}
                className={`rounded-2xl overflow-hidden border shadow-sm transition-colors ${
                  isDark
                    ? "bg-black/25 border-white/15 text-white/95 focus-within:border-white/30 dark:bg-black/45 dark:text-stone-100"
                    : "bg-white/60 border-stone-900/[0.1] text-stone-800 focus-within:border-stone-900/25 dark:bg-stone-900/[0.88] dark:border-black/15 dark:text-stone-100 dark:focus-within:border-white/25"
                }`}
              >
                <div
                  className={`flex items-center justify-between px-3 py-1.5 border-b select-none ${
                    isDark
                      ? "border-white/10 bg-white/[0.04] dark:border-white/[0.08] dark:bg-white/[0.03]"
                      : "border-stone-900/[0.08] bg-stone-900/[0.035] dark:border-white/[0.08] dark:bg-white/[0.03]"
                  }`}
                >
                  {block.language ? (
                    <span
                      className={`text-[10.5px] font-mono font-medium tracking-wide ${
                        isDark
                          ? "text-white/65 dark:text-stone-400"
                          : "text-stone-500 dark:text-stone-400"
                      }`}
                    >
                      {block.language}
                    </span>
                  ) : (
                    <span />
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyCode(block.id, block.code)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                      isCopied
                        ? isDark
                          ? "bg-emerald-500/20 text-emerald-200 dark:text-emerald-300"
                          : "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                        : isDark
                        ? "hover:bg-white/10 text-white/75 hover:text-white dark:text-stone-300 dark:hover:text-white"
                        : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900 dark:hover:bg-white/10 dark:text-stone-300 dark:hover:text-white"
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="!text-[13px]" />
                        <span>Copied to clipboard</span>
                      </>
                    ) : (
                      <>
                        <ContentCopyOutlined className="!text-[13px]" />
                        <span>Copy to clipboard</span>
                      </>
                    )}
                  </button>
                </div>

                <textarea
                  ref={(el) => {
                    textareaRefs.current[block.id] = el;
                  }}
                  value={block.code}
                  onFocus={() => {
                    activeBlockIdRef.current = block.id;
                  }}
                  onChange={(e) => {
                    const nextCode = e.target.value;
                    onChange(
                      blocks.map((b, idx) =>
                        idx === index && b.type === "code"
                          ? { ...b, code: nextCode }
                          : b
                      )
                    );
                  }}
                  onKeyDown={(e) => handleCodeKeyDown(e, index)}
                  placeholder="Paste or type your code snippet..."
                  rows={lineCount}
                  spellCheck={false}
                  className={`w-full px-3.5 py-3 m-0 resize-none bg-transparent outline-none border-0 text-[12.5px] sm:text-[13px] leading-[1.6] font-mono whitespace-pre overflow-x-auto [tab-size:2] ${
                    isDark
                      ? "text-white/95 placeholder:text-white/40 caret-white selection:bg-white/20 dark:text-stone-100 dark:placeholder:text-stone-500"
                      : "text-stone-800 placeholder:text-stone-400 caret-stone-900 selection:bg-stone-900/15 dark:text-stone-100 dark:placeholder:text-stone-500 dark:caret-white dark:selection:bg-white/20"
                  }`}
                />
              </div>
            );
          }

          if (block.type === "table") {
            const isCopied = copiedBlockId === block.id;

            return (
              <div
                key={block.id}
                className={`rounded-2xl overflow-hidden border shadow-sm transition-colors ${
                  isDark
                    ? "bg-black/25 border-white/15 text-white/95 focus-within:border-white/30 dark:bg-black/45 dark:text-stone-100"
                    : "bg-white/60 border-stone-900/[0.1] text-stone-800 focus-within:border-stone-900/25 dark:bg-stone-900/[0.88] dark:border-black/15 dark:text-stone-100 dark:focus-within:border-white/25"
                }`}
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-1.5 px-2.5 sm:px-3 py-1.5 border-b select-none ${
                    isDark
                      ? "border-white/10 bg-white/[0.04] dark:border-white/[0.08] dark:bg-white/[0.03]"
                      : "border-stone-900/[0.08] bg-stone-900/[0.035] dark:border-white/[0.08] dark:bg-white/[0.03]"
                  }`}
                >
                  <span
                    className={`text-[10.5px] font-mono font-medium tracking-wide ${
                      isDark
                        ? "text-white/65 dark:text-stone-400"
                        : "text-stone-500 dark:text-stone-400"
                    }`}
                  >
                    Table · {block.rows.length + 1}×{block.headers.length}
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => addTableRow(index)}
                      className={`flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        isDark
                          ? "hover:bg-white/10 text-white/75 hover:text-white dark:text-stone-300 dark:hover:text-white"
                          : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900 dark:hover:bg-white/10 dark:text-stone-300 dark:hover:text-white"
                      }`}
                    >
                      <Add className="!text-[13px]" />
                      <span>Row</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addTableColumn(index)}
                      className={`flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        isDark
                          ? "hover:bg-white/10 text-white/75 hover:text-white dark:text-stone-300 dark:hover:text-white"
                          : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900 dark:hover:bg-white/10 dark:text-stone-300 dark:hover:text-white"
                      }`}
                    >
                      <Add className="!text-[13px]" />
                      <span>Col</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyTable(block.id, block.headers, block.rows)
                      }
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        isCopied
                          ? isDark
                            ? "bg-emerald-500/20 text-emerald-200 dark:text-emerald-300"
                            : "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : isDark
                          ? "hover:bg-white/10 text-white/75 hover:text-white dark:text-stone-300 dark:hover:text-white"
                          : "hover:bg-stone-900/[0.07] text-stone-600 hover:text-stone-900 dark:hover:bg-white/10 dark:text-stone-300 dark:hover:text-white"
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="!text-[13px]" />
                          <span>
                            Copied
                            <span className="hidden sm:inline"> to clipboard</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <ContentCopyOutlined className="!text-[13px]" />
                          <span>
                            Copy
                            <span className="hidden sm:inline"> to clipboard</span>
                          </span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeNonTextBlock(index)}
                      aria-label="Delete table"
                      title="Delete table"
                      className={`p-1 rounded-lg transition-colors cursor-pointer ${
                        isDark
                          ? "hover:bg-red-500/20 text-white/60 hover:text-red-200"
                          : "hover:bg-red-500/10 text-stone-500 hover:text-red-700"
                      }`}
                    >
                      <DeleteOutline className="!text-[14px]" />
                    </button>
                  </div>
                </div>

                <div className="w-full overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[12.5px] sm:text-[13px]">
                    <thead>
                      <tr
                        className={
                          isDark
                            ? "bg-white/[0.05] border-b border-white/10"
                            : "bg-stone-900/[0.04] border-b border-stone-900/[0.08]"
                        }
                      >
                        {block.headers.map((header, colIdx) => (
                          <th
                            key={colIdx}
                            className={`p-0 font-semibold min-w-[100px] border-r last:border-r-0 ${
                              isDark
                                ? "border-white/10"
                                : "border-stone-900/[0.08]"
                            }`}
                          >
                            <input
                              type="text"
                              value={header}
                              onChange={(e) =>
                                updateTableCell(
                                  index,
                                  -1,
                                  colIdx,
                                  e.target.value
                                )
                              }
                              placeholder={`Header ${colIdx + 1}`}
                              className={`w-full px-3 py-2 bg-transparent outline-none font-semibold ${
                                isDark
                                  ? "text-white placeholder:text-white/35"
                                  : "text-stone-900 placeholder:text-stone-400"
                              }`}
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {block.rows.map((row, rowIdx) => (
                        <tr
                          key={rowIdx}
                          className={`border-b last:border-b-0 ${
                            isDark
                              ? "border-white/10 hover:bg-white/[0.02]"
                              : "border-stone-900/[0.07] hover:bg-stone-900/[0.02]"
                          }`}
                        >
                          {block.headers.map((_, colIdx) => (
                            <td
                              key={colIdx}
                              className={`p-0 min-w-[100px] border-r last:border-r-0 ${
                                isDark
                                  ? "border-white/10"
                                  : "border-stone-900/[0.07]"
                              }`}
                            >
                              <input
                                type="text"
                                value={row[colIdx] ?? ""}
                                onChange={(e) =>
                                  updateTableCell(
                                    index,
                                    rowIdx,
                                    colIdx,
                                    e.target.value
                                  )
                                }
                                className={`w-full px-3 py-1.5 bg-transparent outline-none ${
                                  isDark
                                    ? "text-white/90 placeholder:text-white/30"
                                    : "text-stone-800 placeholder:text-stone-400"
                                }`}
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

          const showPlaceholder = index === 0 && blocks.length === 1;

          return (
            <div key={block.id} className="relative">
              <div className="relative grid w-full">
                <div
                  aria-hidden="true"
                  className={`col-start-1 row-start-1 z-20 pointer-events-none w-full text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words p-0 m-0 ${
                    isDark ? "text-white/95" : "text-stone-800"
                  }`}
                >
                  {parseInlineSegments(block.text).map((segment, segIdx) => {
                    if (segment.type === "link") {
                      return (
                        <a
                          key={segIdx}
                          href={segment.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`pointer-events-auto cursor-pointer underline underline-offset-2 decoration-1 transition-colors ${
                            isDark
                              ? "text-sky-200 hover:text-white"
                              : "text-blue-700 hover:text-blue-900"
                          }`}
                        >
                          {segment.value}
                        </a>
                      );
                    }
                    if (segment.type === "inline-code") {
                      // Render delimiter backticks as transparent so they act as pill
                      // padding while keeping 1:1 character metrics with the textarea.
                      const raw = segment.raw ?? `\`${segment.value}\``;
                      const delimLen = raw.startsWith("``") && raw.endsWith("``") ? 2 : 1;
                      const openDelim = raw.slice(0, delimLen);
                      const closeDelim = raw.slice(raw.length - delimLen);
                      return (
                        <span
                          key={segIdx}
                          className={`rounded-[4px] ${
                            isDark
                              ? "bg-white/25 ring-1 ring-white/25 text-white"
                              : "bg-stone-900/[0.14] ring-1 ring-stone-900/15 text-stone-950"
                          }`}
                        >
                          <span className="text-transparent">{openDelim}</span>
                          {segment.value}
                          <span className="text-transparent">{closeDelim}</span>
                        </span>
                      );
                    }
                    return (
                      <React.Fragment key={segIdx}>
                        {segment.value}
                      </React.Fragment>
                    );
                  })}
                  {block.text.endsWith("\n") || block.text.length === 0
                    ? "\u200b"
                    : ""}
                </div>

                <textarea
                  ref={(el) => {
                    textareaRefs.current[block.id] = el;
                  }}
                  id={index === 0 ? "note-content-input" : undefined}
                  value={block.text}
                  onFocus={() => {
                    activeBlockIdRef.current = block.id;
                  }}
                  onChange={(e) =>
                    updateTextBlock(
                      index,
                      e.target.value,
                      e.target.selectionStart
                    )
                  }
                  onKeyDown={(e) => handleTextKeyDown(e, index)}
                  onPaste={(e) => handleTextPaste(e, index)}
                  placeholder={
                    showPlaceholder
                      ? placeholder
                      : "Continue writing, or type \\ for a code block..."
                  }
                  rows={
                    blocks.length === 1
                      ? 5
                      : Math.max(1, block.text.split("\n").length)
                  }
                  className={`col-start-1 row-start-1 z-10 w-full h-full resize-none overflow-hidden bg-transparent outline-none border-0 p-0 m-0 text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words text-transparent ${
                    isDark
                      ? "caret-white placeholder:text-white/40 selection:bg-white/25"
                      : "caret-stone-900 placeholder:text-stone-500/60 selection:bg-stone-900/15"
                  }`}
                />
              </div>
            </div>
          );
        })}

        {(lastBlock?.type === "code" || lastBlock?.type === "table") && (
          <button
            type="button"
            onClick={() => ensureTrailingTextBlockAndFocus(blocks.length - 1)}
            className={`w-full text-left py-1.5 text-xs transition-colors cursor-text ${
              isDark
                ? "text-white/40 hover:text-white/70"
                : "text-stone-500/70 hover:text-stone-700"
            }`}
          >
            Click here or press Ctrl+Enter to continue writing...
          </button>
        )}
      </div>
    );
  }
);

NoteBlockEditor.displayName = "NoteBlockEditor";

export default NoteBlockEditor;
