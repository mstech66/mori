"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  ArrowForwardRounded,
  CalendarTodayOutlined,
  Check,
  ContentCopyOutlined,
  DeleteOutline,
  OpenInNewRounded,
  UploadFileRounded,
} from "@mui/icons-material";
import { FlightData } from "@/lib/noteContent";
import { getLocalGeminiConfig } from "@/lib/geminiClient";
import { ModernDateTimePicker } from "@/components/tasks/ModernDateTimePicker";
import { useAppSelector } from "@/store/Index";

interface InlineFlightCardProps {
  data: FlightData;
  isDark: boolean;
  variant: "card" | "modal";
  bleed?: boolean;
  bleedNoteColor?: string;
  onChange?: (next: FlightData) => void;
  onImportFlights?: (flights: FlightData[]) => void;
  onRemove?: () => void;
  disableGpuCache?: boolean;
  className?: string;
}

function buildFlightTrackingUrl(data: FlightData): string | null {
  const num = data.flightNumber.trim();
  if (!num) return null;
  const query = encodeURIComponent(`${num} flight status`);
  return `https://www.google.com/search?q=${query}`;
}

function formatShortDate(
  rawDate: string | undefined,
  includeYear = false
): string {
  if (!rawDate) return "";
  const match = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return rawDate;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return rawDate;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(includeYear ? { year: "numeric" } : {}),
  });
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function generateBarcodeBars(seed: string): Array<{ x: number; w: number }> {
  const result: Array<{ x: number; w: number }> = [];
  let state = hashSeed(seed || "BOARDING-PASS") || 1337;
  const nextInt = (max: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };

  // Left guard bars
  let x = 0;
  result.push({ x, w: 2 });
  x += 4;
  result.push({ x, w: 1 });
  x += 2.6;

  while (x < 77.5) {
    const r = nextInt(10);
    const w = r < 4 ? 1 : r < 7 ? 2 : r < 9 ? 3 : 1.4;
    const g = nextInt(6);
    const gap = g < 3 ? 1.5 : g < 5 ? 2.4 : 3.2;
    if (x + w > 79.5) break;
    result.push({ x, w });
    x += w + gap;
  }

  // Right guard bars
  result.push({ x: 81.2, w: 1 });
  result.push({ x: 84, w: 2 });
  return result;
}

const TicketBarcode: React.FC<{
  seed: string;
  className?: string;
  style?: React.CSSProperties;
}> = ({ seed, className = "", style }) => {
  const bars = useMemo(() => generateBarcodeBars(seed), [seed]);

  return (
    <svg
      viewBox="0 0 86 38"
      preserveAspectRatio="none"
      aria-hidden="true"
      shapeRendering="crispEdges"
      style={style}
      className={className}
    >
      {bars.map((bar, idx) => (
        <rect
          key={idx}
          x={bar.x}
          y={0}
          width={bar.w}
          height={38}
          fill="currentColor"
        />
      ))}
    </svg>
  );
};

function getTicketMaskStyle(
  stubX: string,
  notchRadius: string
): React.CSSProperties {
  const mask = `radial-gradient(circle ${notchRadius} at ${stubX} 0, transparent 0, transparent ${notchRadius}, #000 calc(${notchRadius} + 0.75px)), radial-gradient(circle ${notchRadius} at ${stubX} 100%, transparent 0, transparent ${notchRadius}, #000 calc(${notchRadius} + 0.75px))`;
  return {
    WebkitMaskImage: mask,
    maskImage: mask,
    WebkitMaskComposite: "source-in",
    maskComposite: "intersect",
  };
}

function getPerforationDotStyle(
  color: string,
  dotRadius: string,
  step: string
): React.CSSProperties {
  return {
    backgroundImage: `radial-gradient(circle, ${color} ${dotRadius}, transparent calc(${dotRadius} + 0.4px))`,
    backgroundSize: `${step} ${step}`,
    backgroundPosition: "center top",
    backgroundRepeat: "repeat-y",
  };
}

