"use client";

import React from "react";
import { ActiveTab, viewActions } from "@/store/View";
import { useAppDispatch, useAppSelector } from "@/store/Index";

interface SegmentedSwitchProps {
  className?: string;
  onTabChange?: (tab: ActiveTab) => void;
}

const TABS: { id: ActiveTab; label: string; path: string }[] = [
  { id: "home", label: "Home", path: "/" },
  { id: "tasks", label: "Tasks", path: "/tasks" },
  { id: "board", label: "Board", path: "/board" },
];

const SegmentedSwitch: React.FC<SegmentedSwitchProps> = ({
  className = "",
  onTabChange,
}) => {
  const dispatch = useAppDispatch();
  const activeTab = useAppSelector((state) => state.view.activeTab);
  const activeIndex = Math.max(
    0,
    TABS.findIndex((t) => t.id === activeTab)
  );

  const handleSelect = (tab: ActiveTab, targetPath: string) => {
    if (tab === activeTab) return;
    dispatch(viewActions.setActiveTab(tab));
    onTabChange?.(tab);

    if (typeof window !== "undefined") {
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab }, "", targetPath);
      }
    }
  };

  return (
    <div
      role="tablist"
      aria-label="View switcher"
      className={`relative inline-flex items-center h-9 sm:h-auto rounded-full bg-[#ebece5] dark:bg-stone-800/80 p-1 border border-stone-300/40 dark:border-stone-700/50 select-none shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] ${className}`}
    >
      {/* Smooth sliding pill indicator */}
      <span
        aria-hidden="true"
        className="absolute top-1 bottom-1 w-[calc((100%-8px)/3)] rounded-full bg-white dark:bg-stone-700 shadow-[0_1px_3px_rgba(0,0,0,0.1),0_1px_2px_rgba(0,0,0,0.06)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform pointer-events-none"
        style={{
          left: "4px",
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />

      {TABS.map((tab) => {
        const isSelected = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={isSelected}
            aria-controls={`view-${tab.id}`}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => handleSelect(tab.id, tab.path)}
            className={`relative z-10 flex-1 px-2.5 sm:px-5 py-1 sm:py-1.5 min-w-[52px] sm:min-w-[70px] text-center text-xs sm:text-sm font-medium rounded-full cursor-pointer transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 dark:focus-visible:ring-stone-500 ${
              isSelected
                ? "font-semibold text-stone-900 dark:text-stone-100"
                : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
};

export default SegmentedSwitch;
