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
  flat?: boolean;
  touchTarget?: boolean;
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
  flat = false,
  touchTarget = false,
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

  const checkedStyle = flat
    ? "bg-[#24211c] border border-[#24211c] text-white dark:bg-[#f3f1ec] dark:border-[#f3f1ec] dark:text-[#161513]"
    : tone === "ink"
    ? onDarkSurface
      ? "bg-white/[0.20] backdrop-blur-md border border-white/[0.34] text-white shadow-[0_1px_6px_-1px_rgba(0,0,0,0.28),inset_0_0.5px_0_rgba(255,255,255,0.32)] hover:bg-white/[0.26] hover:border-white/[0.44]"
      : "bg-stone-900/[0.14] backdrop-blur-md border border-stone-900/[0.24] text-stone-900 shadow-[0_1px_4px_-1px_rgba(28,25,23,0.12),inset_0_0.5px_0_rgba(255,255,255,0.6)] hover:bg-stone-900/[0.20] hover:border-stone-900/[0.32]"
    : onDarkSurface
    ? "bg-emerald-400/[0.24] backdrop-blur-md border border-emerald-300/[0.40] text-emerald-100 shadow-[0_1px_8px_-1px_rgba(16,185,129,0.28),inset_0_0.5px_0_rgba(255,255,255,0.28)] hover:bg-emerald-400/[0.30] hover:border-emerald-300/[0.50]"
    : "bg-emerald-400/[0.30] dark:bg-emerald-500/[0.22] backdrop-blur-md border border-emerald-500/[0.36] dark:border-emerald-400/[0.38] text-emerald-900 dark:text-emerald-100 shadow-[0_1px_5px_-1px_rgba(16,185,129,0.22),inset_0_0.5px_0_rgba(255,255,255,0.72)] dark:shadow-[0_1px_8px_-1px_rgba(16,185,129,0.28),inset_0_0.5px_0_rgba(255,255,255,0.24)] hover:bg-emerald-400/[0.38] dark:hover:bg-emerald-500/[0.28] dark:hover:border-emerald-400/[0.48]";

  const uncheckedStyle = flat
    ? isPastDue
      ? "border-[1.5px] border-[var(--mori-danger)] bg-transparent"
      : "border border-[var(--mori-border-strong)] bg-[var(--mori-surface)] hover:border-[var(--mori-text)]"
    : isPastDue
    ? "border-[1.5px] border-[#c85a32] dark:border-[#f87171] bg-[#c85a32]/[0.12] dark:bg-[#f87171]/[0.14] backdrop-blur-sm shadow-[0_0_0_2px_rgba(200,90,50,0.14)] dark:shadow-[0_0_0_2px_rgba(248,113,113,0.18)] hover:border-[#b04b25] dark:hover:border-[#ef4444]"
    : onDarkSurface
    ? "border border-white/35 bg-white/[0.05] hover:border-white/60 hover:bg-white/[0.10]"
    : tone === "ink"
    ? "border border-stone-700/35 bg-stone-900/[0.04] hover:border-stone-900/60 hover:bg-stone-900/[0.08]"
    : "border border-stone-300/90 dark:border-white/[0.22] bg-white/30 dark:bg-white/[0.04] hover:border-stone-400 dark:hover:border-white/[0.34] hover:bg-white/50 dark:hover:bg-white/[0.08]";

  const ringColorClass =
    tone === "ink"
      ? onDarkSurface
        ? "border-white/50"
        : "border-stone-900/35"
      : "border-emerald-400/60 dark:border-emerald-400/50";

  if (touchTarget) {
    return (
      <button
        ref={attachHapticRef}
        type="button"
        onClick={onToggle}
        role="checkbox"
        aria-checked={checked}
        aria-label={ariaLabel}
        title={title}
        className={`relative w-11 h-11 -m-3 rounded-full flex items-center justify-center cursor-pointer shrink-0 mori-home-focus-ring ${className}`}
      >
        <span
          className={`relative ${boxSizeClass} rounded-full flex items-center justify-center transition-[background-color,border-color,color,transform] duration-200 ${
            checked ? checkedStyle : uncheckedStyle
          } ${justCompleted ? "animate-mori-tick-pop" : ""}`}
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
        </span>
      </button>
    );
  }

  return (
    <button
      ref={attachHapticRef}
      type="button"
      onClick={onToggle}
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title}
      className={`relative ${boxSizeClass} rounded-full flex items-center justify-center transition-[background-color,border-color,box-shadow,color,transform] duration-200 active:scale-90 cursor-pointer shrink-0 ${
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
