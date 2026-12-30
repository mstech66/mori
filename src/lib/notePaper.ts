import type React from "react";

export const PAPER_LIGHT_COLOR = "#f5f4f0";
export const PAPER_DARK_COLOR = "#2d2e30";

export const PAPER_LIGHT_IMAGE = "/assets/images/paper-light.jpg";
export const PAPER_DARK_IMAGE = "/assets/images/paper-dark.jpg";

export function getNotePaperImage(color?: string): string | null {
  const normalized = color?.trim().toLowerCase();
  if (normalized === PAPER_LIGHT_COLOR || normalized === "#ffffff" || normalized === "#fff") {
    return PAPER_LIGHT_IMAGE;
  }
  if (normalized === PAPER_DARK_COLOR || normalized === "#1c1917") {
    return PAPER_DARK_IMAGE;
  }
  return null;
}

export function getNotePaperLabel(color?: string): string | null {
  const normalized = color?.trim().toLowerCase();
  if (normalized === PAPER_LIGHT_COLOR || normalized === "#ffffff" || normalized === "#fff") {
    return "Light paper";
  }
  if (normalized === PAPER_DARK_COLOR || normalized === "#1c1917") {
    return "Dark paper";
  }
  return null;
}

/**
 * Returns inline style props applying the seamless paper grain texture
 * when the note color is one of Mori's paper backgrounds, or a plain
 * backgroundColor otherwise.
 */
export function getNoteSurfaceStyle(
  color?: string,
  tileSize = 360
): React.CSSProperties {
  const paperImage = getNotePaperImage(color);
  if (!paperImage) {
    return color ? { backgroundColor: color } : {};
  }
  return {
    backgroundColor: color,
    backgroundImage: `url("${paperImage}")`,
    backgroundSize: `${tileSize}px ${tileSize}px`,
    backgroundRepeat: "repeat",
  };
}
