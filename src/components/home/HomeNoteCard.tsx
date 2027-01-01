"use client";

import React, { useMemo, useState } from "react";
import {
  CollectionsOutlined,
  ImageOutlined,
  LinkRounded,
  PushPin,
  PushPinOutlined,
} from "@mui/icons-material";
import { getNoteImages, noteActions, NoteItem } from "@/store/Note";
import { modalActions } from "@/store/Modal";
import { useAppDispatch } from "@/store/Index";
import { formatDateString, formatUserDate } from "@/lib/dateTime";
import { getShortLinkDomain } from "@/lib/links";
import { extractUrlsFromNoteContent } from "@/lib/noteContent";
import { extractScrapbookLayout } from "@/lib/scrapbookLayout";
import { getNoteSurfaceStyle } from "@/lib/notePaper";
import { isDarkHexColor as isDarkColor } from "@/lib/color";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { openNoteWithViewTransition } from "@/lib/noteViewTransition";
import NoteContentRenderer from "@/components/note/NoteContentRenderer";

interface HomeNoteCardProps {
  note: NoteItem;
}

const HomeNoteCard: React.FC<HomeNoteCardProps> = ({ note }) => {
  const dispatch = useAppDispatch();
  const [imageError, setImageError] = useState(false);

  const noteImages = getNoteImages(note);
  const hasCoverImage = noteImages.length > 0 && !imageError;
  const isPhoto = note.type === "photo" || noteImages.length > 0;
  const noteColor = note.color || (isPhoto ? "#d4a373" : "#fbe89d");
  const isDark = isDarkColor(noteColor);

  const { body: contentBody } = useMemo(
    () => extractScrapbookLayout(note.content),
    [note.content]
  );

  const primaryLink = useMemo(() => {
    const urls = extractUrlsFromNoteContent(contentBody);
    if (urls.length === 0) return null;
    return { href: urls[0], domain: getShortLinkDomain(urls[0]) };
  }, [contentBody]);

  const isEdited = Boolean(
    note.updatedAt && (!note.createdAt || note.updatedAt !== note.createdAt)
  );
  const displayDate =
    isEdited && note.updatedAt
      ? formatUserDate(note.updatedAt)
      : note.createdAt
      ? formatUserDate(note.createdAt)
      : formatDateString(note.date || "");

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    triggerHaptic("light");
    const sourceCard = e.currentTarget;
    openNoteWithViewTransition(
      note.id,
      () => {
        dispatch(
          modalActions.showModal({
            data: {
              id: note.id,
              title: note.title,
              content: note.content,
              color: noteColor,
              type: isPhoto ? "photo" : "text",
              photoHeight: note.photoHeight,
              imageUrl: noteImages[0] || null,
              images: noteImages,
              date: note.date,
              time: note.time,
              tag: note.tag,
              pinned: note.pinned,
              createdAt: note.createdAt,
              updatedAt: note.updatedAt,
            },
          })
        );
      },
      sourceCard
    );
  };

  const handleTogglePin = (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic("medium");
    dispatch(noteActions.togglePinNote({ id: note.id }));
  };

  const titleText = note.title?.trim() || "";

  return (
    <div
      role="button"
      tabIndex={0}
      data-note-morph-id={String(note.id)}
      style={getNoteSurfaceStyle(noteColor, 340)}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleClick(e as unknown as React.MouseEvent<HTMLDivElement>);
        }
      }}
      className="group relative h-[160px] w-full min-w-0 rounded-[22px] sm:rounded-[24px] border border-black/[0.06] hover:border-black/[0.12] dark:border-white/[0.09] dark:hover:border-white/[0.18] overflow-hidden flex flex-col cursor-pointer select-none transition-colors duration-200 mori-home-focus-ring"
    >
      {/* Pin button matching Note.tsx */}
      <button
        ref={attachHapticRef}
        type="button"
        onClick={handleTogglePin}
        aria-label={note.pinned ? "Unpin note" : "Pin note"}
        title={note.pinned ? "Unpin note" : "Pin note"}
        className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full items-center justify-center transition-all duration-150 cursor-pointer ${
          hasCoverImage
            ? note.pinned
              ? "flex bg-stone-900/80 border border-white/20 text-white opacity-100 hover:bg-stone-900 backdrop-blur-md"
              : "hidden [@media(hover:hover)]:flex bg-white/85 border border-black/10 text-stone-800 opacity-0 group-hover:opacity-100 hover:bg-white backdrop-blur-md"
            : note.pinned
            ? isDark
              ? "flex bg-white/20 border border-white/25 text-white opacity-100 hover:bg-white/30"
              : "flex bg-black/[0.12] border border-black/[0.1] text-stone-900 opacity-100 hover:bg-black/[0.18]"
            : isDark
            ? "hidden [@media(hover:hover)]:flex bg-white/12 border border-white/15 text-white/90 opacity-0 group-hover:opacity-100 hover:bg-white/22"
            : "hidden [@media(hover:hover)]:flex bg-black/[0.06] border border-black/[0.08] text-stone-700 opacity-0 group-hover:opacity-100 hover:bg-black/[0.12]"
        }`}
      >
        {note.pinned ? (
          <PushPin className="!text-[14px]" />
        ) : (
          <PushPinOutlined className="!text-[14px]" />
        )}
      </button>

      {/* 80px cover thumbnail for image notes */}
      {hasCoverImage && (
        <div className="relative h-[80px] w-full shrink-0 overflow-hidden bg-black/5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={noteImages[0]}
            alt={titleText || "Photo note"}
            onError={() => setImageError(true)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute bottom-2 left-2 w-5 h-5 rounded-full bg-white/90 border border-black/10 text-stone-800 backdrop-blur-md flex items-center justify-center select-none">
            <ImageOutlined className="!text-[12px]" />
          </div>
          {noteImages.length > 1 && (
            <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-md text-white text-[10px] font-semibold flex items-center gap-0.5 select-none border border-white/15">
              <CollectionsOutlined className="!text-[11px]" />
              <span>{noteImages.length}</span>
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div
        className={`flex-1 min-h-0 flex flex-col px-3 sm:px-3.5 overflow-hidden ${
          hasCoverImage ? "pt-2 pb-2" : "pt-3 pb-2.5"
        }`}
      >
        {titleText && (
          <h3
            className={`text-[14px] font-display font-medium leading-snug tracking-[-0.015em] truncate shrink-0 ${
              !hasCoverImage ? "pr-8" : ""
            } ${isDark ? "text-white" : "text-stone-900"}`}
          >
            {titleText}
          </h3>
        )}

        {contentBody && (
          <div
            className={`min-w-0 overflow-hidden ${
              titleText ? "mt-0.5" : !hasCoverImage ? "pr-8" : ""
            } ${hasCoverImage ? "line-clamp-1" : "line-clamp-3"}`}
          >
            <NoteContentRenderer
              content={contentBody}
              isDark={isDark}
              variant="card"
              compactLinks
              className={`text-[12px] font-normal leading-[1.45] ${
                isDark ? "text-white/80" : "text-stone-700"
              }`}
            />
          </div>
        )}

        {/* Footer: short link domain chip + date */}
        <div className="mt-auto pt-1 flex items-center justify-between gap-2 min-w-0 shrink-0">
          {primaryLink ? (
            <a
              href={primaryLink.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              title={primaryLink.domain}
              className={`inline-flex items-center gap-1 px-2 py-[2px] rounded-full border text-[10px] font-semibold leading-tight tracking-tight transition-opacity hover:opacity-80 max-w-[65%] min-w-0 ${
                isDark
                  ? "bg-white/15 border-white/25 text-white/90"
                  : "bg-black/[0.06] border-black/[0.12] text-stone-800"
              }`}
            >
              <LinkRounded className="!text-[11px] shrink-0 opacity-75" />
              <span className="truncate">{primaryLink.domain}</span>
            </a>
          ) : (
            <span />
          )}

          {displayDate && (
            <span
              className={`text-[10px] font-medium whitespace-nowrap shrink-0 ${
                isDark ? "text-white/55" : "text-stone-900/50"
              }`}
            >
              {displayDate}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export default HomeNoteCard;
