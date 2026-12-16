"use client";

import React, { useMemo } from "react";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { noteActions, DEFAULT_TAGS, normalizeTag } from "@/store/Note";
import { useMounted } from "@/lib/useMounted";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";

const TagChips: React.FC = () => {
  const dispatch = useAppDispatch();
  const notes = useAppSelector((state) => state.notes.notes);
  const selectedTag = useAppSelector((state) => state.notes.selectedTag) || "All";
  const mounted = useMounted();

  // Arrange tags by frequency of use:
  // "All" is always first.
  // The remaining tags are sorted descending by their number of occurrences in notes.
  // For ties, preserve the default curated tag order, then alphabetical.
  const tags = useMemo(() => {
    const tagCounts = new Map<string, number>();
    const tagDisplayMap = new Map<string, string>();

    // Seed with curated default tags (excluding "All")
    DEFAULT_TAGS.forEach((tag) => {
      if (tag.toLowerCase() === "all") return;
      const normalized = normalizeTag(tag);
      tagCounts.set(normalized, 0);
      tagDisplayMap.set(normalized, tag);
    });

    // Count tag usages across notes
    notes.forEach((note) => {
      if (!note.tag) return;
      const parts = note.tag
        .split(/[\s,;]+/)
        .map(normalizeTag)
        .filter(Boolean);

      // Prevent multiple counts for the same tag on a single note
      const uniqueInNote = new Set(parts);
      uniqueInNote.forEach((tagPart) => {
        tagCounts.set(tagPart, (tagCounts.get(tagPart) || 0) + 1);
        if (!tagDisplayMap.has(tagPart)) {
          const displayTag =
            tagPart.charAt(0).toUpperCase() + tagPart.slice(1);
          tagDisplayMap.set(tagPart, displayTag);
        }
      });
    });

    // Sort tags by frequency descending
    const sortedTags = Array.from(tagDisplayMap.keys()).sort((a, b) => {
      const countA = tagCounts.get(a) || 0;
      const countB = tagCounts.get(b) || 0;
      if (countB !== countA) {
        return countB - countA;
      }
      // Tie-breakers: DEFAULT_TAGS index first, then alphabetical
      const indexA = DEFAULT_TAGS.findIndex((t) => normalizeTag(t) === a);
      const indexB = DEFAULT_TAGS.findIndex((t) => normalizeTag(t) === b);
      if (indexA !== -1 && indexB !== -1) return indexA - indexB;
      if (indexA !== -1) return -1;
      if (indexB !== -1) return 1;
      return a.localeCompare(b);
    });

    return ["All", ...sortedTags.map((key) => tagDisplayMap.get(key)!)];
  }, [notes]);

  const handleSelectTag = (tag: string) => {
    triggerHaptic("light");
    dispatch(noteActions.setSelectedTag(tag));
  };

  const displayTags = mounted ? tags : DEFAULT_TAGS;
  const currentSelectedTag = mounted ? selectedTag : "All";

  return (
    <div className="flex items-center justify-start sm:justify-center overflow-x-auto no-scrollbar py-2.5 -my-1.5 mb-3.5 sm:mb-6.5 gap-2 sm:gap-1.5 -mx-3.5 px-3.5 sm:mx-0 sm:px-2 scroll-smooth select-none">
      {displayTags.map((tag) => {
        const isSelected =
          currentSelectedTag.toLowerCase() === tag.toLowerCase();

        return (
          <button
            key={tag}
            ref={attachHapticRef}
            type="button"
            onClick={() => handleSelectTag(tag)}
            aria-pressed={isSelected}
            className={`shrink-0 inline-flex items-center justify-center h-7 px-3.5 rounded-full text-[12.5px] leading-none tracking-tight transition-colors duration-150 ease-out cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 [-webkit-tap-highlight-color:transparent] ${
              isSelected
                ? "mori-glass-pill !border-[1.5px] !border-stone-800 dark:!border-stone-200 font-semibold text-stone-900 dark:text-stone-100"
                : "mori-glass-pill font-medium text-stone-700 hover:bg-white/75 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-white/15 dark:hover:text-white"
            }`}
          >
            {tag}
          </button>
        );
      })}
    </div>
  );
};

export default TagChips;
