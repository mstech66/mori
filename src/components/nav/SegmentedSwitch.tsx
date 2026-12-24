"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircleOutlineRounded,
  StickyNote2Outlined,
} from "@mui/icons-material";
import { ActiveTab, viewActions } from "@/store/View";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { useMounted } from "@/lib/useMounted";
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
  { id: "notes", label: "Notes", path: "/notes", Icon: StickyNote2Outlined },
];

const SegmentedSwitch: React.FC<SegmentedSwitchProps> = ({
  className = "",
  initialTab,
  onTabChange,
}) => {
  const dispatch = useAppDispatch();
  const storeActiveTab = useAppSelector((state) => state.view.activeTab);
  const mounted = useMounted();
  const activeTab = mounted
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
    lastX: number;
    startIndex: number;
    pillWidth: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragIndexOffset, setDragIndexOffset] = useState<number | null>(null);
  const [dragStretch, setDragStretch] = useState(0);
  const [isGliding, setIsGliding] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const glideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevActiveIndexRef = useRef(activeIndex);

  // Hide the floating mobile bottom dock when an editable field is focused
  // so it never crowds or overlaps the on-screen keyboard.
  useEffect(() => {
    const isEditable = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (tag === "INPUT") {
        const inputType = (el as HTMLInputElement).type;
        return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"].includes(inputType);
      }
      return el.isContentEditable;
    };

    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    const handleFocusIn = (e: FocusEvent) => {
      if (blurTimer) {
        clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isEditable(e.target)) {
        setIsKeyboardOpen(true);
      }
    };
    const handleFocusOut = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        setIsKeyboardOpen(isEditable(document.activeElement));
      }, 80);
    };

    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("focusout", handleFocusOut);
    return () => {
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("focusout", handleFocusOut);
      if (blurTimer) clearTimeout(blurTimer);
    };
  }, []);

  useEffect(() => {
    if (prevActiveIndexRef.current !== activeIndex) {
      prevActiveIndexRef.current = activeIndex;
      setIsGliding(true);
      if (glideTimerRef.current) clearTimeout(glideTimerRef.current);
      glideTimerRef.current = setTimeout(() => setIsGliding(false), 240);
    }
  }, [activeIndex]);

  useEffect(() => {
    return () => {
      if (glideTimerRef.current) clearTimeout(glideTimerRef.current);
    };
  }, []);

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
      lastX: e.clientX,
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

    const deltaX = e.clientX - state.lastX;
    state.lastX = e.clientX;
    const speedStretch = Math.min(0.28, 0.14 + Math.abs(deltaX) * 0.015);
    setDragStretch(speedStretch);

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
    setDragStretch(0);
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
      className={`inline-flex items-center font-google-sans rounded-full bg-white/[0.68] dark:bg-[#18191b]/[0.72] backdrop-blur-2xl backdrop-saturate-150 border border-white/60 dark:border-white/[0.11] shadow-[0_12px_36px_-8px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_14px_40px_-8px_rgba(0,0,0,0.55),inset_0_0.5px_0_rgba(255,255,255,0.1)] sm:bg-white/[0.58] sm:dark:bg-[#1c1e1d]/[0.62] sm:border-stone-900/[0.06] sm:dark:border-white/[0.09] sm:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.7)] sm:dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.06)] p-1 select-none touch-none transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isKeyboardOpen
          ? "opacity-0 translate-y-6 pointer-events-none sm:opacity-100 sm:translate-y-0 sm:pointer-events-auto"
          : "opacity-100 translate-y-0"
      } ${
        isDragging ? "!cursor-grabbing" : "!cursor-pointer"
      } ${className}`}
    >
      {/* Liquid glass sliding lens indicator */}
      <span
        aria-hidden="true"
        className={`absolute top-1 bottom-1 w-[calc((100%-8px)/3)] will-change-transform pointer-events-none ${
          isDragging
            ? "transition-none"
            : "transition-transform duration-[440ms] ease-[cubic-bezier(0.34,1.32,0.64,1)]"
        }`}
        style={{
          left: "4px",
          transform: `translateX(${visualIndex * 100}%)`,
        }}
      >
        <span
          className={`block w-full h-full rounded-full backdrop-blur-md backdrop-saturate-150 border transition-all duration-300 ease-[cubic-bezier(0.34,1.45,0.64,1)] ${
            isDragging
              ? "bg-white/[0.88] dark:bg-white/[0.16] border-white/95 dark:border-white/[0.22] shadow-[0_4px_14px_-3px_rgba(28,25,23,0.12),inset_0_0.5px_0_rgba(255,255,255,1)] dark:shadow-[0_6px_18px_-4px_rgba(0,0,0,0.38),inset_0_0.5px_0_rgba(255,255,255,0.22)]"
              : isGliding
              ? "bg-white/[0.84] dark:bg-white/[0.14] border-white/90 dark:border-white/[0.19] shadow-[0_2px_8px_-2px_rgba(28,25,23,0.09),inset_0_0.5px_0_rgba(255,255,255,0.95)] dark:shadow-[0_4px_14px_-3px_rgba(0,0,0,0.34),inset_0_0.5px_0_rgba(255,255,255,0.2)] scale-x-[1.18] scale-y-[0.91]"
              : "bg-white/[0.78] dark:bg-white/[0.11] border-white/80 dark:border-white/[0.14] shadow-[0_1px_3px_rgba(28,25,23,0.06),0_4px_12px_-4px_rgba(28,25,23,0.08),inset_0_0.5px_0_rgba(255,255,255,0.9)] dark:shadow-[0_2px_10px_-2px_rgba(0,0,0,0.28),inset_0_0.5px_0_rgba(255,255,255,0.16)] scale-100"
          }`}
          style={
            isDragging
              ? {
                  transform: `translateY(-1px) scaleX(${(1 + dragStretch).toFixed(3)}) scaleY(${(1 - dragStretch * 0.35).toFixed(3)})`,
                }
              : undefined
          }
        />
      </span>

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
            <Icon
              className={`!text-[20px] sm:!text-[15px] shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                isHighlighted
                  ? "scale-105 opacity-100 mori-liquid-glyph"
                  : "scale-100 opacity-80"
              }`}
            />
            <span className="hidden sm:inline leading-none">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export default SegmentedSwitch;
