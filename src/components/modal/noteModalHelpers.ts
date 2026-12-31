import React from "react";
import { TransitionProps } from "@mui/material/transitions";
import { PAPER_DARK_COLOR, PAPER_LIGHT_COLOR } from "@/lib/notePaper";

// Unified pastel sticker palette inspired by Minded + tactile paper textures
export const NOTE_COLORS = [
  "#fbe89d", // butter yellow
  "#cbe5fa", // sky blue
  "#c4f99b", // lime mint
  "#dec8fa", // soft lavender
  "#fcbdf0", // bubblegum pink
  "#ffd6ba", // warm apricot
  "#b8f2e6", // aqua mint
  "#f8c8dc", // rose blush
  "#e2e8f0", // cloud gray
  "#d4a373", // warm kraft
  PAPER_LIGHT_COLOR, // textured light paper
  PAPER_DARK_COLOR, // textured dark paper
];

export const DEFAULT_MODAL_WIDTH = 680;
export const DEFAULT_MODAL_HEIGHT = 650;

export type ResizeEdge = "s" | "e" | "w" | "se" | "sw";

export const RESIZE_CURSORS: Record<ResizeEdge, string> = {
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
  sw: "nesw-resize",
  se: "nwse-resize",
};

export function getExpandedModalBounds() {
  if (typeof window === "undefined") {
    return { maxWidth: 1200, maxHeight: 800 };
  }
  const marginX = Math.min(80, Math.max(16, window.innerWidth * 0.04));
  const marginY = Math.min(64, Math.max(16, window.innerHeight * 0.04));
  return {
    maxWidth: Math.floor(window.innerWidth - marginX),
    maxHeight: Math.floor(window.innerHeight - marginY),
  };
}

export const DEFAULT_NOTE_TIMES: Record<string, string> = {
  "n-product-sync": "10:30 AM",
  "n-living-room": "8:15 PM",
  "n-reading-list": "2:45 PM",
  "n-saputara": "11:20 AM",
  "n-gym-plan": "6:50 AM",
  "n-masala-chai": "5:15 PM",
  "n-app-ideas": "9:40 PM",
  "n-gift-ideas": "4:10 PM",
  "n-desk-setup": "1:25 PM",
  "n-poha": "9:00 AM",
  "n-q4-goals": "3:30 PM",
  "n-goa": "7:00 PM",
  "n-archived-memories": "2:15 PM",
};

/** Zero-overhead transition wrapper so native View Transitions mount/unmount synchronously. */
export const InstantTransition = React.forwardRef<
  unknown,
  TransitionProps & {
    children: React.ReactElement;
    role?: string;
    tabIndex?: number;
  }
>(function InstantTransition({ children, role, tabIndex }, ref) {
  return React.cloneElement(children, {
    ref,
    role,
    ...(tabIndex !== undefined ? { tabIndex } : {}),
  });
});
