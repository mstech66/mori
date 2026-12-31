"use client";

import React, { useEffect, useRef, useState } from "react";
import { ActiveTab, viewActions } from "@/store/View";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { useMounted } from "@/lib/useMounted";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";

interface NavIconProps {
  active: boolean;
  className?: string;
}

const HomeNavIcon: React.FC<NavIconProps> = ({ active, className = "" }) => (
  <svg
    viewBox="0 0 24 24"
    fill={active ? "currentColor" : "none"}
    stroke="currentColor"
    strokeWidth={active ? 1.6 : 1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M3.5 10.6 11.1 4.2a1.4 1.4 0 0 1 1.8 0l7.6 6.4c.32.27.5.66.5 1.07V19a2 2 0 0 1-2 2h-4.25v-5.25a1.5 1.5 0 0 0-1.5-1.5h-2.5a1.5 1.5 0 0 0-1.5 1.5V21H5a2 2 0 0 1-2-2v-7.33c0-.41.18-.8.5-1.07Z" />
  </svg>
);

const TasksNavIcon: React.FC<NavIconProps> = ({ active, className = "" }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={active ? 2 : 1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <circle
      cx="12"
      cy="12"
      r="8.75"
      fill={active ? "currentColor" : "none"}
      stroke={active ? "currentColor" : "currentColor"}
    />
    <path
      d="m8.6 12.2 2.3 2.3 4.6-4.8"
      stroke={active ? "var(--mori-nav-check, #fff)" : "currentColor"}
      strokeWidth={active ? 2.2 : 1.85}
    />
  </svg>
);

const NotesNavIcon: React.FC<NavIconProps> = ({ active, className = "" }) => (
  <svg
    viewBox="0 0 24 24"
    fill={active ? "currentColor" : "none"}
    stroke="currentColor"
    strokeWidth={active ? 1.4 : 1.85}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h10l6-6V5c0-1.1-.9-2-2-2Z" />
    <path
      d="M14 21v-5.5a1.5 1.5 0 0 1 1.5-1.5H21"
      fill="none"
      stroke={active ? "var(--mori-nav-check, #fff)" : "currentColor"}
      strokeWidth={active ? 1.7 : 1.75}
    />
    <path
      d="M7.5 9h9M7.5 13.5h5"
      stroke={active ? "var(--mori-nav-check, #fff)" : "currentColor"}
      strokeWidth={active ? 1.9 : 1.85}
    />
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
  Icon: React.FC<NavIconProps>;
}[] = [
  { id: "home", label: "Home", path: "/", Icon: HomeNavIcon },
  { id: "tasks", label: "Tasks", path: "/tasks", Icon: TasksNavIcon },
  { id: "notes", label: "Notes", path: "/notes", Icon: NotesNavIcon },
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
    startIndex: number;
    pillWidth: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const [dragIndexOffset, setDragIndexOffset] = useState<number | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  // Hide the floating mobile tab bar when an editable field is focused
  // so it never crowds or overlaps the on-screen keyboard.
  useEffect(() => {
    const isEditable = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") return true;
      if (tag === "INPUT") {
        const inputType = (el as HTMLInputElement).type;
        return ![
          "checkbox",
          "radio",
          "button",
          "submit",
          "reset",
          "range",
          "color",
          "file",
        ].includes(inputType);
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
      if (Math.abs(dx) < 6) return;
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
      className={`transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isKeyboardOpen
          ? "opacity-0 translate-y-5 pointer-events-none sm:opacity-100 sm:translate-y-0 sm:pointer-events-auto"
          : "opacity-100 translate-y-0"
      } ${className}`}
    >
      <div
        ref={trackRef}
        role="tablist"
        aria-label="View switcher"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className={`relative grid grid-cols-3 items-center font-google-sans rounded-full p-1 select-none touch-none mori-glass bg-white/[0.76] dark:bg-[#191a1c]/[0.82] border border-white/75 dark:border-white/[0.12] shadow-[0_14px_34px_-10px_rgba(0,0,0,0.2),0_2px_6px_rgba(0,0,0,0.05),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.45),inset_0_0.5px_0_rgba(255,255,255,0.1)] sm:bg-black/[0.045] sm:dark:bg-white/[0.06] sm:border-black/[0.04] sm:dark:border-white/[0.07] sm:shadow-none sm:dark:shadow-none sm:backdrop-blur-none sm:[-webkit-backdrop-filter:none] [--mori-nav-check:#ffffff] dark:[--mori-nav-check:#181a18] ${
          isDragging ? "!cursor-grabbing" : "!cursor-pointer"
        }`}
      >
        {/* Clean sliding active pill indicator */}
        <span
          aria-hidden="true"
          className={`absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-full pointer-events-none will-change-transform bg-white dark:bg-white/[0.14] border border-black/[0.04] dark:border-white/[0.1] shadow-[0_2px_8px_-2px_rgba(28,25,23,0.12),0_1px_2px_rgba(28,25,23,0.06)] dark:shadow-[0_2px_10px_-2px_rgba(0,0,0,0.42)] ${
            isDragging
              ? "transition-none"
              : "transition-transform duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          }`}
          style={{
            transform: `translate3d(${visualIndex * 100}%, 0, 0)`,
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
              tabIndex={isSelected ? 0 : -1}
              onClick={() => {
                if (suppressClickRef.current) return;
                handleSelect(tab.id, tab.path);
              }}
              className={`relative z-10 flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-w-[82px] h-[50px] sm:h-[34px] sm:min-w-[88px] sm:px-3.5 rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 dark:focus-visible:ring-stone-500 ${
                isDragging ? "!cursor-grabbing" : "!cursor-pointer"
              } ${
                isHighlighted
                  ? "text-stone-950 dark:text-white"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              <Icon
                active={isHighlighted}
                className="w-[19px] h-[19px] sm:w-[15px] sm:h-[15px] shrink-0 transition-transform duration-200"
              />
              <span
                className={`text-[10.5px] sm:text-[13px] leading-none tracking-[-0.01em] ${
                  isHighlighted ? "font-semibold" : "font-medium"
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default SegmentedSwitch;
