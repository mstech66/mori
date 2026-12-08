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
  generateCurrentWeekDays,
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
  getTaskWeekdayIndex,
  getLaterSortKey,
  getOverdueSortKey,
} from "@/lib/dateTime";
import TagSuggestionStrip from "@/components/ai/TagSuggestionStrip";
import GeminiSettingsDialog from "@/components/ai/GeminiSettingsDialog";
import TaskSummaryCard from "@/components/tasks/TaskSummaryCard";
import { TaskCheckbox } from "@/components/tasks/TaskCheckbox";
import { appendTagToString, formatTagInput, parseTagList } from "@/lib/geminiClient";
import { useGeminiSuggestions } from "@/lib/useGeminiSuggestions";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { playPencilScribbleSound } from "@/lib/sounds";
import { ScribbleOverlay } from "@/components/tasks/ScribbleStrike";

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
// Modern Time Picker (Designed to match Modern Date Picker aesthetic)
// ---------------------------------------------------------------------------
interface ModernTimePickerProps {
  value: string;
  onChange: (timeDisplay: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  isToday?: boolean;
  fullWidthOnMobile?: boolean;
}

export const ModernTimePicker: React.FC<ModernTimePickerProps> = ({
  value,
  onChange,
  placeholder = "Time",
  allowClear = false,
  isToday = false,
  fullWidthOnMobile = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [popoverShift, setPopoverShift] = useState(0);
  const popoverRef = useRef<HTMLDivElement>(null);
  const hourInputRef = useRef<HTMLInputElement>(null);
  const minuteInputRef = useRef<HTMLInputElement>(null);

  const [prevValue, setPrevValue] = useState(value);
  const initialParsed = parseTimeString(value);
  const [hour, setHour] = useState(initialParsed.hour);
  const [minute, setMinute] = useState(initialParsed.minute);
  const [period, setPeriod] = useState<"AM" | "PM">(initialParsed.period);
  const [is24h, setIs24h] = useState(initialParsed.is24h);

  const [hourDirection, setHourDirection] = useState<"up" | "down" | "none">("none");
  const [minuteDirection, setMinuteDirection] = useState<"up" | "down" | "none">("none");
  const [isEditingHour, setIsEditingHour] = useState(false);
  const [isEditingMinute, setIsEditingMinute] = useState(false);

  // Sync state during render when incoming prop changes
  if (value !== prevValue) {
    setPrevValue(value);
    const p = parseTimeString(value);
    let h = p.hour;
    let m = p.minute;
    let pr = p.period;
    if (isToday) {
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      if (toMinutes(h, m, pr, p.is24h) <= nowMin) {
        const earliest = getEarliestValidTime(p.is24h);
        h = earliest.hour;
        m = earliest.minute;
        pr = earliest.period;
      }
    }
    setHour(h);
    setMinute(m);
    setPeriod(pr);
    setIs24h(p.is24h);
    setHourDirection("none");
    setMinuteDirection("none");
  }

  const getNowMinutes = () => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  };

  const emitTime = (h: number, m: string, p: "AM" | "PM", is24: boolean) => {
    const mStr = m.padStart(2, "0");
    if (is24) {
      const formatted = `${String(h).padStart(2, "0")}:${mStr}`;
      onChange(formatted);
    } else {
      const formatted = `${h}:${mStr} ${p}`;
      onChange(formatted);
    }
  };

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    if (nextOpen && popoverRef.current && typeof window !== "undefined") {
      const rect = popoverRef.current.getBoundingClientRect();
      const popoverWidth = 248;
      const overflowRight = rect.left + popoverWidth - (window.innerWidth - 12);
      setPopoverShift(overflowRight > 0 ? Math.min(overflowRight, Math.max(0, rect.left - 12)) : 0);
    }
    if (nextOpen && isToday) {
      const nowMin = getNowMinutes();
      if (toMinutes(hour, minute, period, is24h) <= nowMin) {
        const earliest = getEarliestValidTime(is24h);
        setHour(earliest.hour);
        setMinute(earliest.minute);
        setPeriod(earliest.period);
        emitTime(earliest.hour, earliest.minute, earliest.period, is24h);
      }
    }
    setIsOpen(nextOpen);
  };

  // Close on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsEditingHour(false);
        setIsEditingMinute(false);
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
        setIsEditingHour(false);
        setIsEditingMinute(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  // Auto-repeat when holding up/down chevron buttons
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const stopAutoRepeat = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (intervalRef.current) clearInterval(intervalRef.current);
    timerRef.current = null;
    intervalRef.current = null;
  };

  const startAutoRepeat = (action: () => void) => {
    stopAutoRepeat();
    action();
    timerRef.current = setTimeout(() => {
      intervalRef.current = setInterval(() => {
        action();
      }, 160);
    }, 450);
  };

  // Check which actions are enabled
  const canHourUp = useMemo(() => {
    if (!isToday) return true;
    const currentTotal = toMinutes(hour, minute, period, is24h);
    return currentTotal + 60 <= 1439;
  }, [isToday, hour, minute, period, is24h]);

  const canHourDown = useMemo(() => {
    if (!isToday) return true;
    const nowMin = getNowMinutes();
    const currentTotal = toMinutes(hour, minute, period, is24h);
    const currentH24 = Math.floor(currentTotal / 60);
    const prevH24 = currentH24 - 1;
    if (prevH24 < 0) return false;
    return prevH24 * 60 + 59 > nowMin;
  }, [isToday, hour, minute, period, is24h]);

  const canMinuteUp = useMemo(() => {
    if (!isToday) return true;
    const currentTotal = toMinutes(hour, minute, period, is24h);
    return currentTotal < 1439;
  }, [isToday, hour, minute, period, is24h]);

  const canMinuteDown = useMemo(() => {
    if (!isToday) return true;
    const nowMin = getNowMinutes();
    const currentMin = parseInt(minute, 10) || 0;
    const nextMin = Math.ceil(currentMin / 5) * 5 - 5;
    if (nextMin < 0) return false;
    const h24 = Math.floor(toMinutes(hour, 0, period, is24h) / 60);
    return h24 * 60 + nextMin > nowMin;
  }, [isToday, hour, minute, period, is24h]);

  const isAMAllowed = useMemo(() => {
    if (!isToday) return true;
    const now = new Date();
    return now.getHours() < 12;
  }, [isToday]);

  const handleHourUp = () => {
    setHourDirection("up");
    const currentTotal = toMinutes(hour, minute, period, is24h);
    let nextTotal = currentTotal + 60;
    if (nextTotal > 1439) {
      if (isToday) return;
      nextTotal = nextTotal % 1440;
    }
    const t = minutesToTime(nextTotal, is24h);
    setHour(t.hour);
    setPeriod(t.period);
    emitTime(t.hour, minute, t.period, is24h);
  };

  const handleHourDown = () => {
    const nowMin = getNowMinutes();
    const currentTotal = toMinutes(hour, minute, period, is24h);
    const currentH24 = Math.floor(currentTotal / 60);
    const prevH24 = currentH24 - 1;
    if (prevH24 < 0) {
      if (isToday) return;
      const nextTotal = 23 * 60 + (parseInt(minute, 10) || 0);
      const t = minutesToTime(nextTotal, is24h);
      setHourDirection("down");
      setHour(t.hour);
      setPeriod(t.period);
      emitTime(t.hour, minute, t.period, is24h);
      return;
    }

    if (isToday && prevH24 * 60 + 59 <= nowMin) {
      return;
    }

    setHourDirection("down");
    let nextMin = parseInt(minute, 10) || 0;
    if (isToday && prevH24 * 60 + nextMin <= nowMin) {
      nextMin = Math.min(55, Math.ceil((nowMin % 60 + 1) / 5) * 5);
    }
    const nextTotal = prevH24 * 60 + nextMin;
    const t = minutesToTime(nextTotal, is24h);
    setHour(t.hour);
    setMinute(t.minute);
    setPeriod(t.period);
    emitTime(t.hour, t.minute, t.period, is24h);
  };

