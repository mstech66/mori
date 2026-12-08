"use client";

import React, { useEffect, useState } from "react";

interface ScribbleOverlayProps {
  struck: boolean;
  strokeClassName?: string;
}

/**
 * Clean straight strikethrough overlay that sweeps left-to-right
 * across 100% of the text width when `struck` transitions to true.
 */
export const ScribbleOverlay: React.FC<ScribbleOverlayProps> = ({
  struck,
  strokeClassName = "text-stone-400 dark:text-stone-500",
}) => {
  const [prevStruck, setPrevStruck] = useState(struck);
  const [justStruck, setJustStruck] = useState(false);

  if (struck !== prevStruck) {
    setPrevStruck(struck);
    setJustStruck(struck);
  }

  useEffect(() => {
    if (!justStruck) return;
    const timer = setTimeout(() => setJustStruck(false), 640);
    return () => clearTimeout(timer);
  }, [justStruck]);

  return (
    <span
      aria-hidden="true"
      style={{
        clipPath: struck ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)",
        transition: justStruck
          ? "clip-path 520ms cubic-bezier(0.35, 0, 0.25, 1) 60ms, opacity 200ms ease-out"
          : "clip-path 220ms ease-out, opacity 200ms ease-out",
      }}
      className={`pointer-events-none absolute left-0 right-0 top-[0.68em] -translate-y-1/2 h-[1.5px] rounded-full bg-current ${strokeClassName} ${
        struck ? "opacity-90" : "opacity-0"
      }`}
    />
  );
};
