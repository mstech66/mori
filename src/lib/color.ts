import { getNoteBaseColor } from "@/lib/notePaper";

/**
 * Returns true when a hex color string has perceptual luminance below 155,
 * indicating dark surfaces that need light foreground text/icons.
 */
export function isDarkHexColor(hexColor?: string): boolean {
  const base = getNoteBaseColor(hexColor);
  if (!base) return false;
  const hex = base.replace("#", "");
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
