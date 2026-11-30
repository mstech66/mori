"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

const VERTICAL_GAP_PX = 16; // Matches Tailwind gap-4

const getColumnCountSnapshot = (): number => {
  if (typeof window === "undefined") return 5;
  const width = window.innerWidth;
  if (width >= 1024) return 5; // lg, xl
  if (width >= 768) return 4; // md
  if (width >= 640) return 3; // sm
  return 2; // base
};

const getServerColumnCount = (): number => 5;

const subscribeResize = (callback: () => void) => {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
};

/**
 * Returns the responsive masonry column count matching Tailwind breakpoints
 * (2 / 3 / 4 / 5 columns).
 */
export function useColumnCount(): number {
  return useSyncExternalStore(
    subscribeResize,
    getColumnCountSnapshot,
    getServerColumnCount
  );
}

export interface MasonryItemInput {
  key: string;
  estimatedHeight?: number;
}

/**
 * Distributes items across `columnCount` columns using Pinterest's greedy
 * shortest-column algorithm, backed by ResizeObserver for exact card heights.
 */
export function useMasonryColumns<T extends MasonryItemInput>(
  items: T[],
  columnCount: number
) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const pendingHeightsRef = useRef<Record<string, number>>({});
  const knownHeightsRef = useRef<Record<string, number>>({});
  const elementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const observerRef = useRef<ResizeObserver | null>(null);
  const rafRef = useRef<number | null>(null);
  const refCallbacksRef = useRef<Map<string, (el: HTMLElement | null) => void>>(
    new Map()
  );

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const target = entry.target as HTMLElement;
        const key = target.dataset.masonryKey;
        if (!key) continue;

        const nextHeight =
          entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        const prevHeight = knownHeightsRef.current[key];

        if (prevHeight === undefined || Math.abs(prevHeight - nextHeight) > 1) {
          knownHeightsRef.current[key] = nextHeight;
          pendingHeightsRef.current[key] = nextHeight;
          changed = true;
        }
      }

      if (changed && rafRef.current === null) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          const updates = pendingHeightsRef.current;
          pendingHeightsRef.current = {};
          setHeights((prev) => ({ ...prev, ...updates }));
        });
      }
    });

    observerRef.current = observer;
    elementsRef.current.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
      observerRef.current = null;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const registerItem = useCallback((key: string) => {
    const existing = refCallbacksRef.current.get(key);
    if (existing) return existing;

    const cb = (el: HTMLElement | null) => {
      const prevEl = elementsRef.current.get(key);
      if (prevEl && prevEl !== el) {
        observerRef.current?.unobserve(prevEl);
        elementsRef.current.delete(key);
      }
      if (el) {
        elementsRef.current.set(key, el);
        observerRef.current?.observe(el);
      }
    };

    refCallbacksRef.current.set(key, cb);
    return cb;
  }, []);

  const columns = useMemo(() => {
    const count = Math.max(1, columnCount);
    const buckets: T[][] = Array.from({ length: count }, () => []);
    const colHeights = new Array<number>(count).fill(0);

    for (const item of items) {
      let shortestCol = 0;
      for (let c = 1; c < count; c++) {
        if (colHeights[c] < colHeights[shortestCol]) {
          shortestCol = c;
        }
      }

      buckets[shortestCol].push(item);
      const itemHeight = heights[item.key] ?? item.estimatedHeight ?? 150;
      colHeights[shortestCol] += itemHeight + VERTICAL_GAP_PX;
    }

    return buckets;
  }, [items, columnCount, heights]);

  return { columns, registerItem };
}
