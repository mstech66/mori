"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowForwardRounded,
  Check,
  ContentCopyOutlined,
  DeleteOutline,
  DirectionsRounded,
  LocationOnRounded,
  OpenInNewRounded,
} from "@mui/icons-material";
import { parseGoogleMapsUrl } from "@/lib/googleMaps";
import { useLinkPreviews } from "@/lib/linkPreview";
import { useAppSelector } from "@/store/Index";

interface InlineMapCardProps {
  url: string;
  isDark: boolean;
  variant: "card" | "modal";
  bleed?: boolean;
  onRemove?: () => void;
  className?: string;
}

/**
 * Compact rounded pill used when a Google Maps link appears mid-sentence in prose.
 */
export const InlineMapPill: React.FC<{
  url: string;
  isDark: boolean;
  variant?: "card" | "modal";
}> = ({ url, isDark, variant = "modal" }) => {
  const urlList = useMemo(() => [url], [url]);
  const previews = useLinkPreviews(urlList);
  const entry = previews[url];
  const info = entry?.data?.map ?? parseGoogleMapsUrl(url, url);
  const label =
    entry?.status === "loading" && info?.isShortUrl
      ? "Map location…"
      : info?.placeName || "Google Maps";

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      title={`${label} — Open in Google Maps`}
      className={`inline-flex items-center gap-1 max-w-full align-baseline rounded-full border font-medium transition-colors cursor-pointer no-underline ${
        variant === "card"
          ? "px-1.5 py-[1px] text-[10.5px] leading-tight"
          : "px-2 py-[1.5px] text-[12px] leading-snug"
      } ${
        isDark
          ? "bg-emerald-400/15 hover:bg-emerald-400/25 border-emerald-400/25 text-emerald-200"
          : "bg-emerald-600/10 hover:bg-emerald-600/18 border-emerald-600/20 text-emerald-800"
      }`}
    >
      <LocationOnRounded
        className={`shrink-0 ${
          variant === "card" ? "!text-[12px]" : "!text-[13.5px]"
        }`}
      />
      <span className="truncate max-w-[200px]">{label}</span>
    </a>
  );
};

/**
 * Rounded rectangular Google Maps location card rendered directly inline
 * in place of a Google Maps link in both note cards and the note modal editor.
 */
