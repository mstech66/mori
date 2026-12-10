"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircleOutlineRounded,
  StickyNote2Outlined,
} from "@mui/icons-material";
import { ActiveTab, viewActions } from "@/store/View";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";

const CuteHomeIcon: React.FC<{ className?: string }> = ({ className = "" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={`w-[1em] h-[1em] ${className}`}
  >
    <path d="M3 10.5L10.8 4.2a1.9 1.9 0 0 1 2.4 0L21 10.5" />
    <path d="M5 9.2v8.6A2.2 2.2 0 0 0 7.2 20h9.6a2.2 2.2 0 0 0 2.2-2.2V9.2" />
    <path d="M9.75 20v-4.5a2.25 2.25 0 0 1 4.5 0V20" />
  </svg>
);

interface SegmentedSwitchProps {
  className?: string;
  initialTab?: ActiveTab;
  onTabChange?: (tab: ActiveTab) => void;
}

const TABS: {
  id: ActiveTab;
  label: string;
  path: string;
  Icon: React.ElementType;
}[] = [
  { id: "home", label: "Home", path: "/", Icon: CuteHomeIcon },
  { id: "tasks", label: "Tasks", path: "/tasks", Icon: CheckCircleOutlineRounded },
  { id: "board", label: "Board", path: "/board", Icon: StickyNote2Outlined },
];

const SegmentedSwitch: React.FC<SegmentedSwitchProps> = ({
  className = "",
  initialTab,
  onTabChange,
}) => {
  const dispatch = useAppDispatch();
  const storeActiveTab = useAppSelector((state) => state.view.activeTab);
  const syncedInitialRef = useRef(false);
  useEffect(() => {
    syncedInitialRef.current = true;
  }, []);
  const activeTab = syncedInitialRef.current
    ? storeActiveTab
    : initialTab ?? storeActiveTab;
  const activeIndex = Math.max(
    0,
    TABS.findIndex((t) => t.id === activeTab)
  );

  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startIndex: number;
    pillWidth: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragIndexOffset, setDragIndexOffset] = useState<number | null>(null);

  const handleSelect = (tab: ActiveTab, targetPath: string) => {
    if (tab === activeTab) return;
    triggerHaptic("light");
    dispatch(viewActions.setActiveTab(tab));
    onTabChange?.(tab);

    if (typeof window !== "undefined") {
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab }, "", targetPath);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const track = trackRef.current;
    if (!track) return;

    const rect = track.getBoundingClientRect();
    const innerWidth = Math.max(1, rect.width - 8);
    const pillWidth = innerWidth / TABS.length;

    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startIndex: activeIndex,
      pillWidth,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || e.pointerId !== state.pointerId) return;

    const dx = e.clientX - state.startX;
    if (!state.moved) {
      if (Math.abs(dx) < 5) return;
      state.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }

    const nextOffset = Math.max(
      0,
      Math.min(TABS.length - 1, state.startIndex + dx / state.pillWidth)
    );
    setDragIndexOffset(nextOffset);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || e.pointerId !== state.pointerId) return;

    if (state.moved) {
      const dx = e.clientX - state.startX;
      const finalOffset = Math.max(
        0,
        Math.min(TABS.length - 1, state.startIndex + dx / state.pillWidth)
      );
      const targetIndex = Math.round(finalOffset);
      const targetTab = TABS[targetIndex];
      if (targetTab) {
        handleSelect(targetTab.id, targetTab.path);
      }

      suppressClickRef.current = true;
      requestAnimationFrame(() => {
        suppressClickRef.current = false;
      });

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }

    dragStateRef.current = null;
    setDragIndexOffset(null);
  };

  const isDragging = dragIndexOffset !== null;
  const visualIndex = isDragging ? dragIndexOffset : activeIndex;
  const highlightedIndex = isDragging
    ? Math.round(dragIndexOffset)
    : activeIndex;

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label="View switcher"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      className={`inline-flex items-center rounded-full bg-white/55 dark:bg-stone-900/55 sm:bg-[#ebece5]/95 sm:dark:bg-stone-800/90 backdrop-blur-xl backdrop-saturate-150 sm:backdrop-blur-none sm:backdrop-saturate-100 p-1 border border-white/60 dark:border-white/15 sm:border-stone-300/40 sm:dark:border-stone-700/50 select-none touch-none shadow-[0_12px_32px_rgba(0,0,0,0.14),inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)] sm:shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] sm:dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] ${
        isDragging ? "!cursor-grabbing" : "!cursor-pointer"
      } ${className}`}
    >
      {/* Smooth sliding pill indicator */}
      <span
        aria-hidden="true"
        className={`absolute top-1 bottom-1 w-[calc((100%-8px)/3)] rounded-full bg-white/85 dark:bg-white/20 sm:bg-white sm:dark:bg-stone-700 shadow-[0_2px_8px_rgba(0,0,0,0.1),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] sm:shadow-[0_1px_3px_rgba(0,0,0,0.1),0_1px_2px_rgba(0,0,0,0.06)] will-change-transform pointer-events-none ${
          isDragging
            ? "transition-none scale-[1.02]"
            : "transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
        }`}
        style={{
          left: "4px",
          transform: `translateX(${visualIndex * 100}%)`,
        }}
      />

      {TABS.map((tab, tabIdx) => {
        const isSelected = activeTab === tab.id;
        const isHighlighted = highlightedIndex === tabIdx;
        const { Icon } = tab;
        return (
          <button
            key={tab.id}
            ref={attachHapticRef}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={isSelected}
            aria-controls={`view-${tab.id}`}
            aria-label={tab.label}
            title={tab.label}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => {
              if (suppressClickRef.current) return;
              handleSelect(tab.id, tab.path);
            }}
            className={`relative z-10 flex-1 inline-flex items-center justify-center gap-0 sm:gap-1.5 w-11 h-11 sm:w-auto sm:h-auto sm:px-3.5 sm:py-2 sm:min-w-[82px] text-center text-[13px] font-medium rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 dark:focus-visible:ring-stone-500 ${
              isDragging ? "!cursor-grabbing" : "!cursor-pointer"
            } ${
              isHighlighted
                ? "font-semibold text-stone-900 dark:text-white sm:dark:text-stone-100"
                : "text-stone-700 sm:text-stone-600 dark:text-stone-300 sm:dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100"
            }`}
          >
            <Icon className="!text-[20px] sm:!text-[15px] shrink-0 opacity-85" />
            <span className="hidden sm:inline leading-none">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default SegmentedSwitch;
