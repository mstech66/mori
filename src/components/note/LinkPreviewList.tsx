"use client";

import React, { useState } from "react";
import {
  CloseRounded,
  LinkRounded,
  OpenInNewRounded,
} from "@mui/icons-material";
import { LinkPreviewData, useLinkPreviews } from "@/lib/linkPreview";
import { getLinkDomain } from "@/lib/links";

const REDIRECT_TITLE_RE =
  /^(redirecting|sign\s*in|log\s*in|login|just a moment|attention required|loading)\b/i;

const SSO_HOST_RE =
  /(?:^|\.)(login\.microsoftonline\.com|login\.live\.com|accounts\.google\.com|okta\.com|auth0\.com)$/i;

function extractPathLabel(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname
      .split("/")
      .map((s) => {
        try {
          return decodeURIComponent(s).trim();
        } catch {
          return s.trim();
        }
      })
      .filter(Boolean);
    if (segments.length === 0) return null;
    const last = segments[segments.length - 1];
    // Skip generic single-segment tokens or IDs
    if (!last || last.length < 2) return null;
    return last;
  } catch {
    return null;
  }
}

function getSmartLinkDisplay(
  url: string,
  data?: LinkPreviewData
): {
  title: string;
  description?: string;
  domain: string;
  isSsoRedirect: boolean;
} {
  const originalDomain = getLinkDomain(url);
  const fetchedDomain = data?.domain || originalDomain;
  const fetchedTitle = data?.title?.trim() || "";

  const isSsoRedirect =
    (SSO_HOST_RE.test(fetchedDomain) && !SSO_HOST_RE.test(originalDomain)) ||
    REDIRECT_TITLE_RE.test(fetchedTitle);

  if (isSsoRedirect) {
    const pathLabel = extractPathLabel(url);
    return {
      title: pathLabel || originalDomain,
      description: undefined,
      domain: originalDomain,
      isSsoRedirect: true,
    };
  }

  return {
    title: fetchedTitle || originalDomain,
    description: data?.description,
    domain: fetchedDomain,
    isSsoRedirect: false,
  };
}

interface LinkPreviewListProps {
  urls: string[];
  isDark: boolean;
  variant: "card" | "modal";
  onDismiss?: (url: string) => void;
  rightSlot?: React.ReactNode;
  className?: string;
}

