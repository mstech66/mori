"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ImageOutlined,
  CollectionsOutlined,
  PushPin,
  PushPinOutlined,
} from "@mui/icons-material";
import { modalActions } from "@/store/Modal";
import { noteActions, getNoteImages } from "@/store/Note";
import { useAppDispatch } from "@/store/Index";
import {
  formatDateString,
  formatTimeString,
  formatUserDate,
  formatUserTime,
} from "@/lib/dateTime";
import NoteContentRenderer from "./NoteContentRenderer";
import LinkPreviewList from "./LinkPreviewList";
import { extractUrlsFromNoteContent } from "@/lib/noteContent";
import {
  extractScrapbookLayout,
  hasScrapbookContent,
  stripScrapbookBlock,
} from "@/lib/scrapbookLayout";
import ScrapbookCardPreview from "./ScrapbookCardPreview";
import { useDismissedLinkPreviews } from "@/lib/linkPreview";
import {
  attachHapticRef,
  mergeRefs,
  triggerHaptic,
  useHapticRef,
} from "@/lib/haptics";
import { openNoteWithViewTransition } from "@/lib/noteViewTransition";
import { getNoteSurfaceStyle } from "@/lib/notePaper";

export interface NoteProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "id" | "title" | "content"> {
  id: string | number;
  title: string | null;
  content: string | null;
  color?: string;
  type?: "text" | "photo";
  photoHeight?: number | string;
  imageUrl?: string | null;
  images?: string[];
  date?: string;
  time?: string;
  tag?: string;
  pinned?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

// Helper to compute HSL tonal chip styles matching the note card's own hue
const getTonalChipStyle = (
  hexColor: string,
  isDark: boolean
): React.CSSProperties => {
  const hex = hexColor.replace("#", "");
  let r = 251;
  let g = 232;
  let b = 157;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length >= 6) {
    r = parseInt(hex.substring(0, 2), 16);
    g = parseInt(hex.substring(2, 4), 16);
    b = parseInt(hex.substring(4, 6), 16);
  }

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  const satPct = Math.round(s * 100);
  const lightPct = Math.round(l * 100);
  const hue = Math.round(h);

  if (isDark) {
    if (satPct < 12) {
      return {
        backgroundColor: "rgba(255, 255, 255, 0.11)",
        borderColor: "rgba(255, 255, 255, 0.24)",
        color: "#f4f4f5",
      };
    }
    const chipSat = Math.min(95, satPct + 15);
    return {
      backgroundColor: `hsla(${hue}, ${chipSat}%, 88%, 0.18)`,
      borderColor: `hsla(${hue}, ${chipSat}%, 88%, 0.42)`,
      color: `hsl(${hue}, ${chipSat}%, 92%)`,
    };
  }

  if (satPct < 10) {
    return {
      backgroundColor: "rgba(28, 25, 23, 0.07)",
      borderColor: "rgba(28, 25, 23, 0.18)",
      color: "#292524",
    };
  }

  const chipSat = Math.min(100, satPct + 10);
  const tintLight = Math.max(25, lightPct - 35);
  const borderLight = Math.max(22, lightPct - 40);
  return {
    backgroundColor: `hsla(${hue}, ${chipSat}%, ${tintLight}%, 0.16)`,
    borderColor: `hsla(${hue}, ${chipSat}%, ${borderLight}%, 0.38)`,
    color: `hsl(${hue}, ${Math.min(100, satPct + 14)}%, 26%)`,
  };
};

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

