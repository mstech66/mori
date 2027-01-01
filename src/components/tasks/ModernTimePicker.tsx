"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AccessTimeOutlined, Close } from "@mui/icons-material";
import { useTimeFormat } from "@/lib/useTimeFormat";
import { useMounted } from "@/lib/useMounted";
import {
  buildTimeSlots,
  formatTimeValueForFormat,
  parseTimeString,
  toMinutes,
} from "@/lib/taskSchedule";

export interface ModernTimePickerProps {
  value: string;
  onChange: (timeDisplay: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  isToday?: boolean;
  fullWidthOnMobile?: boolean;
  size?: "sm" | "md";
}

/**
 * Scrollable 15-minute slot picker with 12h/24h format toggle.
 */
export const ModernTimePicker: React.FC<ModernTimePickerProps> = ({
  value,
  onChange,
  placeholder = "Time",
  allowClear = false,
  isToday = false,
  fullWidthOnMobile = false,
  size = "sm",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [popoverShift, setPopoverShift] = useState(0);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [is24h, setIs24h] = useTimeFormat(value);
  const mounted = useMounted();

  const slots = useMemo(
    () => buildTimeSlots(is24h, mounted && isToday),
    [is24h, mounted, isToday]
  );

  const selectedMinutes = useMemo(() => {
    if (!value) return null;
    const p = parseTimeString(value);
    return toMinutes(p.hour, p.minute, p.period, p.is24h);
  }, [value]);

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    if (nextOpen && popoverRef.current && typeof window !== "undefined") {
      const rect = popoverRef.current.getBoundingClientRect();
      const popoverWidth = 260;
      const overflowRight = rect.left + popoverWidth - (window.innerWidth - 12);
      setPopoverShift(
        overflowRight > 0 ? Math.min(overflowRight, Math.max(0, rect.left - 12)) : 0
      );
    }
    setIsOpen(nextOpen);
  };

  // Scroll selected or 09:00 slot into view when opened
  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const target =
      listRef.current.querySelector<HTMLElement>('[data-selected="true"]') ??
      listRef.current.querySelector<HTMLElement>('[data-default-scroll="true"]');
    if (target) {
      target.scrollIntoView({ block: "center" });
    }
  }, [isOpen, is24h]);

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

  // Close on Escape key without closing parent dialog
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen]);

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange("");
    setIsOpen(false);
  };

  const handleToggleFormat = (next24h: boolean) => {
    setIs24h(next24h);
    if (value) {
      onChange(formatTimeValueForFormat(value, next24h));
    }
  };

  return (
    <div
      className={`relative ${fullWidthOnMobile ? "flex-1 sm:flex-none sm:inline-block" : "inline-block"}`}
      ref={popoverRef}
    >
      <button
        type="button"
        onClick={handleToggleOpen}
        className={`${
          size === "md"
            ? "h-10 sm:h-9 px-3.5 rounded-full text-[13px]"
            : "h-9 px-3 rounded-xl text-xs"
        } border flex items-center gap-2 font-normal transition-colors cursor-pointer select-none ${
          fullWidthOnMobile ? "w-full sm:w-auto justify-center" : ""
        } ${
          isOpen
            ? "bg-white dark:bg-stone-900 border-stone-400 dark:border-white/[0.2] text-stone-800 dark:text-stone-200"
            : "bg-white dark:bg-stone-900/70 border-stone-200/80 dark:border-white/[0.08] hover:border-stone-300 dark:hover:border-white/[0.16] text-stone-600 dark:text-stone-300"
        }`}
      >
        <AccessTimeOutlined className="!text-[15px] text-stone-400 dark:text-stone-500 shrink-0" />
        <span className="leading-none">{value || placeholder}</span>
        {allowClear && value && (
          <span
            onClick={handleClear}
            className="inline-flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 ml-0.5 shrink-0 transition-colors cursor-pointer"
            title="Clear time"
          >
            <Close className="!text-[13px]" />
          </span>
        )}
      </button>

      <div
        style={{ left: -popoverShift }}
        aria-hidden={!isOpen}
        className={`absolute top-full mt-2 z-50 w-[260px] rounded-2xl bg-white/95 dark:bg-stone-900/95 backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/90 dark:border-white/15 shadow-[0_20px_56px_rgba(24,24,27,0.16),0_4px_12px_rgba(24,24,27,0.06)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden select-none origin-top transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen
            ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
            : "opacity-0 scale-95 -translate-y-1 pointer-events-none"
        }`}
      >
        {/* Header with 12h / 24h toggle */}
        <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between border-b border-stone-100 dark:border-stone-800">
          <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
            Select time
          </span>
          <div className="inline-flex items-center rounded-full bg-stone-100 dark:bg-stone-800 p-1 text-xs font-medium gap-0.5">
            <button
              type="button"
              onClick={() => handleToggleFormat(false)}
              className={`px-2.5 py-1 rounded-full transition-all duration-200 cursor-pointer ${
                !is24h
                  ? "bg-white dark:bg-stone-700 text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              12h
            </button>
            <button
              type="button"
              onClick={() => handleToggleFormat(true)}
              className={`px-2.5 py-1 rounded-full transition-all duration-200 cursor-pointer ${
                is24h
                  ? "bg-white dark:bg-stone-700 text-stone-900 dark:text-stone-100 shadow-xs"
                  : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
              }`}
            >
              24h
            </button>
          </div>
        </div>

        {/* Scrollable Time Slot List */}
        <div
          ref={listRef}
          className="max-h-[256px] overflow-y-auto p-3.5 flex flex-col gap-2.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-stone-300/70 dark:[&::-webkit-scrollbar-thumb]:bg-stone-700"
        >
          {slots.length === 0 ? (
            <p className="text-xs text-stone-400 dark:text-stone-500 text-center py-6">
              No remaining slots today
            </p>
          ) : (
            slots.map((slot) => {
              const isSelected = selectedMinutes === slot.minutes;
              const isDefaultScroll = slot.minutes === 9 * 60;
              return (
                <button
                  key={slot.value}
                  type="button"
                  data-selected={isSelected ? "true" : undefined}
                  data-default-scroll={isDefaultScroll ? "true" : undefined}
                  onClick={() => {
                    if (allowClear && isSelected) {
                      onChange("");
                    } else {
                      onChange(slot.value);
                    }
                    setIsOpen(false);
                  }}
                  className={`w-full h-10 px-4 rounded-full text-[13px] font-medium flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] cursor-pointer shrink-0 ${
                    isSelected
                      ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 font-semibold shadow-xs"
                      : "bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700/70 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                  }`}
                >
                  {slot.label}
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-2.5 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2 bg-stone-50/60 dark:bg-stone-900/80">
          {allowClear && value ? (
            <button
              type="button"
              onClick={handleClear}
              className="text-xs font-medium text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 cursor-pointer"
            >
              Clear
            </button>
          ) : (
            <span className="text-[11px] text-stone-400 dark:text-stone-500">
              15 min slots
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="h-7 px-3.5 rounded-full bg-stone-900 hover:bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
