"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { hapticTrigger } from "ios-haptics";

export type HapticPattern =
  | "light"
  | "medium"
  | "heavy"
  | "success"
  | "warning"
  | "error";

export const HAPTICS_STORAGE_KEY = "mori-haptics-enabled";
const HAPTICS_CHANGE_EVENT = "mori-haptics-change";

const VIBRATION_PATTERNS: Record<HapticPattern, number | number[]> = {
  light: 10,
  medium: 18,
  heavy: 28,
  success: [10, 35, 14],
  warning: [16, 45, 16],
  error: [22, 40, 22, 40, 22],
};

function isIOSDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Returns whether haptic feedback is enabled by the user and allowed by OS motion preferences.
 */
export function isHapticsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  if (prefersReducedMotion()) return false;
  try {
    const stored = localStorage.getItem(HAPTICS_STORAGE_KEY);
    return stored !== "false";
  } catch {
    return true;
  }
}

/**
 * Persists the user's haptic feedback preference and notifies mounted listeners.
 */
export function setHapticsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? "true" : "false");
  } catch {}
  window.dispatchEvent(
    new CustomEvent<boolean>(HAPTICS_CHANGE_EVENT, { detail: enabled })
  );
}

/**
 * Triggers vibration feedback on browsers supporting the Web Vibration API (e.g., Android Chrome).
 * iOS Safari is handled via `hapticTrigger` overlay labels attached to interactive elements.
 */
export function triggerHaptic(pattern: HapticPattern = "light"): void {
  if (typeof window === "undefined") return;
  if (!isHapticsEnabled()) return;
  if (isIOSDevice()) return;
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(VIBRATION_PATTERNS[pattern]);
    } catch {
      // Ignore vibration failures in restricted contexts
    }
  }
}

function syncElementHaptic(el: HTMLElement | null, enabled: boolean): void {
  if (!el || typeof window === "undefined") return;
  if (enabled && isIOSDevice()) {
    hapticTrigger(el);
    return;
  }
  const existing = el.querySelector(":scope > [data-haptic-trigger]");
  if (existing) {
    existing.remove();
  }
}

function subscribeToHapticsPreference(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(HAPTICS_CHANGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(HAPTICS_CHANGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/**
 * React hook returning the current enabled state and a setter that updates all listeners.
 */
export function useHapticsPreference(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(
    subscribeToHapticsPreference,
    isHapticsEnabled,
    () => true
  );

  const update = useCallback((next: boolean) => {
    setHapticsEnabled(next);
  }, []);

  return [enabled, update];
}

/**
 * Attaches an iOS Safari haptic trigger overlay to a DOM element when haptics are enabled,
 * and cleans it up if disabled. Combine with `triggerHaptic(...)` in event handlers for Android.
 */
export function useHapticRef<T extends HTMLElement = HTMLElement>() {
  const nodeRef = useRef<T | null>(null);

  const ref = useCallback((node: T | null) => {
    nodeRef.current = node;
    if (node) {
      syncElementHaptic(node, isHapticsEnabled());
    }
  }, []);

  useEffect(() => {
    const handleChange = () => {
      syncElementHaptic(nodeRef.current, isHapticsEnabled());
    };
    window.addEventListener(HAPTICS_CHANGE_EVENT, handleChange);
    return () => window.removeEventListener(HAPTICS_CHANGE_EVENT, handleChange);
  }, []);

  return ref;
}

/**
 * Imperative ref callback for dynamically rendered lists/items where a hook per item is impractical.
 */
export function attachHapticRef(node: HTMLElement | null): void {
  if (node) {
    syncElementHaptic(node, isHapticsEnabled());
  }
}

/**
 * Merges multiple React refs (callback or ref objects) into a single ref callback.
 */
export function mergeRefs<T>(
  ...refs: Array<React.Ref<T> | undefined | null>
): React.RefCallback<T> {
  return (value: T | null) => {
    for (const r of refs) {
      if (!r) continue;
      if (typeof r === "function") {
        r(value);
      } else {
        (r as React.MutableRefObject<T | null>).current = value;
      }
    }
  };
}
