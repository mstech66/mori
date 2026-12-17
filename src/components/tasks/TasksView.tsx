"use client";

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from "react";
import {
  Check,
  Add,
  Close,
  AccessTimeOutlined,
  CalendarTodayOutlined,
  CalendarMonthOutlined,
  ChevronLeft,
  ChevronRight,
  EditOutlined,
  DeleteOutline,
} from "@mui/icons-material";
import { Dialog } from "@mui/material";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { MORI_NEW_TASK_EVENT } from "@/lib/shortcuts";
import {
  taskActions,
  TaskItem,
  TaskSection,
  SubtaskItem,
} from "@/store/Task";
import {
  sortThisWeekTasks,
  sortTodayTasks,
  sortLaterTasks,
  sortOverdueTasks,
  isTaskOverdue,
  isTaskCompletedBeforeToday,
  getTaskCompletedTimestamp,
  formatCompletedDateLabel,
  getEffectiveTaskSection,
  getEffectiveDueDisplay,
  RECURRENCE_LABELS,
  TaskRecurrence,
} from "@/lib/dateTime";
import TagSuggestionStrip from "@/components/ai/TagSuggestionStrip";
import GeminiSettingsDialog from "@/components/ai/GeminiSettingsDialog";
import TaskSummaryCard from "@/components/tasks/TaskSummaryCard";
import DialogTransition from "@/components/modal/DialogTransition";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import { appendTagToString, formatTagInput, parseTagList } from "@/lib/geminiClient";
import { useGeminiSuggestions } from "@/lib/useGeminiSuggestions";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { showUndoToast } from "@/lib/undoToast";
import { playPencilScribbleSound } from "@/lib/sounds";
import { triggerAllDoneCelebration } from "@/lib/celebration";
import { ScribbleText } from "@/components/tasks/ScribbleStrike";

const RepeatLoopIcon: React.FC<{
  className?: string;
  style?: React.CSSProperties;
}> = ({ className = "w-3.5 h-3.5", style }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    style={style}
    className={className}
  >
    <path
      d="M12.5 5.2A5 5 0 0 0 3.7 4.7M3.5 10.8a5 5 0 0 0 8.8.5"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
    />
    <path
      d="M10.7 5.3h2.1V3.2M5.3 10.7H3.2v2.1"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

function parseTimeString(timeStr: string): {
  hour: number;
  minute: string;
  period: "AM" | "PM";
  is24h: boolean;
} {
  if (!timeStr) return { hour: 9, minute: "30", period: "AM", is24h: false };
  if (timeStr === "Evening") return { hour: 7, minute: "00", period: "PM", is24h: false };
  if (timeStr === "Morning") return { hour: 9, minute: "00", period: "AM", is24h: false };

  const trimmed = timeStr.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\s*([APap][Mm]))?$/);
  if (!match) {
    const fallback = trimmed.match(/(\d+)(?::(\d+))?\s*(AM|PM)?/i);
    if (!fallback) return { hour: 9, minute: "30", period: "AM", is24h: false };
    const h = parseInt(fallback[1], 10);
    const m = fallback[2] ? fallback[2].padStart(2, "0") : "00";
    const p = fallback[3]?.toUpperCase() as "AM" | "PM" | undefined;
    if (p) {
      return { hour: h > 12 ? h - 12 : h === 0 ? 12 : h, minute: m, period: p, is24h: false };
    }
    if (h >= 0 && h <= 23) {
      return { hour: h, minute: m, period: h >= 12 ? "PM" : "AM", is24h: true };
    }
    return { hour: 9, minute: "30", period: "AM", is24h: false };
  }

  let hour = parseInt(match[1], 10);
  const minute = match[2];
  const ampm = match[3]?.toUpperCase();

  if (ampm === "AM" || ampm === "PM") {
    if (hour > 12) hour = hour - 12;
    if (hour === 0) hour = 12;
    return { hour, minute, period: ampm, is24h: false };
  } else {
    // 24-hour format
    if (hour > 23) hour = 23;
    if (hour < 0) hour = 0;
    return { hour, minute, period: hour >= 12 ? "PM" : "AM", is24h: true };
  }
}