  const handleMinuteUp = (shiftKey = false) => {
    setMinuteDirection("up");
    const currentMin = parseInt(minute, 10) || 0;
    let nextMin: number;
    if (shiftKey) {
      nextMin = currentMin >= 59 ? 0 : currentMin + 1;
    } else {
      nextMin = Math.floor(currentMin / 5) * 5 + 5;
      if (nextMin >= 60) nextMin = 0;
    }

    if (isToday && nextMin === 0) {
      const nowMin = getNowMinutes();
      const h24 = Math.floor(toMinutes(hour, 0, period, is24h) / 60);
      if (h24 * 60 <= nowMin) {
        nextMin = shiftKey ? 59 : 55;
      }
    }
    const nextStr = String(nextMin).padStart(2, "0");
    setMinute(nextStr);
    emitTime(hour, nextStr, period, is24h);
  };

  const handleMinuteDown = (shiftKey = false) => {
    const currentMin = parseInt(minute, 10) || 0;
    const nowMin = getNowMinutes();
    const h24 = Math.floor(toMinutes(hour, 0, period, is24h) / 60);

    let nextMin: number;
    if (shiftKey) {
      nextMin = currentMin <= 0 ? 59 : currentMin - 1;
    } else {
      nextMin = Math.ceil(currentMin / 5) * 5 - 5;
      if (nextMin < 0) nextMin = isToday ? 0 : 55;
    }

    if (isToday && h24 * 60 + nextMin <= nowMin) {
      return;
    }

    setMinuteDirection("down");
    const nextStr = String(nextMin).padStart(2, "0");
    setMinute(nextStr);
    emitTime(hour, nextStr, period, is24h);
  };

  const handleSelectAM = () => {
    if (!isAMAllowed) return;
    setHourDirection("none");
    setMinuteDirection("none");
    let newHour = hour;
    if (is24h) {
      if (newHour === 0) newHour = 12;
      else if (newHour > 12) newHour = newHour - 12;
    }
    let newMin = minute;
    if (isToday) {
      const nowMin = getNowMinutes();
      if (toMinutes(newHour, newMin, "AM", false) <= nowMin) {
        const earliest = getEarliestValidTime(false);
        newHour = earliest.hour;
        newMin = earliest.minute;
      }
    }
    setIs24h(false);
    setPeriod("AM");
    setHour(newHour);
    setMinute(newMin);
    emitTime(newHour, newMin, "AM", false);
  };

  const handleSelectPM = () => {
    setHourDirection("none");
    setMinuteDirection("none");
    let newHour = hour;
    if (is24h) {
      if (newHour === 0) newHour = 12;
      else if (newHour > 12) newHour = newHour - 12;
    }
    let newMin = minute;
    if (isToday) {
      const nowMin = getNowMinutes();
      if (toMinutes(newHour, newMin, "PM", false) <= nowMin) {
        const earliest = getEarliestValidTime(false);
        newHour = earliest.hour;
        newMin = earliest.minute;
      }
    }
    setIs24h(false);
    setPeriod("PM");
    setHour(newHour);
    setMinute(newMin);
    emitTime(newHour, newMin, "PM", false);
  };

  const handleSelect24h = () => {
    setHourDirection("none");
    setMinuteDirection("none");
    let newHour = hour;
    if (!is24h) {
      if (period === "AM") {
        newHour = newHour === 12 ? 0 : newHour;
      } else {
        newHour = newHour === 12 ? 12 : newHour + 12;
      }
    }
    let newMin = minute;
    if (isToday) {
      const nowMin = getNowMinutes();
      if (toMinutes(newHour, newMin, period, true) <= nowMin) {
        const earliest = getEarliestValidTime(true);
        newHour = earliest.hour;
        newMin = earliest.minute;
      }
    }
    setIs24h(true);
    setHour(newHour);
    setMinute(newMin);
    emitTime(newHour, newMin, period, true);
  };

  const handleHourBlur = () => {
    setIsEditingHour(false);
    if (isToday) {
      const nowMin = getNowMinutes();
      if (toMinutes(hour, minute, period, is24h) <= nowMin) {
        const earliest = getEarliestValidTime(is24h);
        setHour(earliest.hour);
        setMinute(earliest.minute);
        setPeriod(earliest.period);
        emitTime(earliest.hour, earliest.minute, earliest.period, is24h);
      }
    }
  };

  const handleMinuteBlur = () => {
    setIsEditingMinute(false);
    if (isToday) {
      const nowMin = getNowMinutes();
      if (toMinutes(hour, minute, period, is24h) <= nowMin) {
        const earliest = getEarliestValidTime(is24h);
        setHour(earliest.hour);
        setMinute(earliest.minute);
        setPeriod(earliest.period);
        emitTime(earliest.hour, earliest.minute, earliest.period, is24h);
      }
    }
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onChange("");
    setIsOpen(false);
  };