const LinkPreviewThumbnail: React.FC<{
  data?: LinkPreviewData;
  isDark: boolean;
  size: "sm" | "md";
}> = ({ data, isDark, size }) => {
  const [imgErr, setImgErr] = useState(false);
  const [favErr, setFavErr] = useState(false);

  const boxClass =
    size === "sm" ? "w-8 h-8 rounded-lg" : "w-11 h-11 rounded-xl";

  const fallbackBg = isDark
    ? "bg-white/[0.08] text-white/70"
    : "bg-black/[0.06] text-stone-600";

  if (data?.image && !imgErr) {
    return (
      <div
        className={`${boxClass} shrink-0 overflow-hidden ${fallbackBg} border ${
          isDark ? "border-white/10" : "border-black/[0.06]"
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={data.image}
          alt={data.title || data.domain}
          loading="lazy"
          onError={() => setImgErr(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`${boxClass} shrink-0 flex items-center justify-center ${fallbackBg} border ${
        isDark ? "border-white/10" : "border-black/[0.06]"
      }`}
    >
      {data?.favicon && !favErr ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={data.favicon}
          alt=""
          loading="lazy"
          onError={() => setFavErr(true)}
          className={size === "sm" ? "w-4 h-4 rounded-sm" : "w-6 h-6 rounded-sm"}
        />
      ) : (
        <LinkRounded
          className={`${size === "sm" ? "!text-[16px]" : "!text-[20px]"} -rotate-45 opacity-80`}
        />
      )}
    </div>
  );
};

const SmallFavicon: React.FC<{
  favicon?: string;
  forceDefault?: boolean;
}> = ({ favicon, forceDefault = false }) => {
  const [err, setErr] = useState(false);
  if (!favicon || err || forceDefault) return null;

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={favicon}
      alt=""
      loading="lazy"
      onError={() => setErr(true)}
      className="w-3.5 h-3.5 rounded-[3px] shrink-0 object-contain"
    />
  );
};

const LinkPreviewList: React.FC<LinkPreviewListProps> = ({
  urls,
  isDark,
  variant,
  onDismiss,
  rightSlot,
  className = "",
}) => {
  const previews = useLinkPreviews(urls);

  if (urls.length === 0) return null;

  const surfaceClass = isDark
    ? "bg-white/[0.06] hover:bg-white/[0.1] border-white/[0.1] text-white/95"
    : "bg-black/[0.045] hover:bg-black/[0.075] border-black/[0.08] text-stone-800";

  if (variant === "card") {
    const firstUrl = urls[0];
    const extraCount = urls.length - 1;
    const entry = previews[firstUrl];
    const data = entry?.data;
    const domain = data?.domain || getLinkDomain(firstUrl);
    const isLoading = !entry || entry.status === "loading";

    return (
      <div className={`px-2.5 sm:px-3 pt-1.5 pb-0.5 flex-shrink-0 ${className}`}>
        <a
          href={firstUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          title={data?.title ? `${data.title} — ${firstUrl}` : firstUrl}
          className={`group/link relative z-20 flex items-center gap-2 p-1.5 rounded-xl border transition-colors ${surfaceClass}`}
        >
          {isLoading ? (
            <>
              <div
                className={`w-8 h-8 rounded-lg shrink-0 animate-pulse ${
                  isDark ? "bg-white/10" : "bg-black/[0.08]"
                }`}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <div
                  className={`h-2.5 w-3/4 rounded animate-pulse ${
                    isDark ? "bg-white/15" : "bg-black/10"
                  }`}
                />
                <div
                  className={`h-2 w-1/2 rounded animate-pulse ${
                    isDark ? "bg-white/10" : "bg-black/[0.07]"
                  }`}
                />
              </div>
            </>
          ) : (
            <>
              <LinkPreviewThumbnail
                key={data?.image || data?.favicon || firstUrl}
                data={data}
                isDark={isDark}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-semibold leading-tight truncate">
                  {data?.title || domain}
                </div>
                <div
                  className={`text-[10px] leading-tight truncate mt-0.5 ${
                    isDark ? "text-white/55" : "text-stone-600/80"
                  }`}
                >
                  {domain}
                </div>
              </div>
              {extraCount > 0 ? (
                <span
                  className={`shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                    isDark
                      ? "bg-white/15 text-white/85"
                      : "bg-black/[0.07] text-stone-700"
                  }`}
                >
                  +{extraCount}
                </span>
              ) : (
                <OpenInNewRounded
                  className={`!text-[13px] shrink-0 mr-0.5 transition-opacity opacity-40 group-hover/link:opacity-85 ${
                    isDark ? "text-white" : "text-stone-700"
                  }`}
                />
              )}
            </>
          )}
        </a>
      </div>
    );
  }

  // Modal variant: unified 2-column bento grid with consistent cards
  return (
    <div
      className={`grid gap-2 ${
        urls.length > 1 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
      } ${className}`}
    >
      {urls.map((url) => {
        const entry = previews[url];
        const data = entry?.data;
        const isLoading = !entry || entry.status === "loading";
        const smart = getSmartLinkDisplay(url, data);

        return (
          <div
            key={url}
            className={`group/link relative flex items-center gap-2.5 p-2 rounded-2xl border transition-colors ${surfaceClass}`}
          >
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              title={smart.title !== smart.domain ? `${smart.title} — ${url}` : url}
              className="flex items-center gap-2.5 min-w-0 flex-1"
            >
              {isLoading ? (
                <>
                  <div
                    className={`w-11 h-11 rounded-xl shrink-0 animate-pulse ${
                      isDark ? "bg-white/10" : "bg-black/[0.08]"
                    }`}
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div
                      className={`h-3 w-3/4 rounded animate-pulse ${
                        isDark ? "bg-white/15" : "bg-black/10"
                      }`}
                    />
                    <div
                      className={`h-2.5 w-1/2 rounded animate-pulse ${
                        isDark ? "bg-white/10" : "bg-black/[0.07]"
                      }`}
                    />
                  </div>
                </>
              ) : (
                <>
                  <LinkPreviewThumbnail
                    key={data?.image || data?.favicon || url}
                    data={smart.isSsoRedirect ? undefined : data}
                    isDark={isDark}
                    size="md"
                  />
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="text-[12.5px] font-semibold leading-snug truncate">
                      {smart.title}
                    </div>
                    {smart.description && (
                      <div
                        className={`text-[11px] leading-snug line-clamp-1 mt-0.5 ${
                          isDark ? "text-white/70" : "text-stone-600"
                        }`}
                      >
                        {smart.description}
                      </div>
                    )}
                    <div
                      className={`flex items-center gap-1.5 mt-0.5 text-[10.5px] ${
                        isDark ? "text-white/55" : "text-stone-500"
                      }`}
                    >
                      <SmallFavicon
                        key={data?.favicon || url}
                        favicon={data?.favicon}
                        forceDefault={smart.isSsoRedirect}
                      />
                      <span className="truncate">{smart.domain}</span>
                    </div>
                  </div>
                </>
              )}
            </a>
            {onDismiss && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onDismiss(url);
                }}
                aria-label="Remove link preview"
                title="Remove link preview"
                className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center transition-all cursor-pointer opacity-70 sm:opacity-0 sm:group-hover/link:opacity-100 focus:opacity-100 ${
                  isDark
                    ? "hover:bg-white/15 text-white/70 hover:text-white"
                    : "hover:bg-black/[0.08] text-stone-500 hover:text-stone-900"
                }`}
              >
                <CloseRounded className="!text-[14px]" />
              </button>
            )}
            {rightSlot}
          </div>
        );
      })}
    </div>
  );
};

export default LinkPreviewList;
