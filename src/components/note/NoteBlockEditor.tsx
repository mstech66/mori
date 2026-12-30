"use client";

import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  Add,
  AutoFixHighRounded,
  Check,
  CheckBoxOutlined,
  Close,
  Code,
  ContentCopyOutlined,
  DeleteOutline,
  FlightTakeoffRounded,
  MoreHoriz,
  MoreVert,
  TableChartOutlined,
  TagRounded,
} from "@mui/icons-material";
import {
  copyTableToClipboard,
  createBlockId,
  createEmptyFlightData,
  detectCodeSnippetFromPaste,
  NoteBlock,
  parseTableFromClipboard,
  prettifyCodeSnippet,
  TableData,
} from "@/lib/noteContent";
import { parseTextWithLinks } from "@/lib/links";
import { isGoogleMapsUrl } from "@/lib/googleMaps";
import InlineMapCard from "./InlineMapCard";
import InlineFlightCard from "./InlineFlightCard";
import FlightTicketDeck from "./FlightTicketDeck";
import {
  editableDomToNoteText,
  FontColorKey,
  FontSizeKey,
  HeadingStyle,
  HighlightColorKey,
} from "@/lib/richText";
import {
  ActiveFormatState,
  applyFontColorToSelection,
  applyFontSizeToSelection,
  applyHeadingToSelection,
  applyHighlightToSelection,
  getCaretOffsetInEditable,
  getSelectedTextInEditable,
  readActiveFormattingState,
  RichTextBlock,
  setCaretAtEndOfEditable,
} from "./RichTextBlock";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import { ScribbleOverlay } from "@/components/tasks/ScribbleStrike";
import { playPencilScribbleSound } from "@/lib/sounds";

export interface NoteBlockEditorHandle {
  focusFirst: () => void;
  insertCodeAtActive: () => void;
  insertChecklistAtActive: () => void;
  insertTableAtActive: () => void;
  insertFlightAtActive: () => void;
  applyHeading: (style: HeadingStyle) => void;
  toggleBold: () => void;
  toggleItalic: () => void;
  applyHighlight: (color: HighlightColorKey, savedRange?: Range | null) => void;
  applyFontColor: (color: FontColorKey, savedRange?: Range | null) => void;
  applyFontSize: (size: FontSizeKey, savedRange?: Range | null) => void;
  captureSelection: () => Range | null;
}

interface NoteBlockEditorProps {
  blocks: NoteBlock[];
  onChange: (blocks: NoteBlock[]) => void;
  isDark: boolean;
  placeholder: string;
  onFormatStateChange?: (state: ActiveFormatState) => void;
}

