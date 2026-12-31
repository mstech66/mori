"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TaskSection } from "@/store/Task";

const SECTION_OPTIONS: { id: TaskSection; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "this_week", label: "This Week" },
  { id: "later", label: "Later" },
];

const SECTION_ORDER: Partial<Record<TaskSection, number>> = {
  today: 0,
  this_week: 1,
  later: 2,
};

const EASE_OUT_EXPO = "cubic-bezier(0.22, 1, 0.36, 1)";
const TRANSITION_MS = 250;

export const SectionSwitch: React.FC<{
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
      className={`relative inline-flex items-center p-1 border ${
        variant === "modal" ? "rounded-full" : "rounded-xl"
      } ${fullWidthOnMobile ? "w-full sm:w-fit" : "w-fit"} ${
        variant === "modal"
          ? "bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700/50"
          : "bg-stone-200/60 dark:bg-stone-800/80 border-stone-300/40 dark:border-stone-700/50"
      }`}
    >
      <div
        aria-hidden="true"
        className={`absolute top-1 bottom-1 left-0 bg-white dark:bg-stone-700 shadow-xs pointer-events-none ${
          variant === "modal" ? "rounded-full" : "rounded-lg"
        } ${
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
            className={`relative z-10 whitespace-nowrap transition-colors duration-200 cursor-pointer ${
              variant === "modal"
                ? "rounded-full px-3 sm:px-3.5 py-1.5 text-xs sm:text-[13px]"
                : "rounded-lg px-2.5 py-1.5 text-xs"
            } ${fullWidthOnMobile ? "flex-1 sm:flex-none text-center" : ""} ${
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

export const SectionInputsTransition: React.FC<{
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

    const startRect = container.getBoundingClientRect();

    container.style.transition = "none";
    if (animateWidth) {
      container.style.width = "auto";
    }
    container.style.height = "auto";
    activePanel.style.minWidth = "";
    const targetRect = container.getBoundingClientRect();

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
      className={`relative z-30 ${fullWidthOnMobile ? "w-full sm:w-auto" : "w-auto"}`}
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

export const SectionInputSlot: React.FC<{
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
