"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  IconButton,
  InputBase,
  Tooltip,
} from "@mui/material";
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
import DialogTransition from "./DialogTransition";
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
  extractUrlsFromNoteContent,
  NoteBlock,
  parseContentToBlocks,
  serializeBlocksToContent,
} from "@/lib/noteContent";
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
import { useMounted } from "@/lib/useMounted";

// Unified pastel sticker palette inspired by Minded
export const NOTE_COLORS = [
  "#fbe89d", // butter yellow
  "#cbe5fa", // sky blue
  "#c4f99b", // lime mint
  "#dec8fa", // soft lavender
  "#fcbdf0", // bubblegum pink
  "#ffd6ba", // warm apricot
  "#b8f2e6", // aqua mint
  "#f8c8dc", // rose blush
  "#e2e8f0", // cloud gray
  "#d4a373", // warm kraft
  "#ffffff", // crisp paper white
  "#1c1917", // obsidian black
];

// Helper to determine if a hex color is dark, for adaptive high-contrast styling
const isDarkColor = (hexColor?: string): boolean => {
  if (!hexColor) return false;
  const hex = hexColor.replace("#", "");
  let r = 0;
  let g = 0;
  let b = 0;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length >= 6) {
    r = parseInt(hex.substring(0, 2), 16);
    g = parseInt(hex.substring(2, 4), 16);
    b = parseInt(hex.substring(4, 6), 16);
  }
  const luminance = (r * 299 + g * 587 + b * 114) / 1000;
  return luminance < 155;
};



const DEFAULT_MODAL_WIDTH = 680;
const DEFAULT_MODAL_HEIGHT = 650;
const MAXIMIZE_SNAP_THRESHOLD = 8;

type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const RESIZE_CURSORS: Record<ResizeEdge, string> = {
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  nw: "nwse-resize",
  se: "nwse-resize",
};

function getExpandedModalBounds() {
  if (typeof window === "undefined") {
    return { maxWidth: 1200, maxHeight: 800 };
  }
  const marginX = Math.min(80, Math.max(16, window.innerWidth * 0.04));
  const marginY = Math.min(64, Math.max(16, window.innerHeight * 0.04));
  return {
    maxWidth: Math.floor(window.innerWidth - marginX),
    maxHeight: Math.floor(window.innerHeight - marginY),
  };
}