const NoteBlockEditor = forwardRef<NoteBlockEditorHandle, NoteBlockEditorProps>(
  ({ blocks, onChange, isDark, placeholder, onFormatStateChange }, ref) => {
    const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
    const richEditorRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const tableCellRefs = useRef<Record<string, HTMLInputElement | null>>({});
    const checklistItemRefs = useRef<Record<string, HTMLInputElement | null>>({});
    const blocksRef = useRef(blocks);
    const onChangeRef = useRef(onChange);
    const undoStackRef = useRef<NoteBlock[][]>([]);
    const redoStackRef = useRef<NoteBlock[][]>([]);
    const justDidStructuralEditRef = useRef(false);

    useEffect(() => {
      blocksRef.current = blocks;
    }, [blocks]);

    useEffect(() => {
      onChangeRef.current = onChange;
    }, [onChange]);

    const cloneBlocks = (src: NoteBlock[]): NoteBlock[] =>
      typeof structuredClone === "function"
        ? structuredClone(src)
        : (JSON.parse(JSON.stringify(src)) as NoteBlock[]);

    const pushUndoSnapshot = (snapshot: NoteBlock[]) => {
      undoStackRef.current = [
        ...undoStackRef.current.slice(-29),
        cloneBlocks(snapshot),
      ];
      redoStackRef.current = [];
      justDidStructuralEditRef.current = true;
    };

    useEffect(() => {
      const handleUndoRedoKeyDown = (e: KeyboardEvent) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const key = e.key.toLowerCase();
        if (key !== "z" && key !== "y") return;

        const activeEl = document.activeElement;
        const isTextInputFocused =
          activeEl instanceof HTMLInputElement ||
          activeEl instanceof HTMLTextAreaElement ||
          (activeEl instanceof HTMLElement && activeEl.isContentEditable);

        if (key === "z" && !e.shiftKey) {
          if (
            undoStackRef.current.length > 0 &&
            (justDidStructuralEditRef.current || !isTextInputFocused)
          ) {
            e.preventDefault();
            e.stopPropagation();
            const prev = undoStackRef.current[undoStackRef.current.length - 1];
            undoStackRef.current = undoStackRef.current.slice(0, -1);
            redoStackRef.current = [
              ...redoStackRef.current.slice(-29),
              cloneBlocks(blocksRef.current),
            ];
            justDidStructuralEditRef.current = true;
            onChangeRef.current(prev);
          }
          return;
        }

        if ((key === "z" && e.shiftKey) || key === "y") {
          if (
            redoStackRef.current.length > 0 &&
            (justDidStructuralEditRef.current || !isTextInputFocused)
          ) {
            e.preventDefault();
            e.stopPropagation();
            const next = redoStackRef.current[redoStackRef.current.length - 1];
            redoStackRef.current = redoStackRef.current.slice(0, -1);
            undoStackRef.current = [
              ...undoStackRef.current.slice(-29),
              cloneBlocks(blocksRef.current),
            ];
            justDidStructuralEditRef.current = true;
            onChangeRef.current(next);
          }
        }
      };

      document.addEventListener("keydown", handleUndoRedoKeyDown, true);
      return () => {
        document.removeEventListener("keydown", handleUndoRedoKeyDown, true);
      };
    }, []);

    const activeBlockIdRef = useRef<string | null>(blocks[0]?.id ?? null);
    const [focusedTextBlockId, setFocusedTextBlockId] = useState<string | null>(
      null
    );
    const [copiedBlockId, setCopiedBlockId] = useState<string | null>(null);
    const [prettifiedBlockId, setPrettifiedBlockId] = useState<string | null>(
      null
    );
    const [showLineNumbers, setShowLineNumbers] = useState<boolean>(() => {
      if (typeof window === "undefined") return false;
      try {
        return localStorage.getItem("mori-code-line-numbers") === "true";
      } catch {
        return false;
      }
    });

    const toggleLineNumbers = () => {
      setShowLineNumbers((prev) => {
        const next = !prev;
        try {
          localStorage.setItem("mori-code-line-numbers", String(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    };

    const handlePrettifyCode = (blockIndex: number) => {
      const target = blocks[blockIndex];
      if (!target || target.type !== "code") return;
      const result = prettifyCodeSnippet(target.code, target.language);
      if (!result.changed && result.language === target.language) return;

      pushUndoSnapshot(blocks);
      onChange(
        blocks.map((b, idx) =>
          idx === blockIndex && b.type === "code"
            ? { ...b, code: result.code, language: result.language }
            : b
        )
      );
      setPrettifiedBlockId(target.id);
      setTimeout(() => {
        setPrettifiedBlockId((prev) => (prev === target.id ? null : prev));
      }, 1500);
    };
    const [activeTableCell, setActiveTableCell] = useState<{
      blockId: string;
      rowIndex: number;
      colIndex: number;
    } | null>(null);
    const [tableMenu, setTableMenu] = useState<{
      blockIndex: number;
      blockId: string;
      kind: "row" | "col";
      index: number;
      top: number;
      left: number;
    } | null>(null);
    const tableMenuRef = useRef<HTMLDivElement | null>(null);
    const [slashMenu, setSlashMenu] = useState<{
      blockIndex: number;
      blockId: string;
      slashIndex: number;
      caretIndex: number;
      query: string;
      top: number;
      left: number;
    } | null>(null);
    const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
    const slashMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      if (!slashMenu) return;

      const handleMouseDown = (e: MouseEvent) => {
        if (
          slashMenuRef.current &&
          !slashMenuRef.current.contains(e.target as Node)
        ) {
          setSlashMenu(null);
        }
      };
      const handleScroll = () => setSlashMenu(null);

      document.addEventListener("mousedown", handleMouseDown);
      window.addEventListener("scroll", handleScroll, true);
      return () => {
        document.removeEventListener("mousedown", handleMouseDown);
        window.removeEventListener("scroll", handleScroll, true);
      };
    }, [slashMenu]);

    useEffect(() => {
      if (!tableMenu) return;

      const handleMouseDown = (e: MouseEvent) => {
        if (
          tableMenuRef.current &&
          !tableMenuRef.current.contains(e.target as Node)
        ) {
          setTableMenu(null);
        }
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setTableMenu(null);
        }
      };
      const handleScroll = () => setTableMenu(null);

      document.addEventListener("mousedown", handleMouseDown);
      document.addEventListener("keydown", handleKeyDown);
      window.addEventListener("scroll", handleScroll, true);
      return () => {
        document.removeEventListener("mousedown", handleMouseDown);
        document.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("scroll", handleScroll, true);
      };
    }, [tableMenu]);

    const scrollIntoNearestContainer = (el: HTMLElement) => {
      let parent: HTMLElement | null = el.parentElement;
      while (parent && parent !== document.body) {
        const style = window.getComputedStyle(parent);
        if (
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          parent.scrollHeight > parent.clientHeight
        ) {
          const parentRect = parent.getBoundingClientRect();
          let targetRect = el.getBoundingClientRect();
          const sel = window.getSelection();
          if (
            el.isContentEditable &&
            sel &&
            sel.rangeCount > 0 &&
            el.contains(sel.anchorNode)
          ) {
            const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
            if (rangeRect.height > 0 || rangeRect.top > 0) {
              targetRect = rangeRect;
            }
          }
          const padding = 20;
          if (targetRect.bottom > parentRect.bottom - padding) {
            parent.scrollTop += targetRect.bottom - (parentRect.bottom - padding);
          } else if (targetRect.top < parentRect.top + padding) {
            parent.scrollTop -= parentRect.top + padding - targetRect.top;
          }
          return;
        }
        parent = parent.parentElement;
      }
    };

    const focusBlock = (blockId: string, cursorPos?: number) => {
      requestAnimationFrame(() => {
        const textarea = textareaRefs.current[blockId];
        if (textarea) {
          textarea.focus();
          const pos = cursorPos !== undefined ? cursorPos : textarea.value.length;
          textarea.setSelectionRange(pos, pos);
          scrollIntoNearestContainer(textarea);
          return;
        }
        const richEl = richEditorRefs.current[blockId];
        if (richEl) {
          if (cursorPos === 0) {
            richEl.focus();
            const sel = window.getSelection();
            if (sel) {
              const r = document.createRange();
              r.selectNodeContents(richEl);
              r.collapse(true);
              sel.removeAllRanges();
              sel.addRange(r);
            }
          } else {
            setCaretAtEndOfEditable(richEl);
          }
          scrollIntoNearestContainer(richEl);
        }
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
      pushUndoSnapshot(blocks);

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
      table: TableData,
      focusFirstCell = false
    ) => {
      const newTableBlock: NoteBlock = {
        id: createBlockId(),
        type: "table",
        headers: table.headers,
        rows: table.rows,
      };
      insertBlockInText(blockIndex, replaceFrom, replaceTo, newTableBlock);
      if (focusFirstCell) {
        activeBlockIdRef.current = newTableBlock.id;
        requestAnimationFrame(() => {
          tableCellRefs.current[`${newTableBlock.id}:-1:0`]?.focus();
        });
      }
    };

    const SLASH_COMMANDS = [
      {
        id: "checklist" as const,
        label: "Checklist",
        description: "Track items with checkboxes",
        keywords: ["checklist", "todo", "task", "list", "check"],
      },
      {
        id: "code" as const,
        label: "Code",
        description: "Capture a code snippet",
        keywords: ["code", "snippet", "fence", "pre"],
      },
      {
        id: "table" as const,
        label: "Table",
        description: "Insert a 2×2 table",
        keywords: ["table", "grid", "rows", "columns"],
      },
      {
        id: "flight" as const,
        label: "Flight",
        description: "Add a boarding-pass card",
        keywords: ["flight", "plane", "travel", "trip", "boarding", "airport", "ticket"],
      },
    ];

    const filteredSlashCommands = slashMenu
      ? SLASH_COMMANDS.filter((cmd) => {
          const q = slashMenu.query.trim().toLowerCase();
          if (!q) return true;
          return (
            cmd.label.toLowerCase().includes(q) ||
            cmd.keywords.some((kw) => kw.includes(q))
          );
        })
      : [];

    const executeSlashCommand = (
      commandId: "checklist" | "code" | "table" | "flight"
    ) => {
      if (!slashMenu) return;
      const { blockIndex, slashIndex, caretIndex } = slashMenu;
      setSlashMenu(null);

      if (commandId === "checklist") {
        insertChecklistInText(blockIndex, slashIndex, caretIndex);
      } else if (commandId === "code") {
        insertCodeBlockInText(blockIndex, slashIndex, caretIndex);
      } else if (commandId === "table") {
        insertTableBlockInText(
          blockIndex,
          slashIndex,
          caretIndex,
          { headers: ["Column 1", "Column 2"], rows: [["", ""]] },
          true
        );
      } else if (commandId === "flight") {
        const newFlightBlock: NoteBlock = {
          id: createBlockId(),
          type: "flight",
          data: createEmptyFlightData(),
        };
        insertBlockInText(blockIndex, slashIndex, caretIndex, newFlightBlock);
        activeBlockIdRef.current = newFlightBlock.id;
      }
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

      const richEl = richEditorRefs.current[block.id];
      const caret = richEl ? getCaretOffsetInEditable(richEl) : block.text.length;
      const selected = richEl ? getSelectedTextInEditable(richEl) : "";
      const start = selected ? Math.max(0, caret - selected.length) : caret;
      const end = caret;

      if (selected && !selected.includes("\n")) {
        const nextText =
          block.text.slice(0, start) +
          `\`${selected}\`` +
          block.text.slice(end);
        const nextBlocks = blocks.map((b, idx) =>
          idx === blockIndex ? { ...b, text: nextText } : b
        );
        onChange(nextBlocks);
        return;
      }

      insertCodeBlockInText(blockIndex, start, end, selected);
    };

    const focusChecklistItem = (itemId: string, cursorPos?: number) => {
      requestAnimationFrame(() => {
        const el = checklistItemRefs.current[itemId];
        if (!el) return;
        el.focus();
        const pos = cursorPos !== undefined ? cursorPos : el.value.length;
        el.setSelectionRange(pos, pos);
      });
    };

    const insertChecklistInText = (
      blockIndex: number,
      replaceFrom: number,
      replaceTo: number,
      initialText = ""
    ) => {
      const firstItemId = createBlockId();
      const newChecklistBlock: NoteBlock = {
        id: createBlockId(),
        type: "checklist",
        items: [{ id: firstItemId, checked: false, text: initialText }],
      };
      insertBlockInText(blockIndex, replaceFrom, replaceTo, newChecklistBlock);
      activeBlockIdRef.current = newChecklistBlock.id;
      focusChecklistItem(firstItemId, initialText.length);
    };

    const triggerChecklistInsertForBlock = (blockIndex: number) => {
      const block = blocks[blockIndex];
      if (!block) return;

      if (block.type === "checklist") {
        const newItemId = createBlockId();
        onChange(
          blocks.map((b, idx) =>
            idx === blockIndex && b.type === "checklist"
              ? {
                  ...b,
                  items: [...b.items, { id: newItemId, checked: false, text: "" }],
                }
              : b
          )
        );
        focusChecklistItem(newItemId, 0);
        return;
      }

      if (block.type !== "text") {
        const firstItemId = createBlockId();
        const newChecklistBlock: NoteBlock = {
          id: createBlockId(),
          type: "checklist",
          items: [{ id: firstItemId, checked: false, text: "" }],
        };
        const nextBlocks = [
          ...blocks.slice(0, blockIndex + 1),
          newChecklistBlock,
          ...blocks.slice(blockIndex + 1),
        ];
        onChange(nextBlocks);
        activeBlockIdRef.current = newChecklistBlock.id;
        focusChecklistItem(firstItemId, 0);
        return;
      }

      const richEl = richEditorRefs.current[block.id];
      const caret = richEl ? getCaretOffsetInEditable(richEl) : block.text.length;
      const lineStart = block.text.lastIndexOf("\n", caret - 1) + 1;
      const lineEndRaw = block.text.indexOf("\n", caret);
      const lineEnd = lineEndRaw === -1 ? block.text.length : lineEndRaw;
      const currentLine = block.text.slice(lineStart, lineEnd);

      insertChecklistInText(blockIndex, lineStart, lineEnd, currentLine);
    };

    const triggerTableInsertForBlock = (blockIndex: number) => {
      const defaultTable: TableData = {
        headers: ["Column 1", "Column 2"],
        rows: [["", ""]],
      };
      const block = blocks[blockIndex];
      if (!block || block.type !== "text") {
        pushUndoSnapshot(blocks);
        const newTableBlock: NoteBlock = {
          id: createBlockId(),
          type: "table",
          headers: defaultTable.headers,
          rows: defaultTable.rows,
        };
        const insertAt = block ? blockIndex + 1 : blocks.length;
        onChange([
          ...blocks.slice(0, insertAt),
          newTableBlock,
          ...blocks.slice(insertAt),
        ]);
        activeBlockIdRef.current = newTableBlock.id;
        focusTableCell(newTableBlock.id, -1, 0);
        return;
      }

      const richEl = richEditorRefs.current[block.id];
      const caret = richEl
        ? getCaretOffsetInEditable(richEl)
        : block.text.length;
      insertTableBlockInText(blockIndex, caret, caret, defaultTable, true);
    };

    const triggerFlightInsertForBlock = (blockIndex: number) => {
      const block = blocks[blockIndex];
      const newFlightBlock: NoteBlock = {
        id: createBlockId(),
        type: "flight",
        data: createEmptyFlightData(),
      };
      if (!block || block.type !== "text") {
        pushUndoSnapshot(blocks);
        const insertAt = block ? blockIndex + 1 : blocks.length;
        onChange([
          ...blocks.slice(0, insertAt),
          newFlightBlock,
          ...blocks.slice(insertAt),
        ]);
        activeBlockIdRef.current = newFlightBlock.id;
        return;
      }

      const richEl = richEditorRefs.current[block.id];
      const caret = richEl
        ? getCaretOffsetInEditable(richEl)
        : block.text.length;
      insertBlockInText(blockIndex, caret, caret, newFlightBlock);
      activeBlockIdRef.current = newFlightBlock.id;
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
      insertChecklistAtActive: () => {
        const activeId = activeBlockIdRef.current;
        const idx = activeId
          ? blocks.findIndex((b) => b.id === activeId)
          : blocks.length - 1;
        triggerChecklistInsertForBlock(idx >= 0 ? idx : 0);
      },
      insertTableAtActive: () => {
        const activeId = activeBlockIdRef.current;
        const idx = activeId
          ? blocks.findIndex((b) => b.id === activeId)
          : blocks.length - 1;
        triggerTableInsertForBlock(idx >= 0 ? idx : 0);
      },
      insertFlightAtActive: () => {
        const activeId = activeBlockIdRef.current;
        const idx = activeId
          ? blocks.findIndex((b) => b.id === activeId)
          : blocks.length - 1;
        triggerFlightInsertForBlock(idx >= 0 ? idx : 0);
      },
      applyHeading: (style: HeadingStyle) => {
        const active = getActiveRichEditor();
        if (!active) return;
        pushUndoSnapshot(blocksRef.current);
        applyHeadingToSelection(active.el, style, () =>
          syncRichBlock(active.blockIndex, active.el)
        );
      },
      toggleBold: () => {
        const active = getActiveRichEditor();
        if (!active) return;
        pushUndoSnapshot(blocksRef.current);
        active.el.focus();
        document.execCommand("bold");
        justDidStructuralEditRef.current = true;
        syncRichBlock(active.blockIndex, active.el);
      },
      toggleItalic: () => {
        const active = getActiveRichEditor();
        if (!active) return;
        pushUndoSnapshot(blocksRef.current);
        active.el.focus();
        document.execCommand("italic");
        justDidStructuralEditRef.current = true;
        syncRichBlock(active.blockIndex, active.el);
      },
      applyHighlight: (color: HighlightColorKey, savedRange = null) => {
        const active = getActiveRichEditor();
        if (!active) return;
        pushUndoSnapshot(blocksRef.current);
        applyHighlightToSelection(active.el, color, isDark, savedRange, () =>
          syncRichBlock(active.blockIndex, active.el)
        );
      },
      applyFontColor: (color: FontColorKey, savedRange = null) => {
        const active = getActiveRichEditor();
        if (!active) return;
        pushUndoSnapshot(blocksRef.current);
        applyFontColorToSelection(active.el, color, isDark, savedRange, () =>
          syncRichBlock(active.blockIndex, active.el)
        );
      },
      applyFontSize: (size: FontSizeKey, savedRange = null) => {
        const active = getActiveRichEditor();
        if (!active) return;
        pushUndoSnapshot(blocksRef.current);
        applyFontSizeToSelection(active.el, size, savedRange, () =>
          syncRichBlock(active.blockIndex, active.el)
        );
      },
      captureSelection: () => captureRichSelection(),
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

      // Typing `\` at the start of a line immediately enters a live code block
      if (lineBeforeCaret === "\\" && value.length > block.text.length) {
        setSlashMenu(null);
        insertCodeBlockInText(
          blockIndex,
          lineStart,
          Math.max(lineStart, caret - 1)
        );
        return;
      }

      // Typing `/` at the start of a line (or after whitespace) opens the slash command menu
      const slashMatch = lineBeforeCaret.match(/(?:^|\s)(\/([a-zA-Z]*))$/);
      if (slashMatch) {
        const query = slashMatch[2] ?? "";
        const slashIndex = caret - slashMatch[1].length;
        const richEl = richEditorRefs.current[block.id];
        const rect = richEl?.getBoundingClientRect();
        const lineIndex = value.slice(0, slashIndex).split("\n").length - 1;
        const lineHeight = 24;
        const menuWidth = 248;
        const menuHeight = 232;
        const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
        const vh = typeof window !== "undefined" ? window.innerHeight : 768;

        const rawTop = (rect?.top ?? 120) + (lineIndex + 1) * lineHeight + 4;
        const rawLeft = rect?.left ?? 40;
        const top = Math.max(8, Math.min(rawTop, vh - menuHeight - 8));
        const left = Math.max(8, Math.min(rawLeft, vw - menuWidth - 8));

        setSlashMenu({
          blockIndex,
          blockId: block.id,
          slashIndex,
          caretIndex: caret,
          query,
          top,
          left,
        });
        setSlashSelectedIndex(0);
      } else if (slashMenu) {
        setSlashMenu(null);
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
      pushUndoSnapshot(blocks);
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
      e: React.KeyboardEvent<HTMLDivElement>,
      blockIndex: number
    ) => {
      const block = blocks[blockIndex];
      if (!block || block.type !== "text") return;
      const richEl = e.currentTarget;
      const caret = getCaretOffsetInEditable(richEl);
      const selected = getSelectedTextInEditable(richEl);
      const start = selected ? Math.max(0, caret - selected.length) : caret;
      const end = caret;

      // Slash command menu keyboard navigation
      if (slashMenu && slashMenu.blockId === block.id) {
        if (e.key === "Escape") {
          e.preventDefault();
          setSlashMenu(null);
          return;
        }
        if (filteredSlashCommands.length > 0) {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSlashSelectedIndex(
              (prev) => (prev + 1) % filteredSlashCommands.length
            );
            return;
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setSlashSelectedIndex(
              (prev) =>
                (prev - 1 + filteredSlashCommands.length) %
                filteredSlashCommands.length
            );
            return;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            const chosen =
              filteredSlashCommands[slashSelectedIndex] ??
              filteredSlashCommands[0];
            if (chosen) {
              executeSlashCommand(chosen.id);
            }
            return;
          }
        }
      }

      // Triple backtick shortcut: ```lang + Enter or Space enters a code block
      // Checklist shortcut: `[]`, `[ ]`, `- [ ]`, `* [ ]` + Space enters a checklist
      if (e.key === "Enter" || e.key === " ") {
        const lineStart = block.text.lastIndexOf("\n", start - 1) + 1;
        const lineBeforeCaret = block.text.slice(lineStart, start);
        const fenceMatch = lineBeforeCaret.match(/^```([a-zA-Z0-9_+-]*)$/);
        if (fenceMatch && start === end) {
          e.preventDefault();
          insertCodeBlockInText(blockIndex, lineStart, start, "", fenceMatch[1]);
          return;
        }
        if (
          e.key === " " &&
          start === end &&
          /^(?:[-*]\s+\[\s?\]|\[\s?\])$/.test(lineBeforeCaret)
        ) {
          e.preventDefault();
          insertChecklistInText(blockIndex, lineStart, start);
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
        document.execCommand("insertText", false, "  ");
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

      // Slash command menu keyboard navigation
      if (slashMenu && slashMenu.blockId === block.id) {
        if (e.key === "Escape") {
          e.preventDefault();
          setSlashMenu(null);
          return;
        }
        if (filteredSlashCommands.length > 0) {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setSlashSelectedIndex(
              (prev) => (prev + 1) % filteredSlashCommands.length
            );
            return;
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setSlashSelectedIndex(
              (prev) =>
                (prev - 1 + filteredSlashCommands.length) %
                filteredSlashCommands.length
            );
            return;
          }
          if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            const chosen =
              filteredSlashCommands[slashSelectedIndex] ??
              filteredSlashCommands[0];
            if (chosen) {
              executeSlashCommand(chosen.id);
            }
            return;
          }
        }
      }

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
      e: React.ClipboardEvent<HTMLDivElement>,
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

      const richEl = e.currentTarget;
      const caret = getCaretOffsetInEditable(richEl);
      const selected = getSelectedTextInEditable(richEl);
      const start = selected ? Math.max(0, caret - selected.length) : caret;
      const end = caret;

      const table = parseTableFromClipboard(e.clipboardData);
      if (table) {
        e.preventDefault();
        e.stopPropagation();
        insertTableBlockInText(blockIndex, start, end, table);
        return;
      }

      let plain =
        e.clipboardData?.getData("text/plain") ||
        e.clipboardData?.getData("text") ||
        "";

      // iOS Safari can omit text/plain when pasting rich links copied from apps
      // like Google Maps, placing the URL in text/uri-list or text/html instead.
      if (!plain.trim()) {
        const uriList = e.clipboardData?.getData("text/uri-list") || "";
        const firstUri = uriList
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find((line) => line && !line.startsWith("#"));
        if (firstUri) {
          plain = firstUri;
        } else {
          const htmlData = e.clipboardData?.getData("text/html") || "";
          const hrefMatch = htmlData.match(/href\s*=\s*["']([^"']+)["']/i);
          if (hrefMatch?.[1]) {
            plain = hrefMatch[1].replace(/&amp;/gi, "&").trim();
          }
        }
      }

      const detectedCode = detectCodeSnippetFromPaste(plain);
      if (detectedCode) {
        e.preventDefault();
        e.stopPropagation();
        insertCodeBlockInText(
          blockIndex,
          start,
          end,
          detectedCode.code,
          detectedCode.language
        );
        return;
      }

      // Insert clean plain text (preserving clickable links) so external web HTML styles aren't pasted
      if (plain) {
        e.preventDefault();
        e.stopPropagation();
        const trimmedPlain = plain
          .replace(/[\u200B-\u200D\uFEFF]/g, "")
          .replace(/\u00A0/g, " ")
          .trim();
        const segments = parseTextWithLinks(trimmedPlain);
        // If pasting a standalone Google Maps URL, immediately turn it into a rounded rectangular map card block
        if (
          segments.length === 1 &&
          segments[0].type === "link" &&
          isGoogleMapsUrl(segments[0].href)
        ) {
          const target = blocks[blockIndex];
          if (target && target.type === "text") {
            pushUndoSnapshot(blocks);
            const before = target.text.slice(0, start).replace(/\r?\n$/, "");
            const after = target.text.slice(end).replace(/^\r?\n/, "");
            const newMapBlock: NoteBlock = {
              id: createBlockId(),
              type: "map",
              url: segments[0].href,
            };
            const nextBlock = blocks[blockIndex + 1];
            const reuseNextText =
              after.length === 0 && nextBlock?.type === "text";
            const trailingTextBlock: NoteBlock | null = reuseNextText
              ? null
              : {
                  id: createBlockId(),
                  type: "text",
                  text: after,
                };
            const replacement: NoteBlock[] = [];
            if (before.length > 0) {
              replacement.push({ id: createBlockId(), type: "text", text: before });
            }
            replacement.push(newMapBlock);
            if (trailingTextBlock) {
              replacement.push(trailingTextBlock);
            }
            onChange([
              ...blocks.slice(0, blockIndex),
              ...replacement,
              ...blocks.slice(blockIndex + 1),
            ]);
            focusBlock(
              trailingTextBlock ? trailingTextBlock.id : nextBlock.id,
              0
            );
          }
          return;
        }
        const rawSegments = parseTextWithLinks(plain);
        if (rawSegments.some((s) => s.type === "link")) {
          const escapeHtml = (str: string) =>
            str
              .replace(/&/g, "&amp;")
              .replace(/</g, "&lt;")
              .replace(/>/g, "&gt;")
              .replace(/"/g, "&quot;");
          const html = rawSegments
            .map((seg) =>
              seg.type === "link"
                ? `<a href="${escapeHtml(seg.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(seg.value)}</a>`
                : escapeHtml(seg.value).replace(/\r?\n/g, "<br>")
            )
            .join("");
          document.execCommand("insertHTML", false, html);
        } else {
          document.execCommand("insertText", false, plain);
        }
      }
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

    const focusTableCell = (
      blockId: string,
      rowIndex: number,
      colIndex: number
    ) => {
      requestAnimationFrame(() => {
        const el =
          tableCellRefs.current[`${blockId}:${rowIndex}:${colIndex}`];
        if (!el) return;
        el.focus();
      });
    };

    const insertTableRowAt = (
      blockIndex: number,
      insertIndex: number,
      focusCol?: number
    ) => {
      const target = blocks[blockIndex];
      if (!target || target.type !== "table") return;
      const clamped = Math.max(0, Math.min(insertIndex, target.rows.length));
      const emptyRow = Array.from({ length: target.headers.length }, () => "");
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          const nextRows = [
            ...b.rows.slice(0, clamped),
            emptyRow,
            ...b.rows.slice(clamped),
          ];
          return { ...b, rows: nextRows };
        })
      );
      if (focusCol !== undefined) {
        focusTableCell(target.id, clamped, focusCol);
      }
    };

    const deleteTableRowAt = (blockIndex: number, rowIndex: number) => {
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          if (rowIndex === -1) {
            if (b.rows.length === 0) return b;
            return {
              ...b,
              headers: b.rows[0],
              rows: b.rows.slice(1),
            };
          }
          return {
            ...b,
            rows: b.rows.filter((_, rIdx) => rIdx !== rowIndex),
          };
        })
      );
    };

    const insertTableColumnAt = (
      blockIndex: number,
      insertIndex: number,
      focusNew = false
    ) => {
      const target = blocks[blockIndex];
      if (!target || target.type !== "table") return;
      const clamped = Math.max(0, Math.min(insertIndex, target.headers.length));
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          const nextHeaders = [
            ...b.headers.slice(0, clamped),
            `Column ${b.headers.length + 1}`,
            ...b.headers.slice(clamped),
          ];
          const nextRows = b.rows.map((r) => [
            ...r.slice(0, clamped),
            "",
            ...r.slice(clamped),
          ]);
          return { ...b, headers: nextHeaders, rows: nextRows };
        })
      );
      if (focusNew) {
        focusTableCell(target.id, -1, clamped);
      }
    };

    const deleteTableColumnAt = (blockIndex: number, colIndex: number) => {
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "table") return b;
          if (b.headers.length <= 1) return b;
          return {
            ...b,
            headers: b.headers.filter((_, cIdx) => cIdx !== colIndex),
            rows: b.rows.map((r) => r.filter((_, cIdx) => cIdx !== colIndex)),
          };
        })
      );
    };

    const openTableMenu = (
      e: React.MouseEvent<HTMLButtonElement>,
      blockIndex: number,
      blockId: string,
      kind: "row" | "col",
      index: number
    ) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      const isSame =
        tableMenu &&
        tableMenu.blockId === blockId &&
        tableMenu.kind === kind &&
        tableMenu.index === index;
      if (isSame) {
        setTableMenu(null);
        return;
      }

      const menuWidth = 176;
      const menuHeight = 148;
      const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
      const vh = typeof window !== "undefined" ? window.innerHeight : 768;

      const rawLeft = kind === "col" ? rect.left : rect.right + 4;
      const rawTop = kind === "col" ? rect.bottom + 4 : rect.top;

      const left = Math.max(8, Math.min(rawLeft, vw - menuWidth - 8));
      const top = Math.max(8, Math.min(rawTop, vh - menuHeight - 8));

      setTableMenu({ blockIndex, blockId, kind, index, top, left });
    };

    const handleTableCellKeyDown = (
      e: React.KeyboardEvent<HTMLInputElement>,
      blockIndex: number,
      block: Extract<NoteBlock, { type: "table" }>,
      rowIndex: number,
      colIndex: number
    ) => {
      if (e.key === "Enter") {
        e.preventDefault();
        if (rowIndex < block.rows.length - 1) {
          focusTableCell(block.id, rowIndex + 1, colIndex);
        } else {
          insertTableRowAt(blockIndex, block.rows.length, colIndex);
        }
        return;
      }

      if (e.key === "ArrowDown") {
        if (rowIndex < block.rows.length - 1) {
          e.preventDefault();
          focusTableCell(block.id, rowIndex + 1, colIndex);
        }
        return;
      }

      if (e.key === "ArrowUp") {
        if (rowIndex > -1) {
          e.preventDefault();
          focusTableCell(block.id, rowIndex - 1, colIndex);
        }
        return;
      }

      if (
        e.key === "Tab" &&
        !e.shiftKey &&
        colIndex === block.headers.length - 1 &&
        (rowIndex === block.rows.length - 1 ||
          (rowIndex === -1 && block.rows.length === 0))
      ) {
        e.preventDefault();
        insertTableRowAt(blockIndex, block.rows.length, 0);
      }
    };

    const toggleChecklistItem = (blockIndex: number, itemIndex: number) => {
      const targetBlock = blocks[blockIndex];
      const targetItem =
        targetBlock?.type === "checklist" ? targetBlock.items[itemIndex] : undefined;
      triggerHaptic(targetItem?.checked ? "light" : "success");
      if (!targetItem?.checked) {
        playPencilScribbleSound();
      }
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "checklist") return b;
          return {
            ...b,
            items: b.items.map((item, i) =>
              i === itemIndex ? { ...item, checked: !item.checked } : item
            ),
          };
        })
      );
    };

    const updateChecklistItemText = (
      blockIndex: number,
      itemIndex: number,
      text: string
    ) => {
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "checklist") return b;
          return {
            ...b,
            items: b.items.map((item, i) =>
              i === itemIndex ? { ...item, text } : item
            ),
          };
        })
      );
    };

    const addChecklistItemAfter = (blockIndex: number, itemIndex: number) => {
      const newItemId = createBlockId();
      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "checklist") return b;
          const nextItems = [
            ...b.items.slice(0, itemIndex + 1),
            { id: newItemId, checked: false, text: "" },
            ...b.items.slice(itemIndex + 1),
          ];
          return { ...b, items: nextItems };
        })
      );
      focusChecklistItem(newItemId, 0);
    };

    const removeChecklistItem = (blockIndex: number, itemIndex: number) => {
      const block = blocks[blockIndex];
      if (!block || block.type !== "checklist") return;

      if (block.items.length <= 1) {
        removeNonTextBlock(blockIndex);
        return;
      }

      const prevItem = block.items[itemIndex - 1];
      const nextItem = block.items[itemIndex + 1];

      onChange(
        blocks.map((b, idx) => {
          if (idx !== blockIndex || b.type !== "checklist") return b;
          return {
            ...b,
            items: b.items.filter((_, i) => i !== itemIndex),
          };
        })
      );

      if (prevItem) {
        focusChecklistItem(prevItem.id, prevItem.text.length);
      } else if (nextItem) {
        focusChecklistItem(nextItem.id, 0);
      }
    };

    const handleChecklistItemKeyDown = (
      e: React.KeyboardEvent<HTMLInputElement>,
      blockIndex: number,
      block: Extract<NoteBlock, { type: "checklist" }>,
      itemIndex: number
    ) => {
      const item = block.items[itemIndex];
      if (!item) return;

      if (e.key === "Enter") {
        e.preventDefault();
        addChecklistItemAfter(blockIndex, itemIndex);
        return;
      }

      if (e.key === "Backspace" && item.text === "") {
        e.preventDefault();
        removeChecklistItem(blockIndex, itemIndex);
        return;
      }

      if (e.key === "ArrowUp" && itemIndex > 0) {
        e.preventDefault();
        const prev = block.items[itemIndex - 1];
        focusChecklistItem(prev.id);
        return;
      }

      if (e.key === "ArrowDown" && itemIndex < block.items.length - 1) {
        e.preventDefault();
        const next = block.items[itemIndex + 1];
        focusChecklistItem(next.id);
      }
    };

    const getActiveRichEditor = (): {
      blockIndex: number;
      blockId: string;
      el: HTMLDivElement;
    } | null => {
      const activeId = activeBlockIdRef.current;
      let idx = activeId ? blocks.findIndex((b) => b.id === activeId) : -1;
      if (idx === -1 || blocks[idx]?.type !== "text") {
        idx = blocks.findIndex((b) => b.type === "text");
      }
      if (idx === -1) return null;
      const target = blocks[idx];
      const el = richEditorRefs.current[target.id];
      if (!el) return null;
      return { blockIndex: idx, blockId: target.id, el };
    };

    const syncRichBlock = (blockIndex: number, el: HTMLDivElement) => {
      const nextText = editableDomToNoteText(el);
      const caret = getCaretOffsetInEditable(el);
      updateTextBlock(blockIndex, nextText, caret);
      onFormatStateChange?.(readActiveFormattingState(el));
    };

    const captureRichSelection = (): Range | null => {
      const active = getActiveRichEditor();
      if (!active) return null;
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return null;
      const r = sel.getRangeAt(0);
      if (!active.el.contains(r.commonAncestorContainer)) return null;
      return r.cloneRange();
    };

    const insertTextBlockAt = (insertIndex: number) => {
      pushUndoSnapshot(blocks);
      const newTextBlock: NoteBlock = {
        id: createBlockId(),
        type: "text",
        text: "",
      };
      onChange([
        ...blocks.slice(0, insertIndex),
        newTextBlock,
        ...blocks.slice(insertIndex),
      ]);
      activeBlockIdRef.current = newTextBlock.id;
      focusBlock(newTextBlock.id, 0);
    };

    const focusOrInsertTextAt = (insertIndex: number) => {
      const existingNext = blocks[insertIndex];
      if (existingNext?.type === "text") {
        focusBlock(existingNext.id, 0);
        return;
      }
      insertTextBlockAt(insertIndex);
    };

    const renderBlockClickZone = (insertIndex: number, key: string) => (
      <div
        key={key}
        onClick={(e) => {
          e.stopPropagation();
          focusOrInsertTextAt(insertIndex);
        }}
        className="w-full h-2.5 -my-1 cursor-text"
      />
    );

    const lastBlock = blocks[blocks.length - 1];

    return (
      <div
        onInputCapture={() => {
          justDidStructuralEditRef.current = false;
        }}
        onClick={(e) => {
          if (e.target !== e.currentTarget) return;
          const clickY = e.clientY;
          const children = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>("[data-block-index]")
          );

          if (children.length > 0) {
            const firstRect = children[0].getBoundingClientRect();
            if (clickY < firstRect.top) {
              focusOrInsertTextAt(0);
              return;
            }
            for (const el of children) {
              const rect = el.getBoundingClientRect();
              const idx = Number(el.dataset.blockIndex);
              if (
                Number.isFinite(idx) &&
                clickY >= rect.top &&
                clickY <= rect.bottom + 8
              ) {
                focusOrInsertTextAt(idx + 1);
                return;
              }
            }
          }

          if (!lastBlock || lastBlock.type !== "text") {
            const nextText: NoteBlock = {
              id: createBlockId(),
              type: "text",
              text: "",
            };
            onChange([...blocks, nextText]);
            focusBlock(nextText.id, 0);
          } else {
            focusBlock(lastBlock.id, lastBlock.text.length);
          }
        }}
        className="w-full grow shrink-0 min-h-[140px] space-y-2 pr-0.5 font-content cursor-text"
      >
        {blocks.map((block, index) => {
          const nextBlock = blocks[index + 1];
          const showTopGap = index === 0 && block.type !== "text";
          const showBetweenGap =
            block.type !== "text" &&
            nextBlock !== undefined &&
            nextBlock.type !== "text";

          const wrapWithGaps = (node: React.ReactNode) => (
            <React.Fragment key={block.id}>
              {showTopGap && renderBlockClickZone(0, `gap-top-${block.id}`)}
              <div data-block-index={index} className="w-full min-w-0">
                {node}
              </div>
              {showBetweenGap &&
                renderBlockClickZone(index + 1, `gap-after-${block.id}`)}
            </React.Fragment>
          );

          if (block.type === "code") {
            const isCopied = copiedBlockId === block.id;
            const lineCount = Math.max(2, block.code.split("\n").length);

            return wrapWithGaps(
              <div
                className={`rounded-2xl overflow-hidden border shadow-sm transition-colors ${
                  isDark
                    ? "bg-black/25 border-white/15 text-white/95 focus-within:border-white/30 dark:bg-black/45 dark:text-stone-100"
                    : "bg-white/60 border-stone-900/[0.1] text-stone-800 focus-within:border-stone-900/25 dark:bg-stone-900/[0.88] dark:border-black/15 dark:text-stone-100 dark:focus-within:border-white/25"
                }`}
              >
                <div
                  className={`flex items-center justify-between gap-2 px-3 py-1.5 border-b select-none ${
                    isDark
                      ? "border-white/10 bg-white/[0.04] dark:border-white/[0.08] dark:bg-white/[0.03]"
                      : "border-stone-900/[0.08] bg-stone-900/[0.035] dark:border-white/[0.08] dark:bg-white/[0.03]"
                  }`}
                >
                  <div
                    className={`flex items-center gap-1.5 min-w-0 flex-1 text-[11.5px] font-medium ${
                      isDark
                        ? "text-white/75 dark:text-stone-300"
                        : "text-stone-600 dark:text-stone-300"
                    }`}
                  >
                    <Code className="!text-[14px] opacity-70 shrink-0" />
                    {block.language && (
                      <span className="shrink-0 uppercase text-[10px] leading-none font-mono opacity-60">
                        {block.language}
                      </span>
                    )}
                    <div className="relative inline-grid items-center max-w-[130px] sm:max-w-[220px] min-w-[24px]">
                      <span
                        aria-hidden="true"
                        className="col-start-1 row-start-1 invisible whitespace-pre text-[11.5px] leading-none font-medium px-0.5 truncate"
                      >
                        {(block.title ?? "") || (block.language ? "Add title..." : "Code")}
                      </span>
                      <input
                        type="text"
                        size={1}
                        value={block.title ?? ""}
                        onChange={(e) => {
                          const nextTitle = e.target.value;
                          onChange(
                            blocks.map((b, idx) =>
                              idx === index && b.type === "code"
                                ? { ...b, title: nextTitle }
                                : b
                            )
                          );
                        }}
                        placeholder={block.language ? "Add title..." : "Code"}
                        aria-label="Code block title"
                        maxLength={80}
                        className={`col-start-1 row-start-1 w-full min-w-0 bg-transparent outline-none border-b border-transparent focus:border-current/30 px-0.5 py-0 text-[11.5px] leading-none font-medium transition-colors ${
                          isDark
                            ? "text-white/90 placeholder:text-white/55 dark:text-stone-200 dark:placeholder:text-stone-400"
                            : "text-stone-700 placeholder:text-stone-500 dark:text-stone-200 dark:placeholder:text-stone-400"
                        }`}
                      />
                    </div>
                    <span
                      className={`text-[11px] leading-none font-normal tabular-nums whitespace-nowrap shrink-0 ${
                        isDark
                          ? "text-white/45 dark:text-stone-500"
                          : "text-stone-400 dark:text-stone-500"
                      }`}
                    >
                      · {block.code ? block.code.split(/\r?\n/).length : 0}{" "}
                      {(block.code ? block.code.split(/\r?\n/).length : 0) === 1
                        ? "line"
                        : "lines"}
                      , {block.code.length}{" "}
                      {block.code.length === 1 ? "char" : "chars"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePrettifyCode(index)}
                      aria-label={prettifiedBlockId === block.id ? "Formatted" : "Prettify code"}
                      title={prettifiedBlockId === block.id ? "Formatted" : "Prettify code"}
                      className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
                        prettifiedBlockId === block.id
                          ? isDark
                            ? "bg-emerald-500/20 text-emerald-200 dark:text-emerald-300"
                            : "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : isDark
                          ? "bg-white/[0.09] hover:bg-white/[0.16] text-white/80 hover:text-white dark:text-stone-300 dark:hover:text-white"
                          : "bg-stone-900/[0.06] hover:bg-stone-900/[0.11] text-stone-700 hover:text-stone-900 dark:bg-white/[0.09] dark:hover:bg-white/[0.16] dark:text-stone-300 dark:hover:text-white"
                      }`}
                    >
                      {prettifiedBlockId === block.id ? (
                        <Check className="!text-[14px]" />
                      ) : (
                        <AutoFixHighRounded className="!text-[14px]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={toggleLineNumbers}
                      aria-pressed={showLineNumbers}
                      aria-label={
                        showLineNumbers
                          ? "Hide line numbers"
                          : "Show line numbers"
                      }
                      title={
                        showLineNumbers
                          ? "Hide line numbers"
                          : "Show line numbers"
                      }
                      className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
                        showLineNumbers
                          ? isDark
                            ? "bg-white/22 text-white"
                            : "bg-stone-900/[0.14] text-stone-900 dark:bg-white/20 dark:text-white"
                          : isDark
                          ? "bg-white/[0.09] hover:bg-white/[0.16] text-white/70 hover:text-white dark:text-stone-400 dark:hover:text-white"
                          : "bg-stone-900/[0.06] hover:bg-stone-900/[0.11] text-stone-600 hover:text-stone-900 dark:bg-white/[0.09] dark:hover:bg-white/[0.16] dark:text-stone-400 dark:hover:text-white"
                      }`}
                    >
                      <TagRounded className="!text-[15px]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyCode(block.id, block.code)}
                      aria-label={isCopied ? "Copied" : "Copy code snippet"}
                      title={isCopied ? "Copied" : "Copy code snippet"}
                      className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
                        isCopied
                          ? isDark
                            ? "bg-emerald-500/20 text-emerald-200 dark:text-emerald-300"
                            : "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                          : isDark
                          ? "bg-white/[0.09] hover:bg-white/[0.16] text-white/80 hover:text-white dark:text-stone-300 dark:hover:text-white"
                          : "bg-stone-900/[0.06] hover:bg-stone-900/[0.11] text-stone-700 hover:text-stone-900 dark:bg-white/[0.09] dark:hover:bg-white/[0.16] dark:text-stone-300 dark:hover:text-white"
                      }`}
                    >
                      {isCopied ? (
                        <Check className="!text-[14px]" />
                      ) : (
                        <ContentCopyOutlined className="!text-[14px]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => removeNonTextBlock(index)}
                      aria-label="Delete code snippet"
                      title="Delete code snippet"
                      className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
                        isDark
                          ? "bg-white/[0.09] hover:bg-red-500/25 text-white/65 hover:text-red-200"
                          : "bg-stone-900/[0.06] hover:bg-red-500/15 text-stone-600 hover:text-red-700 dark:bg-white/[0.09] dark:hover:bg-red-500/25 dark:text-stone-400 dark:hover:text-red-300"
                      }`}
                    >
                      <DeleteOutline className="!text-[15px]" />
                    </button>
                  </div>
                </div>

                <div
                  className="grid w-full min-h-[calc(2*1.6em+1.5rem)]"
                  style={{
                    gridTemplateColumns: showLineNumbers
                      ? "auto minmax(0, 1fr)"
                      : "minmax(0, 1fr)",
                  }}
                >
                  {(() => {
                    const codeLines = block.code.split("\n");
                    const lastLineIdx = codeLines.length - 1;
                    return (
                      <>
                        {codeLines.map((lineText, lineIdx) => (
                          <React.Fragment key={lineIdx}>
                            {showLineNumbers && (
                              <div
                                aria-hidden="true"
                                style={{ gridColumn: 1, gridRow: lineIdx + 1 }}
                                className={`px-2.5 text-right select-none tabular-nums text-[12.5px] sm:text-[13px] leading-[1.6] font-mono border-r ${
                                  lineIdx === 0 ? "pt-3" : ""
                                } ${lineIdx === lastLineIdx ? "pb-3" : ""} ${
                                  isDark
                                    ? "border-white/10 text-white/35 bg-white/[0.02] dark:border-white/[0.08] dark:text-stone-500"
                                    : "border-stone-900/[0.07] text-stone-400 bg-stone-900/[0.02] dark:border-white/[0.08] dark:text-stone-500"
                                }`}
                              >
                                {lineIdx + 1}
                              </div>
                            )}
                            <div
                              aria-hidden="true"
                              style={{
                                gridColumn: showLineNumbers ? 2 : 1,
                                gridRow: lineIdx + 1,
                              }}
                              className={`invisible pointer-events-none px-3.5 text-[12.5px] sm:text-[13px] leading-[1.6] font-mono whitespace-pre-wrap [overflow-wrap:anywhere] [tab-size:2] ${
                                lineIdx === 0 ? "pt-3" : ""
                              } ${lineIdx === lastLineIdx ? "pb-3" : ""}`}
                            >
                              {lineText || "\u200b"}
                            </div>
                          </React.Fragment>
                        ))}

                        <textarea
                          ref={(el) => {
                            textareaRefs.current[block.id] = el;
                          }}
                          style={{
                            gridColumn: showLineNumbers ? 2 : 1,
                            gridRow: `1 / span ${codeLines.length}`,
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
                          rows={1}
                          spellCheck={false}
                          className={`w-full h-full min-w-0 px-3.5 py-3 m-0 resize-none bg-transparent outline-none border-0 text-[12.5px] sm:text-[13px] leading-[1.6] font-mono whitespace-pre-wrap [overflow-wrap:anywhere] overflow-hidden [tab-size:2] ${
                            isDark
                              ? "mori-scrollbar-dark text-white/95 placeholder:text-white/40 caret-white selection:bg-white/20 dark:text-stone-100 dark:placeholder:text-stone-500"
                              : "mori-scrollbar text-stone-800 placeholder:text-stone-400 caret-stone-900 selection:bg-stone-900/15 dark:text-stone-100 dark:placeholder:text-stone-500 dark:caret-white dark:selection:bg-white/20"
                          }`}
                        />
                      </>
                    );
                  })()}
                </div>
              </div>
            );
          }

          if (block.type === "map") {
            return wrapWithGaps(
              <InlineMapCard
                url={block.url}
                isDark={isDark}
                variant="modal"
                onRemove={() => removeNonTextBlock(index)}
              />
            );
          }

          if (block.type === "flight") {
            // Skip subsequent consecutive flight blocks; rendered in the group started at the first one
            if (index > 0 && blocks[index - 1]?.type === "flight") {
              return null;
            }

            let endIndex = index;
            while (
              endIndex + 1 < blocks.length &&
              blocks[endIndex + 1]?.type === "flight"
            ) {
              endIndex++;
            }

            const flightGroup = blocks.slice(index, endIndex + 1).filter(
              (b): b is Extract<NoteBlock, { type: "flight" }> =>
                b.type === "flight"
            );

            const afterGroupBlock = blocks[endIndex + 1];
            const showGroupBetweenGap =
              afterGroupBlock !== undefined && afterGroupBlock.type !== "text";

            return (
              <React.Fragment key={block.id}>
                {showTopGap && renderBlockClickZone(0, `gap-top-${block.id}`)}
                <div data-block-index={index} className="w-full min-w-0">
                  {flightGroup.length === 1 ? (
                    <InlineFlightCard
                      data={flightGroup[0].data}
                      isDark={isDark}
                      variant="modal"
                      onChange={(nextData) => {
                        onChange(
                          blocks.map((b, idx) =>
                            idx === index && b.type === "flight"
                              ? { ...b, data: nextData }
                              : b
                          )
                        );
                      }}
                      onImportFlights={(flights) => {
                        if (flights.length === 0) return;
                        pushUndoSnapshot(blocks);
                        const newFlightBlocks: NoteBlock[] = flights.map(
                          (data, i) => ({
                            id: i === 0 ? block.id : createBlockId(),
                            type: "flight",
                            data,
                          })
                        );
                        onChange([
                          ...blocks.slice(0, index),
                          ...newFlightBlocks,
                          ...blocks.slice(index + 1),
                        ]);
                      }}
                      onRemove={() => removeNonTextBlock(index)}
                    />
                  ) : (
                    <FlightTicketDeck
                      items={flightGroup.map((b) => ({
                        id: b.id,
                        data: b.data,
                      }))}
                      isDark={isDark}
                      onChangeItem={(localIdx, nextData) => {
                        const targetIdx = index + localIdx;
                        onChange(
                          blocks.map((b, idx) =>
                            idx === targetIdx && b.type === "flight"
                              ? { ...b, data: nextData }
                              : b
                          )
                        );
                      }}
                      onImportFlights={(localIdx, flights) => {
                        if (flights.length === 0) return;
                        const targetIdx = index + localIdx;
                        const targetBlock = blocks[targetIdx];
                        pushUndoSnapshot(blocks);
                        const newFlightBlocks: NoteBlock[] = flights.map(
                          (data, i) => ({
                            id:
                              i === 0 && targetBlock
                                ? targetBlock.id
                                : createBlockId(),
                            type: "flight",
                            data,
                          })
                        );
                        onChange([
                          ...blocks.slice(0, targetIdx),
                          ...newFlightBlocks,
                          ...blocks.slice(targetIdx + 1),
                        ]);
                      }}
                      onRemoveItem={(localIdx) =>
                        removeNonTextBlock(index + localIdx)
                      }
                    />
                  )}
                </div>
                {showGroupBetweenGap &&
                  renderBlockClickZone(
                    endIndex + 1,
                    `gap-after-${blocks[endIndex].id}`
                  )}
              </React.Fragment>
            );
          }

          if (block.type === "checklist") {
            return wrapWithGaps(
              <div
                onFocus={() => {
                  activeBlockIdRef.current = block.id;
                }}
                className="space-y-1.5 py-0.5"
              >
                {block.items.map((item, itemIdx) => (
                  <div
                    key={item.id}
                    className="group/item flex items-center gap-2.5"
                  >
                    <TaskCheckbox
                      checked={item.checked}
                      onToggle={() => toggleChecklistItem(index, itemIdx)}
                      onDarkSurface={isDark}
                      tone="ink"
                      size="sm"
                      ariaLabel={
                        item.checked ? "Mark item unchecked" : "Mark item checked"
                      }
                    />

                    <div className="relative flex-1 min-w-0 flex items-center">
                      <input
                        ref={(el) => {
                          checklistItemRefs.current[item.id] = el;
                        }}
                        type="text"
                        value={item.text}
                        onFocus={() => {
                          activeBlockIdRef.current = block.id;
                        }}
                        onChange={(e) =>
                          updateChecklistItemText(index, itemIdx, e.target.value)
                        }
                        onKeyDown={(e) =>
                          handleChecklistItemKeyDown(e, index, block, itemIdx)
                        }
                        placeholder="List item"
                        className={`w-full bg-transparent outline-none border-0 p-0 text-sm sm:text-[15px] leading-[22px] h-[22px] transition-colors duration-300 ${
                          item.checked
                            ? isDark
                              ? "text-white/45 placeholder:text-white/30 caret-white"
                              : "text-stone-600/60 placeholder:text-stone-500/40 caret-stone-900"
                            : isDark
                            ? "text-white/95 placeholder:text-white/35 caret-white"
                            : "text-stone-800 placeholder:text-stone-500/55 caret-stone-900"
                        }`}
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-0 max-w-full overflow-hidden whitespace-pre flex items-center text-sm sm:text-[15px] leading-[22px] select-none"
                      >
                        <span className="relative inline-block text-transparent">
                          {item.text}
                          {item.text.length > 0 && (
                            <ScribbleOverlay
                              struck={item.checked}
                              strokeClassName={
                                isDark ? "text-white/50" : "text-stone-700/65"
                              }
                            />
                          )}
                        </span>
                      </span>
                    </div>

                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => removeChecklistItem(index, itemIdx)}
                      aria-label="Remove item"
                      title="Remove item"
                      className={`p-1 rounded-md opacity-0 group-hover/item:opacity-100 focus:opacity-100 transition-opacity cursor-pointer ${
                        isDark
                          ? "text-white/45 hover:text-white hover:bg-white/10"
                          : "text-stone-500/70 hover:text-stone-900 hover:bg-black/[0.06]"
                      }`}
                    >
                      <Close className="!text-[14px]" />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    addChecklistItemAfter(index, block.items.length - 1)
                  }
                  className={`inline-flex items-center gap-1.5 pl-0.5 pt-0.5 text-xs font-medium transition-colors cursor-pointer ${
                    isDark
                      ? "text-white/50 hover:text-white/85"
                      : "text-stone-600/75 hover:text-stone-900"
                  }`}
                >
                  <Add className="!text-[15px]" />
                  <span>List item</span>
                </button>
              </div>
            );
          }

          if (block.type === "table") {
            const isCopied = copiedBlockId === block.id;

            return wrapWithGaps(
              <div
                className={`rounded-2xl overflow-hidden border shadow-sm transition-colors ${
                  isDark
                    ? "bg-black/25 border-white/15 text-white/95 focus-within:border-white/30 dark:bg-black/45 dark:text-stone-100"
                    : "bg-white/60 border-stone-900/[0.1] text-stone-800 focus-within:border-stone-900/25 dark:bg-stone-900/[0.88] dark:border-black/15 dark:text-stone-100 dark:focus-within:border-white/25"
                }`}
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 sm:px-3.5 py-1.5 border-b select-none ${
                    isDark
                      ? "border-white/10 bg-white/[0.04] dark:border-white/[0.08] dark:bg-white/[0.03]"
                      : "border-stone-900/[0.08] bg-stone-900/[0.035] dark:border-white/[0.08] dark:bg-white/[0.03]"
                  }`}
                >
                  <div
                    className={`flex items-center gap-1.5 text-[11.5px] font-medium ${
                      isDark
                        ? "text-white/75 dark:text-stone-300"
                        : "text-stone-600 dark:text-stone-300"
                    }`}
                  >
                    <TableChartOutlined className="!text-[14px] opacity-70" />
                    <span>Table</span>
                    <span
                      className={`text-[11px] font-normal tabular-nums ${
                        isDark
                          ? "text-white/45 dark:text-stone-500"
                          : "text-stone-400 dark:text-stone-500"
                      }`}
                    >
                      · {block.rows.length + 1}{" "}
                      {block.rows.length + 1 === 1 ? "row" : "rows"},{" "}
                      {block.headers.length}{" "}
                      {block.headers.length === 1 ? "col" : "cols"}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyTable(block.id, block.headers, block.rows)
                      }
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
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
                      className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400/60 dark:focus-visible:ring-white/30 ${
                        isDark
                          ? "hover:bg-red-500/20 text-white/60 hover:text-red-200"
                          : "hover:bg-red-500/10 text-stone-500 hover:text-red-700 dark:hover:bg-red-500/20 dark:text-stone-400 dark:hover:text-red-300"
                      }`}
                    >
                      <DeleteOutline className="!text-[15px]" />
                    </button>
                  </div>
                </div>

                <div
                  className={`w-full overflow-x-auto group/table ${
                    isDark ? "mori-scrollbar-dark" : "mori-scrollbar"
                  }`}
                >
                  <table className="w-full border-collapse text-left text-[12.5px] sm:text-[13px]">
                    <thead>
                      {/* Column handles strip (Apple Notes style) */}
                      <tr
                        className={
                          isDark
                            ? "border-b border-white/[0.08] bg-white/[0.02]"
                            : "border-b border-stone-900/[0.06] bg-stone-900/[0.02] dark:border-white/[0.08] dark:bg-white/[0.02]"
                        }
                      >
                        <th
                          aria-hidden="true"
                          className={`w-7 min-w-7 p-0 border-r ${
                            isDark
                              ? "border-white/10"
                              : "border-stone-900/[0.08] dark:border-white/10"
                          }`}
                        />
                        {block.headers.map((_, colIdx) => {
                          const isColMenuOpen =
                            tableMenu?.blockId === block.id &&
                            tableMenu.kind === "col" &&
                            tableMenu.index === colIdx;
                          const isColActive =
                            activeTableCell?.blockId === block.id &&
                            activeTableCell.colIndex === colIdx;

                          return (
                            <th
                              key={`col-handle-${colIdx}`}
                              className={`p-0 h-6 min-w-[100px] border-r last:border-r-0 align-middle ${
                                isDark
                                  ? "border-white/10"
                                  : "border-stone-900/[0.08] dark:border-white/10"
                              } ${
                                isColMenuOpen
                                  ? isDark
                                    ? "bg-white/15"
                                    : "bg-stone-900/10 dark:bg-white/15"
                                  : ""
                              }`}
                            >
                              <div className="flex items-center justify-center h-6 w-full">
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  onClick={(e) =>
                                    openTableMenu(
                                      e,
                                      index,
                                      block.id,
                                      "col",
                                      colIdx
                                    )
                                  }
                                  aria-label={`Column ${colIdx + 1} options`}
                                  title="Column options"
                                  className={`flex items-center justify-center w-7 h-3.5 rounded-full transition-all cursor-pointer ${
                                    isColMenuOpen
                                      ? isDark
                                        ? "opacity-100 bg-white/25 text-white"
                                        : "opacity-100 bg-stone-900/20 text-stone-900 dark:bg-white/25 dark:text-white"
                                      : isColActive
                                      ? isDark
                                        ? "opacity-85 hover:opacity-100 hover:bg-white/15 text-white/75"
                                        : "opacity-85 hover:opacity-100 hover:bg-stone-900/10 text-stone-600 dark:hover:bg-white/15 dark:text-stone-300"
                                      : isDark
                                      ? "opacity-40 sm:opacity-25 group-hover/table:opacity-65 hover:!opacity-100 hover:bg-white/15 text-white/70"
                                      : "opacity-40 sm:opacity-25 group-hover/table:opacity-65 hover:!opacity-100 hover:bg-stone-900/10 text-stone-500 dark:hover:bg-white/15 dark:text-stone-400"
                                  }`}
                                >
                                  <MoreHoriz className="!text-[14px]" />
                                </button>
                              </div>
                            </th>
                          );
                        })}
                      </tr>

                      {/* Header row */}
                      <tr
                        className={`group/row ${
                          isDark
                            ? "bg-white/[0.05] border-b border-white/10"
                            : "bg-stone-900/[0.04] border-b border-stone-900/[0.08] dark:bg-white/[0.05] dark:border-white/10"
                        } ${
                          tableMenu?.blockId === block.id &&
                          tableMenu.kind === "row" &&
                          tableMenu.index === -1
                            ? isDark
                              ? "bg-white/15"
                              : "bg-stone-900/10 dark:bg-white/15"
                            : ""
                        }`}
                      >
                        <th
                          className={`w-7 min-w-7 p-0 text-center align-middle border-r ${
                            isDark
                              ? "border-white/10"
                              : "border-stone-900/[0.08] dark:border-white/10"
                          }`}
                        >
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={(e) =>
                              openTableMenu(e, index, block.id, "row", -1)
                            }
                            aria-label="Header row options"
                            title="Row options"
                            className={`inline-flex items-center justify-center w-4 h-6 rounded-full transition-all cursor-pointer ${
                              tableMenu?.blockId === block.id &&
                              tableMenu.kind === "row" &&
                              tableMenu.index === -1
                                ? isDark
                                  ? "opacity-100 bg-white/25 text-white"
                                  : "opacity-100 bg-stone-900/20 text-stone-900 dark:bg-white/25 dark:text-white"
                                : activeTableCell?.blockId === block.id &&
                                  activeTableCell.rowIndex === -1
                                ? isDark
                                  ? "opacity-85 hover:opacity-100 hover:bg-white/15 text-white/75"
                                  : "opacity-85 hover:opacity-100 hover:bg-stone-900/10 text-stone-600 dark:hover:bg-white/15 dark:text-stone-300"
                                : isDark
                                ? "opacity-40 sm:opacity-25 group-hover/row:opacity-90 hover:!opacity-100 hover:bg-white/15 text-white/70"
                                : "opacity-40 sm:opacity-25 group-hover/row:opacity-90 hover:!opacity-100 hover:bg-stone-900/10 text-stone-500 dark:hover:bg-white/15 dark:text-stone-400"
                            }`}
                          >
                            <MoreVert className="!text-[14px]" />
                          </button>
                        </th>
                        {block.headers.map((header, colIdx) => {
                          const isColHighlighted =
                            tableMenu?.blockId === block.id &&
                            tableMenu.kind === "col" &&
                            tableMenu.index === colIdx;
                          return (
                            <th
                              key={colIdx}
                              className={`p-0 font-semibold min-w-[100px] border-r last:border-r-0 ${
                                isDark
                                  ? "border-white/10"
                                  : "border-stone-900/[0.08] dark:border-white/10"
                              } ${
                                isColHighlighted
                                  ? isDark
                                    ? "bg-white/[0.08]"
                                    : "bg-stone-900/[0.06] dark:bg-white/[0.08]"
                                  : ""
                              }`}
                            >
                              <input
                                ref={(el) => {
                                  tableCellRefs.current[
                                    `${block.id}:-1:${colIdx}`
                                  ] = el;
                                }}
                                type="text"
                                value={header}
                                onFocus={() =>
                                  setActiveTableCell({
                                    blockId: block.id,
                                    rowIndex: -1,
                                    colIndex: colIdx,
                                  })
                                }
                                onChange={(e) =>
                                  updateTableCell(
                                    index,
                                    -1,
                                    colIdx,
                                    e.target.value
                                  )
                                }
                                onKeyDown={(e) =>
                                  handleTableCellKeyDown(
                                    e,
                                    index,
                                    block,
                                    -1,
                                    colIdx
                                  )
                                }
                                placeholder={`Header ${colIdx + 1}`}
                                className={`w-full px-3 py-2 bg-transparent outline-none font-semibold ${
                                  isDark
                                    ? "text-white placeholder:text-white/35"
                                    : "text-stone-900 placeholder:text-stone-400 dark:text-stone-100 dark:placeholder:text-stone-500 dark:caret-white"
                                }`}
                              />
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {block.rows.map((row, rowIdx) => {
                        const isRowMenuOpen =
                          tableMenu?.blockId === block.id &&
                          tableMenu.kind === "row" &&
                          tableMenu.index === rowIdx;
                        const isRowActive =
                          activeTableCell?.blockId === block.id &&
                          activeTableCell.rowIndex === rowIdx;

                        return (
                          <tr
                            key={rowIdx}
                            className={`group/row border-b last:border-b-0 ${
                              isDark
                                ? "border-white/10 hover:bg-white/[0.02]"
                                : "border-stone-900/[0.07] hover:bg-stone-900/[0.02] dark:border-white/10 dark:hover:bg-white/[0.02]"
                            } ${
                              isRowMenuOpen
                                ? isDark
                                  ? "!bg-white/[0.09]"
                                  : "!bg-stone-900/[0.06] dark:!bg-white/[0.09]"
                                : ""
                            }`}
                          >
                            <td
                              className={`w-7 min-w-7 p-0 text-center align-middle border-r ${
                                isDark
                                  ? "border-white/10 bg-white/[0.02]"
                                  : "border-stone-900/[0.07] bg-stone-900/[0.02] dark:border-white/10 dark:bg-white/[0.02]"
                              }`}
                            >
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={(e) =>
                                  openTableMenu(
                                    e,
                                    index,
                                    block.id,
                                    "row",
                                    rowIdx
                                  )
                                }
                                aria-label={`Row ${rowIdx + 1} options`}
                                title="Row options"
                                className={`inline-flex items-center justify-center w-4 h-6 rounded-full transition-all cursor-pointer ${
                                  isRowMenuOpen
                                    ? isDark
                                      ? "opacity-100 bg-white/25 text-white"
                                      : "opacity-100 bg-stone-900/20 text-stone-900 dark:bg-white/25 dark:text-white"
                                    : isRowActive
                                    ? isDark
                                      ? "opacity-85 hover:opacity-100 hover:bg-white/15 text-white/75"
                                      : "opacity-85 hover:opacity-100 hover:bg-stone-900/10 text-stone-600 dark:hover:bg-white/15 dark:text-stone-300"
                                    : isDark
                                    ? "opacity-40 sm:opacity-25 group-hover/row:opacity-90 hover:!opacity-100 hover:bg-white/15 text-white/70"
                                    : "opacity-40 sm:opacity-25 group-hover/row:opacity-90 hover:!opacity-100 hover:bg-stone-900/10 text-stone-500 dark:hover:bg-white/15 dark:text-stone-400"
                                }`}
                              >
                                <MoreVert className="!text-[14px]" />
                              </button>
                            </td>
                            {block.headers.map((_, colIdx) => {
                              const isColHighlighted =
                                tableMenu?.blockId === block.id &&
                                tableMenu.kind === "col" &&
                                tableMenu.index === colIdx;
                              return (
                                <td
                                  key={colIdx}
                                  className={`p-0 min-w-[100px] border-r last:border-r-0 ${
                                    isDark
                                      ? "border-white/10"
                                      : "border-stone-900/[0.07] dark:border-white/10"
                                  } ${
                                    isColHighlighted
                                      ? isDark
                                        ? "bg-white/[0.06]"
                                        : "bg-stone-900/[0.05] dark:bg-white/[0.06]"
                                      : ""
                                  }`}
                                >
                                  <input
                                    ref={(el) => {
                                      tableCellRefs.current[
                                        `${block.id}:${rowIdx}:${colIdx}`
                                      ] = el;
                                    }}
                                    type="text"
                                    value={row[colIdx] ?? ""}
                                    onFocus={() =>
                                      setActiveTableCell({
                                        blockId: block.id,
                                        rowIndex: rowIdx,
                                        colIndex: colIdx,
                                      })
                                    }
                                    onChange={(e) =>
                                      updateTableCell(
                                        index,
                                        rowIdx,
                                        colIdx,
                                        e.target.value
                                      )
                                    }
                                    onKeyDown={(e) =>
                                      handleTableCellKeyDown(
                                        e,
                                        index,
                                        block,
                                        rowIdx,
                                        colIdx
                                      )
                                    }
                                    className={`w-full px-3 py-1.5 bg-transparent outline-none ${
                                      isDark
                                        ? "text-white/90 placeholder:text-white/30"
                                        : "text-stone-800 placeholder:text-stone-400 dark:text-stone-100 dark:placeholder:text-stone-500 dark:caret-white"
                                    }`}
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          }

          const showPlaceholder = index === 0 && blocks.length === 1;
          const isTrailingTextBlock = index === blocks.length - 1;
          const isFocused = focusedTextBlockId === block.id;
          const hasFocusedEmptyTextBlock =
            focusedTextBlockId !== null &&
            blocks.some(
              (b) =>
                b.id === focusedTextBlockId &&
                b.type === "text" &&
                b.text.length === 0
            );
          const prevBlock = index > 0 ? blocks[index - 1] : null;
          const hideDuplicatePlaceholder =
            block.text.length === 0 &&
            prevBlock?.type === "text" &&
            prevBlock.text.length === 0 &&
            !isFocused;

          const resolvedPlaceholder = showPlaceholder
            ? placeholder
            : hideDuplicatePlaceholder
            ? ""
            : isFocused
            ? "Continue writing, or type / for commands..."
            : isTrailingTextBlock && !hasFocusedEmptyTextBlock
            ? "Continue writing, or type / for commands..."
            : "";

          return (
            <div key={block.id} className="relative">
              <RichTextBlock
                id={index === 0 ? "note-content-input" : undefined}
                text={block.text}
                isDark={isDark}
                placeholder={resolvedPlaceholder}
                minHeightClass={blocks.length === 1 ? "min-h-[120px]" : "min-h-[24px]"}
                editorRef={(el) => {
                  richEditorRefs.current[block.id] = el;
                }}
                onFocus={() => {
                  activeBlockIdRef.current = block.id;
                  setFocusedTextBlockId(block.id);
                }}
                onBlur={() => {
                  setFocusedTextBlockId((prev) =>
                    prev === block.id ? null : prev
                  );
                }}
                onTextChange={(nextText, caret) =>
                  updateTextBlock(index, nextText, caret)
                }
                onKeyDown={(e) => handleTextKeyDown(e, index)}
                onPaste={(e) => handleTextPaste(e, index)}
                onSelectionChange={() => {
                  const el = richEditorRefs.current[block.id];
                  onFormatStateChange?.(readActiveFormattingState(el));
                }}
                onBeforeFormat={() => pushUndoSnapshot(blocksRef.current)}
              />
            </div>
          );
        })}

        {(lastBlock?.type === "code" ||
          lastBlock?.type === "table" ||
          lastBlock?.type === "map" ||
          lastBlock?.type === "flight") && (() => {
          const hasFocusedEmptyTextBlock =
            focusedTextBlockId !== null &&
            blocks.some(
              (b) =>
                b.id === focusedTextBlockId &&
                b.type === "text" &&
                b.text.length === 0
            );
          return (
            <button
              type="button"
              onClick={() => ensureTrailingTextBlockAndFocus(blocks.length - 1)}
              className={`w-full text-left p-0 m-0 bg-transparent border-0 text-base sm:text-[15px] leading-relaxed transition-colors cursor-text ${
                isDark
                  ? "text-white/40 hover:text-white/60"
                  : "text-stone-500/60 hover:text-stone-600/80"
              }`}
            >
              {hasFocusedEmptyTextBlock
                ? "\u00A0"
                : "Continue writing, or type / for commands..."}
            </button>
          );
        })()}

        {tableMenu &&
          (() => {
            const targetBlock = blocks[tableMenu.blockIndex];
            if (!targetBlock || targetBlock.type !== "table") return null;

            const isRow = tableMenu.kind === "row";
            const canDeleteRow = isRow && targetBlock.rows.length > 0;
            const canDeleteCol = !isRow && targetBlock.headers.length > 1;

            const itemClass = `w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12px] font-medium transition-colors cursor-pointer ${
              isDark
                ? "text-white/90 hover:bg-white/10"
                : "text-stone-800 hover:bg-stone-900/[0.06] dark:text-stone-100 dark:hover:bg-white/10"
            }`;

            return (
              <div
                ref={tableMenuRef}
                role="menu"
                style={{ top: tableMenu.top, left: tableMenu.left }}
                className={`fixed z-[1600] w-44 p-1 rounded-xl overflow-hidden border shadow-xl backdrop-blur-md ${
                  isDark
                    ? "bg-stone-900/95 border-white/15 text-white"
                    : "bg-white/95 border-stone-900/10 text-stone-900 dark:bg-stone-900/95 dark:border-white/15 dark:text-stone-100"
                }`}
              >
                {isRow ? (
                  <>
                    {tableMenu.index >= 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          insertTableRowAt(
                            tableMenu.blockIndex,
                            tableMenu.index,
                            0
                          );
                          setTableMenu(null);
                        }}
                        className={itemClass}
                      >
                        <Add className="!text-[14px] opacity-75" />
                        <span>Insert Row Above</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        insertTableRowAt(
                          tableMenu.blockIndex,
                          tableMenu.index + 1,
                          0
                        );
                        setTableMenu(null);
                      }}
                      className={itemClass}
                    >
                      <Add className="!text-[14px] opacity-75" />
                      <span>Insert Row Below</span>
                    </button>
                    <div
                      className={`my-1 border-t ${
                        isDark
                          ? "border-white/10"
                          : "border-stone-900/[0.08] dark:border-white/10"
                      }`}
                    />
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canDeleteRow}
                      onClick={() => {
                        if (!canDeleteRow) return;
                        deleteTableRowAt(
                          tableMenu.blockIndex,
                          tableMenu.index
                        );
                        setTableMenu(null);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12px] font-medium transition-colors ${
                        canDeleteRow
                          ? isDark
                            ? "text-red-300 hover:bg-red-500/20 cursor-pointer"
                            : "text-red-600 hover:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20 cursor-pointer"
                          : isDark
                          ? "text-white/30 cursor-not-allowed"
                          : "text-stone-400 dark:text-stone-600 cursor-not-allowed"
                      }`}
                    >
                      <DeleteOutline className="!text-[14px]" />
                      <span>Delete Row</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        insertTableColumnAt(
                          tableMenu.blockIndex,
                          tableMenu.index,
                          true
                        );
                        setTableMenu(null);
                      }}
                      className={itemClass}
                    >
                      <Add className="!text-[14px] opacity-75" />
                      <span>Insert Column Left</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        insertTableColumnAt(
                          tableMenu.blockIndex,
                          tableMenu.index + 1,
                          true
                        );
                        setTableMenu(null);
                      }}
                      className={itemClass}
                    >
                      <Add className="!text-[14px] opacity-75" />
                      <span>Insert Column Right</span>
                    </button>
                    <div
                      className={`my-1 border-t ${
                        isDark
                          ? "border-white/10"
                          : "border-stone-900/[0.08] dark:border-white/10"
                      }`}
                    />
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canDeleteCol}
                      onClick={() => {
                        if (!canDeleteCol) return;
                        deleteTableColumnAt(
                          tableMenu.blockIndex,
                          tableMenu.index
                        );
                        setTableMenu(null);
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12px] font-medium transition-colors ${
                        canDeleteCol
                          ? isDark
                            ? "text-red-300 hover:bg-red-500/20 cursor-pointer"
                            : "text-red-600 hover:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20 cursor-pointer"
                          : isDark
                          ? "text-white/30 cursor-not-allowed"
                          : "text-stone-400 dark:text-stone-600 cursor-not-allowed"
                      }`}
                    >
                      <DeleteOutline className="!text-[14px]" />
                      <span>Delete Column</span>
                    </button>
                  </>
                )}
              </div>
            );
          })()}

        {slashMenu && filteredSlashCommands.length > 0 && (
          <div
            ref={slashMenuRef}
            role="listbox"
            aria-label="Insert block"
            style={{ top: slashMenu.top, left: slashMenu.left }}
            className={`fixed z-[1600] w-60 p-1.5 rounded-2xl overflow-hidden border shadow-xl backdrop-blur-md ${
              isDark
                ? "bg-stone-900/95 border-white/15 text-white"
                : "bg-white/95 border-stone-900/10 text-stone-900 dark:bg-stone-900/95 dark:border-white/15 dark:text-stone-100"
            }`}
          >
            <div
              className={`px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider ${
                isDark
                  ? "text-white/45"
                  : "text-stone-400 dark:text-stone-500"
              }`}
            >
              Insert block
            </div>
            {filteredSlashCommands.map((cmd, idx) => {
              const isSelected = idx === slashSelectedIndex;
              const Icon =
                cmd.id === "checklist"
                  ? CheckBoxOutlined
                  : cmd.id === "code"
                  ? Code
                  : cmd.id === "flight"
                  ? FlightTakeoffRounded
                  : TableChartOutlined;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setSlashSelectedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    executeSlashCommand(cmd.id);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                    isSelected
                      ? isDark
                        ? "bg-white/15 text-white"
                        : "bg-stone-900/[0.07] text-stone-900 dark:bg-white/15 dark:text-white"
                      : isDark
                      ? "text-white/85 hover:bg-white/10"
                      : "text-stone-800 hover:bg-stone-900/[0.05] dark:text-stone-200 dark:hover:bg-white/10"
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                      isDark
                        ? "bg-white/10 text-white"
                        : "bg-stone-900/[0.06] text-stone-700 dark:bg-white/10 dark:text-stone-200"
                    }`}
                  >
                    <Icon className="!text-[16px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold leading-tight">
                      {cmd.label}
                    </div>
                    <div
                      className={`text-[11px] leading-tight mt-0.5 truncate ${
                        isDark
                          ? "text-white/55"
                          : "text-stone-500 dark:text-stone-400"
                      }`}
                    >
                      {cmd.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }
);

NoteBlockEditor.displayName = "NoteBlockEditor";

export default NoteBlockEditor;
