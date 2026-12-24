"use client";

import React, { useRef, useState } from "react";
import {
  Check,
  ContentCopyOutlined,
  DeleteOutline,
  FlightRounded,
  FlightTakeoffRounded,
  OpenInNewRounded,
  UploadFileRounded,
} from "@mui/icons-material";
import { FlightData } from "@/lib/noteContent";
import { getLocalGeminiConfig } from "@/lib/geminiClient";

interface InlineFlightCardProps {
  data: FlightData;
  isDark: boolean;
  variant: "card" | "modal";
  bleed?: boolean;
  bleedNoteColor?: string;
  onChange?: (next: FlightData) => void;
  onImportFlights?: (flights: FlightData[]) => void;
  onRemove?: () => void;
  className?: string;
}

function buildFlightTrackingUrl(data: FlightData): string | null {
  const num = data.flightNumber.trim();
  if (!num) return null;
  const query = encodeURIComponent(`${num} flight status`);
  return `https://www.google.com/search?q=${query}`;
}

function formatShortDate(rawDate: string | undefined): string {
  if (!rawDate) return "";
  const match = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return rawDate;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return rawDate;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

const InlineFlightCard: React.FC<InlineFlightCardProps> = ({
  data,
  isDark,
  variant,
  bleed = false,
  bleedNoteColor,
  onChange,
  onImportFlights,
  onRemove,
  className = "",
}) => {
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
  const fromCode = data.from.trim().toUpperCase();
  const toCode = data.to.trim().toUpperCase();
  const flightLabel = data.flightNumber.trim() || "Flight";
  const displayDate = formatShortDate(data.date);

  // Compact boarding-pass strip for note cards on the board
  if (variant === "card") {
    const opaqueBgClass =
      bleed && bleedNoteColor
        ? isDark
          ? "bg-[color-mix(in_srgb,var(--note-tint)_72%,black)] border-white/15 text-white/95"
          : "bg-[color-mix(in_srgb,var(--note-tint)_38%,white)] border-stone-900/[0.09] text-stone-900"
        : isDark
        ? "bg-black/25 border-white/15 text-white/95"
        : "bg-white/70 border-black/[0.09] text-stone-900";

    const metaPills = [
      data.gate?.trim() ? `Gate ${data.gate.trim()}` : "",
      data.seat?.trim() ? `Seat ${data.seat.trim()}` : "",
      data.pnr?.trim() ? data.pnr.trim().toUpperCase() : "",
    ].filter(Boolean);

    return (
      <div
        style={
          bleed && bleedNoteColor
            ? ({ "--note-tint": bleedNoteColor } as React.CSSProperties)
            : undefined
        }
        className={`w-full overflow-hidden border transition-colors ${
          bleed
            ? "my-0 rounded-none border-x-0 border-y flex-shrink-0 px-3 sm:px-3.5 py-2.5"
            : "my-1 first:mt-0.5 last:mb-0 rounded-[14px] px-3 py-2.5"
        } ${opaqueBgClass} ${className}`}
      >
        {/* Top row: flight number + date */}
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <FlightTakeoffRounded
              className={`!text-[13px] shrink-0 ${
                isDark ? "text-sky-300" : "text-sky-700"
              }`}
            />
            <span className="text-[11px] font-semibold tracking-tight truncate">
              {flightLabel}
            </span>
            {data.airline?.trim() && (
              <span
                className={`text-[10px] truncate ${
                  isDark ? "text-white/55" : "text-stone-500"
                }`}
              >
                {data.airline.trim()}
              </span>
            )}
          </div>
          {displayDate && (
            <span
              className={`text-[10px] font-medium tabular-nums shrink-0 ${
                isDark ? "text-white/60" : "text-stone-500"
              }`}
            >
              {displayDate}
            </span>
          )}
        </div>

        {/* Route row */}
        <div className="flex items-center gap-2">
          <div className="min-w-0">
            <div className="text-[15px] font-display font-bold leading-none tracking-tight">
              {fromCode || "---"}
            </div>
            {data.departureTime?.trim() && (
              <div
                className={`text-[10px] font-medium tabular-nums mt-0.5 ${
                  isDark ? "text-white/65" : "text-stone-600"
                }`}
              >
                {data.departureTime.trim()}
              </div>
            )}
          </div>

          <div className="flex-1 flex items-center gap-1 min-w-[36px] px-1">
            <span
              className={`flex-1 border-t border-dashed ${
                isDark ? "border-white/25" : "border-stone-400/70"
              }`}
            />
            <FlightRounded
              className={`!text-[13px] rotate-90 shrink-0 ${
                isDark ? "text-sky-300" : "text-sky-700"
              }`}
            />
            <span
              className={`flex-1 border-t border-dashed ${
                isDark ? "border-white/25" : "border-stone-400/70"
              }`}
            />
          </div>

          <div className="min-w-0 text-right">
            <div className="text-[15px] font-display font-bold leading-none tracking-tight">
              {toCode || "---"}
            </div>
            {data.arrivalTime?.trim() && (
              <div
                className={`text-[10px] font-medium tabular-nums mt-0.5 ${
                  isDark ? "text-white/65" : "text-stone-600"
                }`}
              >
                {data.arrivalTime.trim()}
              </div>
            )}
          </div>
        </div>

        {/* Optional compact ticket metadata */}
        {metaPills.length > 0 && (
          <div
            className={`mt-2 pt-1.5 border-t border-dashed flex flex-wrap items-center gap-1.5 ${
              isDark ? "border-white/15" : "border-black/10"
            }`}
          >
            {metaPills.map((pill, idx) => (
              <span
                key={idx}
                className={`px-1.5 py-[1px] rounded-md text-[9.5px] font-medium tabular-nums ${
                  isDark
                    ? "bg-white/10 text-white/80"
                    : "bg-black/[0.05] text-stone-700"
                }`}
              >
                {pill}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Modal editor variant: interactive boarding-pass card
  const isEditable = Boolean(onChange);
  const inputBase = `w-full bg-transparent outline-none border-0 p-0 focus:ring-0 transition-colors`;
  const mutedText = isDark ? "text-white/50" : "text-stone-500";
  const labelText = `text-[9.5px] font-semibold uppercase tracking-[0.08em] ${mutedText}`;

  const metaInputClass = `${inputBase} text-base sm:text-[12.5px] font-semibold tabular-nums mt-0.5 ${
    isDark
      ? "text-white placeholder:text-white/30"
      : "text-stone-900 placeholder:text-stone-400"
  }`;

  return (
    <div
      contentEditable={false}
      className={`group/flight relative w-full rounded-[20px] border overflow-hidden select-none transition-colors ${
        isDark
          ? "bg-stone-900/75 border-white/15 text-white"
          : "bg-white/80 border-black/[0.09] text-stone-900 shadow-xs"
      } ${className}`}
    >
      {/* Top header strip */}
      <div
        className={`flex items-center justify-between gap-2 px-4 py-2.5 border-b ${
          isDark
            ? "bg-white/[0.04] border-white/10"
            : "bg-black/[0.025] border-black/[0.07]"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border ${
              isDark
                ? "bg-sky-400/15 border-sky-400/25 text-sky-300"
                : "bg-sky-600/10 border-sky-600/20 text-sky-700"
            }`}
          >
            <FlightTakeoffRounded className="!text-[16px]" />
          </span>

          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            {isEditable ? (
              <>
                <input
                  type="text"
                  value={data.flightNumber}
                  onChange={(e) =>
                    update({ flightNumber: e.target.value.toUpperCase() })
                  }
                  placeholder="6E 2041"
                  aria-label="Flight number"
                  maxLength={14}
                  className={`w-[72px] shrink-0 bg-transparent outline-none border-0 p-0 focus:ring-0 transition-colors text-[13px] font-semibold tracking-tight ${
                    isDark
                      ? "text-white placeholder:text-white/35"
                      : "text-stone-900 placeholder:text-stone-400"
                  }`}
                />
                <input
                  type="text"
                  value={data.airline ?? ""}
                  onChange={(e) => update({ airline: e.target.value })}
                  placeholder="Airline"
                  aria-label="Airline name"
                  maxLength={32}
                  className={`flex-1 min-w-0 bg-transparent outline-none border-0 p-0 focus:ring-0 transition-colors text-[12px] font-medium truncate ${
                    isDark
                      ? "text-white/75 placeholder:text-white/30"
                      : "text-stone-600 placeholder:text-stone-400"
                  }`}
                />
              </>
            ) : (
              <>
                <span className="text-[13px] font-semibold tracking-tight">
                  {flightLabel}
                </span>
                {data.airline?.trim() && (
                  <span
                    className={`text-[12px] truncate ${
                      isDark ? "text-white/65" : "text-stone-500"
                    }`}
                  >
                    {data.airline.trim()}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isEditable ? (
            <input
              type="date"
              value={data.date ?? ""}
              onChange={(e) => update({ date: e.target.value })}
              aria-label="Flight date"
              className={`bg-transparent outline-none border-0 rounded-lg px-1.5 py-1 text-[11px] font-medium tabular-nums cursor-pointer ${
                isDark
                  ? "text-white/75 hover:bg-white/10 [color-scheme:dark]"
                  : "text-stone-600 hover:bg-black/[0.05] [color-scheme:light]"
              }`}
            />
          ) : (
            displayDate && (
              <span
                className={`text-[11px] font-medium tabular-nums px-1.5 ${
                  isDark ? "text-white/70" : "text-stone-600"
                }`}
              >
                {displayDate}
              </span>
            )
          )}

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
                title="Import from PDF or screenshot"
                aria-label="Import flight ticket from PDF or image"
                className={`h-7 inline-flex items-center gap-1 px-2.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait ${
                  isDark
                    ? "bg-white/10 hover:bg-white/18 text-white/90"
                    : "bg-black/[0.06] hover:bg-black/[0.1] text-stone-800"
                }`}
              >
                <UploadFileRounded className="!text-[13.5px]" />
                <span className="hidden sm:inline">
                  {importing ? "Reading…" : "Import"}
                </span>
              </button>
            </>
          )}

          {data.flightNumber.trim() && (
            <button
              type="button"
              onClick={(e) => handleCopy(e, data.flightNumber, "flight")}
              title={
                copiedField === "flight" ? "Copied" : "Copy flight number"
              }
              aria-label="Copy flight number"
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isDark
                  ? "hover:bg-white/12 text-white/75 hover:text-white"
                  : "hover:bg-black/[0.06] text-stone-600 hover:text-stone-900"
              }`}
            >
              {copiedField === "flight" ? (
                <Check className="!text-[14px] text-emerald-500" />
              ) : (
                <ContentCopyOutlined className="!text-[13.5px]" />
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
              className={`h-7 inline-flex items-center gap-1 px-2.5 rounded-full text-[11px] font-semibold transition-colors ${
                isDark
                  ? "bg-sky-400/15 hover:bg-sky-400/25 text-sky-300"
                  : "bg-sky-600/10 hover:bg-sky-600/18 text-sky-700"
              }`}
            >
              <OpenInNewRounded className="!text-[12.5px]" />
              <span className="hidden sm:inline">Track</span>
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
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isDark
                  ? "hover:bg-rose-500/20 text-white/65 hover:text-rose-300"
                  : "hover:bg-rose-500/12 text-stone-500 hover:text-rose-600"
              }`}
            >
              <DeleteOutline className="!text-[15.5px]" />
            </button>
          )}
        </div>
      </div>

      {/* Import error banner */}
      {importError && (
        <div
          className={`flex items-center justify-between gap-2 px-4 py-1.5 text-[11px] font-medium border-b ${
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

      {/* Main Route Section */}
      <div className="px-4 py-3.5">
        <div className="flex items-center gap-3">
          {/* Origin */}
          <div className="w-[82px] sm:w-[96px] shrink-0">
            {isEditable ? (
              <>
                <input
                  type="text"
                  value={data.from}
                  onChange={(e) =>
                    update({ from: e.target.value.toUpperCase() })
                  }
                  placeholder="DEL"
                  aria-label="Departure airport code"
                  maxLength={5}
                  className={`${inputBase} text-[26px] sm:text-[30px] font-display font-bold leading-none tracking-[-0.03em] uppercase ${
                    isDark
                      ? "text-white placeholder:text-white/25"
                      : "text-stone-900 placeholder:text-stone-300"
                  }`}
                />
                <input
                  type="text"
                  value={data.departureTime ?? ""}
                  onChange={(e) => update({ departureTime: e.target.value })}
                  placeholder="09:15"
                  aria-label="Departure time"
                  maxLength={12}
                  className={`${inputBase} text-base sm:text-[12px] font-medium tabular-nums mt-1 ${
                    isDark
                      ? "text-white/70 placeholder:text-white/30"
                      : "text-stone-600 placeholder:text-stone-400"
                  }`}
                />
              </>
            ) : (
              <>
                <div className="text-[26px] sm:text-[30px] font-display font-bold leading-none tracking-[-0.03em]">
                  {fromCode || "---"}
                </div>
                {data.departureTime?.trim() && (
                  <div
                    className={`text-[12px] font-medium tabular-nums mt-1 ${
                      isDark ? "text-white/70" : "text-stone-600"
                    }`}
                  >
                    {data.departureTime.trim()}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Flight path connector */}
          <div className="flex-1 flex flex-col items-center justify-center min-w-[60px]">
            <div className="w-full flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isDark ? "bg-white/40" : "bg-stone-400"
                }`}
              />
              <span
                className={`flex-1 border-t-[1.5px] border-dashed ${
                  isDark ? "border-white/25" : "border-stone-300"
                }`}
              />
              <FlightRounded
                className={`!text-[18px] rotate-90 shrink-0 ${
                  isDark ? "text-sky-300" : "text-sky-700"
                }`}
              />
              <span
                className={`flex-1 border-t-[1.5px] border-dashed ${
                  isDark ? "border-white/25" : "border-stone-300"
                }`}
              />
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isDark ? "bg-sky-300" : "bg-sky-700"
                }`}
              />
            </div>
            {isEditable ? (
              <input
                type="text"
                value={data.duration ?? ""}
                onChange={(e) => update({ duration: e.target.value })}
                placeholder="Duration"
                aria-label="Flight duration"
                maxLength={14}
                className={`${inputBase} text-center text-base sm:text-[10.5px] font-medium tabular-nums mt-1.5 max-w-[90px] ${
                  isDark
                    ? "text-white/55 placeholder:text-white/25"
                    : "text-stone-500 placeholder:text-stone-400"
                }`}
              />
            ) : (
              data.duration?.trim() && (
                <span
                  className={`text-[10.5px] font-medium tabular-nums mt-1.5 ${mutedText}`}
                >
                  {data.duration.trim()}
                </span>
              )
            )}
          </div>

          {/* Destination */}
          <div className="w-[82px] sm:w-[96px] shrink-0 text-right">
            {isEditable ? (
              <>
                <input
                  type="text"
                  value={data.to}
                  onChange={(e) =>
                    update({ to: e.target.value.toUpperCase() })
                  }
                  placeholder="HYD"
                  aria-label="Arrival airport code"
                  maxLength={5}
                  className={`${inputBase} text-right text-[26px] sm:text-[30px] font-display font-bold leading-none tracking-[-0.03em] uppercase ${
                    isDark
                      ? "text-white placeholder:text-white/25"
                      : "text-stone-900 placeholder:text-stone-300"
                  }`}
                />
                <input
                  type="text"
                  value={data.arrivalTime ?? ""}
                  onChange={(e) => update({ arrivalTime: e.target.value })}
                  placeholder="11:30"
                  aria-label="Arrival time"
                  maxLength={12}
                  className={`${inputBase} text-right text-base sm:text-[12px] font-medium tabular-nums mt-1 ${
                    isDark
                      ? "text-white/70 placeholder:text-white/30"
                      : "text-stone-600 placeholder:text-stone-400"
                  }`}
                />
              </>
            ) : (
              <>
                <div className="text-[26px] sm:text-[30px] font-display font-bold leading-none tracking-[-0.03em]">
                  {toCode || "---"}
                </div>
                {data.arrivalTime?.trim() && (
                  <div
                    className={`text-[12px] font-medium tabular-nums mt-1 ${
                      isDark ? "text-white/70" : "text-stone-600"
                    }`}
                  >
                    {data.arrivalTime.trim()}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Perforated ticket divider */}
      <div
        className={`relative border-t border-dashed ${
          isDark ? "border-white/15" : "border-black/12"
        }`}
      />

      {/* Ticket metadata row: Terminal, Gate, Seat, PNR */}
      <div className="grid grid-cols-4 gap-2 px-4 py-2.5">
        <div className="min-w-0">
          <div className={labelText}>Terminal</div>
          {isEditable ? (
            <input
              type="text"
              value={data.terminal ?? ""}
              onChange={(e) =>
                update({ terminal: e.target.value.toUpperCase() })
              }
              placeholder="—"
              aria-label="Terminal"
              maxLength={8}
              className={metaInputClass}
            />
          ) : (
            <div className="text-[12.5px] font-semibold tabular-nums mt-0.5 truncate">
              {data.terminal?.trim() || "—"}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className={labelText}>Gate</div>
          {isEditable ? (
            <input
              type="text"
              value={data.gate ?? ""}
              onChange={(e) => update({ gate: e.target.value.toUpperCase() })}
              placeholder="—"
              aria-label="Gate"
              maxLength={8}
              className={metaInputClass}
            />
          ) : (
            <div className="text-[12.5px] font-semibold tabular-nums mt-0.5 truncate">
              {data.gate?.trim() || "—"}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className={labelText}>Seat</div>
          {isEditable ? (
            <input
              type="text"
              value={data.seat ?? ""}
              onChange={(e) => update({ seat: e.target.value.toUpperCase() })}
              placeholder="—"
              aria-label="Seat"
              maxLength={8}
              className={metaInputClass}
            />
          ) : (
            <div className="text-[12.5px] font-semibold tabular-nums mt-0.5 truncate">
              {data.seat?.trim() || "—"}
            </div>
          )}
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className={labelText}>PNR</span>
            {data.pnr?.trim() && (
              <button
                type="button"
                onClick={(e) => handleCopy(e, data.pnr ?? "", "pnr")}
                title={copiedField === "pnr" ? "Copied PNR" : "Copy PNR"}
                aria-label="Copy PNR"
                className={`p-0.5 rounded transition-colors cursor-pointer ${
                  isDark
                    ? "text-white/50 hover:text-white"
                    : "text-stone-400 hover:text-stone-800"
                }`}
              >
                {copiedField === "pnr" ? (
                  <Check className="!text-[11px] text-emerald-500" />
                ) : (
                  <ContentCopyOutlined className="!text-[11px]" />
                )}
              </button>
            )}
          </div>
          {isEditable ? (
            <input
              type="text"
              value={data.pnr ?? ""}
              onChange={(e) => update({ pnr: e.target.value.toUpperCase() })}
              placeholder="—"
              aria-label="PNR booking reference"
              maxLength={12}
              className={`${metaInputClass} uppercase tracking-wider`}
            />
          ) : (
            <div className="text-[12.5px] font-semibold uppercase tracking-wider tabular-nums mt-0.5 truncate">
              {data.pnr?.trim() || "—"}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default InlineFlightCard;
