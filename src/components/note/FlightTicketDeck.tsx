"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ChevronLeftRounded, ChevronRightRounded } from "@mui/icons-material";
import { FlightData } from "@/lib/noteContent";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import InlineFlightCard from "./InlineFlightCard";

export interface FlightDeckItem {
  id: string;
  data: FlightData;
}

interface FlightTicketDeckProps {
  items: FlightDeckItem[];
  isDark: boolean;
  onChangeItem?: (index: number, next: FlightData) => void;
  onImportFlights?: (index: number, flights: FlightData[]) => void;
  onRemoveItem?: (index: number) => void;
  className?: string;
}

const PEEK_OFFSET = 52;
const DEFAULT_CARD_HEIGHT = 176;
const SWIPE_DISTANCE_THRESHOLD = 36;
const SWIPE_VELOCITY_THRESHOLD = 0.25;
const AXIS_LOCK_PX = 6;
const SPRING_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SHUFFLE_MS = 320;
const CLEAR_MS = 190;

function rubberBand(value: number, limit: number): number {
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  if (abs <= limit) return value;
  const excess = abs - limit;
  return sign * (limit + (excess * 0.3) / (1 + excess / 140));
}

function getBackScale(visualSlot: number, total: number): number {
  const backCount = Math.max(1, total - 1);
  return 0.955 + (visualSlot / backCount) * 0.025;
}

function setNodeTransform(node: HTMLElement, y: number, scale: number) {
  const transform = `translate3d(0, ${y}px, 0) scale(${scale})`;
  node.style.transform = transform;
  node.style.setProperty("-webkit-transform", transform);
}

const DESKTOP_MEDIA_QUERY = "(min-width: 640px)";

function subscribeDesktopMediaQuery(callback: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(DESKTOP_MEDIA_QUERY);
  if (mq.addEventListener) {
    mq.addEventListener("change", callback);
    return () => mq.removeEventListener("change", callback);
  }
  mq.addListener(callback);
  return () => mq.removeListener(callback);
}

function getDesktopSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
}

function getServerDesktopSnapshot(): boolean {
  return false;
}

