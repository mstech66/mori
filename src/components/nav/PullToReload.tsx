"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckRounded, ErrorOutlineRounded, RefreshRounded } from "@mui/icons-material";
import { loadPersistedState } from "@/lib/persistence";
import { hasOpenModal, MORI_RELOAD_EVENT } from "@/lib/shortcuts";
import { triggerManualSync } from "@/lib/syncEngine";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { noteActions } from "@/store/Note";
import { taskActions } from "@/store/Task";

type PullPhase = "idle" | "pulling" | "refreshing" | "done" | "error";

const PULL_DEADZONE = 10;
const PULL_THRESHOLD = 64;
const MAX_PULL = 104;
const RESTING_REFRESH_OFFSET = 52;
const MIN_REFRESH_MS = 450;

function hasScrolledAncestor(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  let el: HTMLElement | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollTop > 0) {
      const style = window.getComputedStyle(el);
      const overflowY = style.overflowY;
      if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

const PullToReload: React.FC = () => {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const modalOpen = useAppSelector((state) => state.modal.open);

  const [phase, setPhase] = useState<PullPhase>("idle");
  const [pullDistance, setPullDistance] = useState(0);

  const phaseRef = useRef<PullPhase>("idle");
  const pullDistanceRef = useRef(0);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const trackingRef = useRef(false);
  const engagedRef = useRef(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updatePhase = useCallback((next: PullPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const updatePullDistance = useCallback((next: number) => {
    pullDistanceRef.current = next;
    setPullDistance(next);
  }, []);

  const performReload = useCallback(async () => {
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }

    updatePhase("refreshing");
    updatePullDistance(RESTING_REFRESH_OFFSET);

    const minDelay = new Promise<void>((resolve) => {
      setTimeout(resolve, MIN_REFRESH_MS);
    });

    try {
      const [syncedCloud] = await Promise.all([triggerManualSync(), minDelay]);
      if (!syncedCloud) {
        const persisted = await loadPersistedState();
        if (persisted?.notes) {
          dispatch(noteActions.hydrate(persisted.notes));
        }
        if (persisted?.tasks) {
          dispatch(taskActions.hydrateTasks(persisted.tasks));
        }
      }
      router.refresh();
      window.dispatchEvent(new CustomEvent(MORI_RELOAD_EVENT));
      updatePhase("done");
      settleTimerRef.current = setTimeout(() => {
        updatePhase("idle");
        updatePullDistance(0);
      }, 650);
    } catch {
      await minDelay;
      updatePhase("error");
      settleTimerRef.current = setTimeout(() => {
        updatePhase("idle");
        updatePullDistance(0);
      }, 1400);
    }
  }, [dispatch, router, updatePhase, updatePullDistance]);

  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      if (phaseRef.current !== "idle") return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 0) return;
      if (hasOpenModal(modalOpen)) return;
      if (hasScrolledAncestor(e.target)) return;

      const touch = e.touches[0];
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      trackingRef.current = true;
      engagedRef.current = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!trackingRef.current || phaseRef.current === "refreshing") return;
      if (e.touches.length !== 1) {
        trackingRef.current = false;
        if (engagedRef.current) {
          engagedRef.current = false;
          updatePhase("idle");
          updatePullDistance(0);
        }
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - startXRef.current;
      const dy = touch.clientY - startYRef.current;

      if (!engagedRef.current) {
        if (dy <= 0 || window.scrollY > 0) {
          trackingRef.current = false;
          return;
        }
        if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > PULL_DEADZONE) {
          trackingRef.current = false;
          return;
        }
        if (dy < PULL_DEADZONE) {
          return;
        }
        engagedRef.current = true;
        updatePhase("pulling");
      }

      const effectiveDy = Math.max(0, dy - PULL_DEADZONE);
      if (effectiveDy === 0) {
        updatePullDistance(0);
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }

      const damped = MAX_PULL * (1 - Math.exp(-effectiveDy / 140));
      updatePullDistance(damped);
    };

    const handleTouchEnd = () => {
      if (!trackingRef.current) return;
      trackingRef.current = false;

      if (!engagedRef.current) return;
      engagedRef.current = false;

      if (pullDistanceRef.current >= PULL_THRESHOLD) {
        void performReload();
      } else {
        updatePhase("idle");
        updatePullDistance(0);
      }
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    window.addEventListener("touchcancel", handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      window.removeEventListener("touchcancel", handleTouchEnd);
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
      }
    };
  }, [modalOpen, performReload, updatePhase, updatePullDistance]);

  const progress = Math.min(1, pullDistance / PULL_THRESHOLD);
  const readyToReload = phase === "pulling" && pullDistance >= PULL_THRESHOLD;
  const visible = phase !== "idle" || pullDistance > 0;

  const label =
    phase === "refreshing"
      ? "Reloading..."
      : phase === "done"
      ? "Reloaded"
      : phase === "error"
      ? "Reload failed"
      : readyToReload
      ? "Release to reload"
      : "Pull to reload";

  const translateY = visible ? Math.max(-44, pullDistance - 36) : -56;

  return (
    <div
      role="status"
      aria-label={label}
      aria-hidden={!visible}
      style={{
        transform: `translate3d(-50%, ${translateY}px, 0)`,
        opacity: visible ? Math.min(1, 0.25 + progress * 0.75) : 0,
      }}
      className={`fixed top-0 left-1/2 z-50 pointer-events-none select-none ${
        phase === "pulling"
          ? "transition-none"
          : "transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
      }`}
    >
      <div
        className={`w-10 h-10 rounded-full border flex items-center justify-center shadow-md backdrop-blur-md transition-colors duration-200 ${
          phase === "error"
            ? "border-red-200 dark:border-red-900/70 bg-red-50/95 dark:bg-red-950/90 text-red-600 dark:text-red-300"
            : readyToReload || phase === "refreshing" || phase === "done"
            ? "border-emerald-200/90 dark:border-emerald-800/70 bg-white/95 dark:bg-stone-900/95"
            : "border-stone-200/90 dark:border-stone-700/80 bg-white/95 dark:bg-stone-900/95"
        }`}
      >
        {phase === "done" ? (
          <CheckRounded className="!text-[20px] text-emerald-500" />
        ) : phase === "error" ? (
          <ErrorOutlineRounded className="!text-[20px] text-red-500" />
        ) : (
          <RefreshRounded
            style={
              phase === "pulling"
                ? { transform: `rotate(${Math.round(progress * 220)}deg)` }
                : undefined
            }
            className={`!text-[20px] ${
              phase === "refreshing"
                ? "animate-spin text-emerald-500"
                : readyToReload
                ? "text-emerald-500 transition-colors"
                : "text-stone-500 dark:text-stone-400"
            }`}
          />
        )}
      </div>
    </div>
  );
};

export default PullToReload;
