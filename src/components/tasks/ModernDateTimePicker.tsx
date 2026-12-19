"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "@mui/material";
import {
  CalendarMonthOutlined,
  ChevronLeft,
  ChevronRight,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import {
  buildTimeSlots,
  formatTimeValueForFormat,
  parseTimeString,
  toMinutes,
} from "@/lib/taskSchedule";

export const RepeatLoopIcon: React.FC<{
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

export interface ModernDateTimePickerProps {
  dateValue: string;
  timeValue: string;
  isNoDate: boolean;
  onChangeDate: (dateDisplay: string) => void;
  onChangeTime: (timeDisplay: string) => void;
  onChangeNoDate: (noDate: boolean) => void;
  minDate?: Date;
  fullWidthOnMobile?: boolean;
  size?: "sm" | "md";
  usePortal?: boolean;
}

export const ModernDateTimePicker: React.FC<ModernDateTimePickerProps> = ({
  dateValue,
  timeValue,
  isNoDate,
  onChangeDate,
  onChangeTime,
  onChangeNoDate,
  minDate,
  fullWidthOnMobile = false,
  size = "sm",
  usePortal = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [popoverShift, setPopoverShift] = useState(0);
  const [portalCoords, setPortalCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const [viewDate, setViewDate] = useState(() => new Date());
  const [monthDirection, setMonthDirection] = useState<"next" | "prev" | "none">("none");
  const [is24h, setIs24h] = useState(() => parseTimeString(timeValue).is24h);
  const popoverRef = useRef<HTMLDivElement>(null);
  const portalPopoverRef = useRef<HTMLDivElement>(null);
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
      if (usePortal) {
        const desiredTop = Math.max(
          12,
          Math.min(rect.bottom + 8, window.innerHeight - 390)
        );
        setPortalCoords({ top: desiredTop, left: desiredLeft });
      } else {
        setPopoverShift(rect.left - desiredLeft);
      }
    }
    if (nextOpen && !isNoDate && dateValue) {
      const currentYear = today.getFullYear();
      const parsed = new Date(`${dateValue}, ${currentYear}`);
      if (!Number.isNaN(parsed.getTime())) {
        if (parsed < today) {
          parsed.setFullYear(currentYear + 1);
        }
        setViewDate(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
      }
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
      const target = e.target as Node;
      const inTrigger = popoverRef.current?.contains(target);
      const inPortal = portalPopoverRef.current?.contains(target);
      if (!inTrigger && !inPortal) {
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
      ) : usePortal ? (
        typeof document !== "undefined"
          ? createPortal(
              <div
                ref={portalPopoverRef}
                style={{
                  position: "fixed",
                  top: portalCoords.top,
                  left: portalCoords.left,
                }}
                aria-hidden={!isOpen}
                className={`z-[1400] w-[min(490px,calc(100vw-24px))] rounded-2xl bg-white/95 dark:bg-stone-900/95 backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/90 dark:border-white/15 shadow-[0_20px_56px_rgba(24,24,27,0.16),0_4px_12px_rgba(24,24,27,0.06)] dark:shadow-[0_24px_64px_rgba(0,0,0,0.65)] overflow-hidden select-none origin-top transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isOpen
                    ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
                    : "opacity-0 scale-95 -translate-y-1 pointer-events-none"
                }`}
              >
                {pickerBody}
              </div>,
              document.body
            )
          : null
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