  return (
    <div
      className={`relative ${fullWidthOnMobile ? "flex-1 sm:flex-none sm:inline-block" : "inline-block"}`}
      ref={popoverRef}
    >
      <button
        type="button"
        onClick={handleToggleOpen}
        className={`h-9 px-3 rounded-xl border flex items-center gap-2 text-xs font-medium transition-all shadow-xs cursor-pointer select-none ${
          fullWidthOnMobile ? "w-full sm:w-auto justify-center" : ""
        } ${
          isOpen
            ? "bg-white dark:bg-stone-800 border-stone-400 dark:border-stone-500 ring-2 ring-stone-400/20 text-stone-900 dark:text-stone-100"
            : "bg-white dark:bg-stone-800 border-stone-300 dark:border-stone-700 hover:border-stone-400 dark:hover:border-stone-600 text-stone-800 dark:text-stone-200"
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

      {isOpen && (
        <div
          style={{ left: -popoverShift }}
          className="absolute top-full mt-1.5 z-50 w-[248px] rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-xl dark:shadow-2xl dark:shadow-black/70 p-3.5 select-none animate-fadeIn backdrop-blur-md"
        >
          <style>{`
            @keyframes smoothNumUpIn {
              from { transform: translateY(75%); opacity: 0; }
              to { transform: translateY(0); opacity: 1; }
            }
            @keyframes smoothNumUpOut {
              from { transform: translateY(0); opacity: 1; }
              to { transform: translateY(-75%); opacity: 0; }
            }
            @keyframes smoothNumDownIn {
              from { transform: translateY(-75%); opacity: 0; }
              to { transform: translateY(0); opacity: 1; }
            }
            @keyframes smoothNumDownOut {
              from { transform: translateY(0); opacity: 1; }
              to { transform: translateY(75%); opacity: 0; }
            }
          `}</style>

          {/* Top Arrow Pointer (matching screenshot) */}
          <div
            style={{ left: Math.min(220, 16 + popoverShift) }}
            className="absolute -top-1.5 w-3 h-3 rotate-45 bg-white dark:bg-stone-900 border-t border-l border-stone-200 dark:border-stone-800 rounded-tl-[2px]"
          />

          {/* Header */}
          <div className="text-[10px] font-semibold tracking-widest text-stone-400 dark:text-[#88988a] uppercase text-center mb-2.5">
            SELECT TIME
          </div>

          {/* Stepper & Format Controls */}
          <div className="flex items-center justify-between px-0.5">
            {/* Steppers Area (Hour : Minute) */}
            <div className="flex items-center gap-1">
              {/* Hour Column */}
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  disabled={!canHourUp}
                  onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    startAutoRepeat(handleHourUp);
                  }}
                  onPointerUp={stopAutoRepeat}
                  onPointerLeave={stopAutoRepeat}
                  onPointerCancel={stopAutoRepeat}
                  className={`w-12 h-7.5 rounded-lg flex items-center justify-center transition-all ${
                    !canHourUp
                      ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600"
                      : "text-stone-500 hover:text-stone-900 dark:text-[#9fb0a2] dark:hover:text-white hover:bg-stone-100 dark:hover:bg-[#343e35] active:scale-95 cursor-pointer"
                  }`}
                  title={canHourUp ? "Increment hour" : "Cannot increment hour"}
                  aria-label="Increment hour"
                >
                  <svg className="w-4.5 h-4.5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m18 15-6-6-6 6" />
                  </svg>
                </button>

                <SmoothNumber
                  value={String(hour).padStart(2, "0")}
                  direction={hourDirection}
                  isEditing={isEditingHour}
                  onStartEdit={() => setIsEditingHour(true)}
                  inputRef={hourInputRef}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, "").slice(-2);
                    if (!val) return;
                    const n = parseInt(val, 10);
                    const max = is24h ? 23 : 12;
                    const min = is24h ? 0 : 1;
                    if (n >= min && n <= max) {
                      setHour(n);
                      setHourDirection("none");
                      emitTime(n, minute, period, is24h);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      if (canHourUp) handleHourUp();
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      if (canHourDown) handleHourDown();
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      handleHourBlur();
                    }
                  }}
                  onBlur={handleHourBlur}
                  onWheel={(e) => {
                    e.preventDefault();
                    if (e.deltaY < 0 && canHourUp) handleHourUp();
                    else if (e.deltaY > 0 && canHourDown) handleHourDown();
                  }}
                />

                <button
                  type="button"
                  disabled={!canHourDown}
                  onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    startAutoRepeat(handleHourDown);
                  }}
                  onPointerUp={stopAutoRepeat}
                  onPointerLeave={stopAutoRepeat}
                  onPointerCancel={stopAutoRepeat}
                  className={`w-12 h-7.5 rounded-lg flex items-center justify-center transition-all ${
                    !canHourDown
                      ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600"
                      : "text-stone-500 hover:text-stone-900 dark:text-[#9fb0a2] dark:hover:text-white hover:bg-stone-100 dark:hover:bg-[#343e35] active:scale-95 cursor-pointer"
                  }`}
                  title={canHourDown ? "Decrement hour" : "Cannot select past hour"}
                  aria-label="Decrement hour"
                >
                  <svg className="w-4.5 h-4.5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>

              {/* Colon */}
              <div className="w-3.5 flex items-center justify-center text-xl font-semibold text-stone-400 dark:text-[#88988a] select-none pb-0.5">
                :
              </div>

              {/* Minute Column */}
              <div className="flex flex-col items-center">
                <button
                  type="button"
                  disabled={!canMinuteUp}
                  onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    const shift = e.shiftKey;
                    startAutoRepeat(() => handleMinuteUp(shift));
                  }}
                  onPointerUp={stopAutoRepeat}
                  onPointerLeave={stopAutoRepeat}
                  onPointerCancel={stopAutoRepeat}
                  className={`w-12 h-7.5 rounded-lg flex items-center justify-center transition-all ${
                    !canMinuteUp
                      ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600"
                      : "text-stone-500 hover:text-stone-900 dark:text-[#9fb0a2] dark:hover:text-white hover:bg-stone-100 dark:hover:bg-[#343e35] active:scale-95 cursor-pointer"
                  }`}
                  title="Increment minute (Shift for 1 min)"
                  aria-label="Increment minute"
                >
                  <svg className="w-4.5 h-4.5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m18 15-6-6-6 6" />
                  </svg>
                </button>

                <SmoothNumber
                  value={minute}
                  direction={minuteDirection}
                  isEditing={isEditingMinute}
                  onStartEdit={() => setIsEditingMinute(true)}
                  inputRef={minuteInputRef}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, "").slice(-2);
                    if (!val) return;
                    const n = parseInt(val, 10);
                    if (n >= 0 && n <= 59) {
                      const padded = String(n).padStart(2, "0");
                      setMinute(padded);
                      setMinuteDirection("none");
                      emitTime(hour, padded, period, is24h);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowUp") {
                      e.preventDefault();
                      if (canMinuteUp) handleMinuteUp(e.shiftKey);
                    } else if (e.key === "ArrowDown") {
                      e.preventDefault();
                      if (canMinuteDown) handleMinuteDown(e.shiftKey);
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      handleMinuteBlur();
                    }
                  }}
                  onBlur={handleMinuteBlur}
                  onWheel={(e) => {
                    e.preventDefault();
                    if (e.deltaY < 0 && canMinuteUp) handleMinuteUp(e.shiftKey);
                    else if (e.deltaY > 0 && canMinuteDown) handleMinuteDown(e.shiftKey);
                  }}
                />

                <button
                  type="button"
                  disabled={!canMinuteDown}
                  onPointerDown={(e) => {
                    if (e.pointerType === "mouse" && e.button !== 0) return;
                    const shift = e.shiftKey;
                    startAutoRepeat(() => handleMinuteDown(shift));
                  }}
                  onPointerUp={stopAutoRepeat}
                  onPointerLeave={stopAutoRepeat}
                  onPointerCancel={stopAutoRepeat}
                  className={`w-12 h-7.5 rounded-lg flex items-center justify-center transition-all ${
                    !canMinuteDown
                      ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600"
                      : "text-stone-500 hover:text-stone-900 dark:text-[#9fb0a2] dark:hover:text-white hover:bg-stone-100 dark:hover:bg-[#343e35] active:scale-95 cursor-pointer"
                  }`}
                  title={canMinuteDown ? "Decrement minute (Shift for 1 min)" : "Cannot select past minute"}
                  aria-label="Decrement minute"
                >
                  <svg className="w-4.5 h-4.5 text-current" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Vertical Separator */}
            <div className="w-px h-24 bg-stone-200 dark:bg-stone-800 mx-3" />

            {/* Right Format Column (AM / PM / 24 hr) */}
            <div className="flex flex-col gap-1.5 justify-center">
              <button
                type="button"
                disabled={!isAMAllowed}
                onClick={handleSelectAM}
                className={`w-16 h-7.5 rounded-lg text-xs font-semibold tracking-wider transition-all flex items-center justify-center ${
                  !isAMAllowed
                    ? "opacity-25 cursor-not-allowed pointer-events-none text-stone-400 dark:text-stone-600 border border-transparent"
                    : !is24h && period === "AM"
                    ? "bg-stone-900 text-white dark:bg-[#38433a] dark:text-[#f0fdf4] dark:border dark:border-[#526356] shadow-sm font-bold cursor-pointer"
                    : "text-stone-500 hover:text-stone-900 dark:text-[#88988a] dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-[#28312a] border border-transparent cursor-pointer"
                }`}
                title={isAMAllowed ? "AM" : "AM already passed today"}
              >
                AM
              </button>
              <button
                type="button"
                onClick={handleSelectPM}
                className={`w-16 h-7.5 rounded-lg text-xs font-semibold tracking-wider transition-all cursor-pointer flex items-center justify-center ${
                  !is24h && period === "PM"
                    ? "bg-stone-900 text-white dark:bg-[#38433a] dark:text-[#f0fdf4] dark:border dark:border-[#526356] shadow-sm font-bold"
                    : "text-stone-500 hover:text-stone-900 dark:text-[#88988a] dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-[#28312a] border border-transparent"
                }`}
              >
                PM
              </button>
              <button
                type="button"
                onClick={handleSelect24h}
                className={`w-16 h-7.5 rounded-lg text-xs font-semibold tracking-tight transition-all cursor-pointer flex items-center justify-center ${
                  is24h
                    ? "bg-stone-900 text-white dark:bg-[#38433a] dark:text-[#f0fdf4] dark:border dark:border-[#526356] shadow-sm font-bold"
                    : "text-stone-500 hover:text-stone-900 dark:text-[#88988a] dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-[#28312a] border border-transparent"
                }`}
              >
                24 hr
              </button>
            </div>
          </div>

          {/* Footer */}
          <div className="pt-2.5 mt-2.5 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between">
            {allowClear && value ? (
              <button
                type="button"
                onClick={handleClear}
                className="text-xs font-medium text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
              >
                Clear
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="h-8 px-5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white dark:bg-[#38433a] dark:hover:bg-[#455348] dark:text-stone-100 text-xs font-semibold shadow-xs transition-all cursor-pointer ml-auto"
            >
              Done
            </button>
          </div>
        </div>
      )}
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
}

const ModernDayPicker: React.FC<ModernDayPickerProps> = ({
  value,
  onChange,
  options,
  fullWidthOnMobile = false,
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
        className={`h-9 px-3 rounded-xl border flex items-center gap-2 text-xs font-medium transition-all shadow-xs cursor-pointer select-none ${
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
        <div className="absolute left-0 top-full mt-1.5 z-50 min-w-[190px] w-max rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-xl dark:shadow-2xl dark:shadow-black/70 p-1.5 select-none animate-fadeIn backdrop-blur-md">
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
// Modern Date Picker
// ---------------------------------------------------------------------------
interface ModernDatePickerProps {
  value: string;
  onChange: (dateDisplay: string) => void;
  disabled?: boolean;
  onEnable?: () => void;
  minDate?: Date;
  fullWidthOnMobile?: boolean;
}

const ModernDatePicker: React.FC<ModernDatePickerProps> = ({
  value,
  onChange,
  disabled = false,
  onEnable,
  minDate,
  fullWidthOnMobile = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [viewDate, setViewDate] = useState(() => new Date());
  const popoverRef = useRef<HTMLDivElement>(null);

  const today = useMemo(() => {
    const base = minDate || new Date();
    return new Date(base.getFullYear(), base.getMonth(), base.getDate());
  }, [minDate]);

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

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();

  const isPrevMonthDisabled =
    year < today.getFullYear() ||
    (year === today.getFullYear() && month <= today.getMonth());

  const monthName = viewDate.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  // Calculate calendar days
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

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isPrevMonthDisabled) return;
    setViewDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    setViewDate(new Date(year, month + 1, 1));
  };

  const handleSelectDay = (day: number) => {
    const d = new Date(year, month, day);
    d.setHours(0, 0, 0, 0);
    if (d < today) return; // Prevent selecting dates in the past
    const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    onChange(dateStr);
    setIsOpen(false);
  };

  const handleQuickPreset = (preset: "tomorrow" | "next_week" | "in_2_weeks") => {
    const d = new Date(today);
    if (preset === "tomorrow") d.setDate(d.getDate() + 1);
    else if (preset === "next_week") d.setDate(d.getDate() + 7);
    else if (preset === "in_2_weeks") d.setDate(d.getDate() + 14);

    const dateStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    onChange(dateStr);
    setIsOpen(false);
  };

  return (
    <div
      className={`relative ${fullWidthOnMobile ? "flex-1 sm:flex-none sm:inline-block" : "inline-block"}`}
      ref={popoverRef}
    >
      <button
        type="button"
        disabled={disabled && !onEnable}
        onClick={() => {
          if (disabled) {
            onEnable?.();
            setIsOpen(true);
            return;
          }
          setIsOpen(!isOpen);
        }}
        className={`h-9 px-3 rounded-xl border flex items-center gap-2 text-xs font-medium transition-all shadow-xs select-none ${
          fullWidthOnMobile ? "w-full sm:w-auto justify-center" : ""
        } ${
          disabled
            ? onEnable
              ? "opacity-45 hover:opacity-85 cursor-pointer bg-stone-100 dark:bg-stone-800/40 border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400"
              : "opacity-30 cursor-not-allowed bg-stone-100 dark:bg-stone-800/40 border-stone-200 dark:border-stone-800 text-stone-400"
            : isOpen
            ? "cursor-pointer bg-white dark:bg-stone-800 border-stone-400 dark:border-stone-500 ring-2 ring-stone-400/20 text-stone-900 dark:text-stone-100"
            : "cursor-pointer bg-white dark:bg-stone-800 border-stone-300 dark:border-stone-700 hover:border-stone-400 dark:hover:border-stone-600 text-stone-800 dark:text-stone-200"
        }`}
      >
        <CalendarMonthOutlined className="!text-[15px] text-stone-400 dark:text-stone-500 shrink-0" />
        <span className="leading-none">{value || "Pick date"}</span>
      </button>

      {isOpen && !disabled && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-64 rounded-2xl bg-white/95 dark:bg-stone-900/95 border border-stone-200 dark:border-stone-800 shadow-2xl dark:shadow-black/70 p-3.5 backdrop-blur-xl animate-fadeIn select-none">
          {/* Quick presets */}
          <div className="flex items-center gap-1 mb-3 pb-2.5 border-b border-stone-100 dark:border-stone-800 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => handleQuickPreset("tomorrow")}
              className="px-2 py-1 rounded-md text-[11px] font-medium bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors shrink-0 cursor-pointer"
            >
              Tomorrow
            </button>
            <button
              type="button"
              onClick={() => handleQuickPreset("next_week")}
              className="px-2 py-1 rounded-md text-[11px] font-medium bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors shrink-0 cursor-pointer"
            >
              Next week
            </button>
            <button
              type="button"
              onClick={() => handleQuickPreset("in_2_weeks")}
              className="px-2 py-1 rounded-md text-[11px] font-medium bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors shrink-0 cursor-pointer"
            >
              2 weeks
            </button>
          </div>

          {/* Month Header */}
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
              {monthName}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={isPrevMonthDisabled}
                onClick={handlePrevMonth}
                className={`p-1 rounded-md transition-colors ${
                  isPrevMonthDisabled
                    ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600"
                    : "hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 cursor-pointer"
                }`}
                title={isPrevMonthDisabled ? "Previous month disabled" : "Previous month"}
              >
                <ChevronLeft className="!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                className="p-1 rounded-md hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-500 cursor-pointer"
              >
                <ChevronRight className="!text-[16px]" />
              </button>
            </div>
          </div>

          {/* Day labels */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-stone-400 dark:text-stone-500 mb-1">
            <span>Su</span>
            <span>Mo</span>
            <span>Tu</span>
            <span>We</span>
            <span>Th</span>
            <span>Fr</span>
            <span>Sa</span>
          </div>

          {/* Calendar Day Grid */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {calendarDays.map((d, index) => {
              if (d === null) {
                return <span key={`empty-${index}`} />;
              }
              const cellDate = new Date(year, month, d);
              cellDate.setHours(0, 0, 0, 0);
              const isPast = cellDate < today;
              const isToday = cellDate.getTime() === today.getTime();
              const dateStr = cellDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });
              const isSelected = value.trim() === dateStr.trim();

              return (
                <button
                  key={`day-${d}`}
                  type="button"
                  disabled={isPast}
                  onClick={() => !isPast && handleSelectDay(d)}
                  className={`h-7 w-7 mx-auto rounded-lg text-xs font-medium flex items-center justify-center transition-colors ${
                    isPast
                      ? "opacity-25 cursor-not-allowed text-stone-400 dark:text-stone-600 select-none"
                      : isSelected
                      ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-950 font-bold shadow-xs cursor-pointer"
                      : isToday
                      ? "border border-stone-400 dark:border-stone-500 font-semibold text-stone-900 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                      : "text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                  }`}
                >
                  {d}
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
      className={`relative inline-flex items-center rounded-xl p-1 border ${
        fullWidthOnMobile ? "w-full sm:w-fit" : "w-fit"
      } ${
        variant === "modal"
          ? "bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700/50"
          : "bg-stone-200/60 dark:bg-stone-800/80 border-stone-300/40 dark:border-stone-700/50"
      }`}
    >
      <div
        aria-hidden="true"
        className={`absolute top-1 bottom-1 left-0 rounded-lg bg-white dark:bg-stone-700 shadow-xs pointer-events-none ${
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
            className={`relative z-10 px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap transition-colors duration-200 cursor-pointer ${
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
  const { tasks, selectedDate, suggestedTodos, suggestedNoteTitle } =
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

  // Dynamically compute current week days with due counts for all days
  const weekDays = useMemo(() => {
    const days = generateCurrentWeekDays();
    const now = new Date();
    const todayIndex = (now.getDay() + 6) % 7; // Monday = 0, ..., Sunday = 6
    const monday = new Date(now);
    monday.setDate(now.getDate() - todayIndex);

    return days.map((d, index) => {
      const targetDate = new Date(monday);
      targetDate.setDate(monday.getDate() + index);
      const startOfDay = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth(),
        targetDate.getDate(),
        0,
        0,
        0,
        0
      ).getTime();
      const endOfDay = new Date(
        targetDate.getFullYear(),
        targetDate.getMonth(),
        targetDate.getDate(),
        23,
        59,
        59,
        999
      ).getTime();

      const dayCount = tasks.filter((t) => {
        if (t.completed) return false;
        const effectiveSection = getEffectiveTaskSection(t, now);

        // 1. Today tasks belong to today's day
        if (effectiveSection === "today") {
          return index === todayIndex;
        }

        // 2. This week tasks belong to the scheduled day
        if (effectiveSection === "this_week") {
          const dayIdx = getTaskWeekdayIndex(t.dueDisplay);
          return dayIdx === index;
        }

        // 3. Later tasks with specific date falling within this day
        if (effectiveSection === "later") {
          const timestamp = getLaterSortKey(t.dueDisplay);
          if (timestamp !== Infinity) {
            return timestamp >= startOfDay && timestamp <= endOfDay;
          }
          return false;
        }

        // 4. Overdue tasks belonging to this day of the current week
        if (effectiveSection === "overdue") {
          const dayIdx = getTaskWeekdayIndex(t.dueDisplay);
          if (dayIdx >= 0) {
            return dayIdx === index;
          }
          const timestamp = getOverdueSortKey(t.dueDisplay);
          if (timestamp > 0) {
            return timestamp >= startOfDay && timestamp <= endOfDay;
          }
          return false;
        }

        return false;
      }).length;

      return {
        ...d,
        dueCount: dayCount > 0 ? dayCount : null,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, todayKey]);

  // Days left in current week (excluding Today)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const remainingDays = useMemo(() => getThisWeekRemainingDays(), [todayKey]);

  // Inline "New Task" form state
  const [isAdding, setIsAdding] = useState(false);
  const [creatorSettled, setCreatorSettled] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newSection, setNewSection] = useState<TaskSection>("today");
  const [newTag, setNewTag] = useState("");

  // Today: modern time picker
  const [todayTime, setTodayTime] = useState("");

  // This week: day picker & modern time picker
  const [weekDay, setWeekDay] = useState(
    remainingDays[0]?.day || "Fri"
  );
  const [weekTime, setWeekTime] = useState("");

  // Later: modern date picker, modern time picker & "No date" toggle
  const [laterDate, setLaterDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  });
  const [laterTime, setLaterTime] = useState("");
  const [isNoDate, setIsNoDate] = useState(false);

  const isLaterToday = useMemo(() => {
    if (!laterDate) return false;
    const todayStr = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    return laterDate.trim() === todayStr;
  }, [laterDate]);

  // Edit Task modal state
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSection, setEditSection] = useState<TaskSection>("today");
  const [editTodayTime, setEditTodayTime] = useState("");
  const [editWeekDay, setEditWeekDay] = useState("Fri");
  const [editWeekTime, setEditWeekTime] = useState("");
  const [editLaterDate, setEditLaterDate] = useState("");
  const [editLaterTime, setEditLaterTime] = useState("");
  const [editIsNoDate, setEditIsNoDate] = useState(false);
  const [editTag, setEditTag] = useState("");

  // Delete Task confirmation state
  const [deletingTask, setDeletingTask] = useState<{ id: string; title: string } | null>(null);
  const [geminiSettingsOpen, setGeminiSettingsOpen] = useState(false);

  const newTaskGemini = useGeminiSuggestions({
    enabled: isAdding,
    kind: "task",
    title: newTitle,
    section: newSection,
    currentTagString: newTag,
    minChars: 6,
  });

  const editTaskGemini = useGeminiSuggestions({
    enabled: Boolean(editingTask),
    itemKey: editingTask?.id ?? "edit",
    kind: "task",
    title: editTitle,
    section: editSection,
    currentTagString: editTag,
    minChars: 6,
  });

  const isEditLaterToday = useMemo(() => {
    if (!editLaterDate) return false;
    const todayStr = new Date().toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    return editLaterDate.trim() === todayStr;
  }, [editLaterDate]);

  const handleStartEdit = (task: TaskItem) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditSection(task.section);
    setEditTag(task.tags && task.tags.length > 0 ? formatTagInput(task.tags.join(" ")) : "");

    if (task.section === "today") {
      const timeMatch = task.dueDisplay.match(/(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)/);
      setEditTodayTime(timeMatch ? timeMatch[1] : "");
    } else if (task.section === "this_week") {
      const dayMatch = task.dueDisplay.match(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i);
      const matchedDay = dayMatch
        ? dayMatch[1].charAt(0).toUpperCase() + dayMatch[1].slice(1).toLowerCase()
        : remainingDays[0]?.day || "Fri";
      setEditWeekDay(matchedDay);

      const timeMatch = task.dueDisplay.match(/(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)/);
      setEditWeekTime(timeMatch ? timeMatch[1] : "");
    } else if (task.section === "later") {
      if (task.dueDisplay.toLowerCase().includes("no date")) {
        setEditIsNoDate(true);
        setEditLaterDate("");
        setEditLaterTime("");
      } else {
        setEditIsNoDate(false);
        const dateMatch = task.dueDisplay.match(/([A-Za-z]{3}\s+\d{1,2})/);
        const d = new Date();
        d.setDate(d.getDate() + 7);
        const defaultDate = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        setEditLaterDate(dateMatch ? dateMatch[1] : defaultDate);

        const timeMatch = task.dueDisplay.match(/(\d{1,2}:\d{2}(?:\s*[APap][Mm])?)/);
        setEditLaterTime(timeMatch ? timeMatch[1] : "");
      }
    }
  };

  const handleSaveEdit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!editingTask || !editTitle.trim()) return;

    let dueDisplay = "Today";
    if (editSection === "today") {
      dueDisplay = editTodayTime.trim() || "Today";
    } else if (editSection === "this_week") {
      dueDisplay = editWeekTime.trim() ? `${editWeekDay} ${editWeekTime.trim()}` : editWeekDay;
    } else if (editSection === "later") {
      if (editIsNoDate || !editLaterDate) {
        dueDisplay = "No date";
      } else {
        dueDisplay = editLaterTime.trim() ? `${editLaterDate} ${editLaterTime.trim()}` : editLaterDate;
      }
    }

    const tags = editTag
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((t) => (t.startsWith("#") ? t : `#${t}`));

    dispatch(
      taskActions.updateTask({
        id: editingTask.id,
        title: editTitle.trim(),
        section: editSection,
        tags,
        dueDisplay,
      })
    );

    setEditingTask(null);
  };

  const handleConfirmDeleteTask = () => {
    if (deletingTask) {
      triggerHaptic("heavy");
      dispatch(taskActions.deleteTask(deletingTask.id));
      if (editingTask && editingTask.id === deletingTask.id) {
        setEditingTask(null);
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
  const [mountTime] = useState(() => Date.now());

  // Group and sort tasks by section
  const overdueTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.section === "overdue" && !t.completed)
        .sort(sortOverdueTasks),
    [activeTasks]
  );
  const completedTasks = useMemo(
    () =>
      [
        ...activeTasks.filter((t) => t.section === "overdue" && t.completed),
        ...pastCompletedTasks,
      ].sort(
        (a, b) =>
          (getTaskCompletedTimestamp(b) ?? 0) -
          (getTaskCompletedTimestamp(a) ?? 0)
      ),
    [activeTasks, pastCompletedTasks]
  );
  const todayTasks = useMemo(
    () => activeTasks.filter((t) => t.section === "today").sort(sortTodayTasks),
    [activeTasks]
  );
  const weekTasks = useMemo(
    () => activeTasks.filter((t) => t.section === "this_week").sort(sortThisWeekTasks),
    [activeTasks]
  );
  const laterTasks = useMemo(
    () => activeTasks.filter((t) => t.section === "later").sort(sortLaterTasks),
    [activeTasks]
  );
  const hasAnyTasks = activeTasks.length > 0 || completedTasks.length > 0;

  const handleToggle = (id: string) => {
    const task = tasks.find((t) => t.id === id);
    triggerHaptic(task?.completed ? "light" : "success");
    if (!task?.completed) {
      playPencilScribbleSound();
    }
    dispatch(taskActions.toggleTask(id));
  };

  const handleSelectDay = (date: number) => {
    dispatch(taskActions.setSelectedDate(date));
  };

  const handleAcceptSuggestion = (id: string) => {
    dispatch(taskActions.acceptSuggestion(id));
  };

  const handleCreateTask = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newTitle.trim()) return;

    let dueDisplay = "Today";

    if (newSection === "today") {
      dueDisplay = todayTime.trim() || "Today";
    } else if (newSection === "this_week") {
      dueDisplay = weekTime.trim() ? `${weekDay} ${weekTime.trim()}` : weekDay;
    } else if (newSection === "later") {
      if (isNoDate || !laterDate) {
        dueDisplay = "No date";
      } else {
        dueDisplay = laterTime.trim() ? `${laterDate} ${laterTime.trim()}` : laterDate;
      }
    }

    dispatch(
      taskActions.addTask({
        title: newTitle.trim(),
        section: newSection,
        tags: parseTagList(newTag),
        dueDisplay,
      })
    );

    setNewTitle("");
    setNewTag("");
    setWeekTime("");
    setLaterTime("");
    setCreatorSettled(false);
    setIsAdding(false);
    inputRef.current?.blur();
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
      inputRef.current?.blur();
    }
  };

  return (
    <div
      id="view-tasks"
      role="tabpanel"
      aria-labelledby="tab-tasks"
      className="w-full max-w-[1280px] mx-auto px-5 sm:px-6 lg:px-8 pt-4 sm:pt-3 pb-24"
    >
      {/* Top Header: Title & Week Calendar Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6 mb-6 sm:mb-9">
        <h1 className="text-[28px] sm:text-4xl font-extrabold tracking-tight text-stone-900 dark:text-stone-100 select-none">
          Tasks
        </h1>

        {/* 7-Day Week Strip */}
        <div className="flex sm:grid sm:grid-cols-7 gap-2.5 sm:gap-1.5 w-full sm:w-auto lg:w-[440px] shrink-0 py-1 overflow-x-auto no-scrollbar">
          {weekDays.map((item) => {
            const isSelected = selectedDate === item.date;
            return (
              <button
                key={item.date}
                type="button"
                onClick={() => handleSelectDay(item.date)}
                className={`flex flex-col items-center justify-center flex-1 min-w-[56px] sm:min-w-[52px] py-2.5 sm:py-2 px-2 rounded-2xl sm:rounded-xl border transition-all select-none cursor-pointer ${
                  isSelected
                    ? "bg-[#1c1917] text-white border-[#1c1917] dark:bg-stone-100 dark:text-stone-950 dark:border-stone-100 shadow-sm"
                    : "bg-white/75 border-stone-200/80 text-stone-800 hover:bg-[#ebece5] hover:border-stone-300/90 dark:bg-stone-900/75 dark:border-stone-800 dark:text-stone-200 dark:hover:bg-stone-800/80 dark:hover:border-stone-700"
                }`}
              >
                <span
                  className={`text-[11px] font-medium leading-none mb-1 ${
                    isSelected
                      ? "text-stone-300 dark:text-stone-600"
                      : "text-stone-500 dark:text-stone-400"
                  }`}
                >
                  {item.day}
                </span>
                <span className="text-[16px] sm:text-[17px] font-bold leading-tight">
                  {item.date}
                </span>
                <span
                  className={`text-[10px] font-medium leading-none mt-1 ${
                    isSelected
                      ? "text-stone-300 dark:text-stone-600"
                      : "text-stone-400 dark:text-stone-500"
                  }`}
                >
                  {item.dueCount !== null ? `${item.dueCount} due` : "."}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content: Two Columns */}
      <div className="flex flex-col lg:flex-row gap-8 lg:gap-12 items-start">
        {/* Left Column: Task Sections Card with Rounded Background */}
        <div className="w-full lg:flex-1 min-w-0 flex flex-col">
          <div className="rounded-[22px] sm:rounded-[28px] bg-white dark:bg-stone-900/90 border border-stone-200/80 dark:border-stone-800 p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.02)] transition-colors">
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
              className={`grid transition-[grid-template-rows,opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isAdding
                  ? "grid-rows-[1fr] opacity-100 translate-y-0"
                  : "grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none"
              }`}
            >
              <div className={isAdding && creatorSettled ? "overflow-visible" : "overflow-hidden"}>
                <div className="rounded-2xl bg-white dark:bg-stone-950/35 border border-stone-200/80 dark:border-white/[0.07] shadow-[0_2px_12px_rgba(0,0,0,0.03)] dark:shadow-none transition-colors focus-within:border-stone-300 dark:focus-within:border-white/[0.12]">
                  {/* Title input row */}
                  <div className="flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-5 py-3.5 sm:py-3">
                    <span
                      aria-hidden="true"
                      className="w-[18px] h-[18px] rounded-[5px] border border-dashed border-stone-300 dark:border-stone-600 shrink-0"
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
                      className="flex-1 min-w-0 bg-transparent py-0 leading-none translate-y-[0.5px] text-base sm:text-[15px] font-medium text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      tabIndex={isAdding ? 0 : -1}
                      onClick={handleCreateTask}
                      disabled={!newTitle.trim()}
                      className="hidden sm:inline-flex h-8 px-3.5 items-center justify-center rounded-xl bg-[#18181b] hover:bg-[#27272a] text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs leading-none font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                    >
                      Add Task
                    </button>
                    <button
                      type="button"
                      tabIndex={isAdding ? 0 : -1}
                      onClick={() => {
                        setCreatorSettled(false);
                        setIsAdding(false);
                        setNewTitle("");
                        inputRef.current?.blur();
                      }}
                      aria-label="Close"
                      title="Cancel (Esc)"
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 dark:text-stone-500 dark:hover:text-stone-200 dark:hover:bg-stone-700/60 transition-colors cursor-pointer"
                    >
                      <Close className="!text-[16px]" />
                    </button>
                  </div>

                  {/* Dynamic Pickers & Controls Footer */}
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-2 px-3.5 sm:px-5 py-3 sm:py-2.5 border-t border-stone-100 dark:border-stone-800 bg-stone-50/75 dark:bg-stone-800/35 rounded-b-2xl text-xs">
                    {/* Section picker */}
                    <SectionSwitch
                      fullWidthOnMobile
                      value={newSection}
                      onChange={(secId) => {
                        if (secId === "today" && todayTime) {
                          const p = parseTimeString(todayTime);
                          const now = new Date();
                          const nowMin = now.getHours() * 60 + now.getMinutes();
                          if (toMinutes(p.hour, p.minute, p.period, p.is24h) <= nowMin) {
                            setTodayTime(getDefaultTimeForToday());
                          }
                        }
                        setNewSection(secId);
                      }}
                    />

                    <SectionInputsTransition
                      section={newSection}
                      fullWidthOnMobile
                      panels={{
                        today: (
                          <div className="flex items-center whitespace-nowrap w-full sm:w-auto">
                            <ModernTimePicker
                              value={todayTime}
                              onChange={(t) => setTodayTime(t)}
                              placeholder="Add time"
                              allowClear={true}
                              isToday={true}
                              fullWidthOnMobile
                            />
                          </div>
                        ),
                        this_week: (
                          <div className="flex flex-wrap items-center gap-2 whitespace-nowrap w-full sm:w-auto">
                            <ModernDayPicker
                              value={weekDay}
                              onChange={(day) => setWeekDay(day)}
                              options={remainingDays}
                              fullWidthOnMobile
                            />
                            <ModernTimePicker
                              value={weekTime}
                              onChange={(t) => setWeekTime(t)}
                              placeholder="Add time"
                              allowClear={true}
                              fullWidthOnMobile
                            />
                          </div>
                        ),
                        later: (
                          <div className="flex flex-wrap items-center gap-2 whitespace-nowrap w-full sm:w-auto">
                            <ModernDatePicker
                              value={laterDate}
                              disabled={isNoDate}
                              onEnable={() => setIsNoDate(false)}
                              fullWidthOnMobile
                              onChange={(d) => {
                                setLaterDate(d);
                                setIsNoDate(false);
                                const todayStr = new Date().toLocaleDateString("en-US", {
                                  month: "short",
                                  day: "numeric",
                                });
                                if (d.trim() === todayStr && laterTime) {
                                  const p = parseTimeString(laterTime);
                                  const now = new Date();
                                  const nowMin = now.getHours() * 60 + now.getMinutes();
                                  if (toMinutes(p.hour, p.minute, p.period, p.is24h) <= nowMin) {
                                    const earliest = getEarliestValidTime(p.is24h);
                                    const newTime = p.is24h
                                      ? `${String(earliest.hour).padStart(2, "0")}:${earliest.minute}`
                                      : `${earliest.hour}:${earliest.minute} ${earliest.period}`;
                                    setLaterTime(newTime);
                                  }
                                }
                              }}
                            />

                            <SectionInputSlot active={!isNoDate} activeClassName="flex-1 sm:flex-none">
                              <ModernTimePicker
                                value={laterTime}
                                onChange={(t) => setLaterTime(t)}
                                placeholder="Add time"
                                allowClear={true}
                                isToday={isLaterToday}
                                fullWidthOnMobile
                              />
                            </SectionInputSlot>

                            <button
                              type="button"
                              onClick={() => {
                                setIsNoDate(!isNoDate);
                                if (!isNoDate) setLaterTime("");
                              }}
                              className={`h-9 px-3 inline-flex items-center justify-center rounded-xl text-xs leading-none font-medium transition-colors border cursor-pointer flex-1 sm:flex-none text-center ${
                                isNoDate
                                  ? "bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900 border-stone-800 dark:border-stone-200 shadow-xs"
                                  : "bg-white/90 dark:bg-stone-800/90 text-stone-600 dark:text-stone-300 border-stone-200/80 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700"
                              }`}
                            >
                              No date
                            </button>
                          </div>
                        ),
                      }}
                    />

                    {/* Tag quick input with inline suggestions */}
                    <div className="h-9 px-3 flex-1 min-w-[160px] flex items-center gap-2 rounded-xl bg-white dark:bg-stone-900/70 border border-stone-200/80 dark:border-white/[0.08] focus-within:border-stone-400 dark:focus-within:border-white/[0.16] transition-colors overflow-hidden">
                      <input
                        type="text"
                        disabled={!isAdding}
                        tabIndex={isAdding ? 0 : -1}
                        value={newTag}
                        onChange={(e) => setNewTag(formatTagInput(e.target.value))}
                        placeholder="#tag"
                        className="flex-1 min-w-[48px] bg-transparent text-base sm:text-xs leading-normal -translate-y-[1px] text-stone-800 dark:text-stone-200 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:outline-none"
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

                    {/* Mobile Add Task CTA */}
                    <button
                      type="button"
                      tabIndex={isAdding ? 0 : -1}
                      onClick={handleCreateTask}
                      disabled={!newTitle.trim()}
                      className="sm:hidden w-full h-10 inline-flex items-center justify-center rounded-xl bg-[#18181b] hover:bg-[#27272a] text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-[13px] leading-none font-semibold transition-all active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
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
                <div className="flex items-center gap-2 mb-3.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase text-[#c85a32] dark:text-[#f87171]">
                    OVERDUE
                  </span>
                  <span className="text-[11px] font-semibold text-[#c85a32]/90 dark:text-[#f87171]/90">
                    {overdueTasks.length}
                  </span>
                </div>

                <div className="flex flex-col gap-3.5">
                  {overdueTasks.map((task) => (
                    <TaskRow
                      key={task.id}
                      task={task}
                      onToggle={() => handleToggle(task.id)}
                      onEdit={() => handleStartEdit(task)}
                      onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
                      isOverdue={isTaskOverdue(task, currentDate)}
                      isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                    />
                  ))}
                </div>

                <div className="border-b border-stone-100 dark:border-stone-800/80 my-5 sm:my-6" />
              </div>
            )}

            {/* Section 2: TODAY */}
            {(todayTasks.length > 0 || hasAnyTasks) && (
              <div>
                <div className="flex items-center gap-2 mb-3.5">
                  <span className="text-[11px] font-bold tracking-wider uppercase text-stone-700 dark:text-stone-300">
                    TODAY
                  </span>
                  <span className="text-[11px] font-semibold text-stone-400 dark:text-stone-500">
                    {todayTasks.length}
                  </span>
                </div>

                {todayTasks.length > 0 ? (
                  <div className="flex flex-col gap-3.5">
                    {todayTasks.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        onToggle={() => handleToggle(task.id)}
                        onEdit={() => handleStartEdit(task)}
                        onDelete={() => setDeletingTask({ id: task.id, title: task.title })}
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
                  <div className="border-b border-stone-100 dark:border-stone-800/80 my-5 sm:my-6" />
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
                      isOverdue={isTaskOverdue(task, currentDate)}
                      isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                    />
                  ))}
                </div>

                {(laterTasks.length > 0 || completedTasks.length > 0) && (
                  <div className="border-b border-stone-100 dark:border-stone-800/80 my-5 sm:my-6" />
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
                      isOverdue={isTaskOverdue(task, currentDate)}
                      isNew={typeof task.createdAt === "number" && task.createdAt > mountTime}
                    />
                  ))}
                </div>

                {completedTasks.length > 0 && (
                  <div className="border-b border-stone-100 dark:border-stone-800/80 my-5 sm:my-6" />
                )}
              </div>
            )}

            {/* Section 5: COMPLETED (past days + completed overdue, collapsed by default) */}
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

        {/* Right Column: Gemini Task Summary Card */}
        <TaskSummaryCard
          tasks={activeTasks}
          overdueCount={overdueTasks.length}
          todayPendingCount={todayTasks.filter((t) => !t.completed).length}
          completedCount={activeTasks.filter((t) => t.completed).length}
          suggestedTodos={suggestedTodos}
          suggestedNoteTitle={suggestedNoteTitle}
          onAcceptSuggestion={handleAcceptSuggestion}
          onOpenGeminiSettings={() => setGeminiSettingsOpen(true)}
        />
      </div>

      {/* Edit Task Modal Dialog */}
      {editingTask && (
        <Dialog
          open={Boolean(editingTask)}
          onClose={() => setEditingTask(null)}
          PaperProps={{
            elevation: 0,
            className:
              "!m-4 sm:!m-6 !rounded-[24px] sm:!rounded-[28px] !p-0 !bg-white dark:!bg-stone-900 !bg-none !border !border-stone-200 dark:!border-stone-800 shadow-2xl max-w-[560px] w-full select-none !overflow-visible",
          }}
        >
          <div className="p-5 sm:p-6 flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
                Edit task
              </h3>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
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
                  } else if (e.key === "Escape") {
                    setEditingTask(null);
                  }
                }}
                placeholder="What needs to be done?"
                autoFocus={
                  typeof window !== "undefined" &&
                  window.matchMedia("(pointer: fine)").matches
                }
                className="w-full h-11 bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl px-4 text-base sm:text-sm text-stone-900 dark:text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600 transition-all"
              />
            </div>

            {/* Pickers & Controls */}
            <div className="flex flex-col gap-2.5 text-xs mb-4">
              <div className="flex flex-wrap items-center sm:justify-between gap-2 sm:gap-2.5">
                {/* Section picker */}
                <SectionSwitch
                  variant="modal"
                  fullWidthOnMobile
                  value={editSection}
                  onChange={(secId) => {
                    if (secId === "today" && editTodayTime) {
                      const p = parseTimeString(editTodayTime);
                      const now = new Date();
                      const nowMin = now.getHours() * 60 + now.getMinutes();
                      if (toMinutes(p.hour, p.minute, p.period, p.is24h) <= nowMin) {
                        setEditTodayTime(getDefaultTimeForToday());
                      }
                    }
                    setEditSection(secId);
                  }}
                />

                <SectionInputsTransition
                  section={editSection}
                  fullWidthOnMobile
                  panels={{
                    today: (
                      <div className="flex items-center whitespace-nowrap w-full sm:w-auto">
                        <ModernTimePicker
                          value={editTodayTime}
                          onChange={(t) => setEditTodayTime(t)}
                          placeholder="Add time"
                          allowClear={true}
                          isToday={true}
                          fullWidthOnMobile
                        />
                      </div>
                    ),
                    this_week: (
                      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 whitespace-nowrap w-full sm:w-auto">
                        <ModernDayPicker
                          value={editWeekDay}
                          onChange={(day) => setEditWeekDay(day)}
                          options={remainingDays}
                          fullWidthOnMobile
                        />
                        <ModernTimePicker
                          value={editWeekTime}
                          onChange={(t) => setEditWeekTime(t)}
                          placeholder="Add time"
                          allowClear={true}
                          fullWidthOnMobile
                        />
                      </div>
                    ),
                    later: (
                      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 whitespace-nowrap w-full sm:w-auto">
                        <ModernDatePicker
                          value={editLaterDate}
                          disabled={editIsNoDate}
                          onEnable={() => setEditIsNoDate(false)}
                          fullWidthOnMobile
                          onChange={(d) => {
                            setEditLaterDate(d);
                            setEditIsNoDate(false);
                          }}
                        />
                        <SectionInputSlot active={!editIsNoDate} collapseMarginClass="sm:-ml-2.5" activeClassName="flex-1 sm:flex-none">
                          <ModernTimePicker
                            value={editLaterTime}
                            onChange={(t) => setEditLaterTime(t)}
                            placeholder="Add time"
                            allowClear={true}
                            isToday={isEditLaterToday}
                            fullWidthOnMobile
                          />
                        </SectionInputSlot>
                        <button
                          type="button"
                          onClick={() => {
                            setEditIsNoDate(!editIsNoDate);
                            if (!editIsNoDate) setEditLaterTime("");
                          }}
                          className={`h-9 px-3 inline-flex items-center justify-center rounded-xl text-xs leading-none font-medium transition-colors border cursor-pointer flex-1 sm:flex-none text-center ${
                            editIsNoDate
                              ? "bg-stone-800 text-white dark:bg-stone-200 dark:text-stone-900 border-stone-800 dark:border-stone-200 shadow-xs"
                              : "bg-white/90 dark:bg-stone-800/90 text-stone-600 dark:text-stone-300 border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700"
                          }`}
                        >
                          No date
                        </button>
                      </div>
                    ),
                  }}
                />
              </div>

              {/* Full-width Tag input with inline suggestions */}
              <div className="h-9 px-3 w-full flex items-center gap-2 rounded-xl bg-white dark:bg-stone-800/80 border border-stone-300 dark:border-stone-700/80 focus-within:ring-1 focus-within:ring-stone-400 dark:focus-within:ring-stone-600 shadow-xs overflow-hidden">
                <input
                  type="text"
                  value={editTag}
                  onChange={(e) => setEditTag(formatTagInput(e.target.value))}
                  placeholder="#tag"
                  className="flex-1 min-w-[60px] bg-transparent text-base sm:text-xs text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none"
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
            </div>

            {/* Dialog Footer Actions */}
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-stone-100 dark:border-stone-800/80">
              <button
                type="button"
                onClick={() => {
                  if (editingTask) {
                    setDeletingTask({ id: editingTask.id, title: editingTask.title });
                  }
                }}
                className="h-9 px-2.5 sm:px-3 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <DeleteOutline className="!text-[17px]" />
                <span>Delete task</span>
              </button>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTask(null)}
                  className="h-9 px-3 sm:px-4 rounded-xl text-xs font-semibold text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={!editTitle.trim()}
                  className="h-9 px-4 sm:px-5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white dark:bg-stone-100 dark:text-stone-950 dark:hover:bg-white text-xs font-semibold shadow-xs transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                >
                  Save changes
                </button>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {/* Delete Task Confirmation Dialog */}
      <Dialog
        open={Boolean(deletingTask)}
        onClose={() => setDeletingTask(null)}
        PaperProps={{
          elevation: 0,
          className:
            "!rounded-[24px] !p-0 !bg-white dark:!bg-stone-900 !bg-none !border !border-stone-200 dark:!border-stone-800 shadow-2xl max-w-[340px] w-full select-none",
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
  isOverdue?: boolean;
  isNew?: boolean;
  displayLabel?: string;
}

const TaskRow: React.FC<TaskRowProps> = ({
  task,
  onToggle,
  onEdit,
  onDelete,
  isOverdue = false,
  isNew = false,
  displayLabel,
}) => {
  const isPastDue = isOverdue && !task.completed;

  return (
    <div
      className={`group flex items-center justify-between gap-4 select-none -mx-2.5 px-2.5 py-1.5 rounded-xl transition-all ${
        isNew ? "animate-mori-task-enter" : ""
      } ${
        isPastDue
          ? "bg-[#c85a32]/[0.05] dark:bg-[#f87171]/[0.08] border border-[#c85a32]/25 dark:border-[#f87171]/30 shadow-xs"
          : "border border-transparent hover:bg-stone-100/50 dark:hover:bg-stone-800/40"
      }`}
    >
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
          <div className="leading-snug">
            <span
              onClick={onToggle}
              className={`relative inline-block max-w-full text-[14px] leading-snug cursor-pointer transition-colors duration-300 ${
                task.completed
                  ? "text-stone-400 dark:text-stone-500 font-medium"
                  : isPastDue
                  ? "text-stone-900 dark:text-stone-100 font-semibold"
                  : "text-stone-900 dark:text-stone-100 font-medium"
              }`}
            >
              {task.title}
              <ScribbleOverlay
                struck={task.completed}
                strokeClassName="text-stone-400 dark:text-stone-500"
              />
            </span>
          </div>

          {/* Tags and Note Source */}
          {((task.tags && task.tags.length > 0) || task.sourceNote) && (
            <div className="flex items-center gap-2 mt-0.5 text-[12px] text-stone-500 dark:text-stone-400 leading-none">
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

        {/* Due display / timestamp */}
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
  );
};

export default TasksView;
