"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Add } from "@mui/icons-material";
import { modalActions } from "@/store/Modal";
import {
  noteActions,
  noteHasTag,
  NoteItem,
  getNoteImages,
  sortPinnedNotes,
} from "@/store/Note";
import { usePinnedReorder } from "@/lib/usePinnedReorder";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { MORI_RELOAD_EVENT } from "@/lib/shortcuts";
import {
  extractScrapbookLayout,
  hasScrapbookContent,
  stripScrapbookBlock,
} from "@/lib/scrapbookLayout";
import { useMounted } from "@/lib/useMounted";
import { useAppHydrated } from "@/providers/AppProviders";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { openNoteWithViewTransition } from "@/lib/noteViewTransition";
import NoteModal from "../modal/NoteModal";
import Note from "../note/Note";
import TagChips from "../tags/TagChips";
import NotesSearchAsk from "./NotesSearchAsk";
import GeminiSettingsDialog from "../ai/GeminiSettingsDialog";
import {
  MasonryItemInput,
  useColumnCount,
  useMasonryColumns,
} from "./useMasonryLayout";

type GridItem =
  | (MasonryItemInput & { kind: "new" })
  | (MasonryItemInput & { kind: "empty" })
  | (MasonryItemInput & { kind: "note"; note: NoteItem });

const QUESTION_STARTERS = new Set([
  "what", "when", "where", "who", "whom", "whose", "why", "how", "which",
  "is", "are", "was", "were", "do", "does", "did",
  "can", "could", "will", "would", "should", "may", "might",
  "tell", "summarize", "explain", "list", "show", "find", "give",
]);

/**
 * Returns true when the search input looks like a long phrase or natural-language
 * question meant for Ask AI rather than live substring filtering.
 */
const isQuestionOrLongQuery = (rawQuery: string): boolean => {
  const trimmed = rawQuery.trim();
  if (!trimmed) return false;
  if (trimmed.includes("?")) return true;
  if (trimmed.length >= 36) return true;

  const words = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 5) return true;
  if (words.length >= 4 && QUESTION_STARTERS.has(words[0])) return true;

  return false;
};

const estimateNoteHeight = (note: NoteItem): number => {
  const { body, layout } = extractScrapbookLayout(note.content);
  if (hasScrapbookContent(layout)) {
    return 246;
  }
  const isPhoto = note.type === "photo" || getNoteImages(note).length > 0;
  if (isPhoto) {
    const base = typeof note.photoHeight === "number" ? note.photoHeight : 190;
    const hasText = Boolean(note.title || body);
    return base + (hasText ? 80 : 24);
  }
  const contentLen = body.length;
  const textEstimate = 110 + Math.min(126, Math.floor(contentLen / 3));
  return textEstimate + 24;
};