const InlineMapCard: React.FC<InlineMapCardProps> = ({
  url,
  isDark: isNoteDark,
  variant,
  bleed = false,
  onRemove,
  className = "",
}) => {
  const isAppDarkMode = useAppSelector((state) => state.theme.isDarkMode);
  const isDark = isNoteDark || isAppDarkMode;
  const urlList = useMemo(() => [url], [url]);
  const previews = useLinkPreviews(urlList);
  const entry = previews[url];
  const isLoading = !entry || entry.status === "loading";

  const info = useMemo(
    () =>
      entry?.data?.map ??
      parseGoogleMapsUrl(url, url) ?? {
        originalUrl: url,
        resolvedUrl: url,
        isShortUrl: false,
        kind: "generic" as const,
        placeName: "Google Maps",
        subtitle: "Open map",
        directionsUrl: url,
      },
    [entry, url]
  );

  const [iframeLoadedUrl, setIframeLoadedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isIframeLoaded = Boolean(
    info.embedUrl && iframeLoadedUrl === info.embedUrl
  );

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const pinBadgeClass = isDark
    ? "bg-emerald-400/20 text-emerald-300 border-emerald-400/30"
    : "bg-emerald-600/12 text-emerald-700 border-emerald-600/20";

  // Board card variant: compact mini Google Map preview right inline on the note card
  if (variant === "card") {
    return (
      <div
        title={`${info.placeName} — Click note to view interactive map`}
        className={`group/map relative w-full overflow-hidden border transition-colors ${
          bleed
            ? "my-0 h-[126px] rounded-none border-x-0 border-y flex-shrink-0"
            : "my-1 first:mt-0.5 last:mb-0 h-[116px] rounded-[14px]"
        } ${
          isDark
            ? "border-white/15 bg-stone-900/70"
            : "border-black/10 bg-stone-200/70"
        } ${className}`}
      >
        {info.embedUrl ? (
          <>
            {!isIframeLoaded && (
              <div
                className={`absolute inset-0 flex items-center justify-center ${
                  isDark
                    ? "bg-stone-900/80 text-white/50"
                    : "bg-stone-100 text-stone-400"
                }`}
              >
                <LocationOnRounded className="!text-[20px] animate-pulse" />
              </div>
            )}
            <iframe
              key={info.embedUrl}
              src={info.embedUrl}
              title={`Map preview of ${info.placeName}`}
              loading="lazy"
              tabIndex={-1}
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={() => setIframeLoadedUrl(info.embedUrl || null)}
              style={
                isDark
                  ? {
                      filter:
                        "invert(90%) hue-rotate(180deg) brightness(95%) contrast(92%)",
                    }
                  : undefined
              }
              className={`pointer-events-none w-full h-full border-0 transition-opacity duration-300 ${
                isIframeLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          </>
        ) : (
          <div
            className={`w-full h-full flex items-center justify-center gap-1.5 px-3 ${
              isDark ? "text-white/60" : "text-stone-500"
            }`}
          >
            <LocationOnRounded className="!text-[18px]" />
            <span className="text-[11px] font-medium truncate">
              {isLoading && info.isShortUrl ? "Loading map…" : info.placeName}
            </span>
          </div>
        )}

        {/* Compact flat title pill (also cleanly covers iframe's built-in Open in Maps box) */}
        <div
          className={`pointer-events-none absolute top-1.5 left-1.5 max-w-[78%] inline-flex items-center gap-1 px-2 py-1 rounded-lg backdrop-blur-md border shadow-sm ${
            isDark
              ? "bg-stone-900/85 border-white/15 text-white"
              : "bg-white/95 border-black/10 text-stone-900"
          }`}
        >
          <LocationOnRounded
            className={`!text-[12.5px] shrink-0 ${
              isDark ? "text-emerald-300" : "text-emerald-700"
            }`}
          />
          <span className="text-[10.5px] font-semibold leading-tight truncate">
            {isLoading && info.isShortUrl ? "Loading…" : info.placeName}
          </span>
        </div>

        {/* Quick external open button */}
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          aria-label="Open in Google Maps"
          title="Open in Google Maps"
          className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center backdrop-blur-md border shadow-sm transition-opacity opacity-85 hover:opacity-100 ${
            isDark
              ? "bg-stone-900/85 border-white/15 text-white"
              : "bg-white/95 border-black/10 text-stone-700"
          }`}
        >
          <OpenInNewRounded className="!text-[12px]" />
        </a>
      </div>
    );
  }

  const mapIframeContent = info.embedUrl ? (
    <>
      {!isIframeLoaded && (
        <div
          className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 ${
            isDark
              ? "bg-stone-900/90 text-white/60"
              : "bg-stone-100 text-stone-500"
          }`}
        >
          <LocationOnRounded className="!text-[26px] opacity-60 animate-pulse" />
          <span className="text-[11px] font-medium">Loading map…</span>
        </div>
      )}
      <iframe
        key={info.embedUrl}
        src={info.embedUrl}
        title={`Google Map of ${info.placeName}`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        onLoad={() => setIframeLoadedUrl(info.embedUrl || null)}
        style={
          isDark
            ? {
                filter:
                  "invert(90%) hue-rotate(180deg) brightness(95%) contrast(92%)",
              }
            : undefined
        }
        className={`w-full h-full border-0 transition-opacity duration-300 ${
          isIframeLoaded ? "opacity-100" : "opacity-0"
        }`}
      />
    </>
  ) : (
    <div
      className={`w-full h-full flex flex-col items-center justify-center gap-2 px-4 text-center ${
        isDark ? "text-white/70" : "text-stone-600"
      }`}
    >
      <div
        className={`w-11 h-11 rounded-2xl flex items-center justify-center border ${pinBadgeClass}`}
      >
        <LocationOnRounded className="!text-[24px]" />
      </div>
      {isLoading && info.isShortUrl ? (
        <div className="text-[12.5px] font-medium">Resolving location…</div>
      ) : (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors ${
            isDark
              ? "bg-white/12 hover:bg-white/20 border-white/15 text-white"
              : "bg-white hover:bg-stone-50 border-black/10 text-stone-800 shadow-sm"
          }`}
        >
          <OpenInNewRounded className="!text-[13px]" />
          <span>Open in Google Maps</span>
        </a>
      )}
    </div>
  );

  // Modal editor variant for directions: clean header above an unobstructed route map
  if (info.kind === "directions") {
    const shortOrigin = info.origin?.split(",")[0]?.trim() || "";
    const shortDest = info.destination?.split(",")[0]?.trim() || "";

    return (
      <div
        contentEditable={false}
        className={`group/map w-full rounded-[20px] overflow-hidden select-none border transition-colors ${
          isDark
            ? isNoteDark
              ? "bg-[#222423] border-white/12 text-white"
              : "bg-[#222423] border-black/10 text-white"
            : "bg-white border-black/[0.08] text-stone-900 shadow-[0_2px_10px_rgba(28,25,23,0.06)]"
        } ${className}`}
      >
        <div
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 border-b ${
            isDark ? "border-white/10" : "border-black/[0.06]"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span
              className={`w-8 h-8 aspect-square rounded-full inline-flex items-center justify-center shrink-0 border ${pinBadgeClass}`}
            >
              <DirectionsRounded style={{ fontSize: 16, display: "block" }} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0 text-[13px] sm:text-[13.5px] font-semibold leading-tight tracking-[-0.01em]">
                {shortOrigin && shortDest ? (
                  <>
                    <span className="truncate">{shortOrigin}</span>
                    <ArrowForwardRounded
                      aria-hidden="true"
                      style={{ fontSize: 15, display: "block" }}
                      className={`shrink-0 ${
                        isDark ? "text-white/40" : "text-stone-400"
                      }`}
                    />
                    <span className="truncate">{shortDest}</span>
                  </>
                ) : (
                  <span className="truncate">{info.placeName}</span>
                )}
              </div>
              <div
                className={`text-[10.5px] font-medium leading-tight mt-0.5 truncate ${
                  isDark ? "text-emerald-300/85" : "text-emerald-700"
                }`}
              >
                {info.subtitle || "Route in Google Maps"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <a
              href={info.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Directions in Google Maps"
              aria-label="Directions in Google Maps"
              className={`w-7 h-7 aspect-square shrink-0 p-0 leading-none rounded-full inline-flex items-center justify-center transition-colors ${
                isDark
                  ? "bg-emerald-400/15 hover:bg-emerald-400/25 text-emerald-300"
                  : "bg-emerald-600/10 hover:bg-emerald-600/18 text-emerald-700"
              }`}
            >
              <DirectionsRounded style={{ fontSize: 16, display: "block" }} />
            </a>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title="Open in Google Maps"
              aria-label="Open in Google Maps"
              className={`w-7 h-7 aspect-square shrink-0 p-0 leading-none rounded-full inline-flex items-center justify-center transition-colors ${
                isDark
                  ? "hover:bg-white/10 text-white/75 hover:text-white"
                  : "hover:bg-black/[0.06] text-stone-600 hover:text-stone-900"
              }`}
            >
              <OpenInNewRounded style={{ fontSize: 14, display: "block" }} />
            </a>
            <button
              type="button"
              onClick={handleCopy}
              title={copied ? "Copied link" : "Copy link"}
              aria-label="Copy Google Maps link"
              className={`w-7 h-7 aspect-square shrink-0 p-0 leading-none rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                isDark
                  ? "hover:bg-white/10 text-white/75 hover:text-white"
                  : "hover:bg-black/[0.06] text-stone-600 hover:text-stone-900"
              }`}
            >
              {copied ? (
                <Check
                  style={{ fontSize: 14, display: "block" }}
                  className="text-emerald-500"
                />
              ) : (
                <ContentCopyOutlined style={{ fontSize: 14, display: "block" }} />
              )}
            </button>
            {onRemove && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove();
                }}
                title="Remove route"
                aria-label="Remove route"
                className={`w-7 h-7 aspect-square shrink-0 p-0 leading-none rounded-full inline-flex items-center justify-center transition-colors cursor-pointer ${
                  isDark
                    ? "hover:bg-rose-500/20 text-white/65 hover:text-rose-300"
                    : "hover:bg-rose-500/12 text-stone-500 hover:text-rose-600"
                }`}
              >
                <DeleteOutline style={{ fontSize: 16, display: "block" }} />
              </button>
            )}
          </div>
        </div>

        <div
          className={`relative w-full h-[214px] sm:h-[250px] ${
            isDark ? "bg-stone-950" : "bg-stone-100"
          }`}
        >
          {mapIframeContent}
        </div>
      </div>
    );
  }

  // Modal editor variant: borderless recessed Google Map well with tactile floating controls
  return (
    <div
      contentEditable={false}
      className={`group/map relative w-full h-[214px] sm:h-[244px] rounded-[22px] overflow-hidden select-none ${
        isDark ? "bg-stone-950 text-white" : "bg-stone-200 text-stone-900"
      } ${className}`}
    >
      {/* Full-bleed Interactive Google Map */}
        {mapIframeContent}

        {/* Top-left Overlay: Flat crisp title badge floating over the map */}
        <div className="pointer-events-none absolute top-3 left-3 max-w-[56%] sm:max-w-[58%] min-w-0">
          <div
            className={`inline-flex flex-col max-w-full min-w-0 px-3.5 py-2 rounded-2xl backdrop-blur-md border shadow-sm ${
              isDark
                ? "bg-stone-900/85 border-white/15 text-white"
                : "bg-white/95 border-black/10 text-stone-900"
            }`}
          >
            <span className="text-[16px] sm:text-[18px] font-display font-semibold leading-[1.15] tracking-[-0.015em] truncate">
              {isLoading && info.isShortUrl ? "Loading…" : info.placeName}
            </span>
            {info.subtitle && (
              <span
                className={`text-[10.5px] font-medium leading-tight mt-0.5 truncate flex items-center gap-1 ${
                  isDark ? "text-emerald-300" : "text-emerald-700"
                }`}
              >
                <LocationOnRounded className="!text-[12px] shrink-0" />
                <span className="truncate">{info.subtitle}</span>
              </span>
            )}
          </div>
        </div>

        {/* Top-right Overlay: Crisp flat circular icon buttons */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <a
            href={info.directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="Directions in Google Maps"
            className={`h-8 inline-flex items-center justify-center gap-1 px-3 rounded-full text-[11.5px] font-semibold backdrop-blur-md border shadow-sm transition-colors ${
              isDark
                ? "bg-stone-900/85 hover:bg-stone-900 border-white/15 text-emerald-300"
                : "bg-white/95 hover:bg-white border-black/10 text-emerald-700"
            }`}
          >
            <DirectionsRounded className="!text-[15px]" />
            <span>Go</span>
          </a>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title="Open in Google Maps"
            aria-label="Open in Google Maps"
            className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border shadow-sm transition-colors ${
              isDark
                ? "bg-stone-900/85 hover:bg-stone-900 border-white/15 text-white/90"
                : "bg-white/95 hover:bg-white border-black/10 text-stone-800"
            }`}
          >
            <OpenInNewRounded className="!text-[15px]" />
          </a>
          <button
            type="button"
            onClick={handleCopy}
            title={copied ? "Copied link" : "Copy link"}
            aria-label="Copy Google Maps link"
            className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border shadow-sm transition-colors cursor-pointer ${
              isDark
                ? "bg-stone-900/85 hover:bg-stone-900 border-white/15 text-white/90"
                : "bg-white/95 hover:bg-white border-black/10 text-stone-800"
            }`}
          >
            {copied ? (
              <Check className="!text-[15px] text-emerald-600" />
            ) : (
              <ContentCopyOutlined className="!text-[14.5px]" />
            )}
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              title="Remove location"
              aria-label="Remove location"
              className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border shadow-sm transition-colors cursor-pointer ${
                isDark
                  ? "bg-stone-900/85 hover:bg-stone-900 border-white/15 text-white/80 hover:text-rose-300"
                  : "bg-white/95 hover:bg-white border-black/10 text-stone-700 hover:text-rose-600"
              }`}
            >
              <DeleteOutline className="!text-[16px]" />
            </button>
          )}
        </div>
    </div>
  );
};

export default InlineMapCard;
