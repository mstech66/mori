"use client";

import React, { useEffect, useState } from "react";
import { attachHapticRef } from "@/lib/haptics";

interface TaskCheckboxProps {
  checked: boolean;
  onToggle: () => void;
  isPastDue?: boolean;
  onDarkSurface?: boolean;
  tone?: "emerald" | "ink";
  size?: "sm" | "md";
  ariaLabel?: string;
  title?: string;
  className?: string;
}

/**
 * Animated circular completion checkbox with a stroke-drawn tick mark,
 * subtle spring pop, and completion ring pulse.
 */
export const TaskCheckbox: React.FC<TaskCheckboxProps> = ({
  checked,
  onToggle,
  isPastDue = false,
  onDarkSurface = false,
  tone = "emerald",
  size = "md",
  ariaLabel,
  title,
  className = "",
}) => {
  const [prevChecked, setPrevChecked] = useState(checked);
  const [justCompleted, setJustCompleted] = useState(false);

  if (checked !== prevChecked) {
    setPrevChecked(checked);
    setJustCompleted(checked);
  }

  useEffect(() => {
    if (!justCompleted) return;
    const timer = setTimeout(() => setJustCompleted(false), 480);
    return () => clearTimeout(timer);
  }, [justCompleted]);

  const boxSizeClass = size === "sm" ? "w-[18px] h-[18px]" : "w-5 h-5";
  const iconSizeClass = size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5";

  const checkedStyle =
    tone === "ink"
      ? onDarkSurface
        ? "bg-white/90 border border-white/90 text-stone-900"
        : "bg-stone-900 border border-stone-900 text-white"
      : onDarkSurface
      ? "bg-emerald-600/80 border border-emerald-400 text-emerald-50"
      : "bg-[#86efac] dark:bg-emerald-600/70 border border-emerald-400 dark:border-emerald-500 text-emerald-950 dark:text-emerald-50";

  const uncheckedStyle = isPastDue
    ? "border-2 border-[#c85a32] dark:border-[#f87171] bg-[#c85a32]/10 dark:bg-[#f87171]/15 shadow-[0_0_0_2px_rgba(200,90,50,0.15)] dark:shadow-[0_0_0_2px_rgba(248,113,113,0.2)] hover:border-[#b04b25] dark:hover:border-[#ef4444]"
    : onDarkSurface
    ? "border border-white/45 bg-transparent hover:border-white/75"
    : tone === "ink"
    ? "border border-stone-700/45 bg-transparent hover:border-stone-900"
    : "border border-stone-300 dark:border-stone-600 bg-transparent hover:border-stone-400 dark:hover:border-stone-500";

  const ringColorClass =
    tone === "ink"
      ? onDarkSurface
        ? "border-white/60"
        : "border-stone-900/45"
      : "border-emerald-400/75 dark:border-emerald-400/65";

  return (
    <button
      ref={attachHapticRef}
      type="button"
      onClick={onToggle}
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      className={`relative ${boxSizeClass} rounded-full flex items-center justify-center transition-colors duration-200 active:scale-90 cursor-pointer shrink-0 ${
        checked ? checkedStyle : uncheckedStyle
      } ${justCompleted ? "animate-mori-tick-pop" : ""} ${className}`}
    >
      {justCompleted && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-full border-2 ${ringColorClass} animate-mori-tick-ring`}
        />
      )}

      <svg
        viewBox="0 0 16 16"
        className={`${iconSizeClass} overflow-visible pointer-events-none`}
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M3.2 8.4L6.5 11.7L12.8 4.6"
          pathLength={1}
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={1}
          strokeDashoffset={checked ? 0 : 1}
          className={`${
            justCompleted
              ? "animate-mori-tick-draw"
              : "transition-[stroke-dashoffset,opacity] duration-150 ease-out"
          } ${checked ? "opacity-100" : "opacity-0"}`}
        />
      </svg>
    </button>
  );
};
