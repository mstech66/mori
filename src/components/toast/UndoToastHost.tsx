"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { DeleteOutlineRounded } from "@mui/icons-material";
import { MORI_UNDO_TOAST_EVENT, UndoToastPayload } from "@/lib/undoToast";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import { isEditableTarget } from "@/lib/shortcuts";

interface ToastInstance {
  id: number;
  label: string;
  onUndo: () => void;
  durationMs: number;
  phase: "entering" | "open" | "closing";
}

const DEFAULT_DURATION_MS = 5500;
const EXIT_ANIMATION_MS = 260;
const RING_CIRCUMFERENCE = 62.83; // 2 * pi * 10

const UndoToastHost: React.FC = () => {
  const [toast, setToast] = useState<ToastInstance | null>(null);
  const [paused, setPaused] = useState(false);
  const [marqueeOverflowPx, setMarqueeOverflowPx] = useState(0);

  const counterRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const remainingRef = useRef(DEFAULT_DURATION_MS);
  const startedAtRef = useRef(0);
  const labelContainerRef = useRef<HTMLDivElement | null>(null);
  const labelTextRef = useRef<HTMLSpanElement | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (unmountTimerRef.current) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const closeToast = useCallback(() => {
    clearTimers();
    setToast((prev) => (prev ? { ...prev, phase: "closing" } : null));
    unmountTimerRef.current = setTimeout(() => {
      setToast(null);
      setPaused(false);
    }, EXIT_ANIMATION_MS);
  }, [clearTimers]);

  const startAutoClose = useCallback(
    (ms: number) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      startedAtRef.current = Date.now();
      remainingRef.current = ms;
      timerRef.current = setTimeout(() => {
        closeToast();
      }, ms);
    },
    [closeToast]
  );

  useEffect(() => {
    const handleToastEvent = (e: Event) => {
      const detail = (e as CustomEvent<UndoToastPayload>).detail;
      if (!detail || !detail.label || typeof detail.onUndo !== "function") {
        return;
      }

      clearTimers();
      setPaused(false);
      counterRef.current += 1;
      const durationMs = detail.durationMs ?? DEFAULT_DURATION_MS;
      const nextToast: ToastInstance = {
        id: counterRef.current,
        label: detail.label,
        onUndo: detail.onUndo,
        durationMs,
        phase: "entering",
      };

      setToast(nextToast);
      startAutoClose(durationMs);

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = requestAnimationFrame(() => {
          setToast((prev) =>
            prev && prev.id === nextToast.id
              ? { ...prev, phase: "open" }
              : prev
          );
        });
      });
    };

    window.addEventListener(MORI_UNDO_TOAST_EVENT, handleToastEvent);
    return () => {
      window.removeEventListener(MORI_UNDO_TOAST_EVENT, handleToastEvent);
      clearTimers();
    };
  }, [clearTimers, startAutoClose]);

  const handleUndo = useCallback(() => {
    if (!toast) return;
    triggerHaptic("medium");
    const undoFn = toast.onUndo;
    closeToast();
    undoFn();
  }, [toast, closeToast]);

  // Allow Cmd/Ctrl+Z to trigger Undo when toast is open and not typing in an input
  useEffect(() => {
    if (!toast || toast.phase === "closing") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z"
      ) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toast, handleUndo]);

  const handleMouseEnter = () => {
    if (!toast || toast.phase === "closing" || paused) return;
    setPaused(true);
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(0, remainingRef.current - elapsed);
  };

  const handleMouseLeave = () => {
    if (!toast || toast.phase === "closing" || !paused) return;
    setPaused(false);
    startAutoClose(Math.max(400, remainingRef.current));
  };

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!toast) {
        setMarqueeOverflowPx(0);
        return;
      }
      const container = labelContainerRef.current;
      const textEl = labelTextRef.current;
      if (!container || !textEl) return;
      const overflow = Math.ceil(textEl.scrollWidth - container.clientWidth);
      setMarqueeOverflowPx(overflow > 2 ? overflow : 0);
    });
    return () => cancelAnimationFrame(id);
  }, [toast]);

  if (!toast) return null;

  const isVisible = toast.phase === "open";
  const marqueeDurationMs = Math.max(2600, marqueeOverflowPx * 28);

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`fixed top-4 sm:top-5 left-1/2 -translate-x-1/2 z-[1500] w-[calc(100vw-24px)] max-w-[400px] transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isVisible
          ? "opacity-100 translate-y-0 scale-100"
          : "opacity-0 -translate-y-4 scale-[0.94] pointer-events-none"
      }`}
    >
      <div className="rounded-full bg-white/90 dark:bg-stone-900/90 backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/90 dark:border-white/15 shadow-[0_18px_48px_rgba(24,24,27,0.14),0_2px_8px_rgba(24,24,27,0.06)] dark:shadow-[0_20px_56px_rgba(0,0,0,0.58)] p-2 pl-2.5 pr-2.5 flex items-center gap-3 select-none">
        {/* Rounded Trash Badge with Countdown Ring Border */}
        <div
          aria-hidden="true"
          className="relative w-8 h-8 rounded-full bg-red-500/10 dark:bg-red-500/18 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0"
        >
          <svg
            viewBox="0 0 24 24"
            className="absolute inset-0 w-full h-full -rotate-90 text-stone-400 dark:text-stone-500 pointer-events-none"
          >
            <circle
              cx="12"
              cy="12"
              r="10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              className="opacity-20"
            />
            <circle
              key={toast.id}
              cx="12"
              cy="12"
              r="10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              className="opacity-75 text-red-500/80 dark:text-red-400/85"
              style={{
                animationName: "moriToastRing",
                animationDuration: `${toast.durationMs}ms`,
                animationTimingFunction: "linear",
                animationFillMode: "forwards",
                animationPlayState: paused ? "paused" : "running",
              }}
            />
          </svg>
          <DeleteOutlineRounded className="!text-[16px]" />
        </div>

        {/* Label (auto-marquee when text overflows) */}
        <div
          ref={labelContainerRef}
          className={`min-w-0 flex-1 overflow-hidden ${
            marqueeOverflowPx > 0
              ? "[mask-image:linear-gradient(to_right,transparent,black_8px,black_calc(100%-10px),transparent)]"
              : ""
          }`}
        >
          <span
            ref={labelTextRef}
            key={toast.id}
            className="inline-block whitespace-nowrap text-[13.5px] font-semibold text-stone-900 dark:text-stone-50 leading-tight"
            style={
              marqueeOverflowPx > 0
                ? ({
                    "--mori-marquee-shift": `-${marqueeOverflowPx + 8}px`,
                    animationName: "moriToastMarquee",
                    animationDuration: `${marqueeDurationMs}ms`,
                    animationTimingFunction: "ease-in-out",
                    animationIterationCount: "infinite",
                    animationDirection: "alternate",
                    animationPlayState: paused ? "paused" : "running",
                  } as React.CSSProperties)
                : undefined
            }
          >
            {toast.label}
          </span>
        </div>

        {/* Text-only rounded Undo button */}
        <button
          ref={attachHapticRef}
          type="button"
          onClick={handleUndo}
          className="inline-flex items-center justify-center h-8 px-4 rounded-full text-[12.5px] font-semibold bg-stone-900 text-white hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-white active:scale-[0.96] shadow-xs transition-all cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
        >
          Undo
        </button>
      </div>
    </div>
  );
};

export default UndoToastHost;