const FlightTicketDeck: React.FC<FlightTicketDeckProps> = ({
  items,
  isDark,
  onChangeItem,
  onImportFlights,
  onRemoveItem,
  className = "",
}) => {
  const [activeId, setActiveId] = useState<string>(() => items[0]?.id ?? "");
  const [cardHeight, setCardHeight] = useState<number>(DEFAULT_CARD_HEIGHT);
  const isDesktop = useSyncExternalStore(
    subscribeDesktopMediaQuery,
    getDesktopSnapshot,
    getServerDesktopSnapshot
  );
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrollRowRef = useRef<HTMLDivElement | null>(null);
  const cardNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const animationsRef = useRef<Animation[]>([]);
  const isAnimatingRef = useRef<boolean>(false);
  const skipNextEffectAnimRef = useRef<boolean>(false);

  const itemsRef = useRef(items);
  const activeIndexRef = useRef(0);
  const cardHeightRef = useRef(DEFAULT_CARD_HEIGHT);

  const activeIndex = useMemo(() => {
    const idx = items.findIndex((item) => item.id === activeId);
    return idx >= 0 ? idx : 0;
  }, [items, activeId]);

  const effectiveActiveId = items[activeIndex]?.id ?? "";

  useEffect(() => {
    itemsRef.current = items;
    activeIndexRef.current = activeIndex;
  }, [items, activeIndex]);

  useEffect(() => {
    cardHeightRef.current = cardHeight;
  }, [cardHeight]);

  const cancelRunningAnimations = useCallback(() => {
    const list = animationsRef.current;
    if (list.length === 0) return;
    animationsRef.current = [];
    list.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // Ignore already-finished animations
      }
    });
    isAnimatingRef.current = false;
  }, []);

  useEffect(() => {
    return () => cancelRunningAnimations();
  }, [cancelRunningAnimations]);

  const setCardNode = useCallback(
    (id: string) => (node: HTMLDivElement | null) => {
      if (node) cardNodesRef.current.set(id, node);
      else cardNodesRef.current.delete(id);
    },
    []
  );

  const updateScrollState = useCallback(() => {
    const el = scrollRowRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 16);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 16);
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    const el = scrollRowRef.current;
    if (!el) return;
    updateScrollState();
    const onScroll = () => updateScrollState();
    el.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(updateScrollState);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [isDesktop, items.length, updateScrollState]);

  const scrollDesktopBy = useCallback((direction: -1 | 1) => {
    const el = scrollRowRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 490, behavior: "smooth" });
    triggerHaptic("light");
  }, []);

  // Measure active card unscaled height cleanly whenever it changes
  useEffect(() => {
    if (isDesktop) return;
    const el = cardNodesRef.current.get(effectiveActiveId);
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const h = el.offsetHeight;
      if (h > 40) setCardHeight(h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isDesktop, effectiveActiveId, items.length]);

  const getSlotMap = useCallback((list: FlightDeckItem[], activeIdx: number) => {
    const map = new Map<string, number>();
    let cursor = 0;
    for (let i = 0; i < list.length; i++) {
      if (i !== activeIdx) {
        map.set(list[i].id, cursor++);
      }
    }
    if (list[activeIdx]) {
      map.set(list[activeIdx].id, list.length - 1);
    }
    return map;
  }, []);

  const applyRestingTransformsFor = useCallback(
    (activeIdx: number) => {
      const list = itemsRef.current;
      const slots = getSlotMap(list, activeIdx);
      list.forEach((item, idx) => {
        const node = cardNodesRef.current.get(item.id);
        if (!node) return;
        const isActive = idx === activeIdx;
        const slot = slots.get(item.id) ?? 0;
        const scale = isActive ? 1 : getBackScale(slot, list.length);
        node.style.transition = "none";
        node.style.opacity = "1";
        node.style.zIndex = String(isActive ? list.length + 1 : slot + 1);
        setNodeTransform(node, slot * PEEK_OFFSET, scale);
      });
    },
    [getSlotMap]
  );

  const syncRestingNodes = useCallback(() => {
    applyRestingTransformsFor(activeIndexRef.current);
  }, [applyRestingTransformsFor]);

  // Keep DOM transforms aligned after item add/remove (without double-animating after WAAPI swaps)
  useEffect(() => {
    if (skipNextEffectAnimRef.current) {
      skipNextEffectAnimRef.current = false;
      syncRestingNodes();
      return;
    }
    if (!isAnimatingRef.current) {
      syncRestingNodes();
    }
  }, [effectiveActiveId, items.length, syncRestingNodes]);

  // CoreAnimator: silky compositor-thread WAAPI card shuffle (100% opaque, zero jitter)
  const animateToIndex = useCallback(
    (nextIdx: number, fromDy = 0, mode: "tap" | "up" | "down" = "tap") => {
      const list = itemsRef.current;
      const aIdx = activeIndexRef.current;
      if (list.length <= 1 || nextIdx === aIdx || isAnimatingRef.current) {
        return;
      }

      const prevSlots = getSlotMap(list, aIdx);
      const nextSlots = getSlotMap(list, nextIdx);
      const nextItem = list[nextIdx];
      const outgoingItem = list[aIdx];
      if (!nextItem || !outgoingItem) return;

      const outgoingNode = cardNodesRef.current.get(outgoingItem.id);
      const supportsWaapi =
        typeof Element !== "undefined" &&
        typeof Element.prototype.animate === "function";

      if (!supportsWaapi || !outgoingNode) {
        skipNextEffectAnimRef.current = true;
        setActiveId(nextItem.id);
        triggerHaptic("light");
        return;
      }

      cancelRunningAnimations();
      isAnimatingRef.current = true;
      triggerHaptic("light");

      const dragProgress = Math.min(Math.abs(fromDy) / 110, 1);

      const getStartTransform = (item: FlightDeckItem, idx: number) => {
        const slot = prevSlots.get(item.id) ?? 0;
        const isOutgoing = idx === aIdx;
        if (isOutgoing) {
          const s =
            fromDy < 0
              ? Math.max(0.965, 1 + fromDy / 2200)
              : Math.max(0.985, 1 - fromDy / 4000);
          return `translate3d(0, ${slot * PEEK_OFFSET + fromDy}px, 0) scale(${s})`;
        }
        const baseScale = getBackScale(slot, list.length);
        const s = Math.min(1, baseScale + dragProgress * 0.018);
        const y = slot * PEEK_OFFSET + dragProgress * 10;
        return `translate3d(0, ${y}px, 0) scale(${s})`;
      };

      const getTargetTransform = (item: FlightDeckItem, idx: number) => {
        const slot = nextSlots.get(item.id) ?? 0;
        const isIncoming = idx === nextIdx;
        const s = isIncoming ? 1 : getBackScale(slot, list.length);
        return `translate3d(0, ${slot * PEEK_OFFSET}px, 0) scale(${s})`;
      };

      // Swipe down: clear cleanly below the stack first (0% overlap), flip z-order, tuck smoothly behind
      if (mode === "down") {
        const clearY =
          (list.length - 1) * PEEK_OFFSET + cardHeightRef.current + 14;
        const startOut = getStartTransform(outgoingItem, aIdx);
        const clearOut = `translate3d(0, ${clearY}px, 0) scale(0.985)`;
        const finalOut = getTargetTransform(outgoingItem, aIdx);

        // Phase 1: outgoing glides smoothly down; all other cards glide smoothly to their new slots
        const phase1: Animation[] = [];
        list.forEach((item, idx) => {
          const node = cardNodesRef.current.get(item.id);
          if (!node) return;
          node.style.transition = "none";
          node.style.opacity = "1";
          if (idx === aIdx) {
            node.style.zIndex = String(list.length + 2);
            const anim = node.animate(
              [{ transform: startOut }, { transform: clearOut }],
              { duration: CLEAR_MS, easing: SPRING_EASE, fill: "forwards" }
            );
            phase1.push(anim);
          } else {
            const slot = nextSlots.get(item.id) ?? 0;
            node.style.zIndex = String(
              idx === nextIdx ? list.length + 1 : slot + 1
            );
            const anim = node.animate(
              [
                { transform: getStartTransform(item, idx) },
                { transform: getTargetTransform(item, idx) },
              ],
              { duration: SHUFFLE_MS, easing: SPRING_EASE, fill: "forwards" }
            );
            phase1.push(anim);
          }
        });

        animationsRef.current = phase1;
        const outPhase1 = phase1[aIdx] ?? phase1[0];
        outPhase1.finished
          .then(() => {
            if (!isAnimatingRef.current) return;
            // Persist cleared position directly before flipping z-order so no frame flashes
            setNodeTransform(outgoingNode, clearY, 0.985);
            outgoingNode.style.zIndex = "1";
            const tuckAnim = outgoingNode.animate(
              [{ transform: clearOut }, { transform: finalOut }],
              { duration: SHUFFLE_MS - 40, easing: SPRING_EASE, fill: "forwards" }
            );
            animationsRef.current.push(tuckAnim);
            return tuckAnim.finished;
          })
          .then(() => {
            if (!isAnimatingRef.current) return;
            // Write exact final inline transforms BEFORE canceling WAAPI fill animations
            // so there is zero 1-frame snap-back jitter before React commits setActiveId.
            applyRestingTransformsFor(nextIdx);
            cancelRunningAnimations();
            skipNextEffectAnimRef.current = true;
            activeIndexRef.current = nextIdx;
            setActiveId(nextItem.id);
          })
          .catch(() => {
            // Canceled by unmount or subsequent gesture
          });
        return;
      }

      // Swipe up or tap: all cards glide simultaneously to their new slots on the GPU compositor
      const anims: Animation[] = [];
      list.forEach((item, idx) => {
        const node = cardNodesRef.current.get(item.id);
        if (!node) return;
        const nextSlot = nextSlots.get(item.id) ?? 0;
        const isIncoming = idx === nextIdx;
        node.style.transition = "none";
        node.style.opacity = "1";
        node.style.zIndex = String(isIncoming ? list.length + 1 : nextSlot + 1);
        const anim = node.animate(
          [
            { transform: getStartTransform(item, idx) },
            { transform: getTargetTransform(item, idx) },
          ],
          { duration: SHUFFLE_MS, easing: SPRING_EASE, fill: "forwards" }
        );
        anims.push(anim);
      });

      animationsRef.current = anims;
      Promise.all(anims.map((a) => a.finished))
        .then(() => {
          if (!isAnimatingRef.current) return;
          // Write exact final inline transforms BEFORE canceling WAAPI fill animations
          applyRestingTransformsFor(nextIdx);
          cancelRunningAnimations();
          skipNextEffectAnimRef.current = true;
          activeIndexRef.current = nextIdx;
          setActiveId(nextItem.id);
        })
        .catch(() => {
          // Canceled
        });
    },
    [getSlotMap, cancelRunningAnimations, applyRestingTransformsFor]
  );

  // Direct-DOM native touch listeners for zero-rerender 120Hz vertical card swiping on iOS Safari.
  useEffect(() => {
    if (isDesktop) return;
    const stage = stageRef.current;
    if (!stage || items.length <= 1) return;

    let active = false;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocityY = 0;
    let axis: "none" | "x" | "y" = "none";
    let currentDy = 0;

    const applyDragTransforms = (dy: number) => {
      const list = itemsRef.current;
      const aIdx = activeIndexRef.current;
      const slots = getSlotMap(list, aIdx);
      const progress = Math.min(Math.abs(dy) / 110, 1);

      list.forEach((item, idx) => {
        const node = cardNodesRef.current.get(item.id);
        if (!node) return;
        const isActive = idx === aIdx;
        const slot = slots.get(item.id) ?? 0;

        node.style.transition = "none";
        node.style.opacity = "1";

        if (isActive) {
          const activeScale =
            dy < 0
              ? Math.max(0.965, 1 + dy / 2200)
              : Math.max(0.985, 1 - dy / 4000);
          setNodeTransform(node, slot * PEEK_OFFSET + dy, activeScale);
        } else {
          const baseScale = getBackScale(slot, list.length);
          const nextScale = Math.min(1, baseScale + progress * 0.018);
          setNodeTransform(node, slot * PEEK_OFFSET + progress * 10, nextScale);
        }
      });
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (isAnimatingRef.current) return;

      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, a")) return;

      const touch = e.touches[0];
      active = true;
      startX = touch.clientX;
      startY = touch.clientY;
      lastY = touch.clientY;
      lastTime = performance.now();
      velocityY = 0;
      axis = "none";
      currentDy = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;

      if (axis === "none") {
        if (Math.abs(dx) < AXIS_LOCK_PX && Math.abs(dy) < AXIS_LOCK_PX) return;
        axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
        if (axis !== "y") {
          active = false;
          return;
        }
      }

      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      velocityY = (touch.clientY - lastY) / dt;
      lastY = touch.clientY;
      lastTime = now;

      currentDy = rubberBand(dy, 88);
      applyDragTransforms(currentDy);
    };

    const snapBack = (fromDy: number) => {
      const list = itemsRef.current;
      const aIdx = activeIndexRef.current;
      const slots = getSlotMap(list, aIdx);
      const dragProgress = Math.min(Math.abs(fromDy) / 110, 1);

      const supportsWaapi =
        typeof Element !== "undefined" &&
        typeof Element.prototype.animate === "function";

      if (!supportsWaapi) {
        syncRestingNodes();
        return;
      }

      cancelRunningAnimations();
      isAnimatingRef.current = true;
      const anims: Animation[] = [];
      list.forEach((item, idx) => {
        const node = cardNodesRef.current.get(item.id);
        if (!node) return;
        const slot = slots.get(item.id) ?? 0;
        const isActive = idx === aIdx;
        const baseScale = isActive ? 1 : getBackScale(slot, list.length);
        const startY = isActive
          ? slot * PEEK_OFFSET + fromDy
          : slot * PEEK_OFFSET + dragProgress * 10;
        const startScale = isActive
          ? fromDy < 0
            ? Math.max(0.965, 1 + fromDy / 2200)
            : Math.max(0.985, 1 - fromDy / 4000)
          : Math.min(1, baseScale + dragProgress * 0.018);

        const anim = node.animate(
          [
            {
              transform: `translate3d(0, ${startY}px, 0) scale(${startScale})`,
            },
            {
              transform: `translate3d(0, ${slot * PEEK_OFFSET}px, 0) scale(${baseScale})`,
            },
          ],
          { duration: 260, easing: SPRING_EASE, fill: "forwards" }
        );
        anims.push(anim);
      });

      animationsRef.current = anims;
      Promise.all(anims.map((a) => a.finished))
        .then(() => {
          if (!isAnimatingRef.current) return;
          // Persist resting transforms BEFORE canceling WAAPI fill animations
          syncRestingNodes();
          cancelRunningAnimations();
        })
        .catch(() => {});
    };

    const finishGesture = (cancelled: boolean) => {
      if (!active) return;
      const wasVertical = axis === "y";
      const dy = currentDy;
      const vy = velocityY;
      active = false;
      axis = "none";
      currentDy = 0;

      if (!wasVertical) return;

      const shouldCommit =
        !cancelled &&
        (Math.abs(dy) >= SWIPE_DISTANCE_THRESHOLD ||
          Math.abs(vy) >= SWIPE_VELOCITY_THRESHOLD);

      if (!shouldCommit) {
        snapBack(dy);
        return;
      }

      const list = itemsRef.current;
      const goingUp = dy !== 0 ? dy < 0 : vy < 0;
      const step = goingUp ? 1 : -1;
      const nextIdx = (activeIndexRef.current + step + list.length) % list.length;
      animateToIndex(nextIdx, dy, goingUp ? "up" : "down");
    };

    const onTouchEnd = () => finishGesture(false);
    const onTouchCancel = () => finishGesture(true);

    stage.addEventListener("touchstart", onTouchStart, { passive: true });
    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("touchend", onTouchEnd, { passive: true });
    stage.addEventListener("touchcancel", onTouchCancel, { passive: true });

    return () => {
      stage.removeEventListener("touchstart", onTouchStart);
      stage.removeEventListener("touchmove", onTouchMove);
      stage.removeEventListener("touchend", onTouchEnd);
      stage.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [isDesktop, items.length, getSlotMap, syncRestingNodes, cancelRunningAnimations, animateToIndex]);

  if (items.length === 0) return null;

  if (items.length === 1) {
    const only = items[0];
    return (
      <InlineFlightCard
        data={only.data}
        isDark={isDark}
        variant="modal"
        onChange={onChangeItem ? (next) => onChangeItem(0, next) : undefined}
        onImportFlights={
          onImportFlights ? (flights) => onImportFlights(0, flights) : undefined
        }
        onRemove={onRemoveItem ? () => onRemoveItem(0) : undefined}
        className={className}
      />
    );
  }

  // Desktop / laptop: horizontal snap-scroll row with two iOS-style circular arrow buttons
  if (isDesktop) {
    const arrowBtnBase = `w-8 h-8 rounded-full flex items-center justify-center transition-all duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-default ${
      isDark ? "mori-liquid-icon-dark" : "mori-liquid-icon-subtle"
    }`;

    const maskImage =
      canScrollLeft && canScrollRight
        ? "linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 32px), transparent 100%)"
        : canScrollRight
        ? "linear-gradient(to right, #000 0, #000 calc(100% - 32px), transparent 100%)"
        : canScrollLeft
        ? "linear-gradient(to right, transparent 0, #000 24px, #000 100%)"
        : undefined;

    return (
      <div
        contentEditable={false}
        className={`w-full select-none ${className}`}
      >
        <div
          ref={scrollRowRef}
          style={{
            display: "flex",
            gap: 18,
            overflowX: "auto",
            scrollSnapType: "x mandatory",
            scrollBehavior: "smooth",
            // Negative margins expand the scroll clip box so ticket drop-shadows fade out naturally without hard cuts
            padding: "20px 20px 26px",
            scrollPaddingLeft: 20,
            margin: "-20px -20px -20px",
            WebkitMaskImage: maskImage,
            maskImage,
            width: "calc(100% + 40px)",
          }}
          className="no-scrollbar"
        >
          {items.map((item, idx) => (
            <div
              key={item.id}
              style={{
                flex: "0 0 472px",
                scrollSnapAlign: "start",
              }}
              className="min-w-0"
            >
              <InlineFlightCard
                data={item.data}
                isDark={isDark}
                variant="modal"
                onChange={
                  onChangeItem ? (next) => onChangeItem(idx, next) : undefined
                }
                onImportFlights={
                  onImportFlights
                    ? (flights) => onImportFlights(idx, flights)
                    : undefined
                }
                onRemove={onRemoveItem ? () => onRemoveItem(idx) : undefined}
              />
            </div>
          ))}
        </div>

        <div className="mt-1 px-0.5 flex items-center justify-between gap-2">
          <span
            className={`text-[11px] font-medium ${
              isDark ? "text-white/45" : "text-stone-500"
            }`}
          >
            {items.length} boarding passes
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!canScrollLeft}
              onClick={(e) => {
                e.stopPropagation();
                scrollDesktopBy(-1);
              }}
              title="Previous ticket"
              aria-label="Scroll tickets left"
              className={arrowBtnBase}
            >
              <ChevronLeftRounded style={{ fontSize: 18, display: "block" }} />
            </button>
            <button
              type="button"
              disabled={!canScrollRight}
              onClick={(e) => {
                e.stopPropagation();
                scrollDesktopBy(1);
              }}
              title="Next ticket"
              aria-label="Scroll tickets right"
              className={arrowBtnBase}
            >
              <ChevronRightRounded style={{ fontSize: 18, display: "block" }} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const slotByItemId = getSlotMap(items, activeIndex);
  const totalHeight = (items.length - 1) * PEEK_OFFSET + cardHeight;
  const activeItem = items[activeIndex];
  const activeSeat = activeItem?.data.seat?.trim().toUpperCase();
  const activePassenger = activeItem?.data.passenger?.trim();
  const statusDetail = [
    activeSeat ? `Seat ${activeSeat}` : "",
    activePassenger || "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      contentEditable={false}
      style={{ maxWidth: 420 }}
      className={`w-full select-none ${className}`}
    >
      <div
        ref={stageRef}
        style={{
          position: "relative",
          height: totalHeight,
          transition: `height 260ms ${SPRING_EASE}`,
          touchAction: "none",
        }}
        className="w-full"
      >
        {items.map((item, idx) => {
          const isActive = idx === activeIndex;
          const visualSlot = slotByItemId.get(item.id) ?? 0;
          const baseScale = isActive ? 1 : getBackScale(visualSlot, items.length);
          const translateY = visualSlot * PEEK_OFFSET;
          const transformValue = `translate3d(0, ${translateY}px, 0) scale(${baseScale})`;

          return (
            <div
              key={item.id}
              ref={setCardNode(item.id)}
              role={isActive ? undefined : "button"}
              tabIndex={isActive ? undefined : 0}
              aria-label={
                isActive
                  ? undefined
                  : `Show ticket ${idx + 1}${
                      item.data.passenger?.trim()
                        ? ` for ${item.data.passenger.trim()}`
                        : item.data.seat?.trim()
                        ? ` (Seat ${item.data.seat.trim()})`
                        : ""
                    }`
              }
              onClick={
                isActive
                  ? undefined
                  : (e) => {
                      e.stopPropagation();
                      animateToIndex(idx, 0, "tap");
                    }
              }
              onKeyDown={
                isActive
                  ? undefined
                  : (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        animateToIndex(idx, 0, "tap");
                      }
                    }
              }
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                transform: transformValue,
                WebkitTransform: transformValue,
                transformOrigin: "center top",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                opacity: 1,
                zIndex: isActive ? items.length + 1 : visualSlot + 1,
                willChange: "transform",
              }}
              className={isActive ? "" : "group/peek cursor-pointer"}
            >
              <div
                aria-hidden={!isActive}
                className={
                  isActive
                    ? "transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    : "pointer-events-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/peek:-translate-y-1"
                }
              >
                <InlineFlightCard
                  data={item.data}
                  isDark={isDark}
                  variant="modal"
                  onChange={
                    onChangeItem ? (next) => onChangeItem(idx, next) : undefined
                  }
                  onImportFlights={
                    onImportFlights
                      ? (flights) => {
                          if (flights[0]) setActiveId(item.id);
                          onImportFlights(idx, flights);
                        }
                      : undefined
                  }
                  onRemove={
                    onRemoveItem ? () => onRemoveItem(idx) : undefined
                  }
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Subtle deck switcher hint & dots */}
      <div className="mt-3.5 px-1 flex items-center justify-between gap-2">
        <span
          className={`text-[11px] font-medium truncate ${
            isDark ? "text-white/45" : "text-stone-500"
          }`}
        >
          {activeIndex + 1} of {items.length}
          {statusDetail ? ` · ${statusDetail}` : ""}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {items.map((item, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={item.id}
                ref={attachHapticRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  animateToIndex(idx, 0, "tap");
                }}
                title={`Show ticket ${idx + 1}${
                  item.data.seat?.trim() ? ` (${item.data.seat.trim()})` : ""
                }`}
                aria-label={`Show ticket ${idx + 1}`}
                style={{
                  width: isSelected ? 16 : 6,
                  height: 6,
                  padding: 0,
                  transition: "width 180ms ease, opacity 180ms ease",
                }}
                className={`rounded-full cursor-pointer border-0 ${
                  isDark ? "bg-white" : "bg-stone-800"
                } ${isSelected ? "opacity-85" : "opacity-25 hover:opacity-50"}`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default FlightTicketDeck;
