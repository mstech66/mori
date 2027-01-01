import type React from "react";

export const PAPER_LIGHT_COLOR = "#f5f4f0";
export const PAPER_DARK_COLOR = "#2d2e30";
export const PAPER_SUFFIX = "|paper";

export const PAPER_LIGHT_IMAGE = "/assets/images/paper-light.jpg";
export const PAPER_DARK_IMAGE = "/assets/images/paper-dark.jpg";

function isDarkHexInternal(hexColor: string): boolean {
  const hex = hexColor.replace("#", "");
  let r = 0;
  let g = 0;
  let b = 0;
  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length >= 6) {
    r = parseInt(hex.substring(0, 2), 16);
    g = parseInt(hex.substring(2, 4), 16);
    b = parseInt(hex.substring(4, 6), 16);
  }
  const luminance = (r * 299 + g * 587 + b * 114) / 1000;
  return luminance < 155;
}

export function parseNoteColor(color?: string): {
  baseColor: string;
  isPaper: boolean;
} {
  const trimmed = color?.trim() || "";
  if (!trimmed) {
    return { baseColor: "", isPaper: false };
  }
  if (trimmed.toLowerCase().endsWith(PAPER_SUFFIX)) {
    const base = trimmed.slice(0, -PAPER_SUFFIX.length).trim();
    return { baseColor: base || "#fbe89d", isPaper: true };
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === PAPER_LIGHT_COLOR || normalized === PAPER_DARK_COLOR) {
    return { baseColor: normalized, isPaper: true };
  }
  return { baseColor: trimmed, isPaper: false };
}

export function getNoteBaseColor(color?: string): string {
  return parseNoteColor(color).baseColor;
}

export function isPaperNoteColor(color?: string): boolean {
  return parseNoteColor(color).isPaper;
}

export function formatNoteColor(baseColor: string, isPaper: boolean): string {
  const clean = getNoteBaseColor(baseColor) || "#fbe89d";
  const lower = clean.toLowerCase();

  if (isPaper) {
    if (lower === "#ffffff" || lower === "#fff" || lower === PAPER_LIGHT_COLOR) {
      return PAPER_LIGHT_COLOR;
    }
    if (lower === "#1c1917" || lower === PAPER_DARK_COLOR) {
      return PAPER_DARK_COLOR;
    }
    return `${clean}${PAPER_SUFFIX}`;
  }

  if (lower === PAPER_LIGHT_COLOR) {
    return "#ffffff";
  }
  if (lower === PAPER_DARK_COLOR) {
    return "#1c1917";
  }
  return clean;
}

export function getNotePaperImage(color?: string): string | null {
  const { baseColor, isPaper } = parseNoteColor(color);
  if (!isPaper || !baseColor) return null;
  return isDarkHexInternal(baseColor) ? PAPER_DARK_IMAGE : PAPER_LIGHT_IMAGE;
}

export function getNotePaperLabel(color?: string): string | null {
  const { baseColor, isPaper } = parseNoteColor(color);
  if (!isPaper) return null;
  const lower = baseColor.toLowerCase();
  if (lower === PAPER_LIGHT_COLOR) return "Light paper";
  if (lower === PAPER_DARK_COLOR) return "Dark paper";
  return "Paper texture";
}

/**
 * Returns inline style props applying the seamless paper grain texture
 * (blended over any note color via multiply/soft-light) when paper material
 * is enabled, or a plain backgroundColor otherwise.
 */
export function getNoteSurfaceStyle(
  color?: string,
  tileSize = 360
): React.CSSProperties {
  const { baseColor, isPaper } = parseNoteColor(color);
  if (!baseColor) return {};
  if (!isPaper) {
    return { backgroundColor: baseColor };
  }

  const lower = baseColor.toLowerCase();
  if (lower === PAPER_LIGHT_COLOR) {
    return {
      backgroundColor: baseColor,
      backgroundImage: `url("${PAPER_LIGHT_IMAGE}")`,
      backgroundSize: `${tileSize}px ${tileSize}px`,
      backgroundRepeat: "repeat",
    };
  }
  if (lower === PAPER_DARK_COLOR) {
    return {
      backgroundColor: baseColor,
      backgroundImage: `url("${PAPER_DARK_IMAGE}")`,
      backgroundSize: `${tileSize}px ${tileSize}px`,
      backgroundRepeat: "repeat",
    };
  }

  const isDark = isDarkHexInternal(baseColor);
  return {
    backgroundColor: baseColor,
    backgroundImage: `url("${isDark ? PAPER_DARK_IMAGE : PAPER_LIGHT_IMAGE}")`,
    backgroundBlendMode: isDark ? "soft-light" : "multiply",
    backgroundSize: `${tileSize}px ${tileSize}px`,
    backgroundRepeat: "repeat",
  };
}
