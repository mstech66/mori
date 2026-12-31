"use client";

import React, { useMemo, useState } from "react";
import { CircularProgress, Drawer } from "@mui/material";
import {
  AutoAwesomeOutlined,
  BookmarkAddOutlined,
  Check,
  Close,
  FlagOutlined,
  MenuBookOutlined,
  NightsStayOutlined,
  RefreshOutlined,
  WbSunnyOutlined,
} from "@mui/icons-material";
import {
  DailyRitualState,
  getLocalDateKey,
  getMoodLabel,
  loadAllRitualEntries,
} from "@/lib/dailyRitual";
import { triggerHaptic } from "@/lib/haptics";
import { useSession } from "@/lib/auth-client";
import { getLocalGeminiConfig } from "@/lib/geminiClient";

interface WeeklyRecapCard {
  title: string;
  lines: string[];
  gentleNote: string;
  generatedAt: string;
}

const WEEKLY_RECAP_CACHE_KEY = "mori:weekly-recap:v1";

function loadCachedWeeklyRecap(): WeeklyRecapCard | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(WEEKLY_RECAP_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WeeklyRecapCard>;
    if (
      typeof parsed.title === "string" &&
      Array.isArray(parsed.lines) &&
      parsed.lines.length > 0 &&
      typeof parsed.gentleNote === "string"
    ) {
      return {
        title: parsed.title,
        lines: parsed.lines.filter((l): l is string => typeof l === "string"),
        gentleNote: parsed.gentleNote,
        generatedAt:
          typeof parsed.generatedAt === "string"
            ? parsed.generatedAt
            : new Date().toISOString(),
      };
    }
  } catch {
    // Ignore cache parse errors
  }
  return null;
}

function persistCachedWeeklyRecap(card: WeeklyRecapCard): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WEEKLY_RECAP_CACHE_KEY, JSON.stringify(card));
  } catch {
    // Ignore quota errors
  }
}

interface JournalDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaveAsNote: (kind: "morning" | "evening", content: string) => void;
}