const InlineFlightCard: React.FC<InlineFlightCardProps> = ({
  data,
  isDark: isNoteDark,
  variant,
  bleed = false,
  bleedNoteColor,
  onChange,
  onImportFlights,
  onRemove,
  disableGpuCache = false,
  className = "",
}) => {
  const isAppDarkMode = useAppSelector((state) => state.theme.isDarkMode);
  const isDark = isNoteDark || isAppDarkMode;
  const [copiedField, setCopiedField] = useState<"pnr" | "flight" | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImportError(null);
    const maxBytes = 6 * 1024 * 1024;
    if (file.size > maxBytes) {
      setImportError("File is too large (max 6 MB).");
      return;
    }

    const mimeType =
      file.type === "image/jpg" ? "image/jpeg" : file.type || "";
    if (
      ![
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/webp",
      ].includes(mimeType)
    ) {
      setImportError("Upload a PDF, PNG, JPG, or WebP ticket.");
      return;
    }

    setImporting(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === "string" ? reader.result : "";
          const stripped = result.replace(/^data:[^;]+;base64,/, "");
          if (!stripped) reject(new Error("Could not read file."));
          else resolve(stripped);
        };
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });

      const guest = getLocalGeminiConfig();
      const res = await fetch("/api/ai/flight-parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mimeType,
          base64Data,
          guestApiKey: guest.apiKey,
          guestModel: guest.model,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        flights?: FlightData[];
        error?: string;
        needsApiKey?: boolean;
        disabled?: boolean;
      };

      if (!res.ok) {
        setImportError(
          payload.needsApiKey
            ? "Add a Gemini API key in settings to scan tickets."
            : payload.error || "Could not read ticket details."
        );
        return;
      }

      if (payload.disabled) {
        setImportError("AI features are currently disabled.");
        return;
      }

      const flights = Array.isArray(payload.flights) ? payload.flights : [];
      if (flights.length === 0) {
        setImportError("No flight details found in this document.");
        return;
      }

      if (onImportFlights) {
        onImportFlights(flights);
      } else if (onChange) {
        onChange(flights[0]);
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to read document."
      );
    } finally {
      setImporting(false);
    }
  };

  const handleCopy = async (
    e: React.MouseEvent,
    value: string,
    field: "pnr" | "flight"
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value.trim());
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1600);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const update = (patch: Partial<FlightData>) => {
    if (!onChange) return;
    onChange({ ...data, ...patch });
  };

  const trackingUrl = buildFlightTrackingUrl(data);
  const passengerDisplay = data.passenger?.trim() || "";
  const fromCode = data.from.trim().toUpperCase();
  const toCode = data.to.trim().toUpperCase();
  const flightDisplay = data.flightNumber.trim();
  const gateDisplay = data.gate?.trim() || "";
  const timeDisplay = data.departureTime?.trim() || "";
  const arrivalDisplay = data.arrivalTime?.trim() || "";
  const seatDisplay = data.seat?.trim().toUpperCase() || "";
  const pnrDisplay = data.pnr?.trim().toUpperCase() || "";
  const displayDate = formatShortDate(data.date);
  const displayDateFull = formatShortDate(data.date, true);
  const barcodeSeed = `${data.pnr ?? ""}|${passengerDisplay}|${flightDisplay}|${fromCode}|${toCode}|${seatDisplay}|${data.date ?? ""}`;

  const ticketShadow = isNoteDark
    ? "drop-shadow(0 4px 12px rgba(0,0,0,0.28))"
    : "drop-shadow(0 3px 8px rgba(28,25,23,0.08))";

  const cardSurfaceClass = isDark
    ? "bg-[#222423] text-stone-100"
    : "bg-white text-stone-900";

  const dotColor = isDark
    ? "rgba(255, 255, 255, 0.24)"
    : "rgba(120, 113, 108, 0.42)";

  // Compact boarding-pass ticket for note cards on the board
  if (variant === "card") {
    return (
      <div
        style={
          bleed && bleedNoteColor
            ? ({ "--note-tint": bleedNoteColor } as React.CSSProperties)
            : undefined
        }
        className={`w-full ${
          bleed ? "px-2.5 sm:px-3 py-2 flex-shrink-0" : "my-1 first:mt-0.5 last:mb-0"
        } ${className}`}
      >
        <div
          style={{
            containerType: "inline-size",
          }}
          className="w-full"
        >
          <div style={{ filter: ticketShadow }} className="w-full">
            <div
              style={{
                ...getTicketMaskStyle("71.5%", "clamp(5px, 2.7cqi, 8px)"),
                display: "grid",
                gridTemplateColumns: "71.5% 28.5%",
                borderRadius: "clamp(12px, 5.8cqi, 20px)",
              }}
              className={`relative w-full select-none ${cardSurfaceClass}`}
            >
              {/* Left main ticket body */}
              <div
                style={{
                  padding:
                    "clamp(9px, 4.6cqi, 16px) clamp(8px, 4.4cqi, 16px) clamp(9px, 4.6cqi, 16px) clamp(10px, 5.2cqi, 18px)",
                }}
                className="min-w-0 flex flex-col justify-between gap-[clamp(8px,4.2cqi,16px)]"
              >
                {/* Header */}
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <span
                    style={{ fontSize: "clamp(6.2px, 2.9cqi, 9.5px)" }}
                    className={`uppercase font-medium tracking-[0.1em] leading-none truncate ${
                      isDark ? "text-white/45" : "text-stone-400"
                    }`}
                  >
                    Boarding Pass
                  </span>
                  {displayDate && (
                    <span
                      style={{ fontSize: "clamp(6.2px, 2.8cqi, 9px)" }}
                      className={`font-medium tabular-nums leading-none shrink-0 ${
                        isDark ? "text-white/40" : "text-stone-400"
                      }`}
                    >
                      {displayDate}
                    </span>
                  )}
                </div>

                {/* Route hero + optional passenger name */}
                <div className="flex flex-col gap-[clamp(2px,1.2cqi,5px)] min-w-0">
                  <div className="flex items-center gap-[clamp(5px,2.2cqi,9px)] min-w-0">
                    <span
                      style={{ fontSize: "clamp(13px, 8.2cqi, 25px)" }}
                      className="font-medium leading-none tracking-[-0.025em] whitespace-nowrap"
                    >
                      {fromCode || "---"}
                    </span>
                    <ArrowForwardRounded
                      aria-hidden="true"
                      style={{
                        fontSize: "clamp(12px, 5.2cqi, 16px)",
                        display: "block",
                      }}
                      className={`shrink-0 ${
                        isDark ? "text-white/40" : "text-stone-400"
                      }`}
                    />
                    <span
                      style={{ fontSize: "clamp(13px, 8.2cqi, 25px)" }}
                      className="font-medium leading-none tracking-[-0.025em] whitespace-nowrap"
                    >
                      {toCode || "---"}
                    </span>
                  </div>
                  {passengerDisplay && (
                    <span
                      style={{ fontSize: "clamp(6.8px, 3.1cqi, 10px)" }}
                      className={`font-medium leading-tight truncate ${
                        isDark ? "text-white/55" : "text-stone-500"
                      }`}
                    >
                      {passengerDisplay}
                    </span>
                  )}
                </div>

                {/* Footer meta */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "clamp(4px, 1.8cqi, 10px)",
                  }}
                  className="min-w-0"
                >
                  <div className="min-w-0">
                    <div
                      style={{ fontSize: "clamp(5.8px, 2.6cqi, 8.5px)" }}
                      className={`leading-none mb-[clamp(2px,1.2cqi,4px)] truncate ${
                        isDark ? "text-white/45" : "text-stone-400"
                      }`}
                    >
                      Flight
                    </div>
                    <div
                      style={{ fontSize: "clamp(7px, 3.4cqi, 11px)" }}
                      className="font-medium tabular-nums leading-tight whitespace-nowrap"
                    >
                      {flightDisplay || "—"}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div
                      style={{ fontSize: "clamp(5.8px, 2.6cqi, 8.5px)" }}
                      className={`leading-none mb-[clamp(2px,1.2cqi,4px)] truncate ${
                        isDark ? "text-white/45" : "text-stone-400"
                      }`}
                    >
                      Gate
                    </div>
                    <div
                      style={{ fontSize: "clamp(7px, 3.4cqi, 11px)" }}
                      className="font-medium tabular-nums leading-tight whitespace-nowrap"
                    >
                      {gateDisplay || "—"}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div
                      style={{ fontSize: "clamp(5.8px, 2.6cqi, 8.5px)" }}
                      className={`leading-none mb-[clamp(2px,1.2cqi,4px)] truncate ${
                        isDark ? "text-white/45" : "text-stone-400"
                      }`}
                    >
                      Departs
                    </div>
                    <div
                      style={{ fontSize: "clamp(7px, 3.4cqi, 11px)" }}
                      className="font-medium tabular-nums leading-tight whitespace-nowrap"
                    >
                      {timeDisplay || "—"}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <div
                      style={{ fontSize: "clamp(5.8px, 2.6cqi, 8.5px)" }}
                      className={`leading-none mb-[clamp(2px,1.2cqi,4px)] truncate ${
                        isDark ? "text-white/45" : "text-stone-400"
                      }`}
                    >
                      Arrives
                    </div>
                    <div
                      style={{ fontSize: "clamp(7px, 3.4cqi, 11px)" }}
                      className="font-medium tabular-nums leading-tight whitespace-nowrap"
                    >
                      {arrivalDisplay || "—"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Vertical perforated dot line */}
              <div
                aria-hidden="true"
                style={{
                  left: "71.5%",
                  transform: "translateX(-50%)",
                  top: "clamp(7px, 3.8cqi, 12px)",
                  bottom: "clamp(7px, 3.8cqi, 12px)",
                  width: "clamp(3px, 1.5cqi, 5px)",
                  ...getPerforationDotStyle(
                    dotColor,
                    "clamp(0.85px, 0.36cqi, 1.25px)",
                    "clamp(3.6px, 1.8cqi, 5.5px)"
                  ),
                }}
                className="pointer-events-none absolute"
              />

              {/* Right seat & barcode stub */}
              <div
                style={{
                  padding:
                    "clamp(9px, 4.6cqi, 16px) clamp(7px, 3.8cqi, 14px) clamp(9px, 4.6cqi, 16px) clamp(7px, 3.8cqi, 14px)",
                }}
                className="min-w-0 flex flex-col items-center justify-between gap-[clamp(6px,3cqi,12px)]"
              >
                <div className="flex flex-col items-center gap-[clamp(4px,2cqi,8px)] w-full min-w-0">
                  <span
                    style={{ fontSize: "clamp(6.2px, 2.9cqi, 9.5px)" }}
                    className={`uppercase font-medium tracking-[0.1em] leading-none ${
                      isDark ? "text-white/45" : "text-stone-400"
                    }`}
                  >
                    Seat
                  </span>
                  <span
                    style={{ fontSize: "clamp(12.5px, 7.6cqi, 23px)" }}
                    className="font-medium leading-none tracking-[-0.025em] tabular-nums truncate max-w-full"
                  >
                    {seatDisplay || "—"}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-[clamp(2px,1cqi,4px)] w-full min-w-0">
                  <TicketBarcode
                    seed={barcodeSeed}
                    style={{
                      display: "block",
                      width: "100%",
                      maxWidth: "92%",
                      height: "clamp(16px, 9.2cqi, 26px)",
                    }}
                    className={isDark ? "text-stone-100/90" : "text-stone-900"}
                  />
                  {pnrDisplay && (
                    <span
                      style={{ fontSize: "clamp(5.8px, 2.5cqi, 8.5px)" }}
                      className={`font-mono font-medium uppercase tracking-[0.12em] leading-none truncate max-w-full ${
                        isDark ? "text-white/50" : "text-stone-500"
                      }`}
                    >
                      {pnrDisplay}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Modal editor variant: compact notched boarding pass + quiet utility row below
  const isEditable = Boolean(onChange);
  const inlineInputBase =
    "bg-transparent outline-none border-0 p-0 focus:ring-0 rounded-[4px] transition-colors";
  const inputBase = `w-full ${inlineInputBase}`;
  const editableHover = isDark
    ? "hover:bg-white/[0.06] focus:bg-white/[0.09]"
    : "hover:bg-black/[0.035] focus:bg-black/[0.05]";
  const mutedLabel = isDark ? "text-white/45" : "text-stone-400";
  const subLabelStyle: React.CSSProperties = {
    fontSize: "clamp(9.5px, 2.25cqi, 10.5px)",
  };
  const subLabel = `font-medium uppercase tracking-[0.12em] leading-none ${mutedLabel}`;
  const metaTitleStyle: React.CSSProperties = {
    fontSize: "clamp(10px, 2.35cqi, 11px)",
  };
  const metaTitle = `font-normal leading-none mb-1 ${mutedLabel}`;
  const metaValueStyle: React.CSSProperties = {
    fontSize: "clamp(13px, 3.1cqi, 14.5px)",
  };
  const metaValueClass = `${inlineInputBase} font-medium tabular-nums leading-tight ${
    isDark
      ? "text-stone-100 placeholder:text-white/25"
      : "text-stone-900 placeholder:text-stone-300"
  } ${isEditable ? editableHover : ""}`;

  const showActions =
    isEditable || Boolean(flightDisplay) || Boolean(trackingUrl) || Boolean(onRemove);

  return (
    <div
      contentEditable={false}
      style={{ maxWidth: 480, containerType: "inline-size" }}
      className={`group/flight w-full select-none ${className}`}
    >
      {/* Die-cut boarding pass ticket (GPU-cached layer for smooth deck swiping on iOS Safari; disabled inside zoomed scrapbook so text stays vector-sharp) */}
      <div
        style={
          disableGpuCache
            ? undefined
            : {
                filter: ticketShadow,
                transform: "translateZ(0)",
                WebkitTransform: "translateZ(0)",
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
              }
        }
        className="w-full"
      >
        <div
          style={{
            ...getTicketMaskStyle("70%", "8px"),
            display: "grid",
            gridTemplateColumns: "70% 30%",
            borderRadius: 20,
          }}
          className={`relative w-full transition-colors ${cardSurfaceClass}`}
        >
          {/* Left main section */}
          <div
            style={{
              padding: "clamp(15px, 4cqi, 19px) clamp(18px, 4.7cqi, 22px)",
              gap: "clamp(12px, 3.4cqi, 16px)",
            }}
            className="min-w-0 flex flex-col justify-between"
          >
            {/* Top label row */}
            <div
              style={{ height: "clamp(18px, 4.4cqi, 21px)" }}
              className="flex items-center justify-between gap-2 min-w-0"
            >
              <span
                style={subLabelStyle}
                className={`${subLabel} inline-flex items-center truncate`}
              >
                Boarding Pass
              </span>

              {isEditable ? (
                <ModernDateTimePicker
                  isoDateValue={data.date ?? ""}
                  onSelectIsoDate={(iso) => update({ date: iso })}
                  showTime={false}
                  allowPast
                  usePortal
                  trigger={
                    <button
                      type="button"
                      title="Change flight date"
                      aria-label="Flight date"
                      style={{
                        gap: 4.5,
                        height: "clamp(18px, 4.4cqi, 21px)",
                        paddingLeft: 6,
                        paddingRight: 6,
                        fontSize: "clamp(10px, 2.35cqi, 11px)",
                        borderRadius: 6,
                      }}
                      className={`inline-flex items-center justify-center font-medium tabular-nums leading-none cursor-pointer shrink-0 transition-colors ${
                        isDark
                          ? "text-white/45 hover:text-white/80 hover:bg-white/[0.06]"
                          : "text-stone-400 hover:text-stone-700 hover:bg-black/[0.04]"
                      }`}
                    >
                      <span className="leading-none whitespace-nowrap">
                        {displayDateFull || "Add date"}
                      </span>
                      <CalendarTodayOutlined
                        style={{ fontSize: 10.5, display: "block" }}
                        className="shrink-0 -translate-y-[0.5px]"
                      />
                    </button>
                  }
                />
              ) : (
                displayDateFull && (
                  <span
                    style={{ fontSize: "clamp(10px, 2.35cqi, 11px)" }}
                    className={`font-medium tabular-nums shrink-0 ${mutedLabel}`}
                  >
                    {displayDateFull}
                  </span>
                )
              )}
            </div>

            {/* Route hero + ticket holder name */}
            <div
              style={{ gap: "clamp(6px, 1.7cqi, 8px)" }}
              className="flex flex-col min-w-0 py-0.5"
            >
              <div
                style={{ gap: "clamp(10px, 2.5cqi, 12px)" }}
                className="flex items-center min-w-0"
              >
                {isEditable ? (
                  <span className="relative inline-grid items-center max-w-[44%] min-w-0 shrink">
                    <span
                      aria-hidden="true"
                      style={{ fontSize: "clamp(21px, 6.4cqi, 31px)" }}
                      className="invisible whitespace-pre font-medium leading-none tracking-[-0.025em] uppercase pointer-events-none"
                    >
                      {data.from || "DEL"}
                    </span>
                    <input
                      type="text"
                      size={1}
                      value={data.from}
                      onChange={(e) =>
                        update({ from: e.target.value.toUpperCase() })
                      }
                      placeholder="DEL"
                      aria-label="Departure airport code"
                      maxLength={5}
                      style={{ fontSize: "clamp(21px, 6.4cqi, 31px)" }}
                      className={`absolute inset-0 w-full h-full min-w-0 ${inlineInputBase} ${editableHover} font-medium leading-none tracking-[-0.025em] uppercase ${
                        isDark
                          ? "text-stone-100 placeholder:text-white/25"
                          : "text-stone-900 placeholder:text-stone-300"
                      }`}
                    />
                  </span>
                ) : (
                  <span
                    style={{ fontSize: "clamp(21px, 6.4cqi, 31px)" }}
                    className="font-medium leading-none tracking-[-0.025em] whitespace-nowrap"
                  >
                    {fromCode || "---"}
                  </span>
                )}

                <ArrowForwardRounded
                  aria-hidden="true"
                  style={{
                    fontSize: "clamp(16px, 4.4cqi, 20px)",
                    display: "block",
                  }}
                  className={`shrink-0 ${
                    isDark ? "text-white/40" : "text-stone-400"
                  }`}
                />

                {isEditable ? (
                  <span className="relative inline-grid items-center max-w-[44%] min-w-0 shrink">
                    <span
                      aria-hidden="true"
                      style={{ fontSize: "clamp(21px, 6.4cqi, 31px)" }}
                      className="invisible whitespace-pre font-medium leading-none tracking-[-0.025em] uppercase pointer-events-none"
                    >
                      {data.to || "HYD"}
                    </span>
                    <input
                      type="text"
                      size={1}
                      value={data.to}
                      onChange={(e) =>
                        update({ to: e.target.value.toUpperCase() })
                      }
                      placeholder="HYD"
                      aria-label="Arrival airport code"
                      maxLength={5}
                      style={{ fontSize: "clamp(21px, 6.4cqi, 31px)" }}
                      className={`absolute inset-0 w-full h-full min-w-0 ${inlineInputBase} ${editableHover} font-medium leading-none tracking-[-0.025em] uppercase ${
                        isDark
                          ? "text-stone-100 placeholder:text-white/25"
                          : "text-stone-900 placeholder:text-stone-300"
                      }`}
                    />
                  </span>
                ) : (
                  <span
                    style={{ fontSize: "clamp(21px, 6.4cqi, 31px)" }}
                    className="font-medium leading-none tracking-[-0.025em] whitespace-nowrap"
                  >
                    {toCode || "---"}
                  </span>
                )}
              </div>

              {isEditable ? (
                <input
                  type="text"
                  value={data.passenger ?? ""}
                  onChange={(e) => update({ passenger: e.target.value })}
                  placeholder="Passenger name"
                  aria-label="Passenger name"
                  maxLength={60}
                  style={{ fontSize: "clamp(11.5px, 2.75cqi, 13px)" }}
                  className={`${inputBase} ${editableHover} font-medium leading-tight truncate ${
                    isDark
                      ? "text-white/70 placeholder:text-white/25"
                      : "text-stone-600 placeholder:text-stone-300"
                  }`}
                />
              ) : (
                passengerDisplay && (
                  <span
                    style={{ fontSize: "clamp(11.5px, 2.75cqi, 13px)" }}
                    className={`font-medium leading-tight truncate ${
                      isDark ? "text-white/70" : "text-stone-600"
                    }`}
                  >
                    {passengerDisplay}
                  </span>
                )
              )}
            </div>

            {/* Bottom 4-column metadata: Flight, Gate, Departs, Arrives */}
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 8,
              }}
              className="min-w-0"
            >
              <div className="min-w-0">
                <div style={metaTitleStyle} className={metaTitle}>Flight</div>
                {isEditable ? (
                  <input
                    type="text"
                    value={data.flightNumber}
                    onChange={(e) =>
                      update({ flightNumber: e.target.value.toUpperCase() })
                    }
                    placeholder="BN 204"
                    aria-label="Flight number"
                    maxLength={14}
                    style={{
                      ...metaValueStyle,
                      width: `${Math.max(4.2, (data.flightNumber || "BN 204").length * 0.68)}em`,
                      maxWidth: "100%",
                    }}
                    className={`${metaValueClass} uppercase`}
                  />
                ) : (
                  <div
                    style={metaValueStyle}
                    className="font-medium tabular-nums leading-tight whitespace-nowrap"
                  >
                    {flightDisplay || "—"}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div style={metaTitleStyle} className={metaTitle}>Gate</div>
                {isEditable ? (
                  <input
                    type="text"
                    value={data.gate ?? ""}
                    onChange={(e) =>
                      update({ gate: e.target.value.toUpperCase() })
                    }
                    placeholder="12"
                    aria-label="Gate"
                    maxLength={8}
                    style={{
                      ...metaValueStyle,
                      width: `${Math.max(2.4, (data.gate || "12").length * 0.72)}em`,
                      maxWidth: "100%",
                    }}
                    className={`${metaValueClass} uppercase`}
                  />
                ) : (
                  <div
                    style={metaValueStyle}
                    className="font-medium tabular-nums leading-tight whitespace-nowrap"
                  >
                    {gateDisplay || "—"}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div style={metaTitleStyle} className={metaTitle}>Departs</div>
                {isEditable ? (
                  <input
                    type="text"
                    value={data.departureTime ?? ""}
                    onChange={(e) => update({ departureTime: e.target.value })}
                    placeholder="09:40"
                    aria-label="Departure time"
                    maxLength={12}
                    style={{
                      ...metaValueStyle,
                      width: `${Math.max(3.5, (data.departureTime || "09:40").length * 0.66)}em`,
                      maxWidth: "100%",
                    }}
                    className={metaValueClass}
                  />
                ) : (
                  <div
                    style={metaValueStyle}
                    className="font-medium tabular-nums leading-tight whitespace-nowrap"
                  >
                    {timeDisplay || "—"}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div style={metaTitleStyle} className={metaTitle}>Arrives</div>
                {isEditable ? (
                  <input
                    type="text"
                    value={data.arrivalTime ?? ""}
                    onChange={(e) => update({ arrivalTime: e.target.value })}
                    placeholder="11:30"
                    aria-label="Arrival time"
                    maxLength={12}
                    style={{
                      ...metaValueStyle,
                      width: `${Math.max(3.5, (data.arrivalTime || "11:30").length * 0.66)}em`,
                      maxWidth: "100%",
                    }}
                    className={metaValueClass}
                  />
                ) : (
                  <div
                    style={metaValueStyle}
                    className="font-medium tabular-nums leading-tight whitespace-nowrap"
                  >
                    {arrivalDisplay || "—"}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Vertical perforated dot line */}
          <div
            aria-hidden="true"
            style={{
              left: "70%",
              transform: "translateX(-50%)",
              top: 13,
              bottom: 13,
              width: 5,
              ...getPerforationDotStyle(dotColor, "1.35px", "6px"),
            }}
            className="pointer-events-none absolute"
          />

          {/* Right stub: SEAT + Actions + Barcode */}
          <div
            style={{
              padding: "clamp(15px, 4cqi, 19px) clamp(8px, 2.5cqi, 12px) clamp(14px, 3.8cqi, 18px)",
              gap: "clamp(8px, 2.2cqi, 10px)",
            }}
            className="min-w-0 flex flex-col items-center justify-between"
          >
            <div className="flex flex-col items-center gap-1.5 w-full min-w-0">
              <span style={subLabelStyle} className={subLabel}>Seat</span>
              {isEditable ? (
                <input
                  type="text"
                  value={data.seat ?? ""}
                  onChange={(e) =>
                    update({ seat: e.target.value.toUpperCase() })
                  }
                  placeholder="3A"
                  aria-label="Seat"
                  maxLength={8}
                  style={{ fontSize: "clamp(20px, 6cqi, 29px)" }}
                  className={`${inputBase} ${editableHover} text-center font-medium leading-none tracking-[-0.025em] tabular-nums uppercase ${
                    isDark
                      ? "text-stone-100 placeholder:text-white/25"
                      : "text-stone-900 placeholder:text-stone-300"
                  }`}
                />
              ) : (
                <span
                  style={{ fontSize: "clamp(20px, 6cqi, 29px)" }}
                  className="font-medium leading-none tracking-[-0.025em] tabular-nums truncate max-w-full"
                >
                  {seatDisplay || "—"}
                </span>
              )}
            </div>

            <div className="flex flex-col items-center gap-1.5 w-full min-w-0">
              {showActions && (
                <div
                  style={{ gap: 2 }}
                  className={`flex items-center justify-center transition-opacity duration-150 ${
                    importing
                      ? "opacity-100"
                      : "opacity-45 group-hover/flight:opacity-100 group-focus-within/flight:opacity-100"
                  }`}
                >
                  {isEditable && (
                    <>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        onChange={handleFileSelected}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={importing}
                        onClick={(e) => {
                          e.stopPropagation();
                          fileInputRef.current?.click();
                        }}
                        title={
                          importing
                            ? "Reading ticket…"
                            : "Import from PDF or screenshot"
                        }
                        aria-label="Import flight ticket from PDF or image"
                        className={`w-[22px] h-[22px] sm:w-6 sm:h-6 aspect-square shrink-0 p-0 leading-none inline-flex items-center justify-center rounded-full transition-colors cursor-pointer disabled:cursor-wait ${
                          importing ? "animate-pulse" : ""
                        } ${
                          isDark
                            ? "hover:bg-white/10 text-white/65 hover:text-white"
                            : "hover:bg-black/[0.06] text-stone-500 hover:text-stone-900"
                        }`}
                      >
                        <UploadFileRounded
                          style={{ fontSize: 14, display: "block" }}
                          className="-translate-y-[0.5px]"
                        />
                      </button>
                    </>
                  )}

                  {flightDisplay && (
                    <button
                      type="button"
                      onClick={(e) => handleCopy(e, data.flightNumber, "flight")}
                      title={
                        copiedField === "flight"
                          ? "Copied flight number"
                          : "Copy flight number"
                      }
                      aria-label="Copy flight number"
                      className={`w-[22px] h-[22px] sm:w-6 sm:h-6 aspect-square shrink-0 p-0 leading-none inline-flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                        isDark
                          ? "hover:bg-white/10 text-white/65 hover:text-white"
                          : "hover:bg-black/[0.06] text-stone-500 hover:text-stone-900"
                      }`}
                    >
                      {copiedField === "flight" ? (
                        <Check
                          style={{ fontSize: 14, display: "block" }}
                          className="text-emerald-500"
                        />
                      ) : (
                        <ContentCopyOutlined
                          style={{ fontSize: 12, display: "block" }}
                        />
                      )}
                    </button>
                  )}

                  {trackingUrl && (
                    <a
                      href={trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      title="Track live status on Google"
                      aria-label="Track live status on Google"
                      className={`w-[22px] h-[22px] sm:w-6 sm:h-6 aspect-square shrink-0 p-0 leading-none inline-flex items-center justify-center rounded-full transition-colors ${
                        isDark
                          ? "hover:bg-white/10 text-white/65 hover:text-white"
                          : "hover:bg-black/[0.06] text-stone-500 hover:text-stone-900"
                      }`}
                    >
                      <OpenInNewRounded
                        style={{ fontSize: 12, display: "block" }}
                      />
                    </a>
                  )}

                  {onRemove && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove();
                      }}
                      title="Remove flight"
                      aria-label="Remove flight"
                      className={`w-[22px] h-[22px] sm:w-6 sm:h-6 aspect-square shrink-0 p-0 leading-none inline-flex items-center justify-center rounded-full transition-colors cursor-pointer ${
                        isDark
                          ? "hover:bg-rose-500/20 text-white/60 hover:text-rose-300"
                          : "hover:bg-rose-500/15 text-stone-400 hover:text-rose-600"
                      }`}
                    >
                      <DeleteOutline
                        style={{ fontSize: 14, display: "block" }}
                      />
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-col items-center gap-1 w-full min-w-0">
                {pnrDisplay ? (
                  <button
                    type="button"
                    onClick={(e) => handleCopy(e, pnrDisplay, "pnr")}
                    title={
                      copiedField === "pnr"
                        ? `Copied PNR ${pnrDisplay}`
                        : `Copy PNR (${pnrDisplay})`
                    }
                    aria-label="Copy PNR"
                    style={{ width: "100%", maxWidth: 100 }}
                    className="cursor-pointer transition-opacity hover:opacity-70 focus:outline-none"
                  >
                    <TicketBarcode
                      seed={barcodeSeed}
                      style={{
                        display: "block",
                        width: "100%",
                        height: "clamp(24px, 6.2cqi, 30px)",
                      }}
                      className={isDark ? "text-stone-100/90" : "text-stone-900"}
                    />
                  </button>
                ) : (
                  <TicketBarcode
                    seed={barcodeSeed}
                    style={{
                      display: "block",
                      width: "100%",
                      maxWidth: 100,
                      height: "clamp(24px, 6.2cqi, 30px)",
                    }}
                    className={isDark ? "text-stone-100/90" : "text-stone-900"}
                  />
                )}

                {isEditable ? (
                  <input
                    type="text"
                    value={data.pnr ?? ""}
                    onChange={(e) =>
                      update({ pnr: e.target.value.toUpperCase() })
                    }
                    placeholder="PNR"
                    aria-label="PNR booking reference"
                    maxLength={12}
                    style={{
                      fontSize: "clamp(9.5px, 2.25cqi, 10.5px)",
                      width: "100%",
                      maxWidth: 104,
                      letterSpacing: "0.14em",
                    }}
                    className={`${inlineInputBase} ${editableHover} text-center font-mono font-medium uppercase leading-tight ${
                      copiedField === "pnr"
                        ? "text-emerald-500"
                        : isDark
                        ? "text-white/55 placeholder:text-white/25"
                        : "text-stone-500 placeholder:text-stone-300"
                    }`}
                  />
                ) : (
                  pnrDisplay && (
                    <button
                      type="button"
                      onClick={(e) => handleCopy(e, pnrDisplay, "pnr")}
                      title={
                        copiedField === "pnr"
                          ? `Copied PNR ${pnrDisplay}`
                          : `Copy PNR (${pnrDisplay})`
                      }
                      style={{
                        fontSize: "clamp(9.5px, 2.25cqi, 10.5px)",
                        letterSpacing: "0.14em",
                      }}
                      className={`font-mono font-medium uppercase leading-tight truncate max-w-full cursor-pointer transition-opacity hover:opacity-75 ${
                        copiedField === "pnr"
                          ? "text-emerald-500"
                          : isDark
                          ? "text-white/55"
                          : "text-stone-500"
                      }`}
                    >
                      {copiedField === "pnr" ? "COPIED" : pnrDisplay}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Import error banner (only shown on failure) */}
      {importError && (
        <div
          className={`mt-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-[11px] font-medium border ${
            isDark
              ? "bg-rose-500/15 border-rose-400/20 text-rose-200"
              : "bg-rose-50 border-rose-200/80 text-rose-700"
          }`}
        >
          <span className="truncate">{importError}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setImportError(null);
            }}
            className="shrink-0 opacity-75 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
};

export default InlineFlightCard;
