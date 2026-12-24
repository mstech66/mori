"use client";

import React, { useRef, useState } from "react";
import { CheckRounded, DeleteOutlineRounded } from "@mui/icons-material";
import { triggerHaptic } from "@/lib/haptics";

interface SwipeableTaskRowProps {
  children: React.ReactNode;
  completed?: boolean;
  onSwipeComplete?: () => void;
  onSwipeDelete?: () => void;
  className?: string;
}

const COMPLETE_THRESHOLD = 72;
const DELETE_THRESHOLD = 80;
const MAX_OFFSET = 104;
const LOCK_DISTANCE = 10;

/**
 * Touch-friendly swipe wrapper for task rows:
 * - Swipe right to toggle complete/incomplete
 * - Swipe left to delete
 * Leaves vertical scrolling and desktop pointer interactions untouched.
 */
const SwipeableTaskRow: React.FC<SwipeableTaskRowProps> = ({
  children,
  completed = false,
  onSwipeComplete,
  onSwipeDelete,
  className = "",
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const lockedRef = useRef<"none" | "x" | "y">("none");
  const passedThresholdRef = useRef(false);
  const offsetXRef = useRef(0);

  const reset = () => {
    lockedRef.current = "none";
    passedThresholdRef.current = false;
    offsetXRef.current = 0;
    setIsSwiping(false);
    setOffsetX(0);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    if (!onSwipeComplete && !onSwipeDelete) return;
    const t = e.touches[0];
    startXRef.current = t.clientX;
    startYRef.current = t.clientY;
    lockedRef.current = "none";
    passedThresholdRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    if (lockedRef.current === "y") return;

    const t = e.touches[0];
    const dx = t.clientX - startXRef.current;
    const dy = t.clientY - startYRef.current;

    if (lockedRef.current === "none") {
      if (Math.abs(dx) < LOCK_DISTANCE && Math.abs(dy) < LOCK_DISTANCE) {
        return;
      }
      if (Math.abs(dy) >= Math.abs(dx) * 0.85) {
        lockedRef.current = "y";
        return;
      }
      if ((dx > 0 && !onSwipeComplete) || (dx < 0 && !onSwipeDelete)) {
        lockedRef.current = "y";
        return;
      }
      lockedRef.current = "x";
      setIsSwiping(true);
    }

    const raw = dx > 0 ? (onSwipeComplete ? dx : 0) : onSwipeDelete ? dx : 0;
    const clamped = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, raw * 0.92));
    offsetXRef.current = clamped;
    setOffsetX(clamped);

    const passed =
      clamped >= COMPLETE_THRESHOLD || clamped <= -DELETE_THRESHOLD;
    if (passed && !passedThresholdRef.current) {
      passedThresholdRef.current = true;
      triggerHaptic("light");
    } else if (!passed && passedThresholdRef.current) {
      passedThresholdRef.current = false;
    }
  };

  const handleTouchEnd = () => {
    const finalOffset = offsetXRef.current;
    reset();

    if (finalOffset >= COMPLETE_THRESHOLD && onSwipeComplete) {
      onSwipeComplete();
    } else if (finalOffset <= -DELETE_THRESHOLD && onSwipeDelete) {
      onSwipeDelete();
    }
  };

  const absOffset = Math.abs(offsetX);
  const progressRight = Math.min(1, Math.max(0, offsetX / COMPLETE_THRESHOLD));
  const progressLeft = Math.min(1, Math.max(0, -offsetX / DELETE_THRESHOLD));

  return (
    <div
      className={`relative overflow-hidden touch-pan-y ${className}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={reset}
    >
      {/* Left reveal: complete action */}
      {onSwipeComplete && offsetX > 0 && (
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-0 flex items-center pl-4 rounded-xl bg-emerald-500/18 dark:bg-emerald-400/20 text-emerald-700 dark:text-emerald-300 pointer-events-none"
          style={{ width: Math.max(48, absOffset + 8), opacity: Math.max(0.25, progressRight) }}
        >
          <CheckRounded
            className="!text-[20px] transition-transform duration-150"
            style={{
              transform: `scale(${0.8 + progressRight * 0.3})`,
            }}
          />
          {progressRight >= 1 && (
            <span className="ml-1.5 text-[11px] font-semibold">
              {completed ? "Undo" : "Done"}
            </span>
          )}
        </div>
      )}

      {/* Right reveal: delete action */}
      {onSwipeDelete && offsetX < 0 && (
        <div
          aria-hidden="true"
          className="absolute inset-y-0 right-0 flex items-center justify-end pr-4 rounded-xl bg-rose-500/16 dark:bg-rose-400/20 text-rose-700 dark:text-rose-300 pointer-events-none"
          style={{ width: Math.max(48, absOffset + 8), opacity: Math.max(0.25, progressLeft) }}
        >
          {progressLeft >= 1 && (
            <span className="mr-1.5 text-[11px] font-semibold">Delete</span>
          )}
          <DeleteOutlineRounded
            className="!text-[20px] transition-transform duration-150"
            style={{
              transform: `scale(${0.8 + progressLeft * 0.3})`,
            }}
          />
        </div>
      )}

      <div
        className={
          isSwiping
            ? "relative z-10 transition-none"
            : "relative z-10 transition-transform duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]"
        }
        style={{
          transform: offsetX !== 0 ? `translate3d(${offsetX}px, 0, 0)` : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
};

export default SwipeableTaskRow;