function getThisWeekRemainingDays(): { day: string; dateStr: string }[] {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 = Sun, 1 = Mon...
  const mondayIndex = (dayOfWeek + 6) % 7;
  const daysLeft = 7 - mondayIndex;

  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const result: { day: string; dateStr: string }[] = [];

  // Start from tomorrow (i = 1) so Today is excluded from "This Week"
  for (let i = 1; i < daysLeft; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() + i);
    const dayName = dayNames[(mondayIndex + i) % 7];
    const label = `${dayName} (${d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    })})`;

    result.push({
      day: dayName,
      dateStr: label,
    });
  }

  // If today is Sunday (end of week), provide upcoming days
  if (result.length === 0) {
    for (let i = 1; i <= 6; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() + i);
      const dayName = dayNames[(mondayIndex + i) % 7];
      result.push({
        day: dayName,
        dateStr: `${dayName} (${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })})`,
      });
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// Smooth Animated Number Display
// ---------------------------------------------------------------------------
const SmoothNumber: React.FC<{
  value: string;
  direction: "up" | "down" | "none";
  isEditing: boolean;
  onStartEdit: () => void;
  inputRef: React.RefObject<HTMLInputElement>;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onBlur: () => void;
  onWheel: (e: React.WheelEvent) => void;
}> = ({
  value,
  direction,
  isEditing,
  onStartEdit,
  inputRef,
  onChange,
  onKeyDown,
  onBlur,
  onWheel,
}) => {
  const [displayVal, setDisplayVal] = useState(value);
  const [prevVal, setPrevVal] = useState<string | null>(null);
  const [animDir, setAnimDir] = useState<"up" | "down">("up");
  const [animKey, setAnimKey] = useState(0);

  // Sync state during render when prop changes
  if (value !== displayVal) {
    if (direction !== "none") {
      setPrevVal(displayVal);
      setDisplayVal(value);
      setAnimDir(direction);
      setAnimKey((k) => k + 1);
    } else {
      setDisplayVal(value);
      setPrevVal(null);
    }
  }

  // Clear previous value after animation completes
  useEffect(() => {
    if (prevVal !== null) {
      const timer = setTimeout(() => {
        setPrevVal(null);
      }, 160);
      return () => clearTimeout(timer);
    }
  }, [prevVal, animKey]);

  if (isEditing) {
    return (
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        onWheel={onWheel}
        autoFocus
        className="h-9 w-12 text-center text-[26px] font-sans font-semibold tabular-nums text-stone-900 dark:text-stone-100 bg-transparent rounded outline-none ring-1 ring-stone-400 dark:ring-[#526356]"
      />
    );
  }

  return (
    <div
      onClick={onStartEdit}
      onWheel={onWheel}
      className="relative h-9 w-12 overflow-hidden flex items-center justify-center font-sans text-[26px] font-semibold tabular-nums text-stone-900 dark:text-stone-100 cursor-pointer hover:bg-stone-100/50 dark:hover:bg-stone-800 rounded transition-colors select-none"
      title="Click to type, scroll to change"
    >
      {prevVal !== null && (
        <span
          key={`prev-${animKey}`}
          style={{
            animation: `${animDir === "up" ? "smoothNumUpOut" : "smoothNumDownOut"} 160ms cubic-bezier(0.16, 1, 0.3, 1) forwards`,
          }}
          className="absolute inset-0 flex items-center justify-center"
        >
          {prevVal}
        </span>
      )}
      <span
        key={`curr-${animKey}`}
        style={{
          animation:
            prevVal !== null
              ? `${animDir === "up" ? "smoothNumUpIn" : "smoothNumDownIn"} 160ms cubic-bezier(0.16, 1, 0.3, 1) forwards`
              : "none",
        }}
        className="absolute inset-0 flex items-center justify-center"
      >
        {displayVal}
      </span>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Time Math Helpers
// ---------------------------------------------------------------------------
function toMinutes(
  h: number,
  m: string | number,
  p: "AM" | "PM",
  is24: boolean
): number {
  const minNum = typeof m === "string" ? parseInt(m, 10) || 0 : m;
  let h24 = h;
  if (!is24) {
    if (p === "AM") {
      h24 = h === 12 ? 0 : h;
    } else {
      h24 = h === 12 ? 12 : h + 12;
    }
  }
  return h24 * 60 + minNum;
}

function minutesToTime(
  totalMin: number,
  is24: boolean
): { hour: number; minute: string; period: "AM" | "PM" } {
  const clamped = Math.max(0, Math.min(1439, totalMin));
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  const minute = String(m).padStart(2, "0");
  if (is24) {
    return { hour: h24, minute, period: h24 >= 12 ? "PM" : "AM" };
  } else {
    const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
    let hour = h24 % 12;
    if (hour === 0) hour = 12;
    return { hour, minute, period };
  }
}

function getEarliestValidTime(is24: boolean): {
  hour: number;
  minute: string;
  period: "AM" | "PM";
} {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  let targetMinutes = Math.ceil((currentMinutes + 1) / 5) * 5;
  if (targetMinutes >= 1440) targetMinutes = 1439;
  return minutesToTime(targetMinutes, is24);
}

function getDefaultTimeForToday(): string {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  // Default to 5:00 PM (1020 mins) or next 15-minute slot if already past 5 PM
  const targetMinutes = Math.max(17 * 60, Math.ceil((currentMinutes + 15) / 5) * 5);
  const clamped = Math.min(1439, targetMinutes);
  const t = minutesToTime(clamped, false);
  return `${t.hour}:${t.minute} ${t.period}`;
}

// ---------------------------------------------------------------------------
// Time Slot Helper (15-minute intervals)
// ---------------------------------------------------------------------------
interface TimeSlotOption {
  value: string;
  label: string;
  minutes: number;
}

function buildTimeSlots(is24h: boolean, isToday: boolean): TimeSlotOption[] {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const slots: TimeSlotOption[] = [];

  for (let m = 0; m < 1440; m += 15) {
    if (isToday && m <= nowMin) continue;
    const h24 = Math.floor(m / 60);
    const minStr = String(m % 60).padStart(2, "0");
    if (is24h) {
      const formatted = `${String(h24).padStart(2, "0")}:${minStr}`;
      slots.push({ value: formatted, label: formatted, minutes: m });
    } else {
      const period = h24 >= 12 ? "PM" : "AM";
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      const formatted = `${h12}:${minStr} ${period}`;
      slots.push({ value: formatted, label: formatted, minutes: m });
    }
  }
  return slots;
}

function formatTimeValueForFormat(timeStr: string, targetIs24h: boolean): string {
  if (!timeStr) return "";
  const p = parseTimeString(timeStr);
  const totalMin = toMinutes(p.hour, p.minute, p.period, p.is24h);
  const t = minutesToTime(totalMin, targetIs24h);
  return targetIs24h
    ? `${String(t.hour).padStart(2, "0")}:${t.minute}`
    : `${t.hour}:${t.minute} ${t.period}`;
}

// ---------------------------------------------------------------------------
// Modern Time Picker (Scrollable 15-min slot list matching DateTime picker)
// ---------------------------------------------------------------------------
interface ModernTimePickerProps {
  value: string;
  onChange: (timeDisplay: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  isToday?: boolean;
  fullWidthOnMobile?: boolean;
  size?: "sm" | "md";
}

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
  const [is24h, setIs24h] = useState(() => parseTimeString(value).is24h);

  useEffect(() => {
    if (value) {
      setIs24h(parseTimeString(value).is24h);
    }
  }, [value]);

  const slots = useMemo(() => buildTimeSlots(is24h, isToday), [is24h, isToday]);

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
      setPopoverShift(overflowRight > 0 ? Math.min(overflowRight, Math.max(0, rect.left - 12)) : 0);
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
        <AccessTimeOutlined
          className="!text-[15px] text-stone-400 dark:text-stone-500 shrink-0"
        />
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

// ---------------------------------------------------------------------------
// Modern Day Picker (Custom Dropdown)
// ---------------------------------------------------------------------------
interface ModernDayPickerProps {
  value: string;
  onChange: (day: string) => void;
  options: { day: string; dateStr: string }[];
  fullWidthOnMobile?: boolean;
  size?: "sm" | "md";
}

const ModernDayPicker: React.FC<ModernDayPickerProps> = ({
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
        <CalendarTodayOutlined
          className="!text-[14px] text-stone-400 dark:text-stone-500 shrink-0"
        />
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

// ---------------------------------------------------------------------------
// Modern Combined Date & Time Picker (Calendar + Time Slots)
// ---------------------------------------------------------------------------
interface ModernDateTimePickerProps {
  dateValue: string;
  timeValue: string;
  isNoDate: boolean;
  onChangeDate: (dateDisplay: string) => void;
  onChangeTime: (timeDisplay: string) => void;
  onChangeNoDate: (noDate: boolean) => void;
  minDate?: Date;
  fullWidthOnMobile?: boolean;
  size?: "sm" | "md";
}

const ModernDateTimePicker: React.FC<ModernDateTimePickerProps> = ({
  dateValue,
  timeValue,
  isNoDate,
  onChangeDate,
  onChangeTime,
  onChangeNoDate,
  minDate,
  fullWidthOnMobile = false,
  size = "sm",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [popoverShift, setPopoverShift] = useState(0);
  const [viewDate, setViewDate] = useState(() => new Date());
  const [monthDirection, setMonthDirection] = useState<"next" | "prev" | "none">("none");
  const [is24h, setIs24h] = useState(() => parseTimeString(timeValue).is24h);
  const popoverRef = useRef<HTMLDivElement>(null);
  const timeListRef = useRef<HTMLDivElement>(null);
  const calendarSwipeRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (timeValue) {
      setIs24h(parseTimeString(timeValue).is24h);
    }
  }, [timeValue]);

  const today = useMemo(() => {
    const base = minDate || new Date();
    return new Date(base.getFullYear(), base.getMonth(), base.getDate());
  }, [minDate]);

  const isSelectedDateToday = useMemo(() => {
    if (isNoDate || !dateValue) return false;
    const todayStr = today.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return dateValue.trim() === todayStr.trim();
  }, [isNoDate, dateValue, today]);

  const timeSlots = useMemo(
    () => buildTimeSlots(is24h, isSelectedDateToday),
    [is24h, isSelectedDateToday]
  );

  const selectedMinutes = useMemo(() => {
    if (!timeValue) return null;
    const p = parseTimeString(timeValue);
    return toMinutes(p.hour, p.minute, p.period, p.is24h);
  }, [timeValue]);

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    if (nextOpen && popoverRef.current && typeof window !== "undefined") {
      const rect = popoverRef.current.getBoundingClientRect();
      const popoverWidth = Math.min(490, window.innerWidth - 24);
      const maxLeft = Math.max(12, window.innerWidth - 12 - popoverWidth);
      const desiredLeft = Math.max(12, Math.min(rect.left, maxLeft));
      setPopoverShift(rect.left - desiredLeft);
    }
    setIsOpen(nextOpen);
  };

  // Scroll selected or 09:00 slot into view when opened
  useEffect(() => {
    if (!isOpen || !timeListRef.current) return;
    const target =
      timeListRef.current.querySelector<HTMLElement>('[data-selected="true"]') ??
      timeListRef.current.querySelector<HTMLElement>('[data-default-scroll="true"]');
    if (target) {
      target.scrollIntoView({ block: "center" });
    }
  }, [isOpen, is24h]);

  useEffect(() => {
    if (!isOpen || isMobile) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, isMobile]);

  useEffect(() => {
    if (!isOpen || isMobile) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, isMobile]);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const isPrevMonthDisabled =
    year < today.getFullYear() ||
    (year === today.getFullYear() && month <= today.getMonth());

  const monthName = viewDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  const calendarDays = useMemo(() => {
    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();
    const days: (number | null)[] = [];
    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }
    for (let d = 1; d <= totalDays; d++) {
      days.push(d);
    }
    return days;
  }, [year, month]);

  const handlePrevMonth = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isPrevMonthDisabled) return;
    setMonthDirection("prev");
    setViewDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setMonthDirection("next");
    setViewDate(new Date(year, month + 1, 1));
  };

  const handleCalendarTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    calendarSwipeRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleCalendarTouchEnd = (e: React.TouchEvent) => {
    const start = calendarSwipeRef.current;
    calendarSwipeRef.current = null;
    if (!start || e.changedTouches.length === 0) return;

    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) {
        handleNextMonth();
      } else {
        handlePrevMonth();
      }
    }
  };

  const handleSelectDay = (day: number) => {
    const d = new Date(year, month, day);
    d.setHours(0, 0, 0, 0);
    if (d < today) return;
    const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    onChangeNoDate(false);
    onChangeDate(dateStr);
  };

  const handleToggleFormat = (next24h: boolean) => {
    setIs24h(next24h);
    if (timeValue) {
      onChangeTime(formatTimeValueForFormat(timeValue, next24h));
    }
  };

  // Format summary date for footer (e.g., "Thursday, Dec 17")
  const summaryDateLabel = useMemo(() => {
    if (isNoDate || !dateValue) return "";
    const parsed = new Date(`${dateValue}, ${year}`);
    if (Number.isNaN(parsed.getTime())) return dateValue;
    return parsed.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  }, [isNoDate, dateValue, year]);

  const triggerDateDisplay = isSelectedDateToday ? "Today" : dateValue;

  const triggerLabel = isNoDate
    ? "No date"
    : triggerDateDisplay
    ? timeValue
      ? `${triggerDateDisplay} · ${timeValue}`
      : triggerDateDisplay
    : "Pick date & time";

  const pickerBody = (
    <>
      <style>{`
        @keyframes monthSlideNext {
          from { opacity: 0; transform: translateX(12px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes monthSlidePrev {
          from { opacity: 0; transform: translateX(-12px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>
          {/* Main Two-Column Body */}
          <div className="flex flex-col sm:flex-row">
            {/* Left Column: Calendar */}
            <div
              onTouchStart={handleCalendarTouchStart}
              onTouchEnd={handleCalendarTouchEnd}
              className="flex-1 p-3.5 sm:p-4 overflow-hidden touch-pan-y"
            >
              {/* Month Header */}
              <div className="flex items-center justify-between mb-3 px-1">
                <button
                  type="button"
                  disabled={isPrevMonthDisabled}
                  onClick={handlePrevMonth}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    isPrevMonthDisabled
                      ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600"
                      : "hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 cursor-pointer"
                  }`}
                  title={isPrevMonthDisabled ? "Previous month disabled" : "Previous month"}
                >
                  <ChevronLeft className="!text-[17px]" />
                </button>
                <span
                  key={`header-${year}-${month}`}
                  style={{
                    animation:
                      monthDirection === "next"
                        ? "monthSlideNext 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                        : monthDirection === "prev"
                        ? "monthSlidePrev 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                        : undefined,
                  }}
                  className="text-[13px] font-semibold text-stone-900 dark:text-stone-100"
                >
                  {monthName}
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 transition-colors cursor-pointer"
                  title="Next month"
                >
                  <ChevronRight className="!text-[17px]" />
                </button>
              </div>

              {/* Day labels */}
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-stone-400 dark:text-stone-500 mb-1.5">
                <span>Sun</span>
                <span>Mon</span>
                <span>Tue</span>
                <span>Wed</span>
                <span>Thu</span>
                <span>Fri</span>
                <span>Sat</span>
              </div>

              {/* Calendar Day Grid */}
              <div
                key={`grid-${year}-${month}`}
                style={{
                  animation:
                    monthDirection === "next"
                      ? "monthSlideNext 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                      : monthDirection === "prev"
                      ? "monthSlidePrev 220ms cubic-bezier(0.22, 1, 0.36, 1)"
                      : undefined,
                }}
                className="grid grid-cols-7 gap-1 text-center"
              >
                {calendarDays.map((d, index) => {
                  if (d === null) {
                    return <span key={`empty-${index}`} className="h-8" />;
                  }
                  const cellDate = new Date(year, month, d);
                  cellDate.setHours(0, 0, 0, 0);
                  const isPast = cellDate < today;
                  const isToday = cellDate.getTime() === today.getTime();
                  const dateStr = cellDate.toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  });
                  const isSelected = !isNoDate && dateValue.trim() === dateStr.trim();

                  return (
                    <button
                      key={`day-${d}`}
                      type="button"
                      disabled={isPast}
                      onClick={() => !isPast && handleSelectDay(d)}
                      className={`relative h-8 w-8 sm:h-9 sm:w-9 mx-auto rounded-full text-[13px] font-medium flex flex-col items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isPast
                          ? "line-through opacity-35 cursor-not-allowed text-stone-400 dark:text-stone-600 select-none"
                          : isSelected
                          ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 font-semibold shadow-xs cursor-pointer active:scale-95"
                          : "text-stone-800 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer active:scale-95"
                      }`}
                    >
                      <span className="leading-none">{d}</span>
                      {isToday && (
                        <span
                          className={`absolute bottom-1 w-1 h-1 rounded-full ${
                            isSelected
                              ? "bg-white dark:bg-stone-900"
                              : "bg-stone-900 dark:bg-stone-200"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Column: Scrollable Time Slots */}
            <div className="sm:w-[208px] border-t sm:border-t-0 sm:border-l border-stone-200 dark:border-stone-800 flex flex-col">
              <div className="px-3.5 pt-3.5 pb-2.5 flex items-center justify-between border-b border-stone-100 dark:border-stone-800/80">
                <span className="text-xs font-semibold text-stone-500 dark:text-stone-400">
                  Time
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

              <div
                ref={timeListRef}
                className="flex flex-row sm:flex-col overflow-x-auto sm:overflow-x-visible sm:overflow-y-auto sm:max-h-[264px] p-3 sm:p-3.5 gap-2 sm:gap-2.5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-stone-300/70 dark:[&::-webkit-scrollbar-thumb]:bg-stone-700"
              >
                {timeSlots.map((slot) => {
                  const isSelected = !isNoDate && selectedMinutes === slot.minutes;
                  const isDefaultScroll = slot.minutes === 9 * 60;
                  return (
                    <button
                      key={slot.value}
                      type="button"
                      data-selected={isSelected ? "true" : undefined}
                      data-default-scroll={isDefaultScroll ? "true" : undefined}
                      onClick={() => {
                        onChangeNoDate(false);
                        if (isSelected) {
                          onChangeTime("");
                        } else {
                          onChangeTime(slot.value);
                        }
                      }}
                      className={`w-auto sm:w-full h-9 sm:h-10 px-3.5 sm:px-4 rounded-full text-[13px] font-medium whitespace-nowrap flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] cursor-pointer shrink-0 ${
                        isSelected
                          ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 font-semibold shadow-xs"
                          : "bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700/70 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                      }`}
                    >
                      {slot.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Summary Bar */}
          <div className="px-4 py-3 border-t border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-900/90 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-stone-600 dark:text-stone-400">
              {isNoDate ? (
                <span>No specific date selected.</span>
              ) : (
                <>
                  Scheduled for{" "}
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {summaryDateLabel}
                  </span>
                  {timeValue && (
                    <>
                      {" "}
                      at{" "}
                      <span className="font-semibold text-stone-900 dark:text-stone-100">
                        {timeValue}
                      </span>
                    </>
                  )}
                  .
                </>
              )}
            </p>
            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={() => {
                  if (isSelectedDateToday) {
                    setIsOpen(false);
                    return;
                  }
                  const todayStr = today.toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  });
                  onChangeNoDate(false);
                  onChangeDate(todayStr);
                  setViewDate(new Date(today));
                }}
                className={`h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  isSelectedDateToday
                    ? "bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900 border-stone-800 dark:border-stone-200"
                    : "bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeNoDate(true);
                  onChangeTime("");
                  setIsOpen(false);
                }}
                className={`h-8 px-3 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                  isNoDate
                    ? "bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900 border-stone-800 dark:border-stone-200"
                    : "bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700"
                }`}
              >
                No date
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="h-8 px-4 rounded-full bg-stone-900 hover:bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
    </>
  );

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
        <CalendarMonthOutlined className="!text-[15px] text-stone-400 dark:text-stone-500 shrink-0" />
        <span className="leading-none">{triggerLabel}</span>
      </button>

      {isMobile ? (
        <Dialog
          open={isOpen}
          onClose={() => setIsOpen(false)}
          TransitionComponent={DialogTransition}
          transitionDuration={{ enter: 220, exit: 160 }}
          PaperProps={{
            elevation: 0,
            className:
              "!m-3 !rounded-[24px] !p-0 !bg-white/85 dark:!bg-stone-900/85 !bg-none backdrop-blur-2xl backdrop-saturate-150 !border !border-stone-200/80 dark:!border-stone-800 shadow-2xl w-full max-w-[400px] !overflow-hidden select-none",
          }}
        >
          {pickerBody}
        </Dialog>
      ) : (
        <div
          style={{ left: -popoverShift }}
          aria-hidden={!isOpen}
          className={`absolute top-full mt-2 z-50 w-[min(490px,calc(100vw-24px))] rounded-2xl bg-white/95 dark:bg-stone-900/95 backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/90 dark:border-white/15 shadow-[0_20px_56px_rgba(24,24,27,0.16),0_4px_12px_rgba(24,24,27,0.06)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden select-none origin-top transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isOpen
              ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
              : "opacity-0 scale-95 -translate-y-1 pointer-events-none"
          }`}
        >
          {pickerBody}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// SectionSwitch & SectionInputSlot Helpers
// ---------------------------------------------------------------------------
const SECTION_OPTIONS: { id: TaskSection; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "this_week", label: "This Week" },
  { id: "later", label: "Later" },
];

const SectionSwitch: React.FC<{
  value: TaskSection;
  onChange: (section: TaskSection) => void;
  variant?: "inline" | "modal";
  fullWidthOnMobile?: boolean;
}> = ({ value, onChange, variant = "inline", fullWidthOnMobile = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Partial<Record<TaskSection, HTMLButtonElement | null>>>({});
  const [pill, setPill] = useState<{ left: number; width: number }>({ left: 0, width: 0 });
  const [canAnimate, setCanAnimate] = useState(false);

  const updatePill = useCallback(() => {
    const activeBtn = btnRefs.current[value];
    if (!activeBtn) return;
    setPill({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
  }, [value]);

  useLayoutEffect(() => {
    updatePill();
  }, [updatePill]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setCanAnimate(true));
    const container = containerRef.current;
    let observer: ResizeObserver | undefined;
    if (container && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updatePill);
      observer.observe(container);
    }
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [updatePill]);

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center p-1 border ${
        variant === "modal" ? "rounded-full" : "rounded-xl"
      } ${
        fullWidthOnMobile ? "w-full sm:w-fit" : "w-fit"
      } ${
        variant === "modal"
          ? "bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700/50"
          : "bg-stone-200/60 dark:bg-stone-800/80 border-stone-300/40 dark:border-stone-700/50"
      }`}
    >
      <div
        aria-hidden="true"
        className={`absolute top-1 bottom-1 left-0 bg-white dark:bg-stone-700 shadow-xs pointer-events-none ${
          variant === "modal" ? "rounded-full" : "rounded-lg"
        } ${
          canAnimate
            ? "transition-[transform,width] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            : ""
        }`}
        style={{
          width: pill.width,
          transform: `translateX(${pill.left}px)`,
          opacity: pill.width > 0 ? 1 : 0,
        }}
      />
      {SECTION_OPTIONS.map((sec) => {
        const isSelected = value === sec.id;
        return (
          <button
            key={sec.id}
            ref={(el) => {
              btnRefs.current[sec.id] = el;
            }}
            type="button"
            onClick={() => onChange(sec.id)}
            className={`relative z-10 whitespace-nowrap transition-colors duration-200 cursor-pointer ${
              variant === "modal"
                ? "rounded-full px-3 sm:px-3.5 py-1.5 text-xs sm:text-[13px]"
                : "rounded-lg px-2.5 py-1.5 text-xs"
            } ${
              fullWidthOnMobile ? "flex-1 sm:flex-none text-center" : ""
            } ${
              isSelected
                ? "text-stone-900 dark:text-stone-100 font-semibold"
                : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200 font-medium"
            }`}
          >
            {sec.label}
          </button>
        );
      })}
    </div>
  );
};

const SECTION_ORDER: Partial<Record<TaskSection, number>> = {
  today: 0,
  this_week: 1,
  later: 2,
};

const EASE_OUT_EXPO = "cubic-bezier(0.22, 1, 0.36, 1)";
const TRANSITION_MS = 250;

const SectionInputsTransition: React.FC<{
  section: TaskSection;
  panels: Partial<Record<TaskSection, React.ReactNode>>;
  fullWidthOnMobile?: boolean;
}> = ({ section, panels, fullWidthOnMobile = false }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRefs = useRef<Partial<Record<TaskSection, HTMLDivElement | null>>>({});
  const prevSectionRef = useRef<TaskSection>(section);
  const isFirstMountRef = useRef(true);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const expandFullWidthOnMobile = fullWidthOnMobile;

  useLayoutEffect(() => {
    const container = containerRef.current;
    const activePanel = panelRefs.current[section];
    if (!container || !activePanel) return;

    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      prevSectionRef.current = section;
      return;
    }

    const prevSection = prevSectionRef.current;
    if (prevSection === section) return;
    prevSectionRef.current = section;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const dir = (SECTION_ORDER[section] ?? 0) >= (SECTION_ORDER[prevSection] ?? 0) ? 1 : -1;
    const exitingPanel = panelRefs.current[prevSection] ?? null;

    // Reset any stale inline styles on other panels from interrupted transitions
    for (const { id } of SECTION_OPTIONS) {
      if (id !== section && id !== prevSection) {
        const p = panelRefs.current[id];
        if (p) {
          p.style.transition = "";
          p.style.opacity = "";
          p.style.transform = "";
          p.style.visibility = "";
        }
      }
    }

    const isMobile = typeof window !== "undefined" && window.innerWidth < 640;
    const animateWidth = !fullWidthOnMobile || !isMobile;

    // Snapshot current visual dimensions before measuring target
    const startRect = container.getBoundingClientRect();

    // Measure target dimensions at natural layout
    container.style.transition = "none";
    if (animateWidth) {
      container.style.width = "auto";
    }
    container.style.height = "auto";
    activePanel.style.minWidth = "";
    const targetRect = container.getBoundingClientRect();

    // Lock starting dimensions and clip during transition
    if (animateWidth) {
      container.style.width = `${startRect.width}px`;
      activePanel.style.minWidth = `${targetRect.width}px`;
    }
    container.style.height = `${startRect.height}px`;
    container.style.overflow = "hidden";

    activePanel.style.transition = "none";
    activePanel.style.opacity = "0";
    activePanel.style.transform = `translate3d(${dir * 8}px, 0, 0)`;

    if (exitingPanel) {
      exitingPanel.style.visibility = "visible";
      exitingPanel.style.transition = "none";
      exitingPanel.style.opacity = "1";
      exitingPanel.style.transform = "translate3d(0, 0, 0)";
    }

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const containerTransition = animateWidth
        ? `width ${TRANSITION_MS}ms ${EASE_OUT_EXPO}, height ${TRANSITION_MS}ms ${EASE_OUT_EXPO}`
        : `height ${TRANSITION_MS}ms ${EASE_OUT_EXPO}`;
      const panelTransition = `opacity ${TRANSITION_MS}ms ${EASE_OUT_EXPO}, transform ${TRANSITION_MS}ms ${EASE_OUT_EXPO}`;

      container.style.transition = containerTransition;
      if (animateWidth) {
        container.style.width = `${targetRect.width}px`;
      }
      container.style.height = `${targetRect.height}px`;

      activePanel.style.transition = panelTransition;
      activePanel.style.opacity = "1";
      activePanel.style.transform = "translate3d(0, 0, 0)";

      if (exitingPanel) {
        exitingPanel.style.transition = `opacity 160ms ${EASE_OUT_EXPO}, transform ${TRANSITION_MS}ms ${EASE_OUT_EXPO}`;
        exitingPanel.style.opacity = "0";
        exitingPanel.style.transform = `translate3d(${-dir * 8}px, 0, 0)`;
      }
    });

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (containerRef.current) {
        containerRef.current.style.transition = "";
        containerRef.current.style.width = "";
        containerRef.current.style.height = "";
        containerRef.current.style.overflow = "";
      }
      if (activePanel) {
        activePanel.style.minWidth = "";
        activePanel.style.transition = "";
        activePanel.style.opacity = "";
        activePanel.style.transform = "";
      }
      if (exitingPanel) {
        exitingPanel.style.transition = "";
        exitingPanel.style.opacity = "";
        exitingPanel.style.transform = "";
        exitingPanel.style.visibility = "";
      }
    }, TRANSITION_MS + 30);
  }, [section, fullWidthOnMobile]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative z-30 ${expandFullWidthOnMobile ? "w-full sm:w-auto" : "w-auto"}`}
    >
      {SECTION_OPTIONS.map(({ id }) => {
        const isActive = id === section;
        return (
          <div
            key={id}
            ref={(el) => {
              panelRefs.current[id] = el;
            }}
            aria-hidden={!isActive}
            className={
              isActive
                ? `relative z-20 ${fullWidthOnMobile ? "w-full sm:w-auto" : ""}`
                : `absolute top-0 left-0 z-10 opacity-0 pointer-events-none invisible ${
                    fullWidthOnMobile ? "w-full sm:w-auto" : ""
                  }`
            }
          >
            {panels[id]}
          </div>
        );
      })}
    </div>
  );
};

const SectionInputSlot: React.FC<{
  active: boolean;
  collapseMarginClass?: string;
  activeClassName?: string;
  children: React.ReactNode;
}> = ({ active, collapseMarginClass = "-ml-2", activeClassName = "", children }) => {
  const slotRef = useRef<HTMLDivElement>(null);
  const isFirstMountRef = useRef(true);
  const timerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = slotRef.current;
    if (!el) return;

    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      if (!active) {
        el.style.width = "0px";
        el.style.overflow = "hidden";
        el.style.opacity = "0";
        el.style.transform = "scale(0.95)";
      }
      return;
    }

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const startWidth = el.getBoundingClientRect().width;
    let targetWidth = 0;

    if (active) {
      el.style.transition = "none";
      el.style.width = "auto";
      targetWidth = el.getBoundingClientRect().width;
    }

    el.style.transition = "none";
    el.style.width = `${startWidth}px`;
    el.style.overflow = "hidden";
    void el.offsetWidth;

    el.style.transition = `width ${TRANSITION_MS}ms ${EASE_OUT_EXPO}, opacity ${TRANSITION_MS}ms ${EASE_OUT_EXPO}, transform ${TRANSITION_MS}ms ${EASE_OUT_EXPO}, margin ${TRANSITION_MS}ms ${EASE_OUT_EXPO}`;
    el.style.width = `${targetWidth}px`;
    el.style.opacity = active ? "1" : "0";
    el.style.transform = active ? "scale(1)" : "scale(0.95)";

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (!slotRef.current) return;
      if (active) {
        slotRef.current.style.transition = "";
        slotRef.current.style.width = "";
        slotRef.current.style.overflow = "";
        slotRef.current.style.opacity = "";
        slotRef.current.style.transform = "";
      }
    }, TRANSITION_MS + 20);
  }, [active]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={slotRef}
      aria-hidden={!active}
      className={`relative origin-left ${
        active
          ? `z-30 ${activeClassName}`
          : `z-0 h-9 pointer-events-none ${collapseMarginClass}`
      }`}
    >
      {children}
    </div>
  );
};

// ---------------------------------------------------------------------------
// TasksView Component
// ---------------------------------------------------------------------------
const TasksView: React.FC = () => {
  const dispatch = useAppDispatch();
  const { tasks, suggestedTodos, suggestedNoteTitle } =
    useAppSelector((state) => state.tasks);

  // Periodic timer (every 30s) to keep visual past-due status and day rollovers accurate in real-time
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const todayKey = `${currentDate.getFullYear()}-${currentDate.getMonth()}-${currentDate.getDate()}`;
  const prevTodayKeyRef = useRef(todayKey);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentDate(new Date());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (prevTodayKeyRef.current !== todayKey) {
      prevTodayKeyRef.current = todayKey;
      dispatch(taskActions.setSelectedDate(currentDate.getDate()));
    }
  }, [todayKey, currentDate, dispatch]);

  // Days left in current week (excluding Today)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const remainingDays = useMemo(() => getThisWeekRemainingDays(), [todayKey]);

  // Inline "New Task" form state
  const [isAdding, setIsAdding] = useState(false);
  const [creatorSettled, setCreatorSettled] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newTag, setNewTag] = useState("");
  const [newSubtasks, setNewSubtasks] = useState<SubtaskItem[]>([]);
  const [newSubtaskDraft, setNewSubtaskDraft] = useState("");
  const [newScheduleDate, setNewScheduleDate] = useState(() =>
    new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })
  );
  const [newScheduleTime, setNewScheduleTime] = useState("");
  const [newIsNoDate, setNewIsNoDate] = useState(false);
  const [newRecurrence, setNewRecurrence] = useState<TaskRecurrence | null>(null);
  const [repeatSpinCount, setRepeatSpinCount] = useState(0);

  const deriveSectionFromSchedule = useCallback(
    (scheduleDate: string, isNoDateFlag: boolean): TaskSection => {
      if (isNoDateFlag || !scheduleDate) return "later";
      const todayStr = new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
      if (scheduleDate.trim() === todayStr) return "today";

      const now = new Date();
      const mondayIndex = (now.getDay() + 6) % 7;
      if (mondayIndex < 6) {
        const isThisWeek = remainingDays.some((item) => {
          const match = item.dateStr.match(/\(([^)]+)\)/);
          return match && match[1].trim() === scheduleDate.trim();
        });
        if (isThisWeek) return "this_week";
      }
      return "later";
    },
    [remainingDays]
  );

  const resolveDueDisplayFromSchedule = useCallback(
    (
      section: TaskSection,
      scheduleDate: string,
      scheduleTime: string,
      isNoDateFlag: boolean
    ): string => {
      if (section === "today") {
        return scheduleTime.trim() || "Today";
      }
      if (section === "this_week") {
        const matched = remainingDays.find((item) => {
          const match = item.dateStr.match(/\(([^)]+)\)/);
          return match && match[1].trim() === scheduleDate.trim();
        });
        const dayLabel = matched?.day || remainingDays[0]?.day || "Fri";
        return scheduleTime.trim() ? `${dayLabel} ${scheduleTime.trim()}` : dayLabel;
      }
      if (isNoDateFlag || !scheduleDate) {
        return "No date";
      }
      return scheduleTime.trim()
        ? `${scheduleDate} ${scheduleTime.trim()}`
        : scheduleDate;
    },
    [remainingDays]
  );

  const newDerivedSection = useMemo<TaskSection>(
    () => deriveSectionFromSchedule(newScheduleDate, newIsNoDate),
    [deriveSectionFromSchedule, newScheduleDate, newIsNoDate]
  );

  // Edit Task modal state
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editScheduleDate, setEditScheduleDate] = useState("");
  const [editScheduleTime, setEditScheduleTime] = useState("");
  const [editIsNoDate, setEditIsNoDate] = useState(false);
  const [editTag, setEditTag] = useState("");
  const [editRecurrence, setEditRecurrence] = useState<TaskRecurrence | null>(null);
  const [editRepeatSpinCount, setEditRepeatSpinCount] = useState(0);
  const [editSubtasks, setEditSubtasks] = useState<SubtaskItem[]>([]);
  const [editSubtaskDraft, setEditSubtaskDraft] = useState("");
  const [editInitialSnapshot, setEditInitialSnapshot] = useState<{
    title: string;
    scheduleDate: string;
    scheduleTime: string;
    isNoDate: boolean;
    tag: string;
    recurrence: TaskRecurrence | null;
    subtasks: SubtaskItem[];
  } | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  // Delete Task confirmation state
  const [deletingTask, setDeletingTask] = useState<{ id: string; title: string } | null>(null);
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);

  const editDerivedSection = useMemo<TaskSection>(
    () => deriveSectionFromSchedule(editScheduleDate, editIsNoDate),
    [deriveSectionFromSchedule, editScheduleDate, editIsNoDate]
  );

  const newTaskGemini = useGeminiSuggestions({
    enabled: isAdding,
    kind: "task",
    title: newTitle,
    section: newDerivedSection,
    currentTagString: newTag,
    minChars: 6,
  });

  const editTaskGemini = useGeminiSuggestions({
    enabled: Boolean(editingTask),
    itemKey: editingTask?.id ?? "edit",
    kind: "task",
    title: editTitle,
    section: editDerivedSection,
    currentTagString: editTag,
    minChars: 6,
  });

  const handleStartEdit = (task: TaskItem) => {
    const initialTag =
      task.tags && task.tags.length > 0 ? formatTagInput(task.tags.join(" ")) : "";
    const initialSubtasks = Array.isArray(task.subtasks)
      ? task.subtasks.map((s) => ({ ...s }))
      : [];

    const todayStr = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    const timeMatch = task.dueDisplay.match(/(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)/);
    let initialScheduleDate = todayStr;
    let initialScheduleTime = timeMatch ? timeMatch[1] : "";
    let initialIsNoDate = false;

    if (task.section === "today") {
      initialScheduleDate = todayStr;
    } else if (task.section === "this_week") {
      const dayMatch = task.dueDisplay.match(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i);
      const matchedDay = dayMatch
        ? dayMatch[1].charAt(0).toUpperCase() + dayMatch[1].slice(1).toLowerCase()
        : remainingDays[0]?.day || "Fri";
      const weekEntry = remainingDays.find((item) => item.day === matchedDay);
      const extracted = weekEntry?.dateStr.match(/\(([^)]+)\)/)?.[1];
      initialScheduleDate = extracted || todayStr;
    } else if (task.section === "later") {
      if (task.dueDisplay.toLowerCase().includes("no date")) {
        initialIsNoDate = true;
        initialScheduleDate = "";
        initialScheduleTime = "";
      } else {
        const dateMatch = task.dueDisplay.match(/([A-Za-z]{3}\s+\d{1,2})/);
        const d = new Date();
        d.setDate(d.getDate() + 7);
        const defaultDate = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        initialScheduleDate = dateMatch ? dateMatch[1] : defaultDate;
      }
    }

    setEditingTask(task);
    setEditTitle(task.title);
    setEditTag(initialTag);
    const initialRecurrence = task.recurrence ?? null;
    setEditRecurrence(initialRecurrence);
    setEditRepeatSpinCount(0);
    setEditSubtasks(initialSubtasks);
    setEditSubtaskDraft("");
    setEditScheduleDate(initialScheduleDate);
    setEditScheduleTime(initialScheduleTime);
    setEditIsNoDate(initialIsNoDate);
    setShowDiscardConfirm(false);
    setEditInitialSnapshot({
      title: task.title,
      scheduleDate: initialScheduleDate,
      scheduleTime: initialScheduleTime,
      isNoDate: initialIsNoDate,
      tag: initialTag,
      recurrence: initialRecurrence,
      subtasks: initialSubtasks.map((s) => ({ ...s })),
    });
  };

  const hasEditChanges = useMemo(() => {
    if (!editingTask || !editInitialSnapshot) return false;
    if (editTitle !== editInitialSnapshot.title) return true;
    if (editTag !== editInitialSnapshot.tag) return true;
    if (editRecurrence !== editInitialSnapshot.recurrence) return true;
    if (editSubtaskDraft.trim().length > 0) return true;
    if (editIsNoDate !== editInitialSnapshot.isNoDate) return true;
    if (!editIsNoDate) {
      if (editScheduleDate !== editInitialSnapshot.scheduleDate) return true;
      if (editScheduleTime !== editInitialSnapshot.scheduleTime) return true;
    }

    if (editSubtasks.length !== editInitialSnapshot.subtasks.length) return true;
    return editSubtasks.some((sub, index) => {
      const orig = editInitialSnapshot.subtasks[index];
      return !orig || sub.id !== orig.id || sub.title !== orig.title || sub.completed !== orig.completed;
    });
  }, [
    editingTask,
    editInitialSnapshot,
    editTitle,
    editScheduleDate,
    editScheduleTime,
    editIsNoDate,
    editTag,
    editRecurrence,
    editSubtasks,
    editSubtaskDraft,
  ]);

  const closeEditModal = () => {
    setEditingTask(null);
    setEditInitialSnapshot(null);
    setShowDiscardConfirm(false);
  };

  const handleAttemptCloseEdit = (reason?: "backdropClick" | "escapeKeyDown" | "buttonClick") => {
    if (hasEditChanges) {
      if (reason === "escapeKeyDown" && showDiscardConfirm) {
        setShowDiscardConfirm(false);
        return;
      }
      setShowDiscardConfirm(true);
      return;
    }
    closeEditModal();
  };

  const handleSaveEdit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;

    const dueDisplay = resolveDueDisplayFromSchedule(
      editDerivedSection,
      editScheduleDate,
      editScheduleTime,
      editIsNoDate
    );

    const tags = editTag
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => (t.startsWith("#") ? t : `#${t}`));

    const finalSubtasks = editSubtaskDraft.trim()
      ? [
          ...editSubtasks,
          {
            id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            title: editSubtaskDraft.trim(),
            completed: false,
          },
        ]
      : editSubtasks;

    dispatch(
      taskActions.updateTask({
        id: editingTask.id,
        title: editTitle.trim(),
        section: editDerivedSection,
        tags,
        subtasks: finalSubtasks,
        dueDisplay,
        recurrence: editRecurrence,
      })
    );

    closeEditModal();
  };

  const handleConfirmDeleteTask = () => {
    if (deletingTask) {
      triggerHaptic("heavy");
      const taskIndex = tasks.findIndex((t) => t.id === deletingTask.id);
      const snapshot = taskIndex !== -1 ? tasks[taskIndex] : null;
      dispatch(taskActions.deleteTask(deletingTask.id));
      if (snapshot) {
        const taskLabel = snapshot.title.trim()
          ? `Deleted "${snapshot.title.trim()}"`
          : "Task deleted";
        showUndoToast({
          label: taskLabel,
          onUndo: () =>
            dispatch(taskActions.restoreTask({ task: snapshot, index: taskIndex })),
        });
      }
      if (editingTask && editingTask.id === deletingTask.id) {
        closeEditModal();
      }
      setDeletingTask(null);
    }
  };

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isAdding) {
      inputRef.current?.focus({ preventScroll: true });
    } else if (document.activeElement instanceof HTMLElement) {
      const creatorEl = inputRef.current?.closest("[data-new-task-creator]");
      if (creatorEl?.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }
  }, [isAdding]);

  useEffect(() => {
    const handleNewTaskShortcut = () => {
      setIsAdding(true);
      requestAnimationFrame(() => {
        inputRef.current?.focus({ preventScroll: true });
      });
    };
    window.addEventListener(MORI_NEW_TASK_EVENT, handleNewTaskShortcut);
    return () => {
      window.removeEventListener(MORI_NEW_TASK_EVENT, handleNewTaskShortcut);
    };
  }, []);

  // Exclude tasks completed on previous days and roll scheduled tasks into today/overdue as days pass
  const activeTasks = useMemo(
    () =>
      tasks
        .filter((t) => !isTaskCompletedBeforeToday(t, currentDate))
        .map((t) => {
          const effectiveSection = getEffectiveTaskSection(t, currentDate);
          const effectiveDueDisplay = getEffectiveDueDisplay(t, effectiveSection, currentDate);
          if (effectiveSection === t.section && effectiveDueDisplay === t.dueDisplay) {
            return t;
          }
          return {
            ...t,
            section: effectiveSection,
            dueDisplay: effectiveDueDisplay,
          };
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, todayKey]
  );

  const pastCompletedTasks = useMemo(
    () =>
      tasks
        .filter((t) => isTaskCompletedBeforeToday(t, currentDate))
        .sort(
          (a, b) =>
            (getTaskCompletedTimestamp(b) ?? 0) -
            (getTaskCompletedTimestamp(a) ?? 0)
        ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, todayKey]
  );
  const [showCompleted, setShowCompleted] = useState(false);
  const [selectedTaskTag, setSelectedTaskTag] = useState<string>("All");
  const [mountTime] = useState(() => Date.now());

  const taskTags = useMemo(() => {
    const counts = new Map<string, number>();
    const displayMap = new Map<string, string>();
    for (const t of [...activeTasks, ...pastCompletedTasks]) {
      for (const raw of t.tags ?? []) {
        const cleaned = raw.trim().replace(/^#+/, "");
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (!displayMap.has(key)) {
          displayMap.set(key, cleaned.charAt(0).toUpperCase() + cleaned.slice(1));
        }
      }
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key]) => displayMap.get(key)!);
    return ["All", ...sorted];
  }, [activeTasks, pastCompletedTasks]);

  const effectiveSelectedTaskTag = taskTags.includes(selectedTaskTag)
    ? selectedTaskTag
    : "All";

  const matchesTagFilter = useCallback(
    (t: TaskItem) => {
      if (effectiveSelectedTaskTag === "All") return true;
      const target = effectiveSelectedTaskTag.toLowerCase();
      return (t.tags ?? []).some(
        (raw) => raw.trim().replace(/^#+/, "").toLowerCase() === target
      );
    },
    [effectiveSelectedTaskTag]
  );

  // Group and sort tasks by section
  const overdueTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.section === "overdue" && !t.completed && matchesTagFilter(t))
        .sort(sortOverdueTasks),
    [activeTasks, matchesTagFilter]
  );
  const completedTasks = useMemo(
    () =>
      [
        ...activeTasks.filter((t) => t.section === "overdue" && t.completed),
        ...pastCompletedTasks,
      ]
        .filter(matchesTagFilter)
        .sort(
          (a, b) =>
            (getTaskCompletedTimestamp(b) ?? 0) -
            (getTaskCompletedTimestamp(a) ?? 0)
        ),
    [activeTasks, pastCompletedTasks, matchesTagFilter]
  );
  const todayTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.section === "today" && matchesTagFilter(t))
        .sort(sortTodayTasks),
    [activeTasks, matchesTagFilter]
  );
  const weekTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.section === "this_week" && matchesTagFilter(t))
        .sort(sortThisWeekTasks),
    [activeTasks, matchesTagFilter]
  );
  const laterTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.section === "later" && matchesTagFilter(t))
        .sort(sortLaterTasks),
    [activeTasks, matchesTagFilter]
  );
  const hasAnyTasks = activeTasks.length > 0 || completedTasks.length > 0;

  const totalTodayCount = todayTasks.length;

  const weekCompletedCount = useMemo(() => {
    const now = new Date();
    const mondayOffset = (now.getDay() + 6) % 7;
    const startOfWeek = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - mondayOffset,
      0,
      0,
      0,
      0
    ).getTime();

    return tasks.filter((t) => {
      if (!t.completed) return false;
      const ts = getTaskCompletedTimestamp(t) ?? t.updatedAt ?? t.createdAt ?? 0;
      return ts >= startOfWeek;
    }).length;
  }, [tasks]);

  const handleAcceptSuggestion = (id: string) => {
    dispatch(taskActions.acceptSuggestion(id));
  };

  const handleToggle = (id: string) => {
    const task = tasks.find((t) => t.id === id);
    const willComplete = Boolean(task && !task.completed);
    triggerHaptic(willComplete ? "success" : "light");
    if (willComplete) {
      playPencilScribbleSound();
      const todayAndOverdue = activeTasks.filter(
        (t) => t.section === "today" || t.section === "overdue"
      );
      const remaining = todayAndOverdue.filter((t) => !t.completed);
      if (remaining.length === 1 && remaining[0].id === id) {
        triggerAllDoneCelebration(todayAndOverdue.length);
      }
    }
    dispatch(taskActions.toggleTask(id));
  };

  const handleToggleSubtask = (task: TaskItem, subtaskId: string) => {
    const sub = task.subtasks?.find((s) => s.id === subtaskId);
    triggerHaptic(!sub?.completed ? "success" : "light");
    if (!sub?.completed) {
      playPencilScribbleSound();
    }
    dispatch(taskActions.toggleSubtask({ taskId: task.id, subtaskId }));
  };

  const handleCreateTask = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newTitle.trim()) return;

    const dueDisplay = resolveDueDisplayFromSchedule(
      newDerivedSection,
      newScheduleDate,
      newScheduleTime,
      newIsNoDate
    );

    const finalSubtasks = newSubtaskDraft.trim()
      ? [
          ...newSubtasks,
          {
            id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            title: newSubtaskDraft.trim(),
            completed: false,
          },
        ]
      : newSubtasks;

    dispatch(
      taskActions.addTask({
        title: newTitle.trim(),
        section: newDerivedSection,
        tags: parseTagList(newTag),
        subtasks: finalSubtasks,
        dueDisplay,
        recurrence: newRecurrence,
      })
    );

    setNewTitle("");
    setNewTag("");
    setNewSubtasks([]);
    setNewSubtaskDraft("");
    setNewScheduleDate(
      new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })
    );
    setNewScheduleTime("");
    setNewIsNoDate(false);
    setNewRecurrence(null);
    setRepeatSpinCount(0);
    setCreatorSettled(false);
    setIsAdding(false);
    inputRef.current?.blur();
  };

  const handleAddDraftSubtask = () => {
    const trimmed = newSubtaskDraft.trim();
    if (!trimmed) return;
    setNewSubtasks((prev) => [
      ...prev,
      {
        id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        title: trimmed,
        completed: false,
      },
    ]);
    setNewSubtaskDraft("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleCreateTask();
    } else if (e.key === "Escape") {
      setCreatorSettled(false);
      setIsAdding(false);
      setNewTitle("");
      setNewTag("");
      setNewSubtasks([]);
      setNewSubtaskDraft("");
      inputRef.current?.blur();
    }
  };

  return (
    <div
      id="view-tasks"
      role="tabpanel"
      aria-labelledby="tab-tasks"
      className="w-full max-w-[1280px] mx-auto px-5 sm:px-6 lg:px-8 pt-5 sm:pt-6 pb-24"
    >
      {/* Tag Filter Chips */}
      {taskTags.length > 1 && (
        <div className="flex items-center justify-start gap-2 sm:gap-1.5 overflow-x-auto no-scrollbar py-2.5 -my-1.5 -mx-5 px-5 sm:mx-0 sm:px-2 mb-3 sm:mb-4 scroll-smooth select-none">
          {taskTags.map((tag) => {
            const isSelected = effectiveSelectedTaskTag === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  setSelectedTaskTag(tag);
                }}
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
      )}

      {/* Main Two-Column Desktop Layout */}
      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start">
        {/* Left Column: Active Task List */}
        <div className="w-full lg:flex-1 min-w-0 flex flex-col">
          <div className="w-full min-w-0 mori-glass-card rounded-[24px] p-4 sm:rounded-[28px] sm:p-6 transition-colors flex flex-col">
            {/* New Task Action / Inline Creator at the top of the card */}
            <div
              aria-hidden={isAdding}
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                !isAdding
                  ? "grid-rows-[1fr] opacity-100"
                  : "grid-rows-[0fr] opacity-0 pointer-events-none"
              }`}
            >
              <div className="overflow-hidden">
                <button
                  type="button"
                  tabIndex={isAdding ? -1 : 0}
                  onClick={() => setIsAdding(true)}
                  title="New task (T)"
                  className="group flex items-center gap-3 py-1 text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 select-none cursor-pointer transition-colors w-fit focus:outline-none"
                >
                  <span className="w-5 h-5 rounded-[5px] border border-dashed border-stone-300 dark:border-stone-600 group-hover:border-stone-500 dark:group-hover:border-stone-400 flex items-center justify-center text-xs font-semibold text-stone-400 group-hover:text-stone-600 dark:group-hover:text-stone-300 transition-colors">
                    <Add className="!text-[14px]" />
                  </span>
                  <span className="text-[13.5px] text-stone-500 dark:text-stone-400 group-hover:text-stone-700 dark:group-hover:text-stone-300">
                    New task, e.g. pay rent on the 1st
                  </span>
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline-flex items-center justify-center w-[20px] h-[20px] rounded-md border border-stone-200 dark:border-stone-700 bg-stone-100/80 dark:bg-stone-800/80 text-stone-400 dark:text-stone-500 select-none"
                  >
                    <svg
                      viewBox="0 0 12 12"
                      fill="none"
                      aria-hidden="true"
                      className="w-2.5 h-2.5"
                    >
                      <path
                        d="M2.75 3H9.25M6 3V9"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </kbd>
                </button>
              </div>
            </div>

            <div
              data-new-task-creator
              aria-hidden={!isAdding}
              onTransitionEnd={(e) => {
                if (e.target === e.currentTarget && e.propertyName === "grid-template-rows") {
                  setCreatorSettled(isAdding);
                }
              }}
              className={`grid grid-cols-1 min-w-0 w-full transition-[grid-template-rows,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isAdding
                  ? "relative z-30 grid-rows-[1fr] opacity-100 translate-y-0"
                  : "relative z-0 grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none"
              }`}
            >
              <div className={`min-w-0 w-full ${isAdding && creatorSettled ? "overflow-visible" : "overflow-hidden"}`}>
                <div className="w-full min-w-0 max-w-full rounded-3xl bg-white/65 dark:bg-stone-950/35 backdrop-blur-md border border-stone-200/80 dark:border-white/[0.08] transition-colors focus-within:border-stone-300 dark:focus-within:border-white/[0.14]">
                  {/* Title input row */}
                  <div className="flex items-center gap-2.5 sm:gap-3 px-4 sm:px-5 py-3.5 sm:py-3 min-w-0 w-full">
                    <span
                      aria-hidden="true"
                      className="w-[18px] h-[18px] rounded-full border border-dashed border-stone-300 dark:border-stone-600 shrink-0"
                    />
                    <input
                      ref={inputRef}
                      type="text"
                      disabled={!isAdding}
                      tabIndex={isAdding ? 0 : -1}
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder="What needs to be done?"
                      className="w-full flex-1 min-w-0 bg-transparent py-0 leading-none translate-y-[0.5px] font-content text-base sm:text-[15px] font-normal text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      tabIndex={isAdding ? 0 : -1}
                      onClick={() => {
                        setCreatorSettled(false);
                        setIsAdding(false);
                        setNewTitle("");
                        setNewSubtasks([]);
                        setNewSubtaskDraft("");
                        inputRef.current?.blur();
                      }}
                      aria-label="Close"
                      title="Cancel (Esc)"
                      className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 dark:text-stone-500 dark:hover:text-stone-200 dark:hover:bg-stone-700/60 transition-colors cursor-pointer"
                    >
                      <Close className="!text-[16px]" />
                    </button>
                  </div>

                  {/* Draft Subtasks in New Task Creator */}
                  <div className="px-4 sm:px-5 pb-3 pt-0.5 flex flex-col gap-1.5 min-w-0 w-full">
                    {newSubtasks.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex items-center gap-2.5 pl-6 pr-1 py-0.5 min-w-0"
                      >
                        <span
                          aria-hidden="true"
                          className="w-4 h-4 rounded-full border border-stone-300 dark:border-stone-600 shrink-0"
                        />
                        <span className="flex-1 min-w-0 truncate font-content text-[13px] font-normal text-stone-700 dark:text-stone-300">
                          {sub.title}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setNewSubtasks((prev) => prev.filter((s) => s.id !== sub.id))
                          }
                          aria-label="Remove subtask"
                          className="w-5 h-5 rounded-full flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0"
                        >
                          <Close className="!text-[13px]" />
                        </button>
                      </div>
                    ))}
                    <div className="flex items-center gap-2 pl-6 min-w-0">
                      <Add className="!text-[14px] text-stone-400 dark:text-stone-500 shrink-0" />
                      <input
                        type="text"
                        disabled={!isAdding}
                        tabIndex={isAdding ? 0 : -1}
                        value={newSubtaskDraft}
                        onChange={(e) => setNewSubtaskDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleAddDraftSubtask();
                          }
                        }}
                        placeholder="Add subtask (Enter to add)"
                        className="w-full flex-1 min-w-0 bg-transparent font-content text-base sm:text-[13px] font-normal text-stone-700 dark:text-stone-300 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
                      />
                      {newSubtaskDraft.trim() && (
                        <button
                          type="button"
                          onClick={handleAddDraftSubtask}
                          className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-300/80 dark:hover:bg-stone-700 cursor-pointer shrink-0"
                        >
                          Add
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Dynamic Pickers & Controls Footer */}
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-2 px-4 sm:px-5 py-3 sm:py-2.5 border-t border-stone-100 dark:border-stone-800 bg-stone-50/75 dark:bg-stone-800/35 rounded-b-3xl text-xs min-w-0 w-full">
                    <ModernDateTimePicker
                      dateValue={newScheduleDate}
                      timeValue={newScheduleTime}
                      isNoDate={newIsNoDate}
                      onChangeDate={(d) => {
                        setNewScheduleDate(d);
                        setNewIsNoDate(false);
                        const todayStr = new Date().toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                        });
                        if (d.trim() === todayStr && newScheduleTime) {
                          const p = parseTimeString(newScheduleTime);
                          const now = new Date();
                          const nowMin = now.getHours() * 60 + now.getMinutes();
                          if (toMinutes(p.hour, p.minute, p.period, p.is24h) <= nowMin) {
                            const earliest = getEarliestValidTime(p.is24h);
                            const newTime = p.is24h
                              ? `${String(earliest.hour).padStart(2, "0")}:${earliest.minute}`
                              : `${earliest.hour}:${earliest.minute} ${earliest.period}`;
                            setNewScheduleTime(newTime);
                          }
                        }
                      }}
                      onChangeTime={(t) => setNewScheduleTime(t)}
                      onChangeNoDate={(noDate) => {
                        setNewIsNoDate(noDate);
                        if (noDate) setNewScheduleTime("");
                      }}
                      fullWidthOnMobile
                      size="md"
                    />

                    {/* Tag quick input with inline suggestions */}
                    <div className="h-9 px-3.5 w-full sm:w-auto sm:flex-1 min-w-0 sm:min-w-[160px] flex items-center gap-2 rounded-full bg-white dark:bg-stone-900/70 border border-stone-200/80 dark:border-white/[0.08] focus-within:border-stone-400 dark:focus-within:border-white/[0.16] transition-colors overflow-hidden">
                      <input
                        type="text"
                        disabled={!isAdding}
                        tabIndex={isAdding ? 0 : -1}
                        value={newTag}
                        onChange={(e) => setNewTag(formatTagInput(e.target.value))}
                        placeholder="#tag"
                        className="flex-1 min-w-[48px] bg-transparent text-base sm:text-[13px] leading-normal -translate-y-[1px] text-stone-800 dark:text-stone-200 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
                      />
                      <TagSuggestionStrip
                        suggestions={newTaskGemini.suggestions}
                        loading={newTaskGemini.loading}
                        error={newTaskGemini.error}
                        needsApiKey={newTaskGemini.needsApiKey}
                        disabled={newTaskGemini.disabled}
                        tone="neutral"
                        inline
                        onSelectTag={(suggested) =>
                          setNewTag((prev) => appendTagToString(prev, suggested))
                        }
                        onRefresh={newTaskGemini.refresh}
                        onOpenSettings={() => setGeminiSettingsOpen(true)}
                      />
                    </div>

                    {/* Repeat cycle pill */}
                    <button
                      type="button"
                      tabIndex={isAdding ? 0 : -1}
                      onClick={() => {
                        triggerHaptic("light");
                        const order: (TaskRecurrence | null)[] = [
                          null,
                          "daily",
                          "weekdays",
                          "weekly",
                          "monthly",
                        ];
                        const next =
                          order[(order.indexOf(newRecurrence) + 1) % order.length];
                        setNewRecurrence(next);
                        setRepeatSpinCount((c) => c + 1);
                      }}
                      title="Click to cycle repeat schedule"
                      className={`h-9 px-3.5 inline-flex items-center gap-1.5 rounded-full border text-[12.5px] font-medium transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] cursor-pointer shrink-0 select-none ${
                        newRecurrence
                          ? "bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-100 shadow-xs"
                          : "bg-white dark:bg-stone-900/70 border-stone-200/80 dark:border-white/[0.08] text-stone-600 dark:text-stone-300 hover:border-stone-300 dark:hover:border-white/[0.16]"
                      }`}
                    >
                      <RepeatLoopIcon
                        className="w-3.5 h-3.5 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                        style={{ transform: `rotate(${repeatSpinCount * 180}deg)` }}
                      />
                      <span
                        key={newRecurrence ?? "none"}
                        className="inline-block animate-mori-fade-up"
                      >
                        {newRecurrence ? RECURRENCE_LABELS[newRecurrence] : "Repeat"}
                      </span>
                    </button>

                    {/* Add Task CTA */}
                    <button
                      type="button"
                      tabIndex={isAdding ? 0 : -1}
                      onClick={handleCreateTask}
                      disabled={!newTitle.trim()}
                      className="w-full sm:w-auto h-10 sm:h-9 px-4 sm:px-5 inline-flex items-center justify-center rounded-full bg-[#18181b] hover:bg-[#27272a] text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-[13px] leading-none font-semibold whitespace-nowrap shrink-0 transition-all active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                    >
                      Add Task
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-b border-stone-100 dark:border-stone-800/80 my-5 sm:my-6" />

            {/* Section 1: OVERDUE */}
            {overdueTasks.length > 0 && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-3.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-[#c85a32] dark:text-[#f87171]">
                      OVERDUE
                    </span>
                    <span className="text-[11px] font-semibold text-[#c85a32]/90 dark:text-[#f87171]/90">
                      {overdueTasks.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic("light");
                      dispatch(
                        taskActions.rescheduleTasksToToday(
                          overdueTasks.map((t) => t.id)
                        )
                      );
                    }}
                    className="inline-flex items-center h-6 px-2.5 rounded-full text-[11px] font-semibold text-[#c85a32] dark:text-[#f87171] bg-[#c85a32]/[0.08] hover:bg-[#c85a32]/[0.15] dark:bg-[#f87171]/[0.1] dark:hover:bg-[#f87171]/[0.18] transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#c85a32]/40"
                  >
                    {overdueTasks.length === 1 ? "Move to Today" : "Move all to Today"}
                  </button>
                </div>

                <div className="flex flex-col gap-3.5">
                  {overdueTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onToggle={() => handleToggle(task.id)}
                      onEdit={() => handleStartEdit(task)}
                      onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
                      onToggleSubtask={(subtaskId) => handleToggleSubtask(task, subtaskId)}
                      onAddSubtask={(title) =>
                        dispatch(taskActions.addSubtask({ taskId: task.id, title }))
                      }
                      onDeleteSubtask={(subtaskId) =>
                        dispatch(taskActions.deleteSubtask({ taskId: task.id, subtaskId }))
                      }
                      isOverdue={isTaskOverdue(task, currentDate)}
                      isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                    />
                  ))}
                </div>

                <div className="border-b border-stone-900/[0.06] dark:border-white/[0.08] my-5 sm:my-6" />
              </div>
            )}

            {/* Section 2: TODAY */}
            {(todayTasks.length > 0 || hasAnyTasks) && (
              <div>
                <div className="flex items-center justify-between gap-2 mb-3.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold tracking-wider uppercase text-stone-700 dark:text-stone-300">
                      TODAY
                    </span>
                    <span className="text-[11px] font-semibold text-stone-400 dark:text-stone-500">
                      {todayTasks.length}
                    </span>
                  </div>
                  {todayTasks.length > 0 &&
                    todayTasks.every((t) => t.completed) &&
                    overdueTasks.length === 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#5c9e47]/12 dark:bg-emerald-500/20 text-[11px] font-semibold text-[#4a8538] dark:text-emerald-300 animate-mori-fade-up">
                        All {todayTasks.length} done
                      </span>
                    )}
                </div>

                {todayTasks.length > 0 &&
                  todayTasks.every((t) => t.completed) &&
                  overdueTasks.length === 0 && (
                    <div className="mb-3.5 flex items-center gap-2 text-[12.5px] font-medium text-[#4a8538] dark:text-emerald-300/90 animate-mori-fade-up select-none">
                      <svg
                        viewBox="0 0 16 16"
                        fill="currentColor"
                        aria-hidden="true"
                        className="w-3.5 h-3.5 shrink-0 opacity-90"
                      >
                        <path d="M8 0.8C8.35 4.4 11.6 7.65 15.2 8C11.6 8.35 8.35 11.6 8 15.2C7.65 11.6 4.4 8.35 0.8 8C4.4 7.65 7.65 4.4 8 0.8Z" />
                      </svg>
                      <span>Desk cleared — go enjoy the rest of your day.</span>
                    </div>
                  )}

                {todayTasks.length > 0 ? (
                  <div className="flex flex-col gap-3.5">
                    {todayTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        onToggle={() => handleToggle(task.id)}
                        onEdit={() => handleStartEdit(task)}
                        onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
                        onToggleSubtask={(subtaskId) => handleToggleSubtask(task, subtaskId)}
                        onAddSubtask={(title) =>
                          dispatch(taskActions.addSubtask({ taskId: task.id, title }))
                        }
                        onDeleteSubtask={(subtaskId) =>
                          dispatch(taskActions.deleteSubtask({ taskId: task.id, subtaskId }))
                        }
                        isOverdue={isTaskOverdue(task, currentDate)}
                        isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-stone-400 dark:text-stone-500 py-1">
                    No tasks scheduled for today.
                  </p>
                )}

                {(weekTasks.length > 0 || laterTasks.length > 0 || completedTasks.length > 0) && (
                  <div className="border-b border-stone-900/[0.06] dark:border-white/[0.08] my-5 sm:my-6" />
                )}
              </div>
            )}

            {/* Section 3: THIS WEEK */}
            {weekTasks.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-3.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase text-stone-700 dark:text-stone-300">
                    THIS WEEK
                  </span>
                  <span className="text-[11px] font-semibold text-stone-400 dark:text-stone-500">
                    {weekTasks.length}
                  </span>
                </div>

                <div className="flex flex-col gap-3.5">
                  {weekTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onToggle={() => handleToggle(task.id)}
                      onEdit={() => handleStartEdit(task)}
                      onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
                      onToggleSubtask={(subtaskId) => handleToggleSubtask(task, subtaskId)}
                      onAddSubtask={(title) =>
                        dispatch(taskActions.addSubtask({ taskId: task.id, title }))
                      }
                      onDeleteSubtask={(subtaskId) =>
                        dispatch(taskActions.deleteSubtask({ taskId: task.id, subtaskId }))
                      }
                      isOverdue={isTaskOverdue(task, currentDate)}
                      isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                    />
                  ))}
                </div>

                {(laterTasks.length > 0 || completedTasks.length > 0) && (
                  <div className="border-b border-stone-900/[0.06] dark:border-white/[0.08] my-5 sm:my-6" />
                )}
              </div>
            )}

            {/* Section 4: LATER */}
            {laterTasks.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-3.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase text-stone-700 dark:text-stone-300">
                    LATER
                  </span>
                  <span className="text-[11px] font-semibold text-stone-400 dark:text-stone-500">
                    {laterTasks.length}
                  </span>
                </div>

                <div className="flex flex-col gap-3.5">
                  {laterTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onToggle={() => handleToggle(task.id)}
                      onEdit={() => handleStartEdit(task)}
                      onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
                      onToggleSubtask={(subtaskId) => handleToggleSubtask(task, subtaskId)}
                      onAddSubtask={(title) =>
                        dispatch(taskActions.addSubtask({ taskId: task.id, title }))
                      }
                      onDeleteSubtask={(subtaskId) =>
                        dispatch(taskActions.deleteSubtask({ taskId: task.id, subtaskId }))
                      }
                      isOverdue={isTaskOverdue(task, currentDate)}
                      isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                    />
                  ))}
                </div>

                {completedTasks.length > 0 && (
                  <div className="border-b border-stone-900/[0.06] dark:border-white/[0.08] my-5 sm:my-6" />
                )}
              </div>
            )}

            {/* Section 5: COMPLETED */}
            {completedTasks.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowCompleted((prev) => !prev)}
                  aria-expanded={showCompleted}
                  className={`flex items-center gap-1.5 group cursor-pointer select-none transition-[margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    showCompleted ? "mb-3.5" : "mb-0"
                  }`}
                >
                  <span className="text-[11px] font-bold tracking-wider uppercase text-stone-500 group-hover:text-stone-800 dark:text-stone-400 dark:group-hover:text-stone-200 transition-colors">
                    COMPLETED
                  </span>
                  <span className="text-[11px] font-semibold text-stone-400 dark:text-stone-500">
                    {completedTasks.length}
                  </span>
                  <ChevronRight
                    className={`!text-[15px] text-stone-400 dark:text-stone-500 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      showCompleted ? "rotate-90" : ""
                    }`}
                  />
                </button>

                <div
                  aria-hidden={!showCompleted}
                  className={`grid transition-[grid-template-rows,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    showCompleted
                      ? "grid-rows-[1fr] opacity-100 translate-y-0"
                      : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none"
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="flex flex-col gap-3.5 pt-0.5">
                      {completedTasks.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          onToggle={() => handleToggle(task.id)}
                          onEdit={() => handleStartEdit(task)}
                          onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
                          onToggleSubtask={(subtaskId) => handleToggleSubtask(task, subtaskId)}
                          onAddSubtask={(title) =>
                            dispatch(taskActions.addSubtask({ taskId: task.id, title }))
                          }
                          onDeleteSubtask={(subtaskId) =>
                            dispatch(taskActions.deleteSubtask({ taskId: task.id, subtaskId }))
                          }
                          displayLabel={formatCompletedDateLabel(task, currentDate)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Empty state when there are no tasks yet */}
            {!hasAnyTasks && (
              <div className="py-2">
                <p className="text-sm font-medium text-stone-600 dark:text-stone-400">
                  No tasks yet
                </p>
                <p className="text-xs text-stone-400 dark:text-stone-500 mt-0.5">
                  Add a task above to start organizing your to-dos.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar: AI Task Summary */}
        <aside className="w-full lg:w-[340px] xl:w-[360px] shrink-0 flex flex-col gap-5">
          {/* Gemini Task Summary Card */}
          <TaskSummaryCard
            tasks={activeTasks}
            overdueCount={overdueTasks.length}
            todayPendingCount={todayTasks.filter((t) => !t.completed).length}
            totalTodayCount={totalTodayCount}
            completedCount={activeTasks.filter((t) => t.completed).length}
            weekCompletedCount={weekCompletedCount}
            suggestedTodos={suggestedTodos}
            suggestedNoteTitle={suggestedNoteTitle}
            onAcceptSuggestion={handleAcceptSuggestion}
            onOpenGeminiSettings={() => setGeminiSettingsOpen(true)}
          />
        </aside>
      </div>

      {/* Edit Task Modal Dialog */}
      <Dialog
        open={Boolean(editingTask)}
        TransitionComponent={DialogTransition}
        transitionDuration={{ enter: 240, exit: 180 }}
        onClose={(_event, reason) => handleAttemptCloseEdit(reason)}
        PaperProps={{
          elevation: 0,
          className:
            "!m-2.5 sm:!m-6 !rounded-[24px] sm:!rounded-[28px] !p-0 !bg-white/85 dark:!bg-stone-900/85 !bg-none backdrop-blur-2xl backdrop-saturate-150 !border !border-stone-200/80 dark:!border-stone-800 shadow-2xl max-w-[540px] !w-[calc(100%-20px)] sm:!w-full select-none !overflow-visible",
        }}
      >
          <div className="p-4 sm:p-6 flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between min-h-8 mb-4">
              <h3 className="text-[18px] sm:text-[20px] font-display font-bold tracking-tight leading-none m-0 text-stone-900 dark:text-stone-100">
                Edit task
              </h3>
              <button
                type="button"
                onClick={() => handleAttemptCloseEdit("buttonClick")}
                aria-label="Close"
                className="w-8 h-8 -mr-1.5 rounded-full flex items-center justify-center leading-none text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <Close className="!text-[18px]" />
              </button>
            </div>

            {/* Title Input */}
            <div className="mb-4">
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSaveEdit();
                  }
                }}
                placeholder="What needs to be done?"
                autoFocus={
                  typeof window !== "undefined" &&
                  window.matchMedia("(pointer: fine)").matches
                }
                className="w-full h-11 bg-white/80 dark:bg-white/[0.06] border border-stone-200/80 dark:border-white/[0.09] rounded-full px-5 font-content text-base sm:text-[15px] font-normal text-stone-900 dark:text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-400/50 dark:focus:ring-white/20 transition-all"
              />
            </div>

            {/* Pickers & Controls */}
            <div className="flex flex-col gap-3 text-xs sm:text-[13px] mb-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <ModernDateTimePicker
                  dateValue={editScheduleDate}
                  timeValue={editScheduleTime}
                  isNoDate={editIsNoDate}
                  onChangeDate={(d) => {
                    setEditScheduleDate(d);
                    setEditIsNoDate(false);
                    const todayStr = new Date().toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    });
                    if (d.trim() === todayStr && editScheduleTime) {
                      const p = parseTimeString(editScheduleTime);
                      const now = new Date();
                      const nowMin = now.getHours() * 60 + now.getMinutes();
                      if (toMinutes(p.hour, p.minute, p.period, p.is24h) <= nowMin) {
                        const earliest = getEarliestValidTime(p.is24h);
                        const newTime = p.is24h
                          ? `${String(earliest.hour).padStart(2, "0")}:${earliest.minute}`
                          : `${earliest.hour}:${earliest.minute} ${earliest.period}`;
                        setEditScheduleTime(newTime);
                      }
                    }
                  }}
                  onChangeTime={(t) => setEditScheduleTime(t)}
                  onChangeNoDate={(noDate) => {
                    setEditIsNoDate(noDate);
                    if (noDate) setEditScheduleTime("");
                  }}
                  fullWidthOnMobile
                  size="md"
                />

                {/* Inline Tag input with suggestions */}
                <div className="h-10 sm:h-9 px-3.5 w-full sm:flex-1 min-w-0 flex items-center gap-2 rounded-full bg-white/80 dark:bg-white/[0.06] border border-stone-200/80 dark:border-white/[0.09] focus-within:border-stone-400 dark:focus-within:border-white/[0.2] transition-colors overflow-hidden">
                  <input
                    type="text"
                    value={editTag}
                    onChange={(e) => setEditTag(formatTagInput(e.target.value))}
                    placeholder="#tag"
                    className="flex-1 min-w-[60px] bg-transparent text-base sm:text-[13px] text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none"
                  />
                  <TagSuggestionStrip
                    suggestions={editTaskGemini.suggestions}
                    loading={editTaskGemini.loading}
                    error={editTaskGemini.error}
                    needsApiKey={editTaskGemini.needsApiKey}
                    disabled={editTaskGemini.disabled}
                    tone="neutral"
                    inline
                    onSelectTag={(suggested) =>
                      setEditTag((prev) => appendTagToString(prev, suggested))
                    }
                    onRefresh={editTaskGemini.refresh}
                    onOpenSettings={() => setGeminiSettingsOpen(true)}
                  />
                </div>

                {/* Repeat cycle pill */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    const order: (TaskRecurrence | null)[] = [
                      null,
                      "daily",
                      "weekdays",
                      "weekly",
                      "monthly",
                    ];
                    const next =
                      order[(order.indexOf(editRecurrence) + 1) % order.length];
                    setEditRecurrence(next);
                    setEditRepeatSpinCount((c) => c + 1);
                  }}
                  title="Click to cycle repeat schedule"
                  className={`h-10 sm:h-9 px-3.5 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-full border text-[12.5px] font-medium transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] cursor-pointer shrink-0 select-none ${
                    editRecurrence
                      ? "bg-stone-900 text-white border-stone-900 dark:bg-stone-100 dark:text-stone-900 dark:border-stone-100 shadow-xs"
                      : "bg-white/80 dark:bg-white/[0.06] border-stone-200/80 dark:border-white/[0.09] text-stone-600 dark:text-stone-300 hover:border-stone-300 dark:hover:border-white/[0.2]"
                  }`}
                >
                  <RepeatLoopIcon
                    className="w-3.5 h-3.5 shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    style={{ transform: `rotate(${editRepeatSpinCount * 180}deg)` }}
                  />
                  <span
                    key={editRecurrence ?? "none"}
                    className="inline-block animate-mori-fade-up"
                  >
                    {editRecurrence ? RECURRENCE_LABELS[editRecurrence] : "Repeat"}
                  </span>
                </button>
              </div>

              {/* Subtasks Editor */}
              <div className="pt-1 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-display text-[13px] font-semibold text-stone-700 dark:text-stone-200">
                    Subtasks
                  </span>
                  {editSubtasks.length > 0 && (
                    <span className="text-[12px] font-normal text-stone-500 dark:text-stone-400">
                      {editSubtasks.filter((s) => s.completed).length} of {editSubtasks.length} done
                    </span>
                  )}
                </div>

                {editSubtasks.length > 0 && (
                  <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                    {editSubtasks.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-700/60"
                      >
                        <TaskCheckbox
                          checked={sub.completed}
                          size="sm"
                          onToggle={() => {
                            triggerHaptic(!sub.completed ? "success" : "light");
                            if (!sub.completed) {
                              playPencilScribbleSound();
                            }
                            setEditSubtasks((prev) =>
                              prev.map((s) =>
                                s.id === sub.id ? { ...s, completed: !s.completed } : s
                              )
                            );
                          }}
                          ariaLabel={sub.completed ? "Mark subtask incomplete" : "Mark subtask complete"}
                        />
                        <input
                          type="text"
                          value={sub.title}
                          onChange={(e) =>
                            setEditSubtasks((prev) =>
                              prev.map((s) =>
                                s.id === sub.id ? { ...s, title: e.target.value } : s
                              )
                            )
                          }
                          className={`flex-1 min-w-0 bg-transparent font-content text-base sm:text-[13px] font-normal focus:outline-none ${
                            sub.completed
                              ? "line-through text-stone-400 dark:text-stone-500"
                              : "text-stone-800 dark:text-stone-200"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditSubtasks((prev) => prev.filter((s) => s.id !== sub.id))
                          }
                          aria-label="Delete subtask"
                          className="w-6 h-6 rounded-full flex items-center justify-center text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer shrink-0"
                        >
                          <Close className="!text-[14px]" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="h-10 px-4 w-full flex items-center gap-2 rounded-full bg-white/80 dark:bg-white/[0.06] border border-stone-200/80 dark:border-white/[0.09] focus-within:border-stone-400 dark:focus-within:border-white/[0.2] transition-colors">
                  <Add className="!text-[16px] text-stone-400 shrink-0" />
                  <input
                    type="text"
                    value={editSubtaskDraft}
                    onChange={(e) => setEditSubtaskDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const trimmed = editSubtaskDraft.trim();
                        if (!trimmed) return;
                        setEditSubtasks((prev) => [
                          ...prev,
                          {
                            id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
                            title: trimmed,
                            completed: false,
                          },
                        ]);
                        setEditSubtaskDraft("");
                      }
                    }}
                    placeholder="Add subtask (Enter)"
                    className="flex-1 min-w-0 bg-transparent font-content text-base sm:text-[13px] font-normal text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none"
                  />
                  {editSubtaskDraft.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = editSubtaskDraft.trim();
                        if (!trimmed) return;
                        setEditSubtasks((prev) => [
                          ...prev,
                          {
                            id: `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
                            title: trimmed,
                            completed: false,
                          },
                        ]);
                        setEditSubtaskDraft("");
                      }}
                      className="px-2.5 py-1 rounded-full text-xs font-semibold bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-200 cursor-pointer shrink-0"
                    >
                      Add
                    </button>
                  )}
                </div>
              </div>
            </div>

            {showDiscardConfirm && hasEditChanges && (
              <div className="mb-3 px-4 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
                  You have unsaved changes.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDiscardConfirm(false)}
                    className="h-8 px-3.5 rounded-full text-xs sm:text-sm font-semibold text-stone-700 dark:text-stone-200 hover:bg-amber-100/80 dark:hover:bg-amber-900/40 transition-colors cursor-pointer"
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={closeEditModal}
                    className="h-8 px-3.5 rounded-full text-xs sm:text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-100/70 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            {/* Dialog Footer Actions */}
            <div className="flex items-center justify-between gap-2 pt-3.5 border-t border-stone-200/70 dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  if (editingTask) {
                    setDeletingTask({ id: editingTask.id, title: editingTask.title });
                  }
                }}
                className="h-10 sm:h-9 px-2.5 sm:px-3.5 rounded-full text-[13px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <DeleteOutline className="!text-[17px]" />
                <span>Delete task</span>
              </button>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => handleAttemptCloseEdit("buttonClick")}
                  className="h-10 sm:h-9 px-3 sm:px-4 rounded-full text-[13px] font-medium text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={!editTitle.trim()}
                  className="h-10 sm:h-9 px-4 sm:px-5 rounded-full bg-stone-900 hover:bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-[13px] font-semibold shadow-xs transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                >
                  Save changes
                </button>
              </div>
            </div>
          </div>
        </Dialog>

      {/* Delete Task Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingTask)}
        onClose={() => setDeletingTask(null)}
        PaperProps={{
          elevation: 0,
          className:
            "!rounded-[24px] !p-0 !bg-white/85 dark:!bg-stone-900/85 !bg-none backdrop-blur-2xl backdrop-saturate-150 !border !border-stone-200/80 dark:!border-stone-800 shadow-2xl max-w-[340px] w-full select-none",
        }}
      >
        <div className="p-5 flex flex-col">
          <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center mb-3">
            <DeleteOutline className="!text-[22px]" />
          </div>
          <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
            Delete task?
          </h3>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
            Are you sure you want to delete {deletingTask?.title ? `“${deletingTask.title}”` : "this task"}? This action cannot be undone.
          </p>
          <div className="flex items-center justify-end gap-2 mt-5">
            <button
              type="button"
              onClick={() => setDeletingTask(null)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              ref={attachHapticRef}
              type="button"
              onClick={handleConfirmDeleteTask}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white shadow-xs transition-colors cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      </Dialog>

      <GeminiSettingsDialog
        open={geminiSettingsOpen}
        onClose={() => setGeminiSettingsOpen(false)}
      />
    </div>
  );
};

interface TaskRowProps {
  task: TaskItem;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleSubtask: (subtaskId: string) => void;
  onAddSubtask: (title: string) => void;
  onDeleteSubtask: (subtaskId: string) => void;
  isOverdue?: boolean;
  isNew?: boolean;
  displayLabel?: string;
}

const TaskRow: React.FC<TaskRowProps> = ({
  task,
  onToggle,
  onEdit,
  onDelete,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  isOverdue = false,
  isNew = false,
  displayLabel,
}) => {
  const isPastDue = isOverdue && !task.completed;
  const subtasks = Array.isArray(task.subtasks) ? task.subtasks : [];
  const [subtaskDraft, setSubtaskDraft] = useState("");

  const handleSubmitInlineSubtask = () => {
    const trimmed = subtaskDraft.trim();
    if (!trimmed) return;
    onAddSubtask(trimmed);
    setSubtaskDraft("");
  };

  return (
    <div
      className={`group flex flex-col select-none -mx-2.5 px-2.5 py-1.5 rounded-xl transition-all ${
        isNew ? "animate-mori-task-enter" : ""
      } ${
        isPastDue
          ? "bg-[#c85a32]/[0.05] dark:bg-[#f87171]/[0.08] border border-[#c85a32]/25 dark:border-[#f87171]/30 shadow-xs"
          : "border border-transparent hover:bg-stone-100/50 dark:hover:bg-stone-800/40"
      }`}
    >
      <div className="flex items-center justify-between gap-4 min-w-0">
        {/* Left: Checkbox & Task details */}
        <div className="flex items-center gap-3.5 min-w-0">
          {/* Custom Checkbox */}
          <TaskCheckbox
            checked={task.completed}
            onToggle={onToggle}
            isPastDue={isPastDue}
            title={isPastDue ? "Task is past due - click to complete" : undefined}
          />

          {/* Content & Metadata */}
          <div className="min-w-0 flex flex-col">
            <div className="leading-snug font-content">
              <ScribbleText
                struck={task.completed}
                onClick={onToggle}
                className={`text-[14px] leading-snug cursor-pointer ${
                  task.completed
                    ? "text-stone-400 dark:text-stone-500 font-medium"
                    : isPastDue
                    ? "text-stone-900 dark:text-stone-100 font-semibold"
                    : "text-stone-900 dark:text-stone-100 font-medium"
                }`}
              >
                {task.title}
              </ScribbleText>
            </div>

            {/* Tags & Note Source */}
            {((task.tags && task.tags.length > 0) || task.sourceNote) && (
              <div className="flex flex-wrap items-center gap-2 mt-1 text-[12px] text-stone-500 dark:text-stone-400 leading-none">
                {task.tags && task.tags.length > 0 && (
                  <span className="flex items-center gap-1.5 font-normal">
                    {task.tags
                      .map((t) => (t.startsWith("#") ? t : `#${t}`))
                      .join(" ")}
                  </span>
                )}
                {task.sourceNote && (
                  <span className="font-normal">
                    from{" "}
                    <span className="font-medium text-stone-600 dark:text-stone-300 hover:underline cursor-pointer">
                      {task.sourceNote}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Quick Action Buttons & Due display / timestamp */}
        <div className="shrink-0 flex items-center gap-2">
          {/* Quick Action Buttons: Edit & Delete (to the left of timestamp) */}
          <div
            className="flex items-center gap-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onEdit}
              title="Edit task"
              aria-label="Edit task"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-400 hover:text-stone-800 dark:text-stone-500 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <EditOutlined className="!text-[15px]" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              title="Delete task"
              aria-label="Delete task"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-stone-400 hover:text-red-600 dark:text-stone-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
            >
              <DeleteOutline className="!text-[16px]" />
            </button>
          </div>

          {/* Recurrence & Due display / timestamp */}
          {task.recurrence && (
            <span
              title={`Repeats ${RECURRENCE_LABELS[task.recurrence].toLowerCase()}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-900/[0.05] dark:bg-white/[0.08] text-stone-500 dark:text-stone-400 text-[11px] font-medium"
            >
              <RepeatLoopIcon className="w-3 h-3" />
              <span>{RECURRENCE_LABELS[task.recurrence]}</span>
            </span>
          )}
          {isPastDue ? (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#c85a32]/10 dark:bg-[#f87171]/15 text-[#c85a32] dark:text-[#f87171] text-[11.5px] font-semibold border border-[#c85a32]/25 dark:border-[#f87171]/30"
              title="Task time has passed"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#c85a32] dark:bg-[#f87171] animate-pulse shrink-0" />
              <span>{task.dueDisplay}</span>
            </span>
          ) : (
            <span className="text-[12px] font-medium text-stone-500 dark:text-stone-400">
              {displayLabel ?? task.dueDisplay}
            </span>
          )}
        </div>
      </div>

      {/* Connected Tree Subtasks */}
      {subtasks.length > 0 && (
        <div className="ml-[10px] pl-5 pr-1 mt-2 mb-0.5 border-l border-stone-200/90 dark:border-stone-800 flex flex-col gap-1.5">
          {subtasks.map((sub) => (
            <div
              key={sub.id}
              className="group/sub flex items-center gap-2.5 py-0.5 min-w-0"
            >
              <TaskCheckbox
                checked={sub.completed}
                size="sm"
                onToggle={() => onToggleSubtask(sub.id)}
                ariaLabel={sub.completed ? "Mark subtask incomplete" : "Mark subtask complete"}
              />
              <div className="flex-1 min-w-0 leading-snug font-content">
                <ScribbleText
                  struck={sub.completed}
                  onClick={() => onToggleSubtask(sub.id)}
                  className={`text-[13px] leading-snug cursor-pointer ${
                    sub.completed
                      ? "text-stone-400 dark:text-stone-500 font-normal"
                      : "text-stone-700 dark:text-stone-300 font-normal"
                  }`}
                >
                  {sub.title}
                </ScribbleText>
              </div>
              <button
                type="button"
                onClick={() => onDeleteSubtask(sub.id)}
                aria-label="Delete subtask"
                className="opacity-100 sm:opacity-0 sm:group-hover/sub:opacity-100 w-5 h-5 rounded-full flex items-center justify-center text-stone-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-all cursor-pointer shrink-0"
              >
                <Close className="!text-[13px]" />
              </button>
            </div>
          ))}
          <div className="flex items-center gap-2 pt-0.5 min-w-0 opacity-65 hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <Add className="!text-[14px] text-stone-400 shrink-0" />
            <input
              type="text"
              value={subtaskDraft}
              onChange={(e) => setSubtaskDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSubmitInlineSubtask();
                }
              }}
              placeholder="Add subtask..."
              className="flex-1 min-w-0 bg-transparent text-base sm:text-[12.5px] text-stone-700 dark:text-stone-300 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
            />
            {subtaskDraft.trim() && (
              <button
                type="button"
                onClick={handleSubmitInlineSubtask}
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-200 cursor-pointer shrink-0"
              >
                Add
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TasksView;
