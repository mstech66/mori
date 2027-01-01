"use client";

import React, { useSyncExternalStore, useState, useEffect, useRef } from "react";
import {
  DarkModeOutlined,
  KeyboardVoiceRounded,
  LightModeOutlined,
  PersonOutline,
} from "@mui/icons-material";
import { MORI_VOICE_CAPTURE_EVENT } from "@/lib/shortcuts";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { themeActions } from "@/store/Theme";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import {
  getCachedUserSnapshot,
  getServerCachedUserSnapshot,
  setCachedUserDisplay,
  subscribeCachedUser,
  useSession,
} from "@/lib/auth-client";
import { MORI_SYNC_STATUS_EVENT, SyncStatus } from "@/lib/syncEngine";
import AuthModal from "@/components/auth/AuthModal";
import ProfileModal from "@/components/auth/ProfileModal";
import UserAvatar from "@/components/auth/UserAvatar";
import { ActiveTab } from "@/store/View";
import SegmentedSwitch from "./SegmentedSwitch";

const emptySubscribe = () => () => {};
const subscribeOnlineStatus = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};
const getOnlineSnapshot = () => navigator.onLine;
const getServerOnlineSnapshot = () => true;

interface NavProps {
  initialTab?: ActiveTab;
}

const Nav: React.FC<NavProps> = ({ initialTab }) => {
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const dispatch = useAppDispatch();
  const isDarkMode = useAppSelector((state) => state.theme.isDarkMode);
  const storeActiveTab = useAppSelector((state) => state.view.activeTab);
  const activeTab = mounted ? storeActiveTab : initialTab ?? storeActiveTab;
  const { data: session, isPending: sessionPending } = useSession();
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const cachedUser = useSyncExternalStore(
    subscribeCachedUser,
    getCachedUserSnapshot,
    getServerCachedUserSnapshot
  );

  // Persist non-sensitive display info so cold launches show the real avatar
  // immediately instead of blinking a pulsing skeleton while session resolves.
  useEffect(() => {
    if (session?.user) {
      setCachedUserDisplay({
        name: session.user.name,
        email: session.user.email,
        image: session.user.image,
      });
    } else if (!sessionPending) {
      setCachedUserDisplay(null);
    }
  }, [session?.user, sessionPending]);

  const displayedUser = session?.user ?? (sessionPending ? cachedUser : null);

  const [syncPill, setSyncPill] = useState<{
    phase: "hidden" | "entering" | "open" | "closing";
    label: string;
    tone: "syncing" | "synced" | "local" | "error";
  }>({ phase: "hidden", label: "", tone: "local" });
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);
  const initialShownRef = useRef(false);

  const openPill = (
    label: string,
    tone: "syncing" | "synced" | "local" | "error",
    autoCloseMs?: number
  ) => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    setSyncPill((prev) => {
      if (prev.phase === "open") {
        return { phase: "open", label, tone };
      }
      return { phase: "entering", label, tone };
    });

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        setSyncPill((prev) =>
          prev.phase === "hidden" ? prev : { ...prev, phase: "open" }
        );
      });
    });

    if (autoCloseMs !== undefined) {
      hideTimerRef.current = setTimeout(() => {
        setSyncPill((prev) =>
          prev.phase === "hidden" ? prev : { ...prev, phase: "closing" }
        );
        unmountTimerRef.current = setTimeout(() => {
          setSyncPill((prev) => ({ ...prev, phase: "hidden" }));
        }, 360);
      }, autoCloseMs);
    }
  };

  useEffect(() => {
    const handleSyncStatus = (e: Event) => {
      const status = (e as CustomEvent<{ status: SyncStatus }>).detail?.status;
      if (!status || status === "idle") {
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
        setSyncPill((prev) =>
          prev.phase === "hidden" ? prev : { ...prev, phase: "closing" }
        );
        unmountTimerRef.current = setTimeout(() => {
          setSyncPill((prev) => ({ ...prev, phase: "hidden" }));
        }, 360);
        return;
      }

      if (status === "syncing") {
        initialShownRef.current = true;
        openPill("Syncing", "syncing");
      } else if (status === "synced") {
        initialShownRef.current = true;
        openPill("Synced", "synced", 1800);
      } else if (status === "error") {
        initialShownRef.current = true;
        openPill("Sync failed", "error", 3000);
      }
    };

    window.addEventListener(MORI_SYNC_STATUS_EVENT, handleSyncStatus);
    return () => {
      window.removeEventListener(MORI_SYNC_STATUS_EVENT, handleSyncStatus);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (unmountTimerRef.current) clearTimeout(unmountTimerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Show a brief initial pill on load for guest mode (or if already signed in before event)
  useEffect(() => {
    if (!mounted || sessionPending || initialShownRef.current) return;
    initialShownRef.current = true;

    const timer = setTimeout(() => {
      if (session?.user) {
        openPill("Synced", "synced", 1800);
      } else {
        openPill("Local", "local", 1800);
      }
    }, 80);

    return () => clearTimeout(timer);
  }, [mounted, sessionPending, session?.user]);


  return (
    <nav className="relative w-full max-w-[1280px] mx-auto px-5 sm:px-6 lg:px-8 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4 sm:py-5 flex items-center justify-between gap-3 sm:gap-2">
      <span className="inline-flex items-center h-9 font-google-sans text-xl sm:text-2xl font-semibold leading-none tracking-[-0.03em] text-[var(--mori-text)] select-none shrink-0">
        mori.
      </span>

      {/* Home, Tasks & Notes navigation (floating bar on mobile, centred inline pill on sm+) */}
      <SegmentedSwitch
        initialTab={initialTab}
        className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] inset-x-0 mx-auto w-fit max-w-[calc(100vw-24px)] z-40 sm:absolute sm:bottom-auto sm:left-1/2 sm:-translate-x-1/2 sm:inset-x-auto sm:mx-0"
      />

      <div className="relative flex items-center gap-2 sm:gap-2.5 shrink-0">
        {mounted &&
          (!isOnline ||
            (syncPill.phase !== "hidden" &&
              (syncPill.tone === "syncing" || syncPill.tone === "error"))) && (
            <span
              role="status"
              aria-live="polite"
              aria-label={
                !isOnline
                  ? "Offline — saved locally"
                  : syncPill.tone === "error"
                  ? "Sync failed — saved locally"
                  : "Syncing"
              }
              title={
                !isOnline
                  ? "Offline — saved locally"
                  : syncPill.tone === "error"
                  ? "Sync failed — saved locally"
                  : "Syncing..."
              }
              className="sm:hidden relative flex h-2.5 w-2.5 items-center justify-center shrink-0"
            >
              {isOnline && syncPill.tone === "syncing" && (
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
              )}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  !isOnline
                    ? "bg-amber-500"
                    : syncPill.tone === "error"
                    ? "bg-rose-500"
                    : "bg-emerald-500"
                }`}
              />
            </span>
          )}
        {mounted && syncPill.phase !== "hidden" && (
          <span
            aria-live="polite"
            title={
              syncPill.tone === "local"
                ? "Guest mode — saved locally in IndexedDB"
                : syncPill.tone === "syncing"
                ? "Syncing notes and tasks..."
                : syncPill.tone === "error"
                ? "Cloud sync failed — changes saved locally"
                : "All notes and tasks synced"
            }
            className={`hidden sm:inline-flex sm:absolute sm:right-full sm:mr-2.5 items-center rounded-full text-[11px] font-medium select-none overflow-hidden whitespace-nowrap transition-[max-width,padding,opacity,transform,border-color] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] origin-right ${
              syncPill.phase === "open"
                ? "mori-glass-pill max-w-[140px] px-3 py-1.5 gap-1.5 opacity-100 scale-100 text-[var(--mori-text-muted)]"
                : "max-w-0 px-0 py-1 gap-0 opacity-0 scale-75 border border-transparent bg-transparent text-[var(--mori-text-muted)] pointer-events-none"
            }`}
          >
            <span className="relative flex h-2 w-2 shrink-0 items-center justify-center">
              {syncPill.tone === "syncing" && (
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
              )}
              <span
                className={`relative inline-flex h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
                  syncPill.tone === "synced" || syncPill.tone === "syncing"
                    ? "bg-emerald-500"
                    : syncPill.tone === "error"
                    ? "bg-red-500"
                    : "bg-stone-400 dark:bg-stone-500"
                }`}
              />
            </span>
            {syncPill.tone === "syncing" || syncPill.tone === "synced" ? (
              <span className="inline-grid items-center overflow-hidden">
                <span
                  aria-hidden={syncPill.tone !== "syncing"}
                  className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    syncPill.tone === "syncing"
                      ? "opacity-100 translate-y-0 blur-0"
                      : "opacity-0 -translate-y-2 blur-[1px] pointer-events-none"
                  }`}
                >
                  Syncing
                </span>
                <span
                  aria-hidden={syncPill.tone !== "synced"}
                  className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    syncPill.tone === "synced"
                      ? "opacity-100 translate-y-0 blur-0"
                      : "opacity-0 translate-y-2 blur-[1px] pointer-events-none"
                  }`}
                >
                  Synced
                </span>
              </span>
            ) : (
              <span>{syncPill.label}</span>
            )}
          </span>
        )}

        {mounted && activeTab !== "home" && (
          <button
            ref={attachHapticRef}
            type="button"
            onClick={() => {
              triggerHaptic("light");
              window.dispatchEvent(new CustomEvent(MORI_VOICE_CAPTURE_EVENT));
            }}
            aria-label="Voice capture (V)"
            title="Voice capture — speak to create a note or tasks (V)"
            className="w-9 h-9 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] text-[var(--mori-text)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] flex items-center justify-center transition-colors cursor-pointer select-none mori-home-focus-ring"
          >
            <KeyboardVoiceRounded className="!text-[18px]" />
          </button>
        )}

        {mounted && (
          <button
            ref={attachHapticRef}
            type="button"
            onClick={() => {
              triggerHaptic("light");
              dispatch(themeActions.setThemeMode(isDarkMode ? "light" : "dark"));
            }}
            aria-label={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
            title={isDarkMode ? "Switch to light mode" : "Switch to dark mode"}
            className="relative w-9 h-9 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] text-[var(--mori-text)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] flex items-center justify-center transition-colors cursor-pointer select-none mori-home-focus-ring"
          >
            <LightModeOutlined
              className={`!text-[18px] absolute transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isDarkMode
                  ? "opacity-100 rotate-0 scale-100"
                  : "opacity-0 -rotate-90 scale-75 pointer-events-none"
              }`}
            />
            <DarkModeOutlined
              className={`!text-[18px] absolute transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                !isDarkMode
                  ? "opacity-100 rotate-0 scale-100"
                  : "opacity-0 rotate-90 scale-75 pointer-events-none"
              }`}
            />
          </button>
        )}

        {mounted &&
          (displayedUser ? (
            <button
              type="button"
              onClick={() => {
                if (session?.user) setProfileOpen(true);
              }}
              aria-label="Open user profile"
              className="w-9 h-9 rounded-full overflow-hidden bg-[var(--mori-surface)] border border-[var(--mori-border)] hover:border-[var(--mori-border-strong)] flex items-center justify-center text-xs font-bold text-[var(--mori-text)] transition-colors cursor-pointer mori-home-focus-ring"
            >
              <UserAvatar
                src={displayedUser.image}
                name={displayedUser.name}
                email={displayedUser.email}
              />
            </button>
          ) : sessionPending ? (
            <div
              aria-hidden="true"
              className="w-9 h-9 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)]"
            />
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              aria-label="Sign in"
              title="Sign in"
              className="w-9 h-9 rounded-full bg-[var(--mori-surface)] border border-[var(--mori-border)] text-[var(--mori-text)] hover:bg-[var(--mori-surface-subtle)] hover:border-[var(--mori-border-strong)] flex items-center justify-center transition-colors cursor-pointer mori-home-focus-ring"
            >
              <PersonOutline className="!text-[18px]" />
            </button>
          ))}
      </div>

        <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
        {session?.user && (
          <ProfileModal
            open={profileOpen}
            onClose={() => setProfileOpen(false)}
            sessionUser={session.user}
          />
        )}
    </nav>
  );
};

export default Nav;