function formatEntryDate(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "Today";
  const parts = dateKey.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (dateKey === getLocalDateKey(yesterday)) {
    return `Yesterday · ${date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    })}`;
  }
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatRecapTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

const JournalDrawer: React.FC<JournalDrawerProps> = ({
  open,
  onClose,
  onSaveAsNote,
}) => {
  const { data: session } = useSession();
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [recap, setRecap] = useState<WeeklyRecapCard | null>(() =>
    loadCachedWeeklyRecap()
  );
  const [recapLoading, setRecapLoading] = useState(false);
  const [recapError, setRecapError] = useState<string | null>(null);

  const todayKey = useMemo(() => getLocalDateKey(), []);

  const entries = useMemo<DailyRitualState[]>(() => {
    if (!open) return [];
    return loadAllRitualEntries();
  }, [open]);

  const recentWeekEntries = useMemo(() => entries.slice(0, 7), [entries]);

  const handleGenerateRecap = async () => {
    if (recentWeekEntries.length === 0 || recapLoading) return;
    triggerHaptic("light");
    setRecapLoading(true);
    setRecapError(null);

    const isSignedIn = Boolean(session?.user?.id);
    const localCfg = isSignedIn ? null : getLocalGeminiConfig();

    try {
      const response = await fetch("/api/ai/weekly-recap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: recentWeekEntries,
          ...(localCfg?.apiKey
            ? { guestApiKey: localCfg.apiKey, guestModel: localCfg.model }
            : {}),
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        title?: string;
        lines?: string[];
        gentleNote?: string;
        error?: string;
        needsApiKey?: boolean;
        disabled?: boolean;
      };

      if (data.disabled) {
        setRecapError("Turn on Gemini in Settings to create a weekly recap.");
        return;
      }

      if (data.needsApiKey) {
        setRecapError("Add a Gemini API key in Settings to unlock weekly recaps.");
        return;
      }

      if (!response.ok || !data.lines || data.lines.length === 0) {
        setRecapError(data.error || "Could not create a recap right now.");
        return;
      }

      const nextCard: WeeklyRecapCard = {
        title: data.title || "Your week in reflection",
        lines: data.lines,
        gentleNote:
          data.gentleNote || "Carry whatever felt calm into next week.",
        generatedAt: new Date().toISOString(),
      };
      setRecap(nextCard);
      persistCachedWeeklyRecap(nextCard);
      triggerHaptic("success");
    } catch {
      setRecapError("Could not reach Gemini right now. Try again shortly.");
    } finally {
      setRecapLoading(false);
    }
  };

  const handlePromote = (
    dateKey: string,
    kind: "morning" | "evening",
    content: string
  ) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    triggerHaptic("light");
    onSaveAsNote(kind, trimmed);
    const key = `${dateKey}:${kind}`;
    setSavedKey(key);
    window.setTimeout(() => {
      setSavedKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      PaperProps={{
        className:
          "!w-full sm:!w-[420px] !max-w-full !bg-[#fcf9f2] dark:!bg-[#1c1a17] !border-l !border-stone-900/[0.08] dark:!border-white/[0.09] !shadow-2xl",
      }}
    >
      <div className="flex flex-col h-full text-[#2c241d] dark:text-stone-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-5 border-b border-stone-900/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-amber-500/15 text-amber-800 dark:bg-amber-300/15 dark:text-amber-200 shrink-0">
              <MenuBookOutlined className="!text-[18px] block" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[20px] font-display font-medium tracking-[-0.025em] leading-tight text-[#2c241d] dark:text-amber-50">
                Daily log
              </h2>
              <p className="text-[12px] text-[#7a6d5f] dark:text-stone-400 leading-tight mt-0.5">
                Intentions, moods &amp; reflections
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close daily log"
            className="w-10 h-10 rounded-full flex items-center justify-center bg-stone-900/[0.04] border border-stone-900/[0.05] text-stone-600 hover:text-stone-900 hover:bg-stone-900/[0.08] dark:bg-white/[0.06] dark:border-white/[0.07] dark:text-stone-300 dark:hover:text-white dark:hover:bg-white/[0.12] transition-colors cursor-pointer shrink-0"
          >
            <Close className="!text-[18px] block" />
          </button>
        </div>

        {/* Entries List */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {/* Optional Weekly Gemini Recap Postcard */}
          {entries.length > 0 && (
            <section
              aria-label="Weekly recap postcard"
              className="rounded-2xl bg-[linear-gradient(155deg,rgba(255,248,231,0.92)_0%,rgba(246,241,252,0.88)_100%)] dark:bg-[linear-gradient(155deg,rgba(245,158,11,0.1)_0%,rgba(129,140,248,0.1)_100%)] border border-amber-900/[0.09] dark:border-amber-200/[0.12] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-amber-900/80 dark:text-amber-200/85">
                  <AutoAwesomeOutlined className="!text-[15px] block -mt-[1px]" />
                  <span className="leading-none">Weekly postcard</span>
                </span>

                <button
                  type="button"
                  onClick={() => void handleGenerateRecap()}
                  disabled={recapLoading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-medium bg-[#3a2a1d] hover:bg-[#4c3827] text-white dark:bg-amber-200 dark:hover:bg-amber-100 dark:text-[#201d19] subpixel-antialiased transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
                >
                  {recapLoading ? (
                    <>
                      <CircularProgress
                        size={12}
                        thickness={5}
                        color="inherit"
                      />
                      <span className="leading-none">Writing…</span>
                    </>
                  ) : recap ? (
                    <>
                      <RefreshOutlined className="!text-[14px] block -mt-[1px]" />
                      <span className="leading-none">Refresh</span>
                    </>
                  ) : (
                    <span className="leading-none">Create recap</span>
                  )}
                </button>
              </div>

              {recap ? (
                <div className="space-y-2 pt-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-[15px] font-semibold text-[#2c241d] dark:text-amber-50 leading-snug">
                      {recap.title}
                    </h3>
                    <span className="text-[11px] text-[#7a6d5f] dark:text-stone-400 shrink-0">
                      {formatRecapTimestamp(recap.generatedAt)}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {recap.lines.map((line, i) => (
                      <p
                        key={i}
                        className="text-[14px] leading-relaxed text-[#463a2f] dark:text-stone-200"
                      >
                        {line}
                      </p>
                    ))}
                  </div>
                  <p className="text-[13px] italic text-indigo-900/80 dark:text-indigo-200/80 pt-1 border-t border-stone-900/[0.06] dark:border-white/[0.08]">
                    {recap.gentleNote}
                  </p>
                </div>
              ) : (
                <p className="text-[13px] leading-relaxed text-[#6b5d50] dark:text-stone-300/85">
                  A calm 3-line summary of your recent intentions, moods, and wins — only created when you ask.
                </p>
              )}

              {recapError && (
                <p className="text-[12px] text-[#b45309] dark:text-amber-300 leading-relaxed">
                  {recapError}
                </p>
              )}
            </section>
          )}

          {entries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-300/80 dark:border-stone-700/80 bg-white/55 dark:bg-white/[0.03] px-5 py-10 text-center">
              <p className="text-[15px] font-medium text-[#4a3e33] dark:text-stone-200">
                Your daily log is empty for now
              </p>
              <p className="text-[13px] text-[#7d7063] dark:text-stone-400 mt-1.5 leading-relaxed">
                Morning intentions, moods, and evening reflections will gather here quietly over time.
              </p>
            </div>
          ) : (
            entries.map((entry) => {
              const morningMoodLabel = getMoodLabel(entry.morningMood);
              const eveningMoodLabel = getMoodLabel(entry.eveningMood);
              const hasMorning =
                entry.morningDone ||
                Boolean(entry.morningIntention) ||
                Boolean(morningMoodLabel) ||
                Boolean(entry.focusTaskTitle);
              const hasEvening =
                entry.eveningDone ||
                Boolean(entry.eveningReflection) ||
                Boolean(eveningMoodLabel);

              return (
                <article
                  key={entry.dateKey}
                  className="rounded-2xl bg-white/75 dark:bg-white/[0.045] border border-stone-900/[0.07] dark:border-white/[0.08] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[14px] font-semibold text-[#2c241d] dark:text-stone-100 leading-none">
                      {formatEntryDate(entry.dateKey, todayKey)}
                    </h3>
                    <div className="flex items-center gap-1.5">
                      {entry.morningDone && (
                        <span
                          title="Morning check-in completed"
                          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/15 text-amber-700 dark:bg-amber-300/15 dark:text-amber-300"
                        >
                          <WbSunnyOutlined className="!text-[14px] block" />
                        </span>
                      )}
                      {entry.eveningDone && (
                        <span
                          title="Evening wind-down completed"
                          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-indigo-500/15 text-indigo-700 dark:bg-indigo-300/15 dark:text-indigo-300"
                        >
                          <NightsStayOutlined className="!text-[14px] block" />
                        </span>
                      )}
                    </div>
                  </div>

                  {hasMorning && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-baseline gap-2 min-w-0">
                          <span className="text-[12px] font-medium text-amber-800/80 dark:text-amber-200/80">
                            Morning
                          </span>
                          {morningMoodLabel && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/[0.14] text-amber-900 dark:bg-amber-300/[0.16] dark:text-amber-200">
                              {morningMoodLabel}
                            </span>
                          )}
                        </div>
                        {entry.morningIntention && (
                          <button
                            type="button"
                            onClick={() =>
                              handlePromote(
                                entry.dateKey,
                                "morning",
                                entry.morningIntention ?? ""
                              )
                            }
                            className="inline-flex items-center gap-1 text-[12px] font-medium text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 transition-colors cursor-pointer shrink-0"
                          >
                            {savedKey === `${entry.dateKey}:morning` ? (
                              <>
                                <Check className="!text-[14px] block text-emerald-600 dark:text-emerald-400" />
                                <span className="leading-none text-emerald-700 dark:text-emerald-300">
                                  Saved
                                </span>
                              </>
                            ) : (
                              <>
                                <BookmarkAddOutlined className="!text-[14px] block -mt-[1px]" />
                                <span className="leading-none">Save as note</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {entry.focusTaskTitle && (
                        <div className="inline-flex items-center gap-1.5 text-[13px] text-[#5e4e3f] dark:text-amber-100/85">
                          <FlagOutlined className="!text-[14px] block text-amber-600 dark:text-amber-300 shrink-0" />
                          <span className="truncate">
                            Anchor:{" "}
                            <span className="font-medium">
                              {entry.focusTaskTitle}
                            </span>
                          </span>
                        </div>
                      )}

                      {entry.morningIntention && (
                        <p className="text-[14px] leading-relaxed italic text-[#3a2a1d] dark:text-stone-200 border-l-2 border-amber-500/40 pl-3 whitespace-pre-wrap">
                          {entry.morningIntention}
                        </p>
                      )}
                    </div>
                  )}

                  {hasMorning && hasEvening && (
                    <div className="border-t border-stone-900/[0.06] dark:border-white/[0.06]" />
                  )}

                  {hasEvening && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-baseline gap-2 min-w-0">
                          <span className="text-[12px] font-medium text-indigo-800/80 dark:text-indigo-200/80">
                            Evening
                          </span>
                          {eveningMoodLabel && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/[0.14] text-indigo-900 dark:bg-indigo-300/[0.16] dark:text-indigo-200">
                              {eveningMoodLabel}
                            </span>
                          )}
                        </div>
                        {entry.eveningReflection && (
                          <button
                            type="button"
                            onClick={() =>
                              handlePromote(
                                entry.dateKey,
                                "evening",
                                entry.eveningReflection ?? ""
                              )
                            }
                            className="inline-flex items-center gap-1 text-[12px] font-medium text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100 transition-colors cursor-pointer shrink-0"
                          >
                            {savedKey === `${entry.dateKey}:evening` ? (
                              <>
                                <Check className="!text-[14px] block text-emerald-600 dark:text-emerald-400" />
                                <span className="leading-none text-emerald-700 dark:text-emerald-300">
                                  Saved
                                </span>
                              </>
                            ) : (
                              <>
                                <BookmarkAddOutlined className="!text-[14px] block -mt-[1px]" />
                                <span className="leading-none">Save as note</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {entry.eveningReflection && (
                        <p className="text-[14px] leading-relaxed italic text-[#2d2740] dark:text-indigo-50/90 border-l-2 border-indigo-400/45 pl-3 whitespace-pre-wrap">
                          {entry.eveningReflection}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
    </Drawer>
  );
};

export default JournalDrawer;