const NotesList: React.FC = () => {
  const dispatch = useAppDispatch();
  const notes = useAppSelector((state) => state.notes.notes);
  const selectedTag = useAppSelector((state) => state.notes.selectedTag) || "All";
  const mounted = useMounted();
  const isHydrated = useAppHydrated();

  const [searchQuery, setSearchQuery] = useState("");
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);
  const [reloadAnimKey, setReloadAnimKey] = useState(0);

  useEffect(() => {
    const handleReload = () => {
      setReloadAnimKey((k) => k + 1);
    };
    window.addEventListener(MORI_RELOAD_EVENT, handleReload);
    return () => window.removeEventListener(MORI_RELOAD_EVENT, handleReload);
  }, []);

  const addNoteHandler = (sourceEl?: HTMLElement | null) => {
    const defaultTag =
      selectedTag && selectedTag.toLowerCase() !== "all"
        ? `#${selectedTag.toLowerCase()}`
        : undefined;

    openNoteWithViewTransition(
      undefined,
      () => {
        dispatch(
          modalActions.showModal({
            data: {
              title: null,
              content: null,
              color: "#fbe89d",
              type: "text",
              tag: defaultTag,
            },
          })
        );
      },
      sourceEl
    );
  };

  const isSearchFilterActive = useMemo(() => {
    const trimmed = searchQuery.trim();
    return trimmed !== "" && !isQuestionOrLongQuery(trimmed);
  }, [searchQuery]);

  const filteredNotes = useMemo(() => {
    const q = isSearchFilterActive ? searchQuery.trim().toLowerCase() : "";
    return notes.filter((note) => {
      if (!noteHasTag(note.tag, selectedTag)) return false;
      if (!q) return true;
      const haystack = `${note.title || ""} ${stripScrapbookBlock(note.content)} ${note.tag || ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [notes, selectedTag, searchQuery, isSearchFilterActive]);

  const pinnedNotes = useMemo(
    () => sortPinnedNotes(filteredNotes),
    [filteredNotes]
  );

  const otherNotes = useMemo(
    () => filteredNotes.filter((note) => !note.pinned),
    [filteredNotes]
  );

  const allPinnedIds = useMemo(
    () => sortPinnedNotes(notes).map((n) => n.id),
    [notes]
  );

  const { draggingId, dragOverId, getDragProps } = usePinnedReorder({
    allPinnedIds,
    onReorder: (orderedIds) =>
      dispatch(noteActions.reorderPinnedNotes({ orderedIds })),
    enabled: mounted && pinnedNotes.length > 0,
  });

  const showEmptyState =
    mounted &&
    (selectedTag.toLowerCase() !== "all" || isSearchFilterActive) &&
    filteredNotes.length === 0;

  const hasPinnedSection = mounted && pinnedNotes.length > 0;

  const pinnedMasonryItems = useMemo<GridItem[]>(() => {
    if (!hasPinnedSection) return [];
    return pinnedNotes.map((note) => ({
      key: String(note.id),
      kind: "note",
      note,
      estimatedHeight: estimateNoteHeight(note),
    }));
  }, [hasPinnedSection, pinnedNotes]);

  const otherMasonryItems = useMemo<GridItem[]>(() => {
    const items: GridItem[] = [{ key: "__new__", kind: "new", estimatedHeight: 110 }];
    if (showEmptyState) {
      items.push({ key: "__empty__", kind: "empty", estimatedHeight: 110 });
    }
    if (mounted) {
      for (const note of otherNotes) {
        items.push({
          key: String(note.id),
          kind: "note",
          note,
          estimatedHeight: estimateNoteHeight(note),
        });
      }
    }
    return items;
  }, [mounted, showEmptyState, otherNotes]);

  const columnCount = useColumnCount();
  const { columns: pinnedColumns, registerItem: registerPinnedItem } =
    useMasonryColumns(pinnedMasonryItems, columnCount);
  const { columns: otherColumns, registerItem: registerOtherItem } =
    useMasonryColumns(otherMasonryItems, columnCount);

  const renderNewNoteButton = () => (
    <button
      ref={attachHapticRef}
      type="button"
      data-new-note-trigger="true"
      onClick={(e) => {
        triggerHaptic("light");
        addNoteHandler(e.currentTarget);
      }}
      aria-label="Create new note"
      title="New note (N)"
      className="relative w-full min-h-[110px] h-[110px] rounded-[18px] border-[1.5px] border-dashed border-stone-300 dark:border-stone-700 bg-[#ebece5]/60 dark:bg-stone-800/30 hover:bg-[#e4e5dd] dark:hover:bg-stone-800/60 hover:border-stone-400 dark:hover:border-stone-500 transition-colors duration-200 cursor-pointer flex flex-col items-center justify-center group focus:outline-none focus:ring-2 focus:ring-stone-400"
    >
      <span className="w-9 h-9 rounded-full mori-liquid-icon flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
        <Add className="!text-[20px]" />
      </span>
      <span className="text-[12.5px] font-medium text-stone-700 dark:text-stone-300">
        New note
      </span>
      <kbd
        aria-hidden="true"
        className="hidden sm:inline-flex items-center justify-center absolute top-2.5 right-2.5 w-[20px] h-[20px] rounded-md border border-stone-300/80 dark:border-stone-700 bg-white/70 dark:bg-stone-900/60 text-stone-400 dark:text-stone-500 select-none"
      >
        <svg
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className="w-2.5 h-2.5"
        >
          <path
            d="M3.25 9.25V2.75L8.75 9.25V2.75"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </kbd>
    </button>
  );

  const renderMasonryColumns = (
    cols: GridItem[][],
    registerFn: (key: string) => (el: HTMLElement | null) => void,
    isPinnedGroup: boolean
  ) =>
    cols.map((columnItems, colIndex) => (
      <div key={colIndex} className="flex-1 min-w-0 flex flex-col gap-3 sm:gap-4">
        {columnItems.map((item, rowIndex) => {
          if (item.kind === "new") {
            return (
              <div
                key={item.key}
                data-masonry-key={item.key}
                ref={registerFn(item.key)}
              >
                {renderNewNoteButton()}
              </div>
            );
          }

          if (item.kind === "empty") {
            if (!isHydrated) {
              return (
                <div
                  key={item.key}
                  data-masonry-key={item.key}
                  ref={registerFn(item.key)}
                >
                  <div className="w-full min-h-[110px] h-[110px] rounded-[18px] mori-glass-card animate-pulse" />
                </div>
              );
            }
            return (
              <div
                key={item.key}
                data-masonry-key={item.key}
                ref={registerFn(item.key)}
              >
                <div className="w-full min-h-[110px] h-[110px] rounded-[18px] border-[1.5px] border-dashed border-stone-300 dark:border-stone-700 bg-[#ebece5]/60 dark:bg-stone-800/30 px-3 py-2 text-center flex flex-col items-center justify-center">
                  <p className="text-[12.5px] font-medium text-stone-600 dark:text-stone-400 truncate max-w-full px-2">
                    {isSearchFilterActive
                      ? "No matching notes"
                      : `No notes in #${selectedTag.toLowerCase()}`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      dispatch(noteActions.setSelectedTag("All"));
                    }}
                    className="mt-1.5 text-[11.5px] font-semibold text-stone-700 dark:text-stone-300 underline hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
                  >
                    Show all notes
                  </button>
                </div>
              </div>
            );
          }

          const { note } = item;
          const dropDelayMs = Math.min(rowIndex * 80 + colIndex * 45, 700);
          const idStr = String(note.id);
          const isDragging = isPinnedGroup && draggingId === idStr;
          const isDragOver = isPinnedGroup && dragOverId === idStr;
          return (
            <div
              key={item.key}
              data-masonry-key={item.key}
              ref={registerFn(item.key)}
              {...(isPinnedGroup ? getDragProps(note.id) : {})}
              className={`transition-all duration-150 ${
                isDragging ? "opacity-45 scale-[0.97]" : ""
              } ${
                isDragOver
                  ? "ring-2 ring-stone-900/35 dark:ring-white/45 rounded-[24px]"
                  : ""
              }`}
            >
              <div
                key={reloadAnimKey}
                className="animate-mori-card-drop"
                style={{ animationDelay: `${dropDelayMs}ms` }}
              >
                <Note
                  id={note.id}
                  title={note.title}
                  content={note.content}
                  color={note.color}
                  type={note.type}
                  photoHeight={note.photoHeight}
                  imageUrl={note.imageUrl}
                  images={note.images}
                  date={note.date}
                  time={note.time}
                  tag={note.tag}
                  pinned={note.pinned}
                  createdAt={note.createdAt}
                  updatedAt={note.updatedAt}
                />
              </div>
            </div>
          );
        })}
      </div>
    ));

  return (
    <div className="relative min-h-[calc(100vh-80px)] max-w-[1280px] mx-auto px-5 sm:px-6 lg:px-8 pt-3 sm:pt-0 pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {/* Search & Ask AI Bar */}
      <NotesSearchAsk
        query={searchQuery}
        onQueryChange={setSearchQuery}
        notes={notes}
        onOpenGeminiSettings={() => setGeminiSettingsOpen(true)}
      />

      {/* Tag Navigation Chips */}
      <TagChips />

      {!mounted ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
          {renderNewNoteButton()}
        </div>
      ) : hasPinnedSection ? (
        <>
          <section aria-label="Pinned notes" className="mb-8">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500 dark:text-stone-400 mb-3">
              Pinned
            </h2>
            <div className="flex items-start gap-3 sm:gap-4">
              {renderMasonryColumns(pinnedColumns, registerPinnedItem, true)}
            </div>
          </section>

          <section aria-label="Other notes">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-stone-500 dark:text-stone-400 mb-3">
              Others
            </h2>
            <div className="flex items-start gap-3 sm:gap-4">
              {renderMasonryColumns(otherColumns, registerOtherItem, false)}
            </div>
          </section>
        </>
      ) : (
        <div className="flex items-start gap-3 sm:gap-4">
          {renderMasonryColumns(otherColumns, registerOtherItem, false)}
        </div>
      )}

      <NoteModal />
      <GeminiSettingsDialog
        open={geminiSettingsOpen}
        onClose={() => setGeminiSettingsOpen(false)}
      />
    </div>
  );
};

export default NotesList;