"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Dialog,
  DialogContent,
  IconButton,
  InputBase,
  Tooltip,
} from "@mui/material";
import type { TransitionProps } from "@mui/material/transitions";
import {
  AddRounded,
  CheckBoxOutlined,
  CodeRounded,
  DeleteOutlineRounded,
  CheckRounded,
  CloudUploadOutlined,
  FolderOpenOutlined,
  CloseRounded,
  LinkOutlined,
  ImageOutlined,
  ExpandMoreRounded,
  FlightTakeoffRounded,
  TableChartOutlined,
  ZoomIn,
  AddPhotoAlternateOutlined,
  CollectionsOutlined,
  PushPinRounded,
  PushPinOutlined,
} from "@mui/icons-material";
import { modalActions } from "@/store/Modal";
import { noteActions, MAX_IMAGES_PER_NOTE, getNoteImages } from "@/store/Note";
import { taskActions, SubtaskItem } from "@/store/Task";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import DialogTransition, { SheetTransition } from "./DialogTransition";
import {
  closeNoteWithViewTransition,
  supportsNoteViewTransition,
} from "@/lib/noteViewTransition";
import FullscreenImageViewer from "./FullscreenImageViewer";
import TagSuggestionStrip from "@/components/ai/TagSuggestionStrip";
import GeminiSettingsDialog from "@/components/ai/GeminiSettingsDialog";
import { appendTagToString, formatTagInput, parseTagList } from "@/lib/geminiClient";
import { useGeminiSuggestions } from "@/lib/useGeminiSuggestions";
import {
  formatUserDate,
  formatUserTime,
  formatUserDateTime,
  formatDateString,
  formatTimeString,
  getNextRecurrenceSchedule,
  parseTimeToMinutes,
  RECURRENCE_LABELS,
} from "@/lib/dateTime";
import { generateUuid } from "@/lib/id";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { showUndoToast } from "@/lib/undoToast";
import { compressImageToWebP } from "@/lib/imageCompression";
import { deleteFromImageKit, uploadToImageKit } from "@/lib/imageUpload";
import {
  createBlockId,
  createEmptyFlightData,
  extractUrlsFromNoteContent,
  NoteBlock,
  parseContentToBlocks,
  serializeBlocksToContent,
} from "@/lib/noteContent";
import {
  buildScrapbookElements,
  extractScrapbookLayout,
  hasScrapbookContent,
  mergeScrapbookLayout,
  ScrapbookElement,
  ScrapbookLayout,
} from "@/lib/scrapbookLayout";
import ScrapbookCanvas, {
  ScrapbookAddAction,
} from "@/components/note/ScrapbookCanvas";
import ScrapbookIcon from "@/components/note/ScrapbookIcon";
import { useDismissedLinkPreviews } from "@/lib/linkPreview";
import LinkPreviewList from "@/components/note/LinkPreviewList";
import NoteBlockEditor, {
  NoteBlockEditorHandle,
} from "@/components/note/NoteBlockEditor";
import {
  ActiveFormatState,
  DEFAULT_FORMAT_STATE,
  RichStylePopover,
} from "@/components/note/RichTextBlock";
import {
  FONT_COLORS,
  FontColorKey,
  getFontColorHex,
  HIGHLIGHT_COLORS,
  HighlightColorKey,
} from "@/lib/richText";
import {
  formatNoteColor,
  getNoteBaseColor,
  getNotePaperLabel,
  getNoteSurfaceStyle,
  isPaperNoteColor,
  PAPER_DARK_COLOR,
  PAPER_LIGHT_COLOR,
} from "@/lib/notePaper";
import { useMounted } from "@/lib/useMounted";

import { isDarkHexColor as isDarkColor } from "@/lib/color";
import {
  NOTE_COLORS,
  DEFAULT_MODAL_WIDTH,
  DEFAULT_MODAL_HEIGHT,
  ResizeEdge,
  RESIZE_CURSORS,
  getExpandedModalBounds,
  DEFAULT_NOTE_TIMES,
  InstantTransition,
} from "@/components/modal/noteModalHelpers";
export { NOTE_COLORS };

const NoteModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const blockEditorRef = useRef<NoteBlockEditorHandle>(null);
  const mounted = useMounted();

  const open = useAppSelector((state) => state.modal.open);
  const data = useAppSelector((state) => state.modal.data);
  const notes = useAppSelector((state) => state.notes.notes);
  const tasks = useAppSelector((state) => state.tasks.tasks);
  const alwaysOpenFullscreen = useAppSelector(
    (state) => state.modal.alwaysOpenFullscreen
  );
  const modalSize = useAppSelector((state) => state.modal.modalSize);

  const [prevOpen, setPrevOpen] = useState(false);
  const [prevData, setPrevData] = useState(data);
  const [openSessionId, setOpenSessionId] = useState(0);
  const [title, setTitle] = useState<string>("");
  const [content, setContent] = useState<string>("");
  const [color, setColor] = useState<string>(NOTE_COLORS[0]);
  const baseColor = getNoteBaseColor(color);
  const isPaper = isPaperNoteColor(color);
  const [type, setType] = useState<"text" | "photo">("text");
  const [images, setImages] = useState<string[]>([]);
  const [tag, setTag] = useState<string>("");
  const [tagDraft, setTagDraft] = useState<string>("");
  const [pinned, setPinned] = useState<boolean>(false);
  const [noteDate, setNoteDate] = useState<string>("");
  const [noteTime, setNoteTime] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInputValue, setUrlInputValue] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [taskCreated, setTaskCreated] = useState(false);
  const taskCreatedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isColorExpanded, setIsColorExpanded] = useState(false);
  const [isExpanded, setIsExpanded] = useState(alwaysOpenFullscreen);
  const [isResizing, setIsResizing] = useState(false);
  const [dragSize, setDragSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const dialogContentRef = useRef<HTMLDivElement | null>(null);
  const latestDragSizeRef = useRef<{ width: number; height: number } | null>(
    null
  );
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const [formatState, setFormatState] =
    useState<ActiveFormatState>(DEFAULT_FORMAT_STATE);
  const [openFormatMenu, setOpenFormatMenu] = useState<
    "aa" | "highlight" | "color" | "insert" | null
  >(null);
  const isMobileSheet = useSyncExternalStore(
    (cb) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mq = window.matchMedia("(max-width: 639px)");
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () =>
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(max-width: 639px)").matches),
    () => false
  );
  const [mobileViewport, setMobileViewport] = useState<{
    height: number | null;
    offsetTop: number;
    isKeyboardOpen: boolean;
  }>({
    height: null,
    offsetTop: 0,
    isKeyboardOpen: false,
  });
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isSheetDragging, setIsSheetDragging] = useState(false);
  const sheetStartYRef = useRef(0);
  const sheetDragYRef = useRef(0);

  // Track visualViewport height and offsetTop on mobile so the note sheet stays
  // pinned to the visible viewport when iOS Safari opens the keyboard and pans
  // the visual viewport, without shrinking behind Safari's floating bottom
  // toolbar when the keyboard is closed.
  useEffect(() => {
    if (!open || !isMobileSheet || typeof window === "undefined" || !window.visualViewport) {
      return;
    }
    const vv = window.visualViewport;
    let rafId: number | null = null;

    const syncViewport = () => {
      rafId = null;
      const nextHeight = Math.round(vv.height);
      const nextOffsetTop = Math.max(0, Math.round(vv.offsetTop));
      const nextIsKeyboardOpen = window.innerHeight - vv.height > 120;

      setMobileViewport((prev) =>
        prev.height === nextHeight &&
        prev.offsetTop === nextOffsetTop &&
        prev.isKeyboardOpen === nextIsKeyboardOpen
          ? prev
          : {
              height: nextHeight,
              offsetTop: nextOffsetTop,
              isKeyboardOpen: nextIsKeyboardOpen,
            }
      );
    };

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(syncViewport);
    };

    syncViewport();
    vv.addEventListener("resize", scheduleSync);
    vv.addEventListener("scroll", scheduleSync);
    window.addEventListener("scroll", scheduleSync, { passive: true });
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      vv.removeEventListener("resize", scheduleSync);
      vv.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("scroll", scheduleSync);
      setMobileViewport({ height: null, offsetTop: 0, isKeyboardOpen: false });
    };
  }, [open, isMobileSheet]);

  // Keep the focused input or caret visible inside DialogContent when the
  // mobile sheet shrinks above the iOS keyboard, without scrolling window.
  useEffect(() => {
    if (
      !open ||
      !isMobileSheet ||
      !mobileViewport.isKeyboardOpen ||
      mobileViewport.height === null
    ) {
      return;
    }

    const scrollActiveIntoView = () => {
      const container = dialogContentRef.current;
      const active = document.activeElement;
      if (
        !container ||
        !(active instanceof HTMLElement) ||
        !container.contains(active)
      ) {
        return;
      }

      let targetRect = active.getBoundingClientRect();
      const sel = window.getSelection();
      if (
        active.isContentEditable &&
        sel &&
        sel.rangeCount > 0 &&
        active.contains(sel.anchorNode)
      ) {
        const rangeRect = sel.getRangeAt(0).getBoundingClientRect();
        if (rangeRect.height > 0 || rangeRect.top > 0) {
          targetRect = rangeRect;
        }
      }

      const containerRect = container.getBoundingClientRect();
      const padding = 20;
      if (targetRect.bottom > containerRect.bottom - padding) {
        container.scrollTop += targetRect.bottom - (containerRect.bottom - padding);
      } else if (targetRect.top < containerRect.top + padding) {
        container.scrollTop -= containerRect.top + padding - targetRect.top;
      }
    };

    const rafId = window.requestAnimationFrame(scrollActiveIntoView);
    const settleTimer = window.setTimeout(scrollActiveIntoView, 220);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
    };
  }, [open, isMobileSheet, mobileViewport.isKeyboardOpen, mobileViewport.height]);

  // Match iOS Safari's sampled bottom toolbar / backdrop surface to the open mobile note color
  // so MUI's default 50% black Backdrop never paints a gray band behind Safari's floating URL pill.
  useEffect(() => {
    if (!open || !isMobileSheet || sheetDragY > 0 || typeof document === "undefined") {
      return;
    }
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevBodyBg = document.body.style.backgroundColor;
    const metas = Array.from(
      document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    );
    const prevMetaContents = metas.map((m) => m.getAttribute("content"));

    document.documentElement.style.backgroundColor = baseColor;
    document.body.style.backgroundColor = baseColor;
    metas.forEach((m) => m.setAttribute("content", baseColor));

    return () => {
      document.documentElement.style.backgroundColor = prevHtmlBg;
      document.body.style.backgroundColor = prevBodyBg;
      metas.forEach((m, i) => {
        const prev = prevMetaContents[i];
        if (prev === null) m.removeAttribute("content");
        else m.setAttribute("content", prev);
      });
    };
  }, [open, isMobileSheet, color, baseColor, sheetDragY]);
  const savedRangeRef = useRef<Range | null>(null);
  const formatBarRef = useRef<HTMLDivElement | null>(null);
  const insertMenuRef = useRef<HTMLDivElement | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenIndex, setFullscreenIndex] = useState(0);
  const [scrapbookOpen, setScrapbookOpen] = useState(false);
  const [openedAsScrapbook, setOpenedAsScrapbook] = useState(false);
  const [scrapbookLayout, setScrapbookLayout] = useState<ScrapbookLayout | null>(
    null
  );
  const [imageWarning, setImageWarning] = useState<string>("");
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const activeNoteIdRef = useRef<string | number | undefined>(undefined);
  const lastSavedSnapshotRef = useRef<string>("");
  const lastContentSnapshotRef = useRef<string>("");
  const latestUpdatedAtRef = useRef<number | undefined>(undefined);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [blocks, setBlocks] = useState<NoteBlock[]>(() =>
    parseContentToBlocks("")
  );

  const extractedUrls = useMemo(
    () => extractUrlsFromNoteContent(content),
    [content]
  );
  const { dismissedUrls, dismissUrl } = useDismissedLinkPreviews(data.id);
  const visibleLinkUrls = useMemo(
    () => extractedUrls.filter((u) => !dismissedUrls.includes(u)),
    [extractedUrls, dismissedUrls]
  );

  const scrapbookElements = useMemo(
    () => buildScrapbookElements(blocks, images, visibleLinkUrls),
    [blocks, images, visibleLinkUrls]
  );

  const gemini = useGeminiSuggestions({
    enabled: open,
    itemKey: data?.id ? String(data.id) : `new-${openSessionId}`,
    kind: "note",
    title,
    content,
    currentTagString: tag,
    debounceMs: 1400,
  });

  const resolvedSuggestedTask = useMemo(() => {
    const raw = gemini.suggestedTask;
    if (!raw) return null;
    if (raw.section === "today") {
      const taskMins = parseTimeToMinutes(raw.dueDisplay);
      if (taskMins >= 0) {
        const now = new Date();
        const nowMins = now.getHours() * 60 + now.getMinutes();
        if (taskMins <= nowMins) {
          const next = getNextRecurrenceSchedule(
            raw.recurrence ?? "daily",
            raw.dueDisplay,
            now
          );
          return {
            ...raw,
            section: next.section,
            dueDisplay: next.dueDisplay,
          };
        }
      }
    }
    return raw;
  }, [gemini.suggestedTask]);

  const alreadyHasTaskFromNote = useMemo(() => {
    const trimmedNoteTitle = title.trim().toLowerCase();
    const suggestedTaskTitle = resolvedSuggestedTask?.title.trim().toLowerCase() || "";
    return tasks.some((t) => {
      if (trimmedNoteTitle && t.sourceNote?.trim().toLowerCase() === trimmedNoteTitle) {
        return true;
      }
      if (suggestedTaskTitle && t.title.trim().toLowerCase() === suggestedTaskTitle) {
        return true;
      }
      return false;
    });
  }, [tasks, title, resolvedSuggestedTask]);

  if (open && (!prevOpen || data !== prevData)) {
    setPrevOpen(true);
    setPrevData(data);
    setOpenSessionId((id) => id + 1);
    setTitle(data.title || "");
    const { body: initialBody, layout: initialScrapbook } =
      extractScrapbookLayout(data.content || "");
    setContent(initialBody);
    setBlocks(parseContentToBlocks(initialBody));
    setScrapbookLayout(initialScrapbook);
    // Already-converted scrapbook notes always open directly in full-screen Scrapbook
    const hasScrapbook = hasScrapbookContent(initialScrapbook);
    setScrapbookOpen(hasScrapbook);
    setOpenedAsScrapbook(hasScrapbook);
    const loadedImages = getNoteImages(data);
    const isPhoto = data.type === "photo" || loadedImages.length > 0;
    setType(isPhoto ? "photo" : "text");
    setColor(data.color || NOTE_COLORS[0]);
    setImages(loadedImages);
    setTag(formatTagInput(data.tag || ""));
    setTagDraft("");
    setPinned(Boolean(data.pinned));
    setIsDragging(false);
    setShowUrlInput(false);
    setUrlInputValue("");
    setConfirmDelete(false);
    setTaskCreated(false);
    setIsColorExpanded(false);
    setIsExpanded(alwaysOpenFullscreen);
    setFullscreenOpen(false);
    setFullscreenIndex(0);
    setImageWarning("");

    const rawDate = data.date || formatUserDate();
    const rawTime =
      data.time ||
      (data.id && DEFAULT_NOTE_TIMES[String(data.id)]) ||
      (data.createdAt ? formatUserTime(data.createdAt) : formatUserTime());

    setNoteDate(formatDateString(rawDate));
    setNoteTime(formatTimeString(rawTime));
  } else if (!open && prevOpen) {
    setPrevOpen(false);
    setIsResizing(false);
    setDragSize(null);
  }

  useEffect(() => {
    if (!open) {
      latestDragSizeRef.current = null;
      if (resizeCleanupRef.current) {
        resizeCleanupRef.current();
      }
    }
    return () => {
      if (resizeCleanupRef.current) {
        resizeCleanupRef.current();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    activeNoteIdRef.current = data.id;
    if (data.id !== undefined) {
      const existingImages = getNoteImages(data);
      const isPhoto = data.type === "photo" || existingImages.length > 0;
      const parsedInitialTag = parseTagList(formatTagInput(data.tag || ""));
      const { body: initBody, layout: initLayout } = extractScrapbookLayout(
        data.content || ""
      );
      const mergedInitial = mergeScrapbookLayout(initBody, initLayout).trim() || null;
      latestUpdatedAtRef.current = data.updatedAt;
      lastContentSnapshotRef.current = JSON.stringify({
        title: (data.title || "").trim() || null,
        content: mergedInitial,
        type: isPhoto ? "photo" : "text",
        images: existingImages.filter(Boolean).slice(0, MAX_IMAGES_PER_NOTE),
        tag: parsedInitialTag.length > 0 ? parsedInitialTag.join(" ") : undefined,
      });
      lastSavedSnapshotRef.current = JSON.stringify({
        title: (data.title || "").trim() || null,
        content: mergedInitial,
        color: data.color || NOTE_COLORS[0],
        type: isPhoto ? "photo" : "text",
        images: existingImages.filter(Boolean).slice(0, MAX_IMAGES_PER_NOTE),
        tag: parsedInitialTag.length > 0 ? parsedInitialTag.join(" ") : undefined,
        pinned: Boolean(data.pinned),
      });
    } else {






      latestUpdatedAtRef.current = undefined;
      lastContentSnapshotRef.current = "";
      lastSavedSnapshotRef.current = "";
    }
  }, [open, data]);

  useEffect(() => {
    if (imageWarning) {
      const timer = setTimeout(() => setImageWarning(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [imageWarning]);

  // Auto-reset delete confirmation after 3.5 seconds or when tapping outside the delete button
  useEffect(() => {
    if (!confirmDelete) return;
    const timer = setTimeout(() => setConfirmDelete(false), 3500);
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-delete-note-btn="true"]')) return;
      setConfirmDelete(false);
    setTaskCreated(false);
    if (taskCreatedTimerRef.current) {
      clearTimeout(taskCreatedTimerRef.current);
      taskCreatedTimerRef.current = null;
    }
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [confirmDelete]);

  useEffect(() => {
    if (!openFormatMenu) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      const inFormat = formatBarRef.current?.contains(target) ?? false;
      const inInsert = insertMenuRef.current?.contains(target) ?? false;
      if (!inFormat && !inInsert) {
        setOpenFormatMenu(null);
      }
    };
    document.addEventListener("pointerdown", handleOutside, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutside, true);
    };
  }, [openFormatMenu]);

  const isUpdating = data.id !== undefined;
  // color base/paper computed above
  // isPaper computed above
  const isDark = isDarkColor(color);

  useEffect(() => {
    if (!open || isUpdating || type !== "text") return;
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(pointer: fine)").matches
    ) {
      return;
    }
    const timer = setTimeout(() => {
      blockEditorRef.current?.focusFirst();
    }, 60);
    return () => clearTimeout(timer);
  }, [open, isUpdating, type]);

  const createdDisplay =
    (data.createdAt
      ? formatUserDateTime(data.createdAt)
      : [noteDate, noteTime].filter(Boolean).join(" · ")) || "Just now";

  const modifiedDisplay = data.updatedAt
    ? formatUserDateTime(data.updatedAt)
    : createdDisplay;

  const isEdited = Boolean(
    data.updatedAt && (!data.createdAt || data.updatedAt !== data.createdAt)
  );

  // File processing helper: reads multiple files into Data URLs and sets images array
  const processImageFiles = (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter((file) =>
      file.type.startsWith("image/")
    );
    if (fileArray.length === 0) return;

    const remainingSlots = MAX_IMAGES_PER_NOTE - images.length;
    if (remainingSlots <= 0) {
      setImageWarning(`Maximum limit of ${MAX_IMAGES_PER_NOTE} photos reached for this note.`);
      return;
    }

    if (fileArray.length > remainingSlots) {
      setImageWarning(
        `Added ${remainingSlots} photo(s). Maximum ${MAX_IMAGES_PER_NOTE} photos per note reached.`
      );
    }

    const filesToRead = fileArray.slice(0, remainingSlots);

    Promise.all(
      filesToRead.map((file) =>
        compressImageToWebP(file)
          .then(async (result) => {
            const uploaded = await uploadToImageKit(
              result.blob,
              `${file.name.replace(/\.[^.]+$/, "") || "image"}.webp`
            );
            return uploaded?.url ?? result.dataUrl;
          })
          .catch(() => "")
      )
    ).then((dataUrls) => {
      const validUrls = dataUrls.filter(Boolean);
      if (validUrls.length > 0) {
        setImages((prev) => [...prev, ...validUrls].slice(0, MAX_IMAGES_PER_NOTE));
        setType("photo");
      }
    });
  };

  // Clipboard paste handler
  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (items) {
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.indexOf("image") !== -1) {
          const file = item.getAsFile();
          if (file) {
            pastedFiles.push(file);
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        processImageFiles(pastedFiles);
        return;
      }
    }

    const pastedText = e.clipboardData?.getData("text") || "";
    if (
      pastedText &&
      (/\.(jpeg|jpg|gif|png|webp|svg)($|\?)/i.test(pastedText) ||
        pastedText.startsWith("data:image/"))
    ) {
      if (images.length >= MAX_IMAGES_PER_NOTE) {
        setImageWarning(`Maximum limit of ${MAX_IMAGES_PER_NOTE} photos reached.`);
        return;
      }
      setImages((prev) => [...prev, pastedText].slice(0, MAX_IMAGES_PER_NOTE));
      setType("photo");
    }
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processImageFiles(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processImageFiles(e.target.files);
    }
    e.target.value = "";
  };

  const handleAddUrl = () => {
    const cleanUrl = urlInputValue.trim();
    if (!cleanUrl) return;

    if (images.length >= MAX_IMAGES_PER_NOTE) {
      setImageWarning(`Maximum limit of ${MAX_IMAGES_PER_NOTE} photos reached.`);
      return;
    }

    setImages((prev) => [...prev, cleanUrl].slice(0, MAX_IMAGES_PER_NOTE));
    setUrlInputValue("");
    setShowUrlInput(false);
    setType("photo");
  };

  const handleRemoveImage = (indexToRemove: number) => {
    const targetUrl = images[indexToRemove];
    if (targetUrl) {
      void deleteFromImageKit([targetUrl]);
    }
    setImages((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const openFullscreenAt = (index: number) => {
    setFullscreenIndex(index);
    setFullscreenOpen(true);
  };

  const handleTypeSwitch = (newType: "text" | "photo") => {
    setType(newType);
  };

  const normalizeModalTag = (raw?: string | null): string | undefined => {
    const parsed = parseTagList(raw);
    return parsed.length > 0 ? parsed.join(" ") : undefined;
  };

  const latestNoteStateRef = useRef({
    open,
    title,
    content,
    scrapbookLayout,
    color,
    type,
    images,
    tag,
    pinned,
    noteDate,
    noteTime,
    data,
  });

  useEffect(() => {
    latestNoteStateRef.current = {
      open,
      title,
      content,
      scrapbookLayout,
      color,
      type,
      images,
      tag,
      pinned,
      noteDate,
      noteTime,
      data,
    };
  }, [open, title, content, scrapbookLayout, color, type, images, tag, pinned, noteDate, noteTime, data]);

  const persistCurrentNote = () => {
    const cur = latestNoteStateRef.current;
    if (!cur.open) return;

    const finalTitle = cur.title.trim() || null;
    const mergedContent = mergeScrapbookLayout(
      cur.content.trim(),
      cur.scrapbookLayout
    ).trim();
    const finalContent = mergedContent || null;
    const finalTag = normalizeModalTag(cur.tag);
    const finalDate = cur.noteDate || formatUserDate();
    const finalTime = cur.noteTime || formatUserTime();
    const cleanImages = cur.images.filter(Boolean).slice(0, MAX_IMAGES_PER_NOTE);
    const primaryImage = cleanImages[0] || null;

    if (cur.type === "text" && !finalTitle && !finalContent) {
      return;
    }
    if (cur.type === "photo" && !finalTitle && !finalContent && cleanImages.length === 0) {
      return;
    }

    const contentSnapshotKey = JSON.stringify({
      title: finalTitle,
      content: finalContent,
      type: cur.type,
      images: cleanImages,
      tag: finalTag,
    });

    const snapshotKey = JSON.stringify({
      title: finalTitle,
      content: finalContent,
      color: cur.color,
      type: cur.type,
      images: cleanImages,
      tag: finalTag,
      pinned: cur.pinned,
    });

    if (snapshotKey === lastSavedSnapshotRef.current) {
      return;
    }

    const contentChanged = contentSnapshotKey !== lastContentSnapshotRef.current;
    const nextUpdatedAt = contentChanged
      ? Date.now()
      : latestUpdatedAtRef.current ?? cur.data.updatedAt;
    lastContentSnapshotRef.current = contentSnapshotKey;
    latestUpdatedAtRef.current = nextUpdatedAt;

    if (activeNoteIdRef.current === undefined) {
      const newId = generateUuid();
      const now = Date.now();
      activeNoteIdRef.current = newId;

      latestUpdatedAtRef.current = now;
      lastSavedSnapshotRef.current = snapshotKey;
      dispatch(
        noteActions.addNote({
          id: newId,
          title: finalTitle,
          content: finalContent,
          color: cur.color,
          type: cur.type,
          photoHeight: cur.type === "photo" ? 180 : undefined,
          imageUrl: primaryImage,
          images: cleanImages,
          date: finalDate,
          time: finalTime,
          tag: finalTag,
          pinned: cur.pinned,
          createdAt: now,
          updatedAt: now,
        })
      );
    } else {






      lastSavedSnapshotRef.current = snapshotKey;
      dispatch(
        noteActions.updateNote({
          id: activeNoteIdRef.current,
          title: finalTitle,
          content: finalContent,
          color: cur.color,
          type: cur.type,
          photoHeight: cur.data.photoHeight || (cur.type === "photo" ? 180 : undefined),
          imageUrl: primaryImage,
          images: cleanImages,
          date: finalDate,
          time: finalTime,
          tag: finalTag,
          pinned: cur.pinned,
          createdAt: cur.data.createdAt,
          updatedAt: nextUpdatedAt,
        })
      );
    }
  };

  // Debounced auto-save as the user types/edits (Sublime "hot exit")
  useEffect(() => {
    if (!open) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      persistCurrentNote();
    }, 600);
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, title, content, scrapbookLayout, color, type, images, tag, pinned, noteDate, noteTime]);

  // Flush unsaved edits if the tab is closed, refreshed, or backgrounded
  useEffect(() => {
    if (!open) return;
    const handleFlush = () => {
      persistCurrentNote();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        persistCurrentNote();
      }
    };
    window.addEventListener("beforeunload", handleFlush);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", handleFlush);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open && taskCreatedTimerRef.current) {
      clearTimeout(taskCreatedTimerRef.current);
      taskCreatedTimerRef.current = null;
    }
    return () => {
      if (taskCreatedTimerRef.current) {
        clearTimeout(taskCreatedTimerRef.current);
        taskCreatedTimerRef.current = null;
      }
    };
  }, [open]);

  const saveNoteHandler = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    closeNoteWithViewTransition(
      () => activeNoteIdRef.current ?? data.id,
      () => {
        persistCurrentNote();
        dispatch(modalActions.hideModal());
      }
    );
  };

  const extractTaskTitleFromNote = (): string => {
    const trimmedTitle = title.trim();
    if (trimmedTitle) return trimmedTitle;

    for (const block of blocks) {
      if (block.type === "text" && block.text) {
        const plain = block.text
          .replace(/<(?:br|\/div|\/p|\/li)\s*\/?>/gi, "\n")
          .replace(/<[^>]+>/g, "")
          .replace(/&nbsp;/gi, " ")
          .replace(/&amp;/gi, "&")
          .replace(/&lt;/gi, "<")
          .replace(/&gt;/gi, ">");
        const firstLine = plain
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean);
        if (firstLine) {
          return firstLine.length > 100
            ? `${firstLine.slice(0, 97).trimEnd()}...`
            : firstLine;
        }
      } else if (block.type === "checklist") {
        const firstItem = block.items.find((it) => it.text.trim());
        if (firstItem) return firstItem.text.trim();
      }
    }
    return "";
  };

  const hasTaskableContent = Boolean(extractTaskTitleFromNote());

  const createTaskFromNoteHandler = () => {
    if (resolvedSuggestedTask) {
      const suggested = resolvedSuggestedTask;
      triggerHaptic("success");
      dispatch(
        taskActions.addTask({
          title: suggested.title,
          section: suggested.section,
          tags: parseTagList(tag),
          dueDisplay: suggested.dueDisplay,
          recurrence: suggested.recurrence ?? null,
          sourceNote: title.trim() || undefined,
        })
      );
      gemini.dismissSuggestedTask();

      setTaskCreated(true);
      if (taskCreatedTimerRef.current) {
        clearTimeout(taskCreatedTimerRef.current);
      }
      taskCreatedTimerRef.current = setTimeout(() => {
        setTaskCreated(false);
      }, 2000);
      return;
    }

    const rawTitle = extractTaskTitleFromNote();
    if (!rawTitle) return;

    const cleanedTitle = rawTitle
      .replace(/^(?:i\s+)?(?:need\s+to|have\s+to|remember\s+to|don't\s+forget\s+to|todo:?\s*)\s+/i, "")
      .trim();
    const taskTitle = cleanedTitle || rawTitle;

    const subtasks: SubtaskItem[] = [];
    for (const block of blocks) {
      if (block.type === "checklist") {
        for (const item of block.items) {
          const itemText = item.text.trim();
          if (!itemText) continue;
          subtasks.push({
            id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            title: itemText,
            completed: Boolean(item.checked),
          });
        }
      }
    }

    const parsedTags = parseTagList(tag);

    triggerHaptic("success");
    dispatch(
      taskActions.addTask({
        title: taskTitle,
        section: "today",
        tags: parsedTags,
        subtasks,
        sourceNote: title.trim() || undefined,
        dueDisplay: "Today",
      })
    );

    setTaskCreated(true);
    if (taskCreatedTimerRef.current) {
      clearTimeout(taskCreatedTimerRef.current);
    }
    taskCreatedTimerRef.current = setTimeout(() => {
      setTaskCreated(false);
    }, 2000);
  };

  const performDeleteNote = () => {
    triggerHaptic("heavy");
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const targetId = activeNoteIdRef.current ?? data.id;
    if (targetId !== undefined) {
      const noteIndex = notes.findIndex((n) => n.id === targetId);
      const snapshot = noteIndex !== -1 ? notes[noteIndex] : null;
      dispatch(noteActions.deleteNote({ id: targetId }));
      if (snapshot) {
        const noteLabel = snapshot.title?.trim()
          ? `Deleted "${snapshot.title.trim()}"`
          : "Note deleted";
        showUndoToast({
          label: noteLabel,
          onUndo: () =>
            dispatch(noteActions.restoreNote({ note: snapshot, index: noteIndex })),
        });
      }
    }
    dispatch(modalActions.hideModal());
  };

  const deleteNoteHandler = () => {
    if (!confirmDelete) {
      triggerHaptic("warning");
      setConfirmDelete(true);
      return;
    }
    performDeleteNote();
  };

  const handleNextInput = () => {
    blockEditorRef.current?.focusFirst();
  };

  const handleScrapbookAddElement = (action: ScrapbookAddAction) => {
    if (action.kind === "imageUrl") {
      if (images.length >= MAX_IMAGES_PER_NOTE) {
        setImageWarning(
          `Maximum limit of ${MAX_IMAGES_PER_NOTE} photos reached for this note.`
        );
        return;
      }
      setImages((prev) =>
        [...prev, action.url].slice(0, MAX_IMAGES_PER_NOTE)
      );
      setType("photo");
      return;
    }

    let newBlock: NoteBlock;
    switch (action.kind) {
      case "text":
        newBlock = { id: createBlockId(), type: "text", text: action.text };
        break;
      case "checklist":
        newBlock = {
          id: createBlockId(),
          type: "checklist",
          items:
            action.items && action.items.length > 0
              ? action.items.map((it) => ({
                  id: createBlockId(),
                  checked: it.checked,
                  text: it.text,
                }))
              : [{ id: createBlockId(), checked: false, text: "" }],
        };
        break;
      case "code":
        newBlock = {
          id: createBlockId(),
          type: "code",
          language: action.language ?? "",
          ...(action.title ? { title: action.title } : {}),
          code: action.code ?? "",
        };
        break;
      case "table":
        newBlock = {
          id: createBlockId(),
          type: "table",
          headers: action.table?.headers
            ? [...action.table.headers]
            : ["Column 1", "Column 2"],
          rows: action.table?.rows
            ? action.table.rows.map((r) => [...r])
            : [["", ""]],
        };
        break;
      case "flight":
        newBlock = {
          id: createBlockId(),
          type: "flight",
          data: action.data ? { ...action.data } : createEmptyFlightData(),
        };
        break;
      case "map":
        newBlock = { id: createBlockId(), type: "map", url: action.url };
        break;
      case "link":
      default:
        newBlock = { id: createBlockId(), type: "text", text: action.url };
        break;
    }

    const cleanedExisting = blocks.filter(
      (b) => !(b.type === "text" && b.text.trim().length === 0)
    );
    handleBlocksChange([...cleanedExisting, newBlock]);
  };

  const handleScrapbookUpdateBlock = (
    blockIndex: number,
    updater: (block: NoteBlock) => NoteBlock
  ) => {
    if (blockIndex < 0 || blockIndex >= blocks.length) return;
    handleBlocksChange(
      blocks.map((b, idx) => (idx === blockIndex ? updater(b) : b))
    );
  };

  const handleScrapbookDeleteElements = (
    els: ScrapbookElement[]
  ): { undo: () => void; redo: () => void } | void => {
    const nonSticky = els.filter((el) => el.kind !== "sticky");
    if (nonSticky.length === 0) return;

    const prevBlocks = blocks.map((b) =>
      b.type === "checklist"
        ? { ...b, items: b.items.map((it) => ({ ...it })) }
        : b.type === "table"
        ? { ...b, headers: [...b.headers], rows: b.rows.map((r) => [...r]) }
        : b.type === "flight"
        ? { ...b, data: { ...b.data } }
        : { ...b }
    );
    const prevImages = [...images];

    const imageIndicesToRemove = new Set<number>();
    const blockIndicesToRemove = new Set<number>();
    const urlsToDismiss: string[] = [];

    for (const el of nonSticky) {
      if (el.kind === "image") {
        imageIndicesToRemove.add(el.imageIndex);
      } else if (el.kind === "link") {
        if (typeof el.blockIndex === "number") {
          blockIndicesToRemove.add(el.blockIndex);
        } else {






          urlsToDismiss.push(el.url);
        }
      } else {






        blockIndicesToRemove.add(el.blockIndex);
      }
    }

    const applyDelete = () => {
      if (imageIndicesToRemove.size > 0) {
        const nextImages = prevImages.filter(
          (_, idx) => !imageIndicesToRemove.has(idx)
        );
        setImages(nextImages);
        if (nextImages.length === 0 && type === "photo") {
          setType("text");
        }
      }
      if (blockIndicesToRemove.size > 0) {
        const filtered = prevBlocks.filter(
          (_, idx) => !blockIndicesToRemove.has(idx)
        );
        handleBlocksChange(
          filtered.length > 0
            ? filtered
            : [{ id: createBlockId(), type: "text", text: "" }]
        );
      }
      for (const u of urlsToDismiss) {
        dismissUrl(u);
      }
    };

    const applyUndo = () => {
      if (imageIndicesToRemove.size > 0) {
        setImages(prevImages);
        if (prevImages.length > 0) {
          setType("photo");
        }
      }
      if (blockIndicesToRemove.size > 0) {
        handleBlocksChange(prevBlocks);
      }
    };

    applyDelete();
    return { undo: applyUndo, redo: applyDelete };
  };

  const handleScrapbookDeleteElement = (el: ScrapbookElement) => {
    handleScrapbookDeleteElements([el]);
  };

  const handleBlocksChange = (nextBlocks: NoteBlock[]) => {
    setBlocks(nextBlocks);
    setContent(serializeBlocksToContent(nextBlocks));
  };

  const handleResizePointerDown = (
    edge: ResizeEdge,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (e.button !== 0) return;

    const { maxWidth, maxHeight } = getExpandedModalBounds();
    const minWidth = Math.min(DEFAULT_MODAL_WIDTH, maxWidth);
    const minHeight = Math.min(DEFAULT_MODAL_HEIGHT, maxHeight);
    const hasHorizontal = edge.includes("e") || edge.includes("w");
    const hasVertical = edge.includes("s");

    e.preventDefault();
    e.stopPropagation();

    const paperRect =
      modalContainerRef.current?.parentElement?.getBoundingClientRect();
    const startWidth = Math.round(
      Math.max(
        minWidth,
        Math.min(
          paperRect?.width ?? modalSize?.width ?? DEFAULT_MODAL_WIDTH,
          maxWidth
        )
      )
    );
    const startHeight = Math.round(
      Math.max(
        minHeight,
        Math.min(
          paperRect?.height ?? modalSize?.height ?? DEFAULT_MODAL_HEIGHT,
          maxHeight
        )
      )
    );
    const startX = e.clientX;
    const startY = e.clientY;

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = RESIZE_CURSORS[edge];

    if (isExpanded) {
      setIsExpanded(false);
      dispatch(modalActions.setAlwaysOpenFullscreen(false));
    }

    setIsResizing(true);
    latestDragSizeRef.current = { width: startWidth, height: startHeight };
    setDragSize({ width: startWidth, height: startHeight });

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      resizeCleanupRef.current = null;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const bounds = getExpandedModalBounds();
      const curMinWidth = Math.min(DEFAULT_MODAL_WIDTH, bounds.maxWidth);
      const curMinHeight = Math.min(DEFAULT_MODAL_HEIGHT, bounds.maxHeight);

      // Modal is centered by Dialog flex layout, so 2x delta keeps the dragged edge under the cursor
      let rawWidth = startWidth;
      if (edge.includes("e")) rawWidth = startWidth + dx * 2;
      else if (edge.includes("w")) rawWidth = startWidth - dx * 2;

      let rawHeight = startHeight;
      if (edge.includes("s")) rawHeight = startHeight + dy * 2;

      const nextWidth = hasHorizontal
        ? Math.round(Math.max(curMinWidth, Math.min(rawWidth, bounds.maxWidth)))
        : startWidth;
      const nextHeight = hasVertical
        ? Math.round(
            Math.max(curMinHeight, Math.min(rawHeight, bounds.maxHeight))
          )
        : startHeight;

      const nextSize = { width: nextWidth, height: nextHeight };
      latestDragSizeRef.current = nextSize;
      setDragSize(nextSize);
    };

    const onPointerUp = () => {
      cleanup();
      setIsResizing(false);
      const finalSize = latestDragSizeRef.current;
      latestDragSizeRef.current = null;
      setDragSize(null);
      if (finalSize) {
        dispatch(modalActions.setModalSize(finalSize));
      }
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const useViewTransition = mounted && !isMobileSheet && supportsNoteViewTransition();
  const activeTransition = useViewTransition
    ? InstantTransition
    : isMobileSheet
    ? SheetTransition
    : DialogTransition;
  const activeTransitionDuration = useViewTransition
    ? 0
    : isMobileSheet
    ? { enter: 320, exit: 240 }
    : { enter: 220, exit: 150 };

  if (!mounted || (useViewTransition && !open)) {
    return null;
  }

  const activeWidth = Math.max(
    DEFAULT_MODAL_WIDTH,
    dragSize?.width ?? modalSize?.width ?? DEFAULT_MODAL_WIDTH
  );
  const activeHeight = Math.max(
    DEFAULT_MODAL_HEIGHT,
    dragSize?.height ?? modalSize?.height ?? DEFAULT_MODAL_HEIGHT
  );

  const useMobileKeyboardViewport =
    isMobileSheet &&
    mobileViewport.isKeyboardOpen &&
    mobileViewport.height !== null;

  return (
    <>
      <Dialog
      open={open && !scrapbookOpen}
      onClose={saveNoteHandler}
      fullScreen={isMobileSheet}
      scroll="paper"
      maxWidth={false}
      closeAfterTransition={!useViewTransition}
      TransitionComponent={activeTransition}
      transitionDuration={activeTransitionDuration}
      sx={
        isMobileSheet
          ? {
              "& .MuiDialog-container": {
                alignItems: "flex-start",
                overflow: "visible",
                ...(sheetDragY <= 0 ? getNoteSurfaceStyle(color, 360) : {}),
              },
              ...(sheetDragY <= 0
                ? {
                    "& .MuiBackdrop-root": {
                      top: "-200px",
                      bottom: "-200px",
                      backgroundColor: baseColor,
                    },
                  }
                : {}),
            }
          : undefined
      }
      BackdropProps={
        useViewTransition
          ? { transitionDuration: 0 }
          : isMobileSheet && sheetDragY <= 0
          ? { style: getNoteSurfaceStyle(color, 360) }
          : undefined
      }
      PaperProps={{
        elevation: isMobileSheet ? 0 : 24,
        style: isMobileSheet
          ? {
              ...getNoteSurfaceStyle(color, 360),
              position: useMobileKeyboardViewport ? "fixed" : undefined,
              top: useMobileKeyboardViewport
                ? `${mobileViewport.offsetTop}px`
                : undefined,
              left: useMobileKeyboardViewport ? 0 : undefined,
              right: useMobileKeyboardViewport ? 0 : undefined,
              width: "100vw",
              maxWidth: "100vw",
              height: useMobileKeyboardViewport
                ? `${mobileViewport.height}px`
                : "100%",
              maxHeight: useMobileKeyboardViewport
                ? `${mobileViewport.height}px`
                : "none",
              margin: 0,
              boxShadow:
                open && sheetDragY <= 0
                  ? `0 -200px 0 0 ${baseColor}, 0 200px 0 0 ${baseColor}`
                  : "none",
              transform:
                sheetDragY > 0 ? `translate3d(0, ${sheetDragY}px, 0)` : undefined,
              transition: isSheetDragging
                ? "background-color 0.25s ease-in-out"
                : "background-color 0.25s ease-in-out, transform 240ms cubic-bezier(0.22, 1, 0.36, 1)",
            }
          : {
              ...getNoteSurfaceStyle(color, 360),
              width: isExpanded
                ? "calc(100vw - clamp(1rem, 4vw, 5rem))"
                : `min(${activeWidth}px, calc(100vw - 1.25rem))`,
              maxWidth: "100vw",
              height: isExpanded
                ? "calc(100dvh - clamp(1rem, 4dvh, 4rem))"
                : `min(${activeHeight}px, calc(100dvh - 1.5rem))`,
              maxHeight: "calc(100dvh - 1rem)",
              margin: 0,
              transition:
                isResizing || !open
                  ? "background-color 0.25s ease-in-out"
                  : "background-color 0.25s ease-in-out, width 0.42s cubic-bezier(0.22, 1, 0.36, 1), height 0.42s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.42s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.42s cubic-bezier(0.22, 1, 0.36, 1)",
            },
        className: `mori-note-modal-paper overflow-hidden relative !rounded-none !border-0 sm:!border sm:border-black/10 sm:dark:border-white/10 ${
          isExpanded
            ? "sm:!rounded-[24px] shadow-[0_32px_80px_-16px_rgba(0,0,0,0.42)]"
            : "sm:!rounded-[28px] shadow-[0_25px_60px_-15px_rgba(0,0,0,0.35)]"
        }`,
      }}
    >
      <div
        ref={modalContainerRef}
        onPaste={handlePaste}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative flex flex-col h-full min-h-0"
      >
        {/* Resize handles (all sides except top) */}
        <div
          onPointerDown={(e) => handleResizePointerDown("s", e)}
          aria-hidden="true"
          className="hidden sm:block absolute bottom-0 left-5 right-5 h-3 z-40 cursor-ns-resize touch-none"
        />
        <div
          onPointerDown={(e) => handleResizePointerDown("w", e)}
          aria-hidden="true"
          className="hidden sm:block absolute left-0 top-7 bottom-5 w-3 z-40 cursor-ew-resize touch-none"
        />
        <div
          onPointerDown={(e) => handleResizePointerDown("e", e)}
          aria-hidden="true"
          className="hidden sm:block absolute right-0 top-7 bottom-5 w-3 z-40 cursor-ew-resize touch-none"
        />
        <div
          onPointerDown={(e) => handleResizePointerDown("sw", e)}
          aria-hidden="true"
          className="hidden sm:block absolute bottom-0 left-0 w-5 h-5 z-40 cursor-nesw-resize touch-none"
        />
        <div
          onPointerDown={(e) => handleResizePointerDown("se", e)}
          aria-hidden="true"
          className="hidden sm:block group absolute bottom-0 right-0 w-5 h-5 z-40 cursor-nwse-resize touch-none"
        >
          <svg
            viewBox="0 0 12 12"
            fill="none"
            className={`w-2.5 h-2.5 absolute bottom-1.5 right-1.5 opacity-0 group-hover:opacity-60 transition-opacity ${
              isDark ? "text-white" : "text-stone-700"
            }`}
          >
            <path
              d="M10 3L3 10M10 7L7 10"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </div>
        {/* Hidden file input for multiple image browsing */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFileInputChange}
        />

        {/* Drag and Drop Active Overlay */}
        {isDragging && (
          <div className="absolute inset-0 z-50 rounded-[28px] bg-black/40 backdrop-blur-md border-2 border-dashed border-white/80 flex flex-col items-center justify-center p-6 text-white text-center pointer-events-none transition-all">
            <CloudUploadOutlined className="!text-5xl mb-2 animate-bounce" />
            <p className="text-lg font-bold">Drop photos to attach</p>
            <p className="text-xs text-white/80 mt-1">
              Supports up to {MAX_IMAGES_PER_NOTE} photos per note
            </p>
          </div>
        )}

        {/* Mobile grabber handle — swipe down to dismiss sheet */}
        {isMobileSheet && (
          <div
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              sheetStartYRef.current = e.touches[0].clientY;
              sheetDragYRef.current = 0;
              setIsSheetDragging(true);
            }}
            onTouchMove={(e) => {
              if (!isSheetDragging || e.touches.length !== 1) return;
              const dy = Math.max(0, e.touches[0].clientY - sheetStartYRef.current);
              sheetDragYRef.current = dy;
              setSheetDragY(dy);
            }}
            onTouchEnd={() => {
              const dy = sheetDragYRef.current;
              setIsSheetDragging(false);
              sheetDragYRef.current = 0;
              if (dy >= 96) {
                triggerHaptic("light");
                saveNoteHandler();
                window.setTimeout(() => setSheetDragY(0), 260);
              } else {






                setSheetDragY(0);
              }
            }}
            onTouchCancel={() => {
              setIsSheetDragging(false);
              sheetDragYRef.current = 0;
              setSheetDragY(0);
            }}
            aria-label="Swipe down to close note"
            className="sm:hidden w-full flex items-center justify-center pt-[max(0.6rem,env(safe-area-inset-top))] pb-1 touch-none shrink-0"
          >
            <span
              className={`w-10 h-1 rounded-full ${
                isDark ? "bg-white/30" : "bg-black/20"
              }`}
            />
          </div>
        )}

        {/* Top Bar Header with Frosted Glass Floating Pills */}
        <div className="shrink-0 flex items-center justify-between px-3 sm:px-6 pt-1.5 sm:pt-5 pb-1.5 sm:pb-2.5 gap-1 sm:gap-2">
          {/* Left Pills: Formatting Controls (Apple Notes / Notion style) */}
          <div
            ref={formatBarRef}
            onMouseDown={(e) => e.preventDefault()}
            className="flex items-center gap-1.5 sm:gap-2 relative font-google-sans"
          >
            {/* Aa Style & Size Pill (includes B/I/Highlight/Color on mobile) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (openFormatMenu === "aa") {
                    setOpenFormatMenu(null);
                  } else {






                    savedRangeRef.current =
                      blockEditorRef.current?.captureSelection() ?? null;
                    setOpenFormatMenu("aa");
                  }
                }}
                aria-label="Text formatting and styles"
                title="Format (Aa)"
                className={`h-9 w-9 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  openFormatMenu === "aa" ||
                  formatState.heading !== "body" ||
                  formatState.fontSize !== "base"
                    ? isDark
                      ? "mori-liquid-icon-active-dark"
                      : "mori-liquid-icon-active"
                    : isDark
                    ? "mori-liquid-icon-dark"
                    : "mori-liquid-icon-subtle"
                }`}
              >
                <span className="text-[15px] sm:text-[13.5px] font-semibold tracking-tight leading-none">
                  Aa
                </span>
              </button>

              <div
                className={`absolute left-0 top-full pt-1.5 z-50 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top-left ${
                  openFormatMenu === "aa"
                    ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                    : "opacity-0 -translate-y-1.5 scale-95 pointer-events-none"
                }`}
              >
                <RichStylePopover
                  isDark={isDark}
                  noteColor={color}
                  formatState={formatState}
                  onHeadingChange={(style) => {
                    blockEditorRef.current?.applyHeading(style);
                    setOpenFormatMenu(null);
                  }}
                  onFontSizeChange={(size) => {
                    blockEditorRef.current?.applyFontSize(
                      size,
                      savedRangeRef.current
                    );
                    setOpenFormatMenu(null);
                  }}
                  onToggleBold={() => blockEditorRef.current?.toggleBold()}
                  onToggleItalic={() => blockEditorRef.current?.toggleItalic()}
                  onHighlightChange={(hl) => {
                    blockEditorRef.current?.applyHighlight(
                      hl,
                      savedRangeRef.current
                    );
                    setOpenFormatMenu(null);
                  }}
                  onFontColorChange={(fc) => {
                    blockEditorRef.current?.applyFontColor(
                      fc,
                      savedRangeRef.current
                    );
                    setOpenFormatMenu(null);
                  }}
                />
              </div>
            </div>

            {/* Desktop inline formatting pills: Bold, Italic, Highlight, Font Color */}
            <button
              type="button"
              onClick={() => blockEditorRef.current?.toggleBold()}
              aria-label="Bold"
              title="Bold (Ctrl+B)"
              className={`hidden sm:flex h-[34px] w-[34px] shrink-0 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                formatState.bold
                  ? isDark
                    ? "mori-liquid-icon-active-dark"
                    : "mori-liquid-icon-active"
                  : isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <span className="text-[14px] font-extrabold leading-none">B</span>
            </button>

            <button
              type="button"
              onClick={() => blockEditorRef.current?.toggleItalic()}
              aria-label="Italic"
              title="Italic (Ctrl+I)"
              className={`hidden sm:flex h-[34px] w-[34px] shrink-0 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                formatState.italic
                  ? isDark
                    ? "mori-liquid-icon-active-dark"
                    : "mori-liquid-icon-active"
                  : isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <span className="text-[15px] italic font-semibold leading-none">
                I
              </span>
            </button>

            <div className="relative hidden sm:flex items-center">
              <button
                type="button"
                onClick={() => {
                  if (openFormatMenu === "highlight") {
                    setOpenFormatMenu(null);
                  } else {






                    savedRangeRef.current =
                      blockEditorRef.current?.captureSelection() ?? null;
                    setOpenFormatMenu("highlight");
                  }
                }}
                aria-label="Highlight color"
                title="Highlight"
                className={`h-[34px] w-[34px] shrink-0 rounded-full flex flex-col items-center justify-center border transition-all select-none cursor-pointer ${
                  formatState.highlight !== "none" ||
                  openFormatMenu === "highlight"
                    ? isDark
                      ? "mori-liquid-icon-active-dark"
                      : "mori-liquid-icon-active"
                    : isDark
                    ? "mori-liquid-icon-dark"
                    : "mori-liquid-icon-subtle"
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="w-[15px] h-[15px]"
                >
                  <path d="M9 11l-6 6v3h9l3-3" />
                  <path d="M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />
                </svg>
                <span
                  className="w-3.5 h-[2.5px] rounded-full mt-[1px]"
                  style={{
                    backgroundColor:
                      formatState.highlight !== "none"
                        ? HIGHLIGHT_COLORS[formatState.highlight]?.swatch
                        : isDark
                        ? "rgba(255,255,255,0.45)"
                        : "rgba(0,0,0,0.28)",
                  }}
                />
              </button>
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute left-0 top-full pt-1.5 z-50 w-44 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top-left ${
                  openFormatMenu === "highlight"
                    ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                    : "opacity-0 -translate-y-1.5 scale-95 pointer-events-none"
                }`}
              >
                <div
                  style={{ backgroundColor: baseColor }}
                  className={`p-2 rounded-[18px] border grid grid-cols-4 gap-1.5 ${
                    isDark
                      ? "border-white/15 text-white"
                      : "border-black/10 text-stone-900"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      blockEditorRef.current?.applyHighlight(
                        "none",
                        savedRangeRef.current
                      );
                      setOpenFormatMenu(null);
                    }}
                    className={`h-7 rounded-lg border text-[10px] font-semibold cursor-pointer ${
                      isDark
                        ? "border-white/20 text-white/80 hover:bg-white/10"
                        : "border-black/15 text-stone-700 hover:bg-black/5"
                    }`}
                  >
                    None
                  </button>
                  {Object.entries(HIGHLIGHT_COLORS).map(([key, val]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        blockEditorRef.current?.applyHighlight(
                          key as HighlightColorKey,
                          savedRangeRef.current
                        );
                        setOpenFormatMenu(null);
                      }}
                      title={val.label}
                      style={{ backgroundColor: val.swatch }}
                      className={`h-7 rounded-lg border border-black/15 cursor-pointer transition-transform hover:scale-105 ${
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
            </div>

            <div className="relative hidden sm:flex items-center">
              <button
                type="button"
                onClick={() => {
                  if (openFormatMenu === "color") {
                    setOpenFormatMenu(null);
                  } else {






                    savedRangeRef.current =
                      blockEditorRef.current?.captureSelection() ?? null;
                    setOpenFormatMenu("color");
                  }
                }}
                aria-label="Font color"
                title="Font color"
                className={`h-[34px] w-[34px] shrink-0 rounded-full flex flex-col items-center justify-center border transition-all select-none cursor-pointer ${
                  formatState.fontColor !== "default" ||
                  openFormatMenu === "color"
                    ? isDark
                      ? "mori-liquid-icon-active-dark"
                      : "mori-liquid-icon-active"
                    : isDark
                    ? "mori-liquid-icon-dark"
                    : "mori-liquid-icon-subtle"
                }`}
              >
                <span className="text-[13px] font-bold leading-none">A</span>
                <span
                  className="w-3.5 h-[2.5px] rounded-full mt-[1.5px]"
                  style={{
                    backgroundColor:
                      formatState.fontColor !== "default"
                        ? getFontColorHex(formatState.fontColor, isDark)
                        : isDark
                        ? "#ffffff"
                        : "#1c1917",
                  }}
                />
              </button>
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute left-0 top-full pt-1.5 z-50 w-44 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top-left ${
                  openFormatMenu === "color"
                    ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                    : "opacity-0 -translate-y-1.5 scale-95 pointer-events-none"
                }`}
              >
                <div
                  style={{ backgroundColor: baseColor }}
                  className={`p-2 rounded-[18px] border grid grid-cols-5 gap-1.5 ${
                    isDark
                      ? "border-white/15 text-white"
                      : "border-black/10 text-stone-900"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      blockEditorRef.current?.applyFontColor(
                        "default",
                        savedRangeRef.current
                      );
                      setOpenFormatMenu(null);
                    }}
                    title="Default"
                    className={`h-7 rounded-lg border text-[10px] font-bold cursor-pointer ${
                      isDark
                        ? "border-white/20 text-white hover:bg-white/10"
                        : "border-black/15 text-stone-800 hover:bg-black/5"
                    }`}
                  >
                    A
                  </button>
                  {Object.entries(FONT_COLORS).map(([key, val]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        blockEditorRef.current?.applyFontColor(
                          key as FontColorKey,
                          savedRangeRef.current
                        );
                        setOpenFormatMenu(null);
                      }}
                      title={val.label}
                      style={{ color: isDark ? val.dark : val.light }}
                      className={`h-7 rounded-lg border text-xs font-bold cursor-pointer transition-transform hover:scale-105 ${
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

          {/* Right Pill: Insert block, Scrapbook, Photo toggle, Expand, Pin toggle, Color pill, Delete & Close */}
          <div className="flex items-center gap-0.5 sm:gap-2 min-w-0">
            {/* + Insert Block Pill (Todo list, Code block, Table) */}
            <div
              ref={insertMenuRef}
              onMouseDown={(e) => e.preventDefault()}
              className={`relative items-center ${
                confirmDelete ? "hidden sm:flex" : "flex"
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  setOpenFormatMenu((prev) =>
                    prev === "insert" ? null : "insert"
                  )
                }
                aria-label="Insert block"
                title="Insert todo list, code block, table, or flight"
                className={`h-9 w-9 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                  openFormatMenu === "insert"
                    ? isDark
                      ? "mori-liquid-icon-active-dark"
                      : "mori-liquid-icon-active"
                    : isDark
                    ? "mori-liquid-icon-dark"
                    : "mori-liquid-icon-subtle"
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    openFormatMenu === "insert" ? "rotate-45" : "rotate-0"
                  }`}
                >
                  <AddRounded className="!text-[22px] sm:!text-[19px]" />
                </span>
              </button>

              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute left-0 sm:left-auto sm:right-0 top-full pt-1.5 z-50 w-48 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top-left sm:origin-top-right ${
                  openFormatMenu === "insert"
                    ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                    : "opacity-0 -translate-y-1.5 scale-95 pointer-events-none"
                }`}
              >
                <div
                  className={`p-1.5 rounded-[18px] backdrop-blur-2xl border shadow-[0_12px_32px_rgba(0,0,0,0.16)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)] space-y-0.5 ${
                    isDark
                      ? "bg-stone-900/95 border-white/15 text-white"
                      : "bg-white/95 border-black/10 text-stone-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      blockEditorRef.current?.insertChecklistAtActive();
                      setOpenFormatMenu(null);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs font-medium transition-colors cursor-pointer ${
                      isDark ? "hover:bg-white/10" : "hover:bg-black/[0.06]"
                    }`}
                  >
                    <CheckBoxOutlined className="!text-[16px] opacity-80" />
                    <span>Todo list</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      blockEditorRef.current?.insertCodeAtActive();
                      setOpenFormatMenu(null);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs font-medium transition-colors cursor-pointer ${
                      isDark ? "hover:bg-white/10" : "hover:bg-black/[0.06]"
                    }`}
                  >
                    <CodeRounded className="!text-[16px] opacity-80" />
                    <span>Code block</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      blockEditorRef.current?.insertTableAtActive();
                      setOpenFormatMenu(null);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs font-medium transition-colors cursor-pointer ${
                      isDark ? "hover:bg-white/10" : "hover:bg-black/[0.06]"
                    }`}
                  >
                    <TableChartOutlined className="!text-[16px] opacity-80" />
                    <span>Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      blockEditorRef.current?.insertFlightAtActive();
                      setOpenFormatMenu(null);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs font-medium transition-colors cursor-pointer ${
                      isDark ? "hover:bg-white/10" : "hover:bg-black/[0.06]"
                    }`}
                  >
                    <FlightTakeoffRounded className="!text-[16px] opacity-80" />
                    <span>Flight</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Scrapbook Full-Screen Canvas Pill (right next to + Add) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setOpenFormatMenu(null);
                setOpenedAsScrapbook(false);
                setScrapbookOpen(true);
              }}
              aria-label="Open full-screen scrapbook canvas"
              title="Open scrapbook canvas"
              className={`h-9 w-9 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                hasScrapbookContent(scrapbookLayout)
                  ? isDark
                    ? "mori-liquid-icon-active-dark"
                    : "mori-liquid-icon-active"
                  : isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <ScrapbookIcon size={17} strokeWidth={1.55} />
            </button>

            <button
              type="button"
              onClick={() =>
                handleTypeSwitch(type === "photo" ? "text" : "photo")
              }
              aria-label={
                type === "photo" ? "Switch to text note" : "Add photo"
              }
              title={
                type === "photo" ? "Photo note (click to switch to text)" : "Photo note"
              }
              className={`h-9 w-9 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                type === "photo"
                  ? isDark
                    ? "mori-liquid-icon-active-dark"
                    : "mori-liquid-icon-active"
                  : isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <ImageOutlined className="!text-[19px] sm:!text-[16px]" />
            </button>
            <button
              type="button"
              onClick={() => {
                const nextExpanded = !isExpanded;
                setIsExpanded(nextExpanded);
                if (!nextExpanded && alwaysOpenFullscreen) {
                  dispatch(modalActions.setAlwaysOpenFullscreen(false));
                }
              }}
              aria-label={isExpanded ? "Collapse note view" : "Expand note view"}
              title={isExpanded ? "Compact view" : "Expand view"}
              className={`hidden sm:flex h-[34px] w-[34px] shrink-0 rounded-full items-center justify-center border transition-all duration-200 active:scale-90 select-none cursor-pointer ${
                isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <span
                className={`inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isExpanded ? "rotate-180 scale-95" : "rotate-0 scale-100"
                }`}
              >
                {isExpanded ? (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="w-[15px] h-[15px]"
                  >
                    <path d="M14 10V6m0 4h4m-4 0l5-5" />
                    <path d="M10 14v4m0-4H6m4 0l-5 5" />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="w-[15px] h-[15px]"
                  >
                    <path d="M14.5 5.5h4v4" />
                    <path d="M18.5 5.5l-5 5" />
                    <path d="M9.5 18.5h-4v-4" />
                    <path d="M5.5 18.5l5-5" />
                  </svg>
                )}
              </span>
            </button>

            <button
              ref={attachHapticRef}
              type="button"
              onClick={createTaskFromNoteHandler}
              disabled={!hasTaskableContent}
              aria-label={taskCreated ? "Task added to Today" : "Create task from note"}
              title={taskCreated ? "Added to Today" : "Create task from note"}
              className={`h-9 sm:h-[34px] shrink-0 rounded-full items-center justify-center border transition-all select-none cursor-pointer disabled:opacity-35 disabled:pointer-events-none ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                taskCreated
                  ? "px-2.5 gap-1 bg-emerald-600 border-emerald-600 text-white shadow-sm"
                  : isDark
                  ? "w-9 sm:w-[34px] mori-liquid-icon-dark"
                  : "w-9 sm:w-[34px] mori-liquid-icon-subtle"
              }`}
            >
              {taskCreated ? (
                <>
                  <CheckRounded className="!text-[18px] sm:!text-[15px]" />
                  <span className="text-[11px] font-semibold whitespace-nowrap hidden sm:inline">
                    Added
                  </span>
                </>
              ) : (
                <svg
                  viewBox="0 0 16 16"
                  className="w-[19px] h-[19px] sm:w-4 sm:h-4 block shrink-0"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    cx="8"
                    cy="8"
                    r="6"
                    stroke="currentColor"
                    strokeWidth="1.45"
                  />
                  <path
                    d="M5.25 8.2L7.1 10.05L10.85 6.05"
                    stroke="currentColor"
                    strokeWidth="1.55"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>

            <button
              ref={attachHapticRef}
              type="button"
              onClick={() => {
                triggerHaptic("medium");
                setPinned((prev) => !prev);
              }}
              aria-label={pinned ? "Unpin note" : "Pin note"}
              title={pinned ? "Pinned to Home" : "Pin to Home"}
              className={`h-9 w-9 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full items-center justify-center border transition-all select-none cursor-pointer ${
                confirmDelete ? "hidden" : "flex"
              } ${
                pinned
                  ? isDark
                    ? "mori-liquid-icon-active-dark"
                    : "mori-liquid-icon-active"
                  : isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              {pinned ? (
                <PushPinRounded className="!text-[19px] sm:!text-[16px]" />
              ) : (
                <PushPinOutlined className="!text-[19px] sm:!text-[16px]" />
              )}
            </button>

            <div
              className={`relative items-center ${
                confirmDelete ? "hidden" : "flex"
              }`}
              onMouseEnter={() => setIsColorExpanded(true)}
              onMouseLeave={() => setIsColorExpanded(false)}
            >
            <button
              type="button"
              onClick={() => setIsColorExpanded(!isColorExpanded)}
              aria-label="Change note color"
              className={`h-9 sm:h-[34px] px-2 sm:px-2.5 shrink-0 rounded-full flex items-center gap-0.5 sm:gap-1.5 border transition-all select-none ${
                isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <div
                style={getNoteSurfaceStyle(color, 96)}
                className="w-[18px] h-[18px] sm:w-5 sm:h-5 rounded-full border border-black/25 dark:border-white/30 shadow-sm flex-shrink-0"
              />
              <ExpandMoreRounded
                className={`!text-[16px] sm:!text-[17px] opacity-60 transition-transform duration-200 ${
                  isColorExpanded ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* Floating Color Palette Card - Smooth Animated 2x6 Grid + Paper Toggle */}
            <div
              className={`absolute right-0 top-full pt-1.5 z-50 w-[248px] transition-all duration-200 ease-out origin-top-right ${
                isColorExpanded
                  ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                  : "opacity-0 -translate-y-1 scale-95 pointer-events-none"
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={`w-full p-2.5 rounded-[20px] backdrop-blur-2xl border shadow-[0_12px_32px_rgba(0,0,0,0.14)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)] ${
                  isDark
                    ? "bg-stone-900/95 border-white/15 text-white"
                    : "bg-white/95 border-black/10 text-stone-800"
                }`}
              >
                {/* Paper Texture Material Toggle */}
                <div
                  className={`mb-2.5 pb-2 border-b flex items-center justify-between gap-2 ${
                    isDark ? "border-white/10" : "border-black/[0.08]"
                  }`}
                >
                  <span className="text-[12px] font-medium select-none">
                    Paper texture
                  </span>
                  <button
                    ref={attachHapticRef}
                    type="button"
                    role="switch"
                    aria-checked={isPaper}
                    aria-label="Toggle paper texture"
                    onClick={() => {
                      triggerHaptic("light");
                      setColor(formatNoteColor(baseColor, !isPaper));
                    }}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-200 cursor-pointer ${
                      isPaper
                        ? isDark
                          ? "bg-white border-white"
                          : "bg-stone-900 border-stone-900"
                        : isDark
                        ? "bg-white/10 border-white/20"
                        : "bg-black/[0.08] border-black/10"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-200 ${
                        isPaper
                          ? isDark
                            ? "translate-x-[18px] bg-stone-900"
                            : "translate-x-[18px] bg-white"
                          : isDark
                          ? "translate-x-[3px] bg-white/80"
                          : "translate-x-[3px] bg-stone-700"
                      }`}
                    />
                  </button>
                </div>
                {/* 2 Rows x 6 Columns Color Grid */}
                <div className="grid grid-cols-6 gap-2">
                  {NOTE_COLORS.map((c) => {
                    const swatchColor = formatNoteColor(c, isPaper);
                    const isDotDark = isDarkColor(c);
                    const normalizedBase = baseColor.toLowerCase();
                    const isSelected =
                      normalizedBase === c.toLowerCase() ||
                      (c === "#ffffff" && normalizedBase === PAPER_LIGHT_COLOR) ||
                      (c === "#1c1917" && normalizedBase === PAPER_DARK_COLOR);
                    const paperLabel = getNotePaperLabel(swatchColor);
                    return (
                      <button
                        key={c}
                        ref={attachHapticRef}
                        type="button"
                        onClick={() => {
                          triggerHaptic("light");
                          setColor(swatchColor);
                        }}
                        style={getNoteSurfaceStyle(swatchColor, 96)}
                        title={paperLabel ?? undefined}
                        aria-label={
                          paperLabel
                            ? `Select ${c} with ${paperLabel.toLowerCase()}`
                            : `Select color ${c}`
                        }
                        className={`w-7 h-7 rounded-full flex items-center justify-center border transition-all duration-150 ease-out hover:scale-115 active:scale-95 ${
                          isSelected
                            ? isDark
                              ? "ring-2 ring-white scale-105 border-transparent shadow-sm"
                              : "ring-2 ring-stone-900 scale-105 border-transparent shadow-sm"
                            : "border-black/15 dark:border-white/20 hover:shadow-xs"
                        }`}
                      >
                        {isSelected && (
                          <CheckRounded
                            className={`!text-[14px] ${
                              isDotDark ? "text-white" : "text-stone-900"
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>

            <button
              ref={attachHapticRef}
              type="button"
              data-delete-note-btn="true"
              onClick={deleteNoteHandler}
              aria-label={confirmDelete ? "Confirm delete note" : "Delete note"}
              title={confirmDelete ? "Click again to confirm delete" : "Delete note"}
              className={`h-9 sm:h-[34px] min-w-9 sm:min-w-[34px] shrink-0 rounded-full flex items-center justify-center overflow-hidden border transition-[max-width,min-width,padding,background-color,border-color,color,box-shadow,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none cursor-pointer ${
                confirmDelete
                  ? "max-w-[110px] px-2.5 bg-red-500 border-red-500 text-white shadow-sm"
                  : isDark
                  ? "w-9 sm:w-[34px] max-w-9 sm:max-w-[34px] mori-liquid-icon-dark hover:text-red-200"
                  : "w-9 sm:w-[34px] max-w-9 sm:max-w-[34px] mori-liquid-icon-subtle hover:text-red-600"
              }`}
            >
              <DeleteOutlineRounded className="!text-[20px] sm:!text-[17px] shrink-0" />
              <span
                aria-hidden={!confirmDelete}
                className={`text-[11px] font-semibold whitespace-nowrap overflow-hidden transition-[max-width,opacity,margin-left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  confirmDelete
                    ? "max-w-[56px] opacity-100 ml-1"
                    : "max-w-0 opacity-0 ml-0"
                }`}
              >
                Delete?
              </span>
            </button>

            <button
              type="button"
              onClick={saveNoteHandler}
              aria-label="Save and close"
              title="Done"
              className={`h-9 w-9 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full flex items-center justify-center border transition-all select-none cursor-pointer ${
                isDark
                  ? "mori-liquid-icon-dark"
                  : "mori-liquid-icon-subtle"
              }`}
            >
              <CloseRounded className="!text-[21px] sm:!text-[18px]" />
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <DialogContent
          ref={dialogContentRef}
          className={`flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col space-y-3 !bg-transparent w-full transition-[padding] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isExpanded ? "!px-4 sm:!px-8 !pt-1 sm:!pt-4 !pb-6" : "!px-4 sm:!px-6 !pt-1 sm:!pt-3 !pb-5"
          }`}
        >
          {/* Photo Section with smooth height, opacity and slide animation */}
          <div
            className={`shrink-0 transition-all duration-300 ease-in-out overflow-hidden ${
              type === "photo"
                ? isExpanded
                  ? "max-h-[600px] opacity-100 translate-y-0"
                  : "max-h-[500px] opacity-100 translate-y-0"
                : "max-h-0 opacity-0 -translate-y-2 pointer-events-none"
            }`}
          >
            <div className="space-y-2 pt-1 pb-1">
              {/* Warning notification banner if user reaches limit */}
              {imageWarning && (
                <div className="p-2.5 px-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs font-medium flex items-center justify-between animate-in fade-in">
                  <span>{imageWarning}</span>
                  <button
                    type="button"
                    onClick={() => setImageWarning("")}
                    className="opacity-70 hover:opacity-100 text-xs ml-2 font-bold cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              )}

              {images.length > 0 ? (
                <div className="space-y-2">
                  {/* Only show minimal count & clear-all header for multi-photo notes */}
                  {images.length > 1 && (
                    <div className="flex items-center justify-between py-0.5">
                      <span
                        className={`text-[12px] font-medium tabular-nums select-none ${
                          isDark ? "text-white/50" : "text-stone-500"
                        }`}
                      >
                        {images.length} / {MAX_IMAGES_PER_NOTE}
                      </span>

                      <Tooltip title="Clear all photos" arrow placement="bottom">
                        <button
                          type="button"
                          onClick={() => {
                            if (images.length > 0) {
                              void deleteFromImageKit(images);
                            }
                            setImages([]);
                          }}
                          aria-label="Clear all photos"
                          className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                            isDark
                              ? "text-white/45 hover:text-red-300 hover:bg-red-500/15"
                              : "text-stone-400 hover:text-red-600 hover:bg-red-500/10"
                          }`}
                        >
                          <DeleteOutlineRounded className="!text-[16px]" />
                        </button>
                      </Tooltip>
                    </div>
                  )}

                  {/* Rounded rectangle hugging single photo (no header chrome), or balanced grid for 2+ */}
                  {images.length === 1 ? (
                    <div
                      onClick={() => openFullscreenAt(0)}
                      className={`relative inline-block w-fit max-w-full sm:max-w-[420px] rounded-2xl overflow-hidden group cursor-pointer border transition-all duration-200 ${
                        isDark
                          ? "border-white/[0.12] hover:border-white/25"
                          : "border-black/[0.08] hover:border-black/15"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={images[0]}
                        alt="Photo 1"
                        className="block max-w-full max-h-[260px] w-auto h-auto object-contain group-hover:scale-[1.015] transition-transform duration-300 ease-out"
                      />

                      {/* Subtle Add-another-photo button (hover on desktop, always accessible on touch) */}
                      {images.length < MAX_IMAGES_PER_NOTE && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                          title="Add photo"
                          aria-label="Add another photo"
                          className="absolute bottom-2.5 left-2.5 z-20 w-7 h-7 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/15 text-white flex items-center justify-center opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-all duration-150 cursor-pointer"
                        >
                          <AddPhotoAlternateOutlined className="!text-[14px]" />
                        </button>
                      )}

                      {/* Subtle corner Expand pill on hover */}
                      <div className="absolute bottom-2.5 right-2.5 z-20 opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-200 pointer-events-none">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md text-white text-[11px] font-medium border border-white/15">
                          <ZoomIn className="!text-[14px]" />
                          <span>Expand</span>
                        </span>
                      </div>

                      {/* Remove Single Photo Button */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveImage(0);
                        }}
                        className="absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full bg-black/60 hover:bg-red-600/90 backdrop-blur-md border border-white/15 text-white flex items-center justify-center opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-all duration-150 cursor-pointer"
                        title="Remove photo"
                        aria-label="Remove photo 1"
                      >
                        <CloseRounded className="!text-[14px]" />
                      </button>
                    </div>
                  ) : (
                    <div
                      className={`grid gap-2.5 max-h-[340px] overflow-y-auto p-0.5 no-scrollbar ${
                        images.length === 2
                          ? "grid-cols-2"
                          : images.length === 3
                          ? "grid-cols-2 sm:grid-cols-3"
                          : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4"
                      }`}
                    >
                      {images.map((img, idx) => (
                        <div
                          key={idx}
                          onClick={() => openFullscreenAt(idx)}
                          className={`relative rounded-[16px] overflow-hidden group cursor-pointer border transition-all duration-200 ${
                            images.length === 2
                              ? "h-44 sm:h-52"
                              : images.length === 3
                              ? "h-36 sm:h-44"
                              : "h-28 sm:h-32"
                          } ${
                            isDark
                              ? "border-white/[0.1] bg-white/[0.04] hover:border-white/25"
                              : "border-black/[0.08] bg-black/[0.03] hover:border-black/15"
                          }`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={img}
                            alt={`Photo ${idx + 1}`}
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300 ease-out"
                          />

                          {/* Subtle Cover Badge for First Image */}
                          {idx === 0 && (
                            <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full bg-black/60 text-white text-[10px] font-medium backdrop-blur-sm border border-white/15 select-none">
                              Cover
                            </span>
                          )}

                          {/* Bottom-right index indicator on hover */}
                          <span className="absolute bottom-2 left-2 z-10 px-1.5 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-medium backdrop-blur-sm select-none opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                            {idx + 1} / {images.length}
                          </span>

                          {/* Remove Single Photo Button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveImage(idx);
                            }}
                            className="absolute top-2 right-2 z-20 w-6 h-6 rounded-full bg-black/60 hover:bg-red-600/90 backdrop-blur-sm border border-white/15 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-150 cursor-pointer"
                            title="Remove photo"
                            aria-label={`Remove photo ${idx + 1}`}
                          >
                            <CloseRounded className="!text-[13px]" />
                          </button>
                        </div>
                      ))}

                      {/* "+ Add photo" tile if slots remain */}
                      {images.length < MAX_IMAGES_PER_NOTE && (
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className={`rounded-[16px] border border-dashed flex flex-col items-center justify-center p-2 text-center transition-all cursor-pointer ${
                            images.length === 2
                              ? "h-44 sm:h-52"
                              : images.length === 3
                              ? "h-36 sm:h-44"
                              : "h-28 sm:h-32"
                          } ${
                            isDark
                              ? "border-white/20 bg-white/[0.03] hover:bg-white/[0.07] text-white/75 hover:text-white"
                              : "border-black/15 bg-black/[0.02] hover:bg-black/[0.05] text-stone-600 hover:text-stone-900"
                          }`}
                        >
                          <AddPhotoAlternateOutlined className="!text-xl mb-1 opacity-70" />
                          <span className="text-[11px] font-medium leading-tight">
                            Add photo
                          </span>
                          <span className="text-[10px] opacity-55 mt-0.5">
                            {MAX_IMAGES_PER_NOTE - images.length} left
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Dropzone / Upload Picker when no images attached */
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center text-center transition-all ${
                    isDark
                      ? "border-white/25 bg-white/5 hover:bg-white/10 text-white"
                      : "border-black/15 bg-black/[0.03] hover:bg-black/[0.06] text-stone-800"
                  }`}
                >
                  <div
                    className={`w-12 h-12 rounded-full flex items-center justify-center mb-2.5 ${
                      isDark ? "bg-white/15 text-white" : "bg-black/5 text-stone-800"
                    }`}
                  >
                    <ImageOutlined className="!text-2xl" />
                  </div>
                  <p className="text-sm font-semibold mb-0.5">
                    Drop photos here, or browse files
                  </p>
                  <p
                    className={`text-xs mb-3 ${
                      isDark ? "text-white/60" : "text-stone-500"
                    }`}
                  >
                    Select up to 10 photos · Pick multiple files · Drag & drop · Paste
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        fileInputRef.current?.click();
                      }}
                      className={`text-xs font-semibold px-3.5 py-1.5 rounded-full transition-all flex items-center gap-1.5 shadow-sm cursor-pointer ${
                        isDark
                          ? "bg-white text-stone-900 hover:bg-white/90"
                          : "bg-stone-900 text-white hover:bg-stone-800"
                      }`}
                    >
                      <FolderOpenOutlined className="!text-sm" />
                      <span>Pick photos</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowUrlInput(!showUrlInput);
                      }}
                      className={`text-xs font-medium px-3 py-1.5 rounded-full transition-all border cursor-pointer ${
                        isDark
                          ? "border-white/20 text-white hover:bg-white/10"
                          : "border-black/15 text-stone-700 hover:bg-black/5"
                      }`}
                    >
                      <LinkOutlined className="!text-sm inline mr-1" />
                      <span>URL</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Optional URL input toggle when 0 images */}
              {showUrlInput && images.length === 0 && (
                <div className="flex items-center gap-2 pt-1">
                  <InputBase
                    value={urlInputValue}
                    onChange={(e) => setUrlInputValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddUrl();
                      }
                    }}
                    placeholder="Paste image link (https://...) and press Enter"
                    className={`!w-full !text-base sm:!text-xs !rounded-xl !px-3 !py-2 border transition-all ${
                      isDark
                        ? "!bg-black/20 !text-white border-white/20 placeholder:!text-white/50"
                        : "!bg-black/[0.04] !text-stone-900 border-black/10 placeholder:!text-stone-500"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handleAddUrl}
                    className={`h-8 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      isDark
                        ? "bg-white text-stone-900 hover:bg-white/90"
                        : "bg-stone-900 text-white hover:bg-stone-800"
                    }`}
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Title Input */}
          <div className={type === "photo" ? "pt-1" : "!mt-0 pt-0 sm:pt-1"}>
            <InputBase
              id="note-title-input"
              inputRef={titleInputRef}
              value={title}
              onChange={({ target: { value } }) => setTitle(value)}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  handleNextInput();
                }
              }}
              placeholder={type === "photo" ? "Photo Title" : "Title"}
              className={`!w-full !text-2xl sm:!text-[26px] !font-display !font-medium !tracking-[-0.025em] ${
                isDark
                  ? "!text-white placeholder:!text-white/45"
                  : "!text-stone-900 placeholder:!text-stone-500/60"
              }`}
            />
            <div
              aria-hidden={!(!title.trim() && gemini.suggestedTitle && !gemini.suggestedTask)}
              className={`grid transition-[grid-template-rows,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                !title.trim() && gemini.suggestedTitle && !gemini.suggestedTask
                  ? "grid-rows-[1fr] opacity-100 translate-y-0 mt-1.5"
                  : "grid-rows-[0fr] opacity-0 -translate-y-1 mt-0 pointer-events-none"
              }`}
            >
              <div className="overflow-hidden">
                {!title.trim() && gemini.suggestedTitle && !gemini.suggestedTask && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("light");
                        setTitle(gemini.suggestedTitle!);
                        gemini.dismissTitle();
                      }}
                      title="Use AI suggested title"
                      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[11.5px] font-medium border transition-all active:scale-95 cursor-pointer ${
                        isDark
                          ? "bg-white/10 hover:bg-white/18 border-white/15 text-white/90"
                          : "bg-black/[0.05] hover:bg-black/[0.1] border-black/[0.08] text-stone-700"
                      }`}
                    >
                      <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="w-3 h-3 shrink-0 opacity-80">
                        <path d="M8 0.8C8.35 4.4 11.6 7.65 15.2 8C11.6 8.35 8.35 11.6 8 15.2C7.65 11.6 4.4 8.35 0.8 8C4.4 7.65 7.65 4.4 8 0.8Z" />
                      </svg>
                      <span className="truncate max-w-[280px] sm:max-w-[380px]">
                        {gemini.suggestedTitle}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
            {/* Note Date/Time Subtitle */}
            <div className="mt-1 flex items-center justify-between gap-2 min-h-[24px]">
              {(noteDate || noteTime) ? (
                <Tooltip
                  arrow
                  placement="bottom-start"
                  enterDelay={100}
                  leaveDelay={100}
                  componentsProps={{
                    tooltip: {
                      className:
                        "!bg-stone-900/95 dark:!bg-stone-800/95 !backdrop-blur-xl !text-white !py-2.5 !px-3.5 !rounded-2xl !shadow-2xl !border !border-white/10 !min-w-[220px]",
                    },
                    arrow: {
                      className: "!text-stone-900/95 dark:!text-stone-800/95",
                    },
                  }}
                  title={
                    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 items-center py-0.5 text-xs font-normal">
                      <span className="text-white/60 font-medium whitespace-nowrap">Created</span>
                      <span className="font-semibold text-white/95 whitespace-nowrap tabular-nums text-left">
                        {createdDisplay}
                      </span>
                      <div className="col-span-2 h-[1px] bg-white/10 w-full" />
                      <span className="text-white/60 font-medium whitespace-nowrap">Last modified</span>
                      <span className="font-semibold text-white/95 whitespace-nowrap tabular-nums text-left">
                        {modifiedDisplay}
                      </span>
                    </div>
                  }
                >
                  <span
                    className={`text-xs font-medium tracking-normal cursor-default select-none transition-colors ${
                      isDark
                        ? "text-white/60 hover:text-white/90"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    {isUpdating
                      ? isEdited
                        ? `Edited ${modifiedDisplay}`
                        : `Created ${createdDisplay}`
                      : [noteDate, noteTime].filter(Boolean).join(" · ")}
                  </span>
                </Tooltip>
              ) : (
                <span />
              )}
            </div>
          </div>

          {/* Description & Content Block Editor */}
          <div className="w-full min-w-0 grow shrink-0 min-h-[140px] pb-4 flex flex-col">
            <NoteBlockEditor
              ref={blockEditorRef}
              blocks={blocks}
              onChange={handleBlocksChange}
              onFormatStateChange={setFormatState}
              isDark={isDark}
              placeholder={
                type === "photo"
                  ? "Write a description or details for this photo"
                  : "Take a note, or type / to insert checklist, code, or table"
              }
            />
            {visibleLinkUrls.length > 0 && (
              <div className="w-full shrink-0 mt-auto pt-4">
                <LinkPreviewList
                  urls={visibleLinkUrls}
                  isDark={isDark}
                  variant="modal"
                  onDismiss={data.id !== undefined ? dismissUrl : undefined}
                />
              </div>
            )}
          </div>
        </DialogContent>

        {/* AI Smart Task Suggestion Bar (smooth grid reveal) */}
        <div
          aria-hidden={!(resolvedSuggestedTask && !alreadyHasTaskFromNote)}
          className={`w-full grid transition-[grid-template-rows,opacity,transform,margin,padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isExpanded ? "px-4 sm:px-8" : "px-4 sm:px-6"
          } ${
            resolvedSuggestedTask && !alreadyHasTaskFromNote
              ? "grid-rows-[1fr] opacity-100 translate-y-0 mb-2"
              : "grid-rows-[0fr] opacity-0 -translate-y-1 mb-0 pointer-events-none"
          }`}
        >
          <div className="overflow-hidden">
            {resolvedSuggestedTask && !alreadyHasTaskFromNote && (
              <div
                className={`rounded-full pl-3.5 pr-2 py-1.5 flex items-center justify-between gap-2.5 border ${
                  isDark
                    ? "bg-white/[0.08] border-white/12 text-white"
                    : "bg-black/[0.04] border-black/[0.08] text-stone-800"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <svg
                    viewBox="0 0 16 16"
                    fill="currentColor"
                    aria-hidden="true"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isDark ? "text-amber-300" : "text-stone-600"
                    }`}
                  >
                    <path d="M8 0.8C8.35 4.4 11.6 7.65 15.2 8C11.6 8.35 8.35 11.6 8 15.2C7.65 11.6 4.4 8.35 0.8 8C4.4 7.65 7.65 4.4 8 0.8Z" />
                  </svg>
                  <p className="text-[12px] font-medium truncate">
                    <span className="font-semibold">
                      &ldquo;{resolvedSuggestedTask.title}&rdquo;
                    </span>
                    <span className={isDark ? "text-white/65" : "text-stone-500"}>
                      {" · "}
                      {resolvedSuggestedTask.dueDisplay}
                      {resolvedSuggestedTask.recurrence
                        ? ` · ${RECURRENCE_LABELS[resolvedSuggestedTask.recurrence]}`
                        : ""}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={createTaskFromNoteHandler}
                    className={`inline-flex items-center justify-center h-7 px-3 rounded-full text-[11.5px] font-semibold leading-none transition-all active:scale-95 cursor-pointer ${
                      isDark
                        ? "bg-white text-stone-900 hover:bg-stone-100"
                        : "bg-stone-900 text-white hover:bg-stone-800"
                    }`}
                  >
                    Create task
                  </button>
                  <button
                    type="button"
                    onClick={() => gemini.dismissSuggestedTask()}
                    aria-label="Dismiss task suggestion"
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      isDark
                        ? "text-white/55 hover:text-white hover:bg-white/10"
                        : "text-stone-400 hover:text-stone-700 hover:bg-black/[0.06]"
                    }`}
                  >
                    <CloseRounded className="!text-[14px]" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Tag Line */}
        <div
          className={`shrink-0 w-full pt-2 sm:pb-5 transition-[padding] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            mobileViewport.isKeyboardOpen
              ? "pb-2.5"
              : "pb-[max(1rem,env(safe-area-inset-bottom))]"
          } ${isExpanded ? "px-4 sm:px-8" : "px-4 sm:px-6"}`}
        >
            <div
              className={`min-h-[34px] w-full flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t transition-colors ${
                isDark
                  ? "border-white/10 text-white"
                  : "border-black/[0.07] text-stone-800"
              }`}
            >
              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[140px]">
                <span
                  className={`text-xs font-semibold shrink-0 select-none leading-[24px] mr-0.5 ${
                    isDark ? "text-white/60" : "text-stone-500"
                  }`}
                >
                  Tag:
                </span>
                {parseTagList(tag).map((chipTag) => (
                  <span
                    key={chipTag}
                    className={`inline-flex items-center gap-1 h-[24px] pl-2.5 pr-1.5 rounded-full text-[11.5px] font-medium border select-none transition-colors ${
                      isDark
                        ? "bg-white/12 text-white/95 border-white/15"
                        : "bg-black/[0.06] text-stone-800 border-black/[0.08]"
                    }`}
                  >
                    <span className="inline-flex items-center leading-none">{chipTag}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const remaining = parseTagList(tag).filter(
                          (t) => t.toLowerCase() !== chipTag.toLowerCase()
                        );
                        setTag(remaining.join(" "));
                      }}
                      aria-label={`Remove ${chipTag}`}
                      className={`w-3.5 h-3.5 rounded-full inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isDark
                          ? "text-white/60 hover:text-white hover:bg-white/15"
                          : "text-stone-500 hover:text-stone-900 hover:bg-black/10"
                      }`}
                    >
                      <CloseRounded className="!text-[11px] !block" />
                    </button>
                  </span>
                ))}
                <InputBase
                  value={tagDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (/[\s,;]+/.test(val)) {
                      const parts = val.split(/[\s,;]+/);
                      const trailing = parts.pop() ?? "";
                      const completed = parts.filter(Boolean);
                      if (completed.length > 0) {
                        setTag((prev) =>
                          completed.reduce(
                            (acc, item) => appendTagToString(acc, item),
                            prev
                          )
                        );
                      }
                      setTagDraft(trailing);
                    } else {






                      setTagDraft(val);
                    }
                  }}
                  onBlur={() => {
                    if (tagDraft.trim()) {
                      setTag((prev) => appendTagToString(prev, tagDraft.trim()));
                      setTagDraft("");
                    }
                  }}
                  placeholder={parseTagList(tag).length === 0 ? "Add tag..." : ""}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      e.preventDefault();
                      if (tagDraft.trim()) {
                        setTag((prev) => appendTagToString(prev, tagDraft.trim()));
                        setTagDraft("");
                      }
                    } else if (e.key === "Backspace" && !tagDraft) {
                      const current = parseTagList(tag);
                      if (current.length > 0) {
                        e.preventDefault();
                        setTag(current.slice(0, -1).join(" "));
                      }
                    }
                  }}
                  className={`!text-xs !min-w-[72px] flex-1 !p-0 ${
                    isDark
                      ? "!text-white placeholder:!text-white/40"
                      : "!text-stone-800 placeholder:!text-stone-400"
                  }`}
                  inputProps={{
                    className: "!p-0 !m-0 !leading-[24px] !text-xs",
                    style: { padding: 0, margin: 0, lineHeight: "24px" },
                  }}
                />
              </div>

              <TagSuggestionStrip
                suggestions={gemini.suggestions}
                loading={gemini.loading}
                error={gemini.error}
                needsApiKey={gemini.needsApiKey}
                disabled={gemini.disabled}
                tone={isDark ? "dark" : "light"}
                inline
                onSelectTag={(suggested) =>
                  setTag((prev) => appendTagToString(prev, suggested))
                }
                onRefresh={gemini.refresh}
                onOpenSettings={() => setGeminiSettingsOpen(true)}
              />
            </div>
          </div>
      </div>
    </Dialog>

      {/* Fullscreen Scrapbook Canvas */}
      <ScrapbookCanvas
        open={open && scrapbookOpen}
        onClose={() => {
          if (openedAsScrapbook) {
            saveNoteHandler();
          } else {






            setScrapbookOpen(false);
          }
        }}
        onSwitchToNoteView={() => {
          setScrapbookOpen(false);
          setOpenedAsScrapbook(false);
        }}
        title={title}
        onTitleChange={(nextTitle) => setTitle(nextTitle)}
        color={color}
        colors={NOTE_COLORS}
        onColorChange={(nextColor) => setColor(nextColor)}
        isDark={isDark}
        elements={scrapbookElements}
        savedLayout={scrapbookLayout}
        onSaveLayout={(nextLayout) => setScrapbookLayout(nextLayout)}
        onAddElement={handleScrapbookAddElement}
        onUploadImages={processImageFiles}
        onUpdateBlock={handleScrapbookUpdateBlock}
        onDeleteElement={handleScrapbookDeleteElement}
        onDeleteElements={handleScrapbookDeleteElements}
        onDeleteScrapbook={performDeleteNote}
        onOpenImageFullscreen={openFullscreenAt}
      />

      {/* Fullscreen Lightbox / Viewer Modal */}
      <FullscreenImageViewer
        images={images}
        initialIndex={fullscreenIndex}
        open={fullscreenOpen}
        onClose={() => setFullscreenOpen(false)}
        onDeleteImage={handleRemoveImage}
      />

      <GeminiSettingsDialog
        open={geminiSettingsOpen}
        onClose={() => setGeminiSettingsOpen(false)}
      />
    </>
  );
};

export default NoteModal;
