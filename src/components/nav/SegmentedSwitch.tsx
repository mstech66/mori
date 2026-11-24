"use client";

import React from "react";
import { ActiveTab, viewActions } from "@/store/View";
import { useAppDispatch, useAppSelector } from "@/store/Index";

interface SegmentedSwitchProps {
  className?: string;
  onTabChange?: (tab: ActiveTab) => void;
}

const SegmentedSwitch: React.FC<SegmentedSwitchProps> = ({
  className = "",
  onTabChange,
}) => {
  const dispatch = useAppDispatch();
  const activeTab = useAppSelector((state) => state.view.activeTab);

  const handleSelect = (tab: ActiveTab) => {
    if (tab === activeTab) return;
    dispatch(viewActions.setActiveTab(tab));
    onTabChange?.(tab);

    if (typeof window !== "undefined") {
      const targetPath = tab === "tasks" ? "/tasks" : "/";
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ tab }, "", targetPath);
      }
    }
  };

  return (
    <div
      role="tablist"
      aria-label="View switcher"
      className={`relative inline-flex items-center rounded-full bg-[#ebece5] dark:bg-stone-800/80 p-1 border border-stone-300/40 dark:border-stone-700/50 select-none shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] ${className}`}
    >
      {/* Smooth sliding pill indicator */}
      <span
        aria-hidden="true"
        className="absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full bg-white dark:bg-stone-700 shadow-[0_1px_3px_rgba(0,0,0,0.1),0_1px_2px_rgba(0,0,0,0.06)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform pointer-events-none"
        style={{
          left: "4px",
          transform: activeTab === "notes" ? "translateX(0%)" : "translateX(100%)",
        }}
      />

      {/* Option 1: Notes (at front) */}
      <button
        type="button"
        role="tab"
        id="tab-notes"
        aria-selected={activeTab === "notes"}
        aria-controls="view-notes"
        tabIndex={activeTab === "notes" ? 0 : -1}
        onClick={() => handleSelect("notes")}
        className={`relative z-10 flex-1 px-4 sm:px-6 py-1.5 min-w-[68px] sm:min-w-[76px] text-center text-xs sm:text-sm font-medium rounded-full cursor-pointer transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 dark:focus-visible:ring-stone-500 ${
          activeTab === "notes"
            ? "font-semibold text-stone-900 dark:text-stone-100"
            : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
        }`}
      >
        Notes
      </button>

      {/* Option 2: Tasks */}
      <button
        type="button"
        role="tab"
        id="tab-tasks"
        aria-selected={activeTab === "tasks"}
        aria-controls="view-tasks"
        tabIndex={activeTab === "tasks" ? 0 : -1}
        onClick={() => handleSelect("tasks")}
        className={`relative z-10 flex-1 px-4 sm:px-6 py-1.5 min-w-[68px] sm:min-w-[76px] text-center text-xs sm:text-sm font-medium rounded-full cursor-pointer transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 dark:focus-visible:ring-stone-500 ${
          activeTab === "tasks"
            ? "font-semibold text-stone-900 dark:text-stone-100"
            : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
        }`}
      >
        Tasks
      </button>
    </div>
  );
};

export default SegmentedSwitch;