const Note = React.forwardRef<HTMLDivElement, NoteProps>(
  (
    {
      id,
      title,
      content,
      color,
      type = "text",
      photoHeight,
      imageUrl,
      images,
      date,
      time,
      tag,
      pinned = false,
      createdAt,
      updatedAt,
      className,
      ...props
    },
    ref
  ) => {
    const dispatch = useAppDispatch();
    const cardHapticRef = useHapticRef<HTMLDivElement>();
    const [imageError, setImageError] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);
    const [isContentOverflowing, setIsContentOverflowing] = useState(false);
    const [isOverflowingAtBleedBlock, setIsOverflowingAtBleedBlock] = useState(false);

    useEffect(() => {
      const el = contentRef.current;
      if (!el) return;
      const checkOverflow = () => {
        const overflowing = el.scrollHeight > el.clientHeight + 2;
        setIsContentOverflowing(overflowing);
        if (overflowing) {
          const elRect = el.getBoundingClientRect();
          const bottomY = elRect.bottom - 4;
          const hasBleedAtBottom = Array.from(
            el.querySelectorAll("pre, table")
          ).some((node) => {
            const r = node.getBoundingClientRect();
            return r.top <= bottomY && r.bottom >= bottomY;
          });
          setIsOverflowingAtBleedBlock(hasBleedAtBottom);
        } else {
          setIsOverflowingAtBleedBlock(false);
        }
      };
      checkOverflow();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(checkOverflow);
      observer.observe(el);
      return () => observer.disconnect();
    }, [content, title]);

    const noteImages = getNoteImages({ images, imageUrl });
    const scrapbookParsed = useMemo(
      () => extractScrapbookLayout(content),
      [content]
    );
    const isScrapbook = hasScrapbookContent(scrapbookParsed.layout);
    const isPhoto = type === "photo" || noteImages.length > 0;
    const defaultColor = isPhoto && !isScrapbook ? "#d4a373" : "#fbe89d";
    const noteColor = color || defaultColor;
    const isDark = isDarkColor(noteColor);

    const extractedUrls = useMemo(
      () => extractUrlsFromNoteContent(scrapbookParsed.body),
      [scrapbookParsed.body]
    );
    const { dismissedUrls } = useDismissedLinkPreviews(id);
    const visibleLinkUrls = useMemo(
      () => extractedUrls.filter((u) => !dismissedUrls.includes(u)),
      [extractedUrls, dismissedUrls]
    );

    const noteClickHandler = (e: React.MouseEvent<HTMLDivElement>) => {
      triggerHaptic("light");
      const sourceCard = e.currentTarget.querySelector<HTMLElement>(
        "[data-note-morph-id]"
      );
      openNoteWithViewTransition(
        id,
        () => {
          dispatch(
            modalActions.showModal({
              data: {
                id,
                title,
                content,
                color: noteColor,
                type: isPhoto ? "photo" : "text",
                photoHeight,
                imageUrl: noteImages[0] || null,
                images: noteImages,
                date,
                time,
                tag,
                pinned,
                createdAt,
                updatedAt,
              },
            })
          );
        },
        sourceCard
      );
    };

    const isEdited = Boolean(
      updatedAt && (!createdAt || updatedAt !== createdAt)
    );

    // Determine primary display date and time (Last Modified if edited, otherwise Created)
    let displayDate = "";
    let displayTime = "";
    let createdDateWithTime = "";

    if (isEdited && updatedAt) {
      displayDate = formatUserDate(updatedAt);
      displayTime = formatUserTime(updatedAt);
      const originalDate = createdAt
        ? formatUserDate(createdAt)
        : formatDateString(date || "");
      const originalTime = createdAt
        ? formatUserTime(createdAt)
        : formatTimeString(time);
      createdDateWithTime = [originalDate, originalTime].filter(Boolean).join(", ");
    } else {
      displayDate = createdAt
        ? formatUserDate(createdAt)
        : formatDateString(date || "Nov 18");
      displayTime = createdAt ? formatUserTime(createdAt) : formatTimeString(time);
    }

    const rawTags = tag
      ? tag
          .trim()
          .split(/[\s,;]+/)
          .filter(Boolean)
          .map((t) => (t.startsWith("#") ? t : `#${t}`))
      : [];

    const handleTagClick = (e: React.MouseEvent, clickedTagStr: string) => {
      e.stopPropagation();
      const cleanTag = clickedTagStr.replace(/^#+/, "").trim();
      if (cleanTag) {
        const formatted = cleanTag.charAt(0).toUpperCase() + cleanTag.slice(1);
        dispatch(noteActions.setSelectedTag(formatted));
      }
    };

    // Build comprehensive tooltip for hover
    let fullFooterTooltip = "";
    if (isEdited && updatedAt) {
      const editedInfo = `Edited ${formatUserDate(updatedAt)}, ${displayTime}`;
      const createdInfo = createdDateWithTime ? `Created ${createdDateWithTime}` : "";
      const dateTooltip = [editedInfo, createdInfo].filter(Boolean).join(" · ");
      fullFooterTooltip = [dateTooltip, tag].filter(Boolean).join(" · ");
    } else {
      const fullDateWithTime = displayTime ? `${displayDate}, ${displayTime}` : displayDate;
      fullFooterTooltip = [fullDateWithTime, tag].filter(Boolean).join(" · ");
    }

    const chipStyle = getTonalChipStyle(noteColor, isDark);

    const renderCardFooter = (compact = false) => {
      if (!displayDate && rawTags.length === 0) return null;
      return (
        <div
          title={fullFooterTooltip}
          className={`relative z-20 flex items-center justify-between gap-1.5 flex-nowrap flex-shrink-0 ${
            compact ? "px-3.5 pt-1.5 pb-3" : "px-3 sm:px-4 pt-2 pb-2.5 sm:pb-3"
          }`}
        >
          <div className="flex flex-nowrap items-center gap-1 min-w-0 overflow-hidden">
            {rawTags.slice(0, 2).map((t, idx) => {
              const clean = t.replace(/^#+/, "");
              const label = clean.charAt(0).toUpperCase() + clean.slice(1);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => handleTagClick(e, t)}
                  style={chipStyle}
                  className="inline-flex items-center px-2 py-[2px] rounded-full border text-[10px] font-semibold leading-tight tracking-tight transition-opacity hover:opacity-80 cursor-pointer select-none min-w-0 truncate"
                >
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
            {rawTags.length > 2 && (
              <span
                style={chipStyle}
                className="inline-flex items-center px-1.5 py-[2px] rounded-full border text-[10px] font-semibold leading-tight tracking-tight select-none shrink-0"
              >
                +{rawTags.length - 2}
              </span>
            )}
          </div>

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
      );
    };

    const handleTogglePin = (e: React.MouseEvent) => {
      e.stopPropagation();
      triggerHaptic("medium");
      dispatch(noteActions.togglePinNote({ id }));
    };

    return (
      <div
        ref={mergeRefs(ref, cardHapticRef)}
        onClick={noteClickHandler}
        className={`group cursor-pointer select-none ${
          className || ""
        }`}
        {...props}
      >
        {isScrapbook && scrapbookParsed.layout ? (
          /* Scrapbook Board Preview Style — compact aesthetic mini-canvas */
          <div>
            <div
              data-note-morph-id={String(id)}
              style={getNoteSurfaceStyle(noteColor, 340)}
              className="w-full rounded-[22px] sm:rounded-[24px] border border-black/[0.06] group-hover:border-black/[0.12] dark:border-white/[0.09] dark:group-hover:border-white/[0.18] overflow-hidden relative transition-colors duration-200 flex flex-col"
            >
              {/* Pin button */}
              <button
                ref={attachHapticRef}
                type="button"
                onClick={handleTogglePin}
                aria-label={pinned ? "Unpin note" : "Pin note"}
                title={pinned ? "Unpin note" : "Pin note"}
                className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full items-center justify-center transition-all duration-150 cursor-pointer ${
                  pinned
                    ? isDark
                      ? "flex bg-white/20 border border-white/25 text-white opacity-100 hover:bg-white/30"
                      : "flex bg-black/[0.12] border border-black/[0.1] text-stone-900 opacity-100 hover:bg-black/[0.18]"
                    : isDark
                    ? "hidden [@media(hover:hover)]:flex bg-white/12 border border-white/15 text-white/90 opacity-0 group-hover:opacity-100 hover:bg-white/22"
                    : "hidden [@media(hover:hover)]:flex bg-black/[0.06] border border-black/[0.08] text-stone-700 opacity-0 group-hover:opacity-100 hover:bg-black/[0.12]"
                }`}
              >
                {pinned ? (
                  <PushPin className="!text-[14px]" />
                ) : (
                  <PushPinOutlined className="!text-[14px]" />
                )}
              </button>

              <ScrapbookCardPreview
                body={scrapbookParsed.body}
                images={noteImages}
                linkUrls={visibleLinkUrls}
                layout={scrapbookParsed.layout}
                noteColor={noteColor}
                isDark={isDark}
              />

              <div
                className={`px-3.5 pt-2.5 pb-1 border-t ${
                  isDark ? "border-white/[0.08]" : "border-black/[0.06]"
                }`}
              >
                <h3
                  className={`text-[14px] font-display font-medium leading-snug tracking-[-0.015em] truncate ${
                    isDark ? "text-white" : "text-stone-900"
                  }`}
                >
                  {title?.trim() || "Scrapbook"}
                </h3>
              </div>

              {renderCardFooter(true)}
            </div>
          </div>
        ) : isPhoto ? (
          /* Photo Note Style - Unified card matching regular notes */
          <div>
            <div
              data-note-morph-id={String(id)}
              style={getNoteSurfaceStyle(noteColor, 340)}
              className="w-full rounded-[22px] sm:rounded-[24px] border border-black/[0.06] group-hover:border-black/[0.12] dark:border-white/[0.09] dark:group-hover:border-white/[0.18] overflow-hidden relative transition-colors duration-200 flex flex-col"
            >
              {/* Pin button on photo card — high contrast against both bright & dark photos */}
              <button
                ref={attachHapticRef}
                type="button"
                onClick={handleTogglePin}
                aria-label={pinned ? "Unpin note" : "Pin note"}
                title={pinned ? "Unpin note" : "Pin note"}
                className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full backdrop-blur-md items-center justify-center transition-all duration-150 cursor-pointer ${
                  pinned
                    ? "flex bg-stone-900/80 border border-white/20 text-white opacity-100 hover:bg-stone-900"
                    : "hidden [@media(hover:hover)]:flex bg-white/85 border border-black/10 text-stone-800 opacity-0 group-hover:opacity-100 hover:bg-white"
                }`}
              >
                {pinned ? (
                  <PushPin className="!text-[14px]" />
                ) : (
                  <PushPinOutlined className="!text-[14px]" />
                )}
              </button>
              {noteImages.length > 0 && !imageError ? (
                /* Actual Photo Banner */
                <div className="relative w-full overflow-hidden bg-black/5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={noteImages[0]}
                    alt={title || "Photo note"}
                    onError={() => setImageError(true)}
                    className="w-full h-auto object-cover max-h-[220px] transition-transform duration-500 group-hover:scale-105"
                  />
                  {/* Photo circle badge with icon only */}
                  <div className="absolute bottom-2.5 left-2.5 w-6 h-6 rounded-full bg-white/90 border border-black/10 text-stone-800 backdrop-blur-md flex items-center justify-center select-none">
                    <ImageOutlined className="!text-[13px]" />
                  </div>

                  {/* Multi-photo count pill */}
                  {noteImages.length > 1 && (
                    <div className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-black/60 dark:bg-black/75 backdrop-blur-md text-white text-[11px] font-semibold flex items-center gap-1 shadow-sm select-none border border-white/15">
                      <CollectionsOutlined className="!text-[12px]" />
                      <span>{noteImages.length}</span>
                    </div>
                  )}
                </div>
              ) : (
                /* Standard Website Image Placeholder (When no image or image fails to load) */
                <div
                  style={{
                    height: photoHeight ? `${photoHeight}px` : "165px",
                    minHeight: "120px",
                    maxHeight: "236px",
                  }}
                  className="relative w-full flex flex-col items-center justify-center bg-gradient-to-b from-black/[0.04] to-black/[0.14] dark:from-white/[0.03] dark:to-white/[0.09] overflow-hidden select-none transition-transform duration-500 group-hover:scale-102"
                >
                  {/* Standard placeholder illustration */}
                  <div
                    className={`flex flex-col items-center justify-center p-3 transition-transform duration-500 group-hover:scale-105 ${
                      isDark ? "text-white/50" : "text-stone-900/40"
                    }`}
                  >
                    {/* Rounded corner square icon */}
                    <div className="relative w-14 h-14 flex items-center justify-center mb-1.5 rounded-2xl bg-black/[0.06] dark:bg-white/[0.08] backdrop-blur-xs border border-black/5 dark:border-white/10 shadow-xs">
                      <ImageOutlined className="!text-[32px] opacity-85" />
                    </div>
                    <span className="text-[10px] font-semibold tracking-wider uppercase opacity-75">
                      No image
                    </span>
                  </div>

                  {/* Photo circle badge with icon only */}
                  <div className="absolute bottom-2.5 left-2.5 w-6 h-6 rounded-full bg-white/90 border border-black/10 text-stone-800 backdrop-blur-md flex items-center justify-center select-none">
                    <ImageOutlined className="!text-[13px]" />
                  </div>
                </div>
              )}

              {/* Note details inside the colored card (just like regular notes) */}
              {(title || content) && (
                <div className="px-3.5 pt-3 pb-1">
                  {title && (
                    <h3
                      className={`text-[14px] font-display font-medium leading-snug tracking-[-0.015em] ${
                        isDark ? "text-white" : "text-stone-900"
                      }`}
                    >
                      {title}
                    </h3>
                  )}
                  {content && (
                    <div className="overflow-hidden relative mt-1">
                      <NoteContentRenderer
                        content={content}
                        isDark={isDark}
                        variant="card"
                        className={`text-[12px] font-normal leading-relaxed line-clamp-3 ${
                          isDark ? "text-white/80" : "text-stone-700"
                        }`}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Link preview strip inside photo card */}
              {visibleLinkUrls.length > 0 && (
                <LinkPreviewList
                  urls={visibleLinkUrls}
                  isDark={isDark}
                  variant="card"
                />
              )}

              {/* Inclusive tonal chips & date inside photo card */}
              {renderCardFooter(true)}
            </div>
          </div>
        ) : (
          /* Text Note Style */
          (() => {
            const visibleContent = stripScrapbookBlock(content);
            const endsWithFullBleedBlock = Boolean(
              visibleContent &&
                (/```[\s\S]*```\s*$/.test(visibleContent) ||
                  /\|.*\|\s*$/.test(visibleContent))
            );
            return (
              <div>
                <div
                  data-note-morph-id={String(id)}
                  style={getNoteSurfaceStyle(noteColor, 340)}
                  className={`w-full min-h-[110px] max-h-[236px] rounded-[22px] sm:rounded-[24px] border border-black/[0.06] group-hover:border-black/[0.12] dark:border-white/[0.09] dark:group-hover:border-white/[0.18] ${
                    endsWithFullBleedBlock
                      ? ""
                      : "pt-3 sm:pt-4"
                  } flex flex-col justify-between overflow-hidden relative transition-colors duration-200`}
                >
                  {/* Pin button on text card — follows card luminance (isDark), not global theme */}
                  <button
                    ref={attachHapticRef}
                    type="button"
                    onClick={handleTogglePin}
                    aria-label={pinned ? "Unpin note" : "Pin note"}
                    title={pinned ? "Unpin note" : "Pin note"}
                    className={`absolute top-2.5 right-2.5 z-20 w-7 h-7 rounded-full items-center justify-center transition-all duration-150 cursor-pointer ${
                      pinned
                        ? isDark
                          ? "flex bg-white/20 border border-white/25 text-white opacity-100 hover:bg-white/30"
                          : "flex bg-black/[0.12] border border-black/[0.1] text-stone-900 opacity-100 hover:bg-black/[0.18]"
                        : isDark
                        ? "hidden [@media(hover:hover)]:flex bg-white/12 border border-white/15 text-white/90 opacity-0 group-hover:opacity-100 hover:bg-white/22"
                        : "hidden [@media(hover:hover)]:flex bg-black/[0.06] border border-black/[0.08] text-stone-700 opacity-0 group-hover:opacity-100 hover:bg-black/[0.12]"
                    }`}
                  >
                    {pinned ? (
                      <PushPin className="!text-[14px]" />
                    ) : (
                      <PushPinOutlined className="!text-[14px]" />
                    )}
                  </button>
                  {endsWithFullBleedBlock ? (
                    title && (
                      <h3
                        className={`relative z-10 text-[14.5px] font-display font-medium leading-snug tracking-[-0.015em] pt-3 sm:pt-4 mb-1.5 flex-shrink-0 px-3 sm:px-4 pr-10 ${
                          isDark ? "text-white" : "text-stone-900"
                        }`}
                      >
                        {title}
                      </h3>
                    )
                  ) : (
                    title && (
                      <h3
                        className={`text-[14.5px] font-display font-medium leading-snug tracking-[-0.015em] mb-1.5 flex-shrink-0 px-3 sm:px-4 pr-10 ${
                          isDark ? "text-white" : "text-stone-900"
                        }`}
                      >
                        {title}
                      </h3>
                    )
                  )}
                  {content && (
                    <div
                      ref={contentRef}
                      className={`flex-1 min-h-0 overflow-hidden relative z-10 flex flex-col ${
                        endsWithFullBleedBlock && !title ? "pt-3 sm:pt-4" : ""
                      }`}
                    >
                      <NoteContentRenderer
                        content={content}
                        isDark={isDark}
                        variant="card"
                        bleedBlocks
                        bleedNoteColor={
                          endsWithFullBleedBlock ? noteColor : undefined
                        }
                        className={`text-[12.5px] font-normal leading-relaxed ${
                          isDark ? "text-white/85" : "text-stone-700"
                        }`}
                      />
                      {/* Subtle fade-out gradient at the bottom when content overflows */}
                      {isContentOverflowing &&
                        (isOverflowingAtBleedBlock ? (
                          <div
                            style={
                              {
                                "--note-tint": noteColor,
                              } as React.CSSProperties
                            }
                            className={`absolute bottom-0 left-0 right-0 h-6 pointer-events-none ${
                              isDark
                                ? "bg-gradient-to-b from-transparent to-[color-mix(in_srgb,var(--note-tint)_75%,black)] dark:to-[color-mix(in_srgb,var(--note-tint)_60%,black)]"
                                : "bg-gradient-to-b from-transparent to-[color-mix(in_srgb,var(--note-tint)_40%,white)] dark:to-[color-mix(in_srgb,var(--note-tint)_14%,#1c1917)]"
                            }`}
                          />
                        ) : (
                          <div
                            style={{
                              background: `linear-gradient(to bottom, transparent, ${noteColor})`,
                            }}
                            className="absolute bottom-0 left-0 right-0 h-5 pointer-events-none"
                          />
                        ))}
                    </div>
                  )}
                  {/* Link preview strip inside text card */}
                  {visibleLinkUrls.length > 0 && (
                    <LinkPreviewList
                      urls={visibleLinkUrls}
                      isDark={isDark}
                      variant="card"
                    />
                  )}
                  {/* Inclusive tonal chips & date inside text card */}
                  {renderCardFooter(false)}
                </div>
              </div>
            );
          })()
        )}
      </div>
    );
  }
);

Note.displayName = "Note";

export default Note;