const DEFAULT_NOTE_TIMES: Record<string, string> = {
  "n-product-sync": "10:30 AM",
  "n-living-room": "8:15 PM",
  "n-reading-list": "2:45 PM",
  "n-saputara": "11:20 AM",
  "n-gym-plan": "6:50 AM",
  "n-masala-chai": "5:15 PM",
  "n-app-ideas": "9:40 PM",
  "n-gift-ideas": "4:10 PM",
  "n-desk-setup": "1:25 PM",
  "n-poha": "9:00 AM",
  "n-q4-goals": "3:30 PM",
  "n-goa": "7:00 PM",
  "n-archived-memories": "2:15 PM",
};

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
  const latestDragSizeRef = useRef<{ width: number; height: number } | null>(
    null
  );
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const [formatState, setFormatState] =
    useState<ActiveFormatState>(DEFAULT_FORMAT_STATE);
  const [openFormatMenu, setOpenFormatMenu] = useState<
    "aa" | "highlight" | "color" | "insert" | null
  >(null);
  const savedRangeRef = useRef<Range | null>(null);
  const formatBarRef = useRef<HTMLDivElement | null>(null);
  const insertMenuRef = useRef<HTMLDivElement | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [fullscreenIndex, setFullscreenIndex] = useState(0);
  const [imageWarning, setImageWarning] = useState<string>("");
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const activeNoteIdRef = useRef<string | number | undefined>(undefined);
  const lastSavedSnapshotRef = useRef<string>("");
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
    const initialContent = data.content || "";
    setContent(initialContent);
    setBlocks(parseContentToBlocks(initialContent));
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
      lastSavedSnapshotRef.current = JSON.stringify({
        title: (data.title || "").trim() || null,
        content: (data.content || "").trim() || null,
        color: data.color || NOTE_COLORS[0],
        type: isPhoto ? "photo" : "text",
        images: existingImages.filter(Boolean).slice(0, MAX_IMAGES_PER_NOTE),
        tag: parsedInitialTag.length > 0 ? parsedInitialTag.join(" ") : undefined,
        pinned: Boolean(data.pinned),
      });
    } else {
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
      color,
      type,
      images,
      tag,
      pinned,
      noteDate,
      noteTime,
      data,
    };
  }, [open, title, content, color, type, images, tag, pinned, noteDate, noteTime, data]);

  const persistCurrentNote = () => {
    const cur = latestNoteStateRef.current;
    if (!cur.open) return;

    const finalTitle = cur.title.trim() || null;
    const finalContent = cur.content.trim() || null;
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

    if (activeNoteIdRef.current === undefined) {
      const newId = generateUuid();
      const now = Date.now();
      activeNoteIdRef.current = newId;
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
          updatedAt: Date.now(),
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
  }, [open, title, content, color, type, images, tag, pinned, noteDate, noteTime]);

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
    persistCurrentNote();
    dispatch(modalActions.hideModal());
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

  const deleteNoteHandler = () => {
    if (!confirmDelete) {
      triggerHaptic("warning");
      setConfirmDelete(true);
      return;
    }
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

  const handleNextInput = () => {
    blockEditorRef.current?.focusFirst();
  };

  const handleBlocksChange = (nextBlocks: NoteBlock[]) => {
    setBlocks(nextBlocks);
    setContent(serializeBlocksToContent(nextBlocks));
  };

  const handleResizePointerDown = (
    edge: ResizeEdge,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (isExpanded || e.button !== 0) return;

    const { maxWidth, maxHeight } = getExpandedModalBounds();
    const canResizeWidth = maxWidth > DEFAULT_MODAL_WIDTH + MAXIMIZE_SNAP_THRESHOLD + 4;
    const canResizeHeight = maxHeight > DEFAULT_MODAL_HEIGHT + MAXIMIZE_SNAP_THRESHOLD + 4;
    const hasHorizontal = edge.includes("e") || edge.includes("w");
    const hasVertical = edge.includes("n") || edge.includes("s");

    if ((hasHorizontal && !canResizeWidth) || (hasVertical && !canResizeHeight)) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const paperRect =
      modalContainerRef.current?.parentElement?.getBoundingClientRect();
    const startWidth = Math.max(
      DEFAULT_MODAL_WIDTH,
      Math.round(
        paperRect?.width ?? modalSize?.width ?? DEFAULT_MODAL_WIDTH
      )
    );
    const startHeight = Math.max(
      DEFAULT_MODAL_HEIGHT,
      Math.round(
        paperRect?.height ?? modalSize?.height ?? DEFAULT_MODAL_HEIGHT
      )
    );
    const startX = e.clientX;
    const startY = e.clientY;

    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = RESIZE_CURSORS[edge];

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

      // Modal is centered by Dialog flex layout, so 2x delta keeps the dragged edge under the cursor
      let rawWidth = startWidth;
      if (edge.includes("e")) rawWidth = startWidth + dx * 2;
      else if (edge.includes("w")) rawWidth = startWidth - dx * 2;

      let rawHeight = startHeight;
      if (edge.includes("s")) rawHeight = startHeight + dy * 2;
      else if (edge.includes("n")) rawHeight = startHeight - dy * 2;

      const hitMaxWidth =
        hasHorizontal &&
        bounds.maxWidth > DEFAULT_MODAL_WIDTH + MAXIMIZE_SNAP_THRESHOLD + 4 &&
        rawWidth >= bounds.maxWidth - MAXIMIZE_SNAP_THRESHOLD;
      const hitMaxHeight =
        hasVertical &&
        bounds.maxHeight > DEFAULT_MODAL_HEIGHT + MAXIMIZE_SNAP_THRESHOLD + 4 &&
        rawHeight >= bounds.maxHeight - MAXIMIZE_SNAP_THRESHOLD;

      if (hitMaxWidth || hitMaxHeight) {
        cleanup();
        latestDragSizeRef.current = null;
        setDragSize(null);
        setIsResizing(false);
        setIsExpanded(true);
        dispatch(modalActions.setAlwaysOpenFullscreen(true));
        return;
      }

      const maxAllowedWidth = Math.max(
        DEFAULT_MODAL_WIDTH,
        bounds.maxWidth - MAXIMIZE_SNAP_THRESHOLD - 1
      );
      const maxAllowedHeight = Math.max(
        DEFAULT_MODAL_HEIGHT,
        bounds.maxHeight - MAXIMIZE_SNAP_THRESHOLD - 1
      );

      const nextWidth = hasHorizontal
        ? Math.round(
            Math.max(DEFAULT_MODAL_WIDTH, Math.min(rawWidth, maxAllowedWidth))
          )
        : startWidth;
      const nextHeight = hasVertical
        ? Math.round(
            Math.max(DEFAULT_MODAL_HEIGHT, Math.min(rawHeight, maxAllowedHeight))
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

  if (!mounted) {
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

  return (
    <>
      <Dialog
      open={open}
      onClose={saveNoteHandler}
      scroll="paper"
      maxWidth={false}
      TransitionComponent={DialogTransition}
      PaperProps={{
        style: {
          backgroundColor: color,
          width: isExpanded
            ? "calc(100vw - clamp(1rem, 4vw, 5rem))"
            : `min(${activeWidth}px, calc(100vw - 1.25rem))`,
          maxWidth: "100vw",
          height: isExpanded
            ? "calc(100dvh - clamp(1rem, 4dvh, 4rem))"
            : `min(${activeHeight}px, calc(100dvh - 1.5rem))`,
          maxHeight: "calc(100dvh - 1rem)",
          margin: 0,
          transition: isResizing
            ? "background-color 0.25s ease-in-out"
            : "background-color 0.25s ease-in-out, width 0.42s cubic-bezier(0.22, 1, 0.36, 1), height 0.42s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.42s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.42s cubic-bezier(0.22, 1, 0.36, 1)",
        },
        className: `overflow-hidden border border-black/10 dark:border-white/10 relative ${
          isExpanded
            ? "!rounded-[24px] shadow-[0_32px_80px_-16px_rgba(0,0,0,0.42)]"
            : "!rounded-[28px] shadow-[0_25px_60px_-15px_rgba(0,0,0,0.35)]"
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
        {/* Resize handles (edges and corners) when not maximized */}
        {!isExpanded && (
          <>
            <div
              onPointerDown={(e) => handleResizePointerDown("n", e)}
              aria-hidden="true"
              className="hidden sm:block absolute top-0 left-3.5 right-3.5 h-1.5 z-30 cursor-ns-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("s", e)}
              aria-hidden="true"
              className="hidden sm:block absolute bottom-0 left-3.5 right-3.5 h-1.5 z-30 cursor-ns-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("w", e)}
              aria-hidden="true"
              className="hidden sm:block absolute left-0 top-3.5 bottom-3.5 w-1.5 z-30 cursor-ew-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("e", e)}
              aria-hidden="true"
              className="hidden sm:block absolute right-0 top-3.5 bottom-3.5 w-1.5 z-30 cursor-ew-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("nw", e)}
              aria-hidden="true"
              className="hidden sm:block absolute top-0 left-0 w-3.5 h-3.5 z-30 cursor-nwse-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("ne", e)}
              aria-hidden="true"
              className="hidden sm:block absolute top-0 right-0 w-3.5 h-3.5 z-30 cursor-nesw-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("sw", e)}
              aria-hidden="true"
              className="hidden sm:block absolute bottom-0 left-0 w-3.5 h-3.5 z-30 cursor-nesw-resize touch-none"
            />
            <div
              onPointerDown={(e) => handleResizePointerDown("se", e)}
              aria-hidden="true"
              className="hidden sm:block group absolute bottom-0 right-0 w-4 h-4 z-30 cursor-nwse-resize touch-none"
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
          </>
        )}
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

        {/* Top Bar Header with Frosted Glass Floating Pills */}
        <div className="flex items-center justify-between px-3.5 sm:px-6 pt-4 sm:pt-5 pb-2.5 gap-1.5 sm:gap-2">
          {/* Left Pills: Formatting Controls (Apple Notes / Notion style) */}
          <div
            ref={formatBarRef}
            onMouseDown={(e) => e.preventDefault()}
            className="flex items-center gap-1.5 sm:gap-2 relative"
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
                className={`h-8 w-8 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full backdrop-blur-md flex items-center justify-center border transition-all select-none cursor-pointer ${
                  openFormatMenu === "aa" ||
                  formatState.heading !== "body" ||
                  formatState.fontSize !== "base"
                    ? isDark
                      ? "bg-white text-stone-900 border-white shadow-sm"
                      : "bg-stone-900 text-white border-stone-900 shadow-sm"
                    : isDark
                    ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                    : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
                }`}
              >
                <span className="text-[13.5px] font-semibold tracking-tight leading-none">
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
              className={`hidden sm:flex h-[34px] w-[34px] shrink-0 rounded-full backdrop-blur-md items-center justify-center border transition-all select-none cursor-pointer ${
                formatState.bold
                  ? isDark
                    ? "bg-white text-stone-900 border-white shadow-sm"
                    : "bg-stone-900 text-white border-stone-900 shadow-sm"
                  : isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
              }`}
            >
              <span className="text-[14px] font-extrabold leading-none">B</span>
            </button>

            <button
              type="button"
              onClick={() => blockEditorRef.current?.toggleItalic()}
              aria-label="Italic"
              title="Italic (Ctrl+I)"
              className={`hidden sm:flex h-[34px] w-[34px] shrink-0 rounded-full backdrop-blur-md items-center justify-center border transition-all select-none cursor-pointer ${
                formatState.italic
                  ? isDark
                    ? "bg-white text-stone-900 border-white shadow-sm"
                    : "bg-stone-900 text-white border-stone-900 shadow-sm"
                  : isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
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
                className={`h-[34px] w-[34px] shrink-0 rounded-full backdrop-blur-md flex flex-col items-center justify-center border transition-all select-none cursor-pointer ${
                  formatState.highlight !== "none" ||
                  openFormatMenu === "highlight"
                    ? isDark
                      ? "bg-white/25 border-white/40 text-white"
                      : "bg-black/[0.12] border-black/20 text-stone-900"
                    : isDark
                    ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                    : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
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
                  style={{ backgroundColor: color }}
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
                className={`h-[34px] w-[34px] shrink-0 rounded-full backdrop-blur-md flex flex-col items-center justify-center border transition-all select-none cursor-pointer ${
                  formatState.fontColor !== "default" ||
                  openFormatMenu === "color"
                    ? isDark
                      ? "bg-white/25 border-white/40 text-white"
                      : "bg-black/[0.12] border-black/20 text-stone-900"
                    : isDark
                    ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                    : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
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
                  style={{ backgroundColor: color }}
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

          {/* Right Pill: Insert block, Photo toggle, Expand, Pin toggle, Color pill, Delete & Close */}
          <div className="flex items-center gap-1 sm:gap-2">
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
                title="Insert todo list, code block, or table"
                className={`h-8 w-8 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full backdrop-blur-md flex items-center justify-center border transition-all select-none cursor-pointer ${
                  openFormatMenu === "insert"
                    ? isDark
                      ? "bg-white text-stone-900 border-white shadow-sm"
                      : "bg-stone-900 text-white border-stone-900 shadow-sm"
                    : isDark
                    ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                    : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
                }`}
              >
                <span
                  className={`inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    openFormatMenu === "insert" ? "rotate-45" : "rotate-0"
                  }`}
                >
                  <AddRounded className="!text-[19px]" />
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
                </div>
              </div>
            </div>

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
              className={`h-8 w-8 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full backdrop-blur-md items-center justify-center border transition-all select-none cursor-pointer ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                type === "photo"
                  ? isDark
                    ? "bg-white text-stone-900 border-white shadow-sm"
                    : "bg-stone-900 text-white border-stone-900 shadow-sm"
                  : isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
              }`}
            >
              <ImageOutlined className="!text-[16px]" />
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
              className={`h-8 w-8 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full backdrop-blur-md items-center justify-center border transition-all duration-200 active:scale-90 select-none cursor-pointer ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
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
              className={`h-8 sm:h-[34px] shrink-0 rounded-full backdrop-blur-md items-center justify-center border transition-all select-none cursor-pointer disabled:opacity-35 disabled:pointer-events-none ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                taskCreated
                  ? "px-2.5 gap-1 bg-emerald-600 border-emerald-600 text-white shadow-sm"
                  : isDark
                  ? "w-8 sm:w-[34px] bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "w-8 sm:w-[34px] bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
              }`}
            >
              {taskCreated ? (
                <>
                  <CheckRounded className="!text-[15px]" />
                  <span className="text-[11px] font-semibold whitespace-nowrap hidden sm:inline">
                    Added
                  </span>
                </>
              ) : (
                <svg
                  viewBox="0 0 16 16"
                  className="w-4 h-4 block shrink-0"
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
              className={`h-8 w-8 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full backdrop-blur-md items-center justify-center border transition-all select-none cursor-pointer ${
                confirmDelete ? "hidden sm:flex" : "flex"
              } ${
                pinned
                  ? isDark
                    ? "bg-white text-stone-900 border-white shadow-sm"
                    : "bg-stone-900 text-white border-stone-900 shadow-sm"
                  : isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
              }`}
            >
              {pinned ? (
                <PushPinRounded className="!text-[16px]" />
              ) : (
                <PushPinOutlined className="!text-[16px]" />
              )}
            </button>

            <div
              className={`relative items-center ${
                confirmDelete ? "hidden sm:flex" : "flex"
              }`}
              onMouseEnter={() => setIsColorExpanded(true)}
              onMouseLeave={() => setIsColorExpanded(false)}
            >
            <button
              type="button"
              onClick={() => setIsColorExpanded(!isColorExpanded)}
              aria-label="Change note color"
              className={`h-8 sm:h-[34px] px-1.5 sm:px-2.5 shrink-0 rounded-full backdrop-blur-md flex items-center gap-0.5 sm:gap-1.5 border transition-all select-none ${
                isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/20"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.09]"
              }`}
            >
              <div
                style={{ backgroundColor: color }}
                className="w-4 h-4 sm:w-5 sm:h-5 rounded-full border border-black/25 dark:border-white/30 shadow-sm flex-shrink-0"
              />
              <ExpandMoreRounded
                className={`!text-[15px] sm:!text-[17px] opacity-60 transition-transform duration-200 ${
                  isColorExpanded ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* Floating Color Palette Card - Smooth Animated 2x6 Grid */}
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
                {/* 2 Rows x 6 Columns Color Grid */}
                <div className="grid grid-cols-6 gap-2">
                  {NOTE_COLORS.map((c) => {
                    const isDotDark = isDarkColor(c);
                    const isSelected = color === c;
                    return (
                      <button
                        key={c}
                        ref={attachHapticRef}
                        type="button"
                        onClick={() => {
                          triggerHaptic("light");
                          setColor(c);
                        }}
                        style={{ backgroundColor: c }}
                        aria-label={`Select color ${c}`}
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
              className={`h-8 sm:h-[34px] shrink-0 rounded-full backdrop-blur-md flex items-center justify-center border transition-all select-none cursor-pointer ${
                confirmDelete
                  ? "px-2.5 gap-1 bg-red-500 border-red-500 text-white shadow-sm"
                  : isDark
                  ? "w-8 sm:w-[34px] bg-white/15 border-white/20 text-white/85 hover:bg-red-500/25 hover:border-red-400/40 hover:text-red-200"
                  : "w-8 sm:w-[34px] bg-black/[0.06] border-black/10 text-stone-700 hover:bg-red-500/10 hover:border-red-500/25 hover:text-red-600"
              }`}
            >
              <DeleteOutlineRounded className="!text-[17px]" />
              {confirmDelete && (
                <span className="text-[11px] font-semibold whitespace-nowrap">Delete?</span>
              )}
            </button>

            <button
              type="button"
              onClick={saveNoteHandler}
              aria-label="Save and close"
              title="Done"
              className={`h-8 w-8 sm:h-[34px] sm:w-[34px] shrink-0 rounded-full backdrop-blur-md flex items-center justify-center border transition-all select-none cursor-pointer ${
                isDark
                  ? "bg-white/15 border-white/20 text-white hover:bg-white/25"
                  : "bg-black/[0.06] border-black/10 text-stone-800 hover:bg-black/[0.12]"
              }`}
            >
              <CloseRounded className="!text-[18px]" />
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <DialogContent
          className={`flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col space-y-3 !bg-transparent w-full transition-[padding] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isExpanded ? "!px-4 sm:!px-8 !pt-4 !pb-6" : "!px-4 sm:!px-6 !pt-3 !pb-5"
          }`}
        >
          {/* Photo Section with smooth height, opacity and slide animation */}
          <div
            className={`shrink-0 transition-all duration-300 ease-in-out overflow-hidden ${
              type === "photo"
                ? "max-h-[460px] opacity-100 translate-y-0"
                : "max-h-0 opacity-0 -translate-y-2 pointer-events-none"
            }`}
          >
            <div className="space-y-2 pb-1">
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
                  {/* Gallery Subheader Bar */}
                  <div className="flex items-center justify-between px-0.5 text-xs">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-semibold ${
                          isDark ? "text-white/90" : "text-stone-800"
                        }`}
                      >
                        Photos
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          isDark
                            ? "bg-white/15 text-white/90"
                            : "bg-black/10 text-stone-700"
                        }`}
                      >
                        {images.length} / {MAX_IMAGES_PER_NOTE}
                      </span>
                      <span
                        className={`text-[11px] hidden sm:inline ${
                          isDark ? "text-white/50" : "text-stone-500"
                        }`}
                      >
                        · Click photo to view full screen
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {images.length < MAX_IMAGES_PER_NOTE && (
                        <>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className={`h-6 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              isDark
                                ? "bg-white/15 hover:bg-white/25 text-white"
                                : "bg-black/10 hover:bg-black/15 text-stone-800"
                            }`}
                          >
                            <AddPhotoAlternateOutlined className="!text-[13px]" />
                            <span>Add</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowUrlInput(!showUrlInput)}
                            className={`h-6 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              isDark
                                ? "bg-white/10 hover:bg-white/20 text-white/80"
                                : "bg-black/5 hover:bg-black/10 text-stone-700"
                            }`}
                          >
                            <LinkOutlined className="!text-[13px]" />
                            <span>URL</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (images.length > 0) {
                            void deleteFromImageKit(images);
                          }
                          setImages([]);
                        }}
                        className={`h-6 px-2 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                          isDark
                            ? "text-red-300 hover:bg-red-500/20"
                            : "text-red-600 hover:bg-red-500/10"
                        }`}
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {/* Optional URL Input */}
                  {showUrlInput && images.length < MAX_IMAGES_PER_NOTE && (
                    <div className="flex items-center gap-2 pt-0.5 pb-1">
                      <InputBase
                        value={urlInputValue}
                        onChange={(e) => setUrlInputValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddUrl();
                          }
                        }}
                        placeholder="Paste image link and press Enter..."
                        className={`!w-full !text-base sm:!text-xs !rounded-xl !px-3 !py-1.5 border transition-all ${
                          isDark
                            ? "!bg-black/20 !text-white border-white/20 placeholder:!text-white/50"
                            : "!bg-black/[0.04] !text-stone-900 border-black/10 placeholder:!text-stone-500"
                        }`}
                      />
                      <button
                        type="button"
                        onClick={handleAddUrl}
                        className={`h-7 px-3 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          isDark
                            ? "bg-white text-stone-900 hover:bg-white/90"
                            : "bg-stone-900 text-white hover:bg-stone-800"
                        }`}
                      >
                        Add
                      </button>
                    </div>
                  )}

                  {/* Multi-Photo Grid */}
                  {images.length === 1 ? (
                    /* Single Photo Featured Hero View with Click-to-Fullscreen */
                    <div
                      onClick={() => openFullscreenAt(0)}
                      className="relative w-full rounded-2xl overflow-hidden border border-black/10 shadow-sm group cursor-pointer"
                    >
                      <div className="max-h-[240px] w-full overflow-hidden flex items-center justify-center bg-black/10">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={images[0]}
                          alt="Note photo preview"
                          className="w-full h-full object-cover max-h-[240px] transition-transform duration-300 group-hover:scale-102"
                        />
                      </div>

                      {/* Hover Fullscreen Indicator */}
                      <div className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center gap-1.5 text-white transition-opacity duration-200 backdrop-blur-[1px]">
                        <ZoomIn className="!text-2xl" />
                        <span className="text-xs font-semibold drop-shadow-sm">
                          Click to view full screen
                        </span>
                      </div>

                      {/* Photo circle badge */}
                      <div className="absolute bottom-3 left-3 w-7 h-7 rounded-full bg-white/95 dark:bg-stone-900/90 backdrop-blur-md flex items-center justify-center shadow-md border border-black/5 select-none pointer-events-none">
                        <ImageOutlined className="!text-[15px] text-stone-800 dark:text-stone-100" />
                      </div>

                      {/* Actions overlay */}
                      <div
                        className="absolute top-3 right-3 flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="h-7 px-3 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-md text-xs font-medium flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                        >
                          <FolderOpenOutlined className="!text-[14px]" />
                          <span>Change</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(0)}
                          className="w-7 h-7 rounded-full bg-black/60 hover:bg-red-600 text-white backdrop-blur-md flex items-center justify-center shadow-sm transition-colors cursor-pointer"
                          title="Remove photo"
                          aria-label="Remove photo"
                        >
                          <CloseRounded className="!text-[14px]" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* 2 to 10 Photos Grid with Individual Fullscreen & Remove */
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-[270px] overflow-y-auto p-0.5 pr-1 no-scrollbar">
                      {images.map((img, idx) => (
                        <div
                          key={idx}
                          onClick={() => openFullscreenAt(idx)}
                          className="relative h-24 sm:h-28 rounded-xl overflow-hidden group cursor-pointer border border-black/10 dark:border-white/10 shadow-xs hover:shadow-md transition-all bg-black/10"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={img}
                            alt={`Photo ${idx + 1}`}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />

                          {/* Cover Badge for First Image */}
                          {idx === 0 && (
                            <span className="absolute top-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded-md bg-stone-900/80 text-white text-[10px] font-semibold backdrop-blur-xs select-none">
                              Cover
                            </span>
                          )}

                          {/* Image Index Indicator */}
                          <span className="absolute bottom-1.5 left-1.5 z-10 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-medium backdrop-blur-xs select-none">
                            {idx + 1}
                          </span>

                          {/* Hover View Fullscreen Overlay */}
                          <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity duration-200 backdrop-blur-[1px]">
                            <div className="flex flex-col items-center">
                              <ZoomIn className="!text-[22px]" />
                              <span className="text-[10px] font-medium tracking-tight">
                                Full screen
                              </span>
                            </div>
                          </div>

                          {/* Remove Single Photo Button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveImage(idx);
                            }}
                            className="absolute top-1.5 right-1.5 z-20 w-6 h-6 rounded-full bg-black/70 hover:bg-red-600 text-white flex items-center justify-center shadow-sm opacity-0 group-hover:opacity-100 transition-all duration-150 cursor-pointer"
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
                          className={`h-24 sm:h-28 rounded-xl border-2 border-dashed flex flex-col items-center justify-center p-2 text-center transition-all cursor-pointer ${
                            isDark
                              ? "border-white/20 bg-white/5 hover:bg-white/10 text-white/80 hover:text-white"
                              : "border-black/15 bg-black/[0.03] hover:bg-black/[0.06] text-stone-700 hover:text-stone-900"
                          }`}
                        >
                          <AddPhotoAlternateOutlined className="!text-xl mb-1 opacity-70" />
                          <span className="text-[11px] font-semibold leading-tight">
                            Add photo
                          </span>
                          <span className="text-[10px] opacity-60 mt-0.5">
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
          <div className="pt-1">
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
              className={`!w-full !text-2xl sm:!text-[26px] !font-display !font-bold !tracking-tight ${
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
          className={`w-full pt-2 pb-4 sm:pb-5 transition-[padding] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isExpanded ? "px-4 sm:px-8" : "px-4 sm:px-6"
          }`}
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
