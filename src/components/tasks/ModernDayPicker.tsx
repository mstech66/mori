"use client";

import React, { useEffect, useRef, useState } from "react";
import { CalendarTodayOutlined, Check } from "@mui/icons-material";

export interface ModernDayPickerProps {
  value: string;
  onChange: (day: string) => void;
  options: { day: string; dateStr: string }[];
  fullWidthOnMobile?: boolean;
  size?: "sm" | "md";
}

/**
 * Custom dropdown picker for choosing a day within the current week.
 */
export const ModernDayPicker: React.FC<ModernDayPickerProps> = ({
  value,
  onChange,
  options,
  fullWidthOnMobile = false,
  size = "sm",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const selectedItem = options.find((o) => o.day === value) || options[0];
  const displayLabel = selectedItem ? selectedItem.dateStr : value;

  return (
    <div
      className={`relative ${fullWidthOnMobile ? "flex-1 sm:flex-none sm:inline-block" : "inline-block"}`}
      ref={popoverRef}
    >
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`${
          size === "md"
            ? "h-9 px-3.5 rounded-full text-xs sm:text-[13px]"
            : "h-9 px-3 rounded-xl text-xs"
        } border flex items-center gap-2 font-medium transition-all shadow-xs cursor-pointer select-none ${
          fullWidthOnMobile ? "w-full sm:w-auto justify-center" : ""
        } ${
          isOpen
            ? "bg-white dark:bg-stone-800 border-stone-400 dark:border-stone-500 ring-2 ring-stone-400/20 text-stone-900 dark:text-stone-100"
            : "bg-white dark:bg-stone-800 border-stone-300 dark:border-stone-700 hover:border-stone-400 dark:hover:border-stone-600 text-stone-800 dark:text-stone-200"
        }`}
      >
        <CalendarTodayOutlined className="!text-[14px] text-stone-400 dark:text-stone-500 shrink-0" />
        <span>{displayLabel}</span>
        <svg
          className={`w-3.5 h-3.5 text-stone-400 dark:text-stone-500 transition-transform duration-200 shrink-0 ${
            isOpen ? "rotate-180 text-stone-700 dark:text-stone-200" : ""
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth="2.5"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute left-0 top-full mt-1.5 z-50 min-w-[190px] w-max rounded-2xl bg-white/95 dark:bg-stone-900/95 backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/90 dark:border-white/15 shadow-[0_20px_56px_rgba(24,24,27,0.16),0_4px_12px_rgba(24,24,27,0.06)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.65)] p-1.5 select-none animate-fadeIn">
          <div className="flex flex-col gap-0.5">
            {options.map((item) => {
              const isSelected = item.day === value;
              return (
                <button
                  key={item.day}
                  type="button"
                  onClick={() => {
                    onChange(item.day);
                    setIsOpen(false);
                  }}
                  className={`w-full px-3 py-2 rounded-xl text-xs font-medium text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-stone-900 text-white dark:bg-[#343e35] dark:text-[#f0fdf4] font-semibold shadow-xs"
                      : "text-stone-700 dark:text-[#9fb0a2] hover:bg-stone-100 dark:hover:bg-[#28312a] hover:text-stone-900 dark:hover:text-stone-100"
                  }`}
                >
                  <span>{item.dateStr}</span>
                  {isSelected && (
                    <Check className="!text-[14px] text-stone-400 dark:text-emerald-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
