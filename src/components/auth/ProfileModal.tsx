"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, IconButton } from "@mui/material";
import {
  Close,
  LogoutOutlined,
  DownloadOutlined,
  DeleteOutline,
  Check,
  WarningAmberOutlined,
  AutoAwesome,
  LightModeOutlined,
  DarkModeOutlined,
  ContrastOutlined,
  OpenInFull,
  VibrationOutlined,
  StickyNote2Outlined,
  CheckCircleOutlineRounded,
  LocalOfferOutlined,
  EditOutlined,
  NotificationsNoneOutlined,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import GeminiSettingsDialog from "@/components/ai/GeminiSettingsDialog";
import { signOut } from "@/lib/auth-client";
import { countPending } from "@/lib/syncQueue";
import { guestNotes, syncMeta, userNotes } from "@/lib/db";
import { stopCloudSync, syncLocalToCloud } from "@/lib/syncEngine";
import { useAppDispatch, useAppSelector } from "@/store/Index";
import { modalActions } from "@/store/Modal";
import { themeActions, ThemeMode } from "@/store/Theme";
import {
  attachHapticRef,
  triggerHaptic,
  useHapticsPreference,
} from "@/lib/haptics";
import {
  getCurrentPushSubscription,
  isIosDevice,
  isPushSubscribedOnServer,
  isStandalonePwa,
  sendTestPushNotification,
  subscribeToPushNotifications,
  unsubscribeFromPushNotifications,
} from "@/lib/pushClient";

interface ProfileData {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
    emailVerified: boolean;
    createdAt: string;
  };
  stats: {
    notes: number;
    tasks: number;
    tags: number;
    storageUsedBytes: number;
    storageQuotaBytes: number;
  };
  gemini?: {
    enabled: boolean;
    model: string;
    hasPersonalKey: boolean;
    maskedKey: string | null;
    hasServerFallback: boolean;
  };
}

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  sessionUser: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  };
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  onClose,
  sessionUser,
}) => {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const themeMode = useAppSelector((s) => s.theme.mode);
  const alwaysOpenFullscreen = useAppSelector(
    (s) => s.modal.alwaysOpenFullscreen
  );
  const [hapticsEnabled, setHapticsEnabled] = useHapticsPreference();
  const localNotes = useAppSelector((s) => s.notes.notes);
  const localTasks = useAppSelector((s) => s.tasks.tasks);

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [nameInput, setNameInput] = useState(sessionUser.name || "");
  const [savingName, setSavingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);
  const [guestCount, setGuestCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geminiDialogOpen, setGeminiDialogOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTestSent, setPushTestSent] = useState(false);
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    void (async () => {
      try {
        const [gNotes, pending] = await Promise.all([
          guestNotes.getAll(),
          countPending(sessionUser.id),
        ]);
        if (!cancelled) {
          setGuestCount(gNotes.length);
          setPendingCount(pending);
        }
      } catch {}

      try {
        const res = await fetch("/api/user/profile");
        if (res.ok && !cancelled) {
          const data: ProfileData = await res.json();
          setProfile(data);
          setNameInput(data.user.name || "");
        }
      } catch {}

      try {
        setIosNeedsInstall(isIosDevice() && !isStandalonePwa());
        const sub = await getCurrentPushSubscription();
        const synced = sub ? await isPushSubscribedOnServer(sub.endpoint) : false;
        if (!cancelled) {
          setPushEnabled(Boolean(sub && synced));
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [open, sessionUser.id]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    setSavingName(true);
    setError(null);
    try {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to update name");
      }
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update name");
    } finally {
      setSavingName(false);
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      user: { email: sessionUser.email, name: nameInput },
      notes: localNotes,
      tasks: localTasks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mori-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const executeLogout = async () => {
    setBusy(true);
    try {
      stopCloudSync();
      await Promise.all([
        userNotes.clearForUser(sessionUser.id),
        syncMeta.clearForUser(sessionUser.id),
      ]);
      await signOut();
      onClose();
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign out");
      setBusy(false);
    }
  };

  const handleLogoutClick = async () => {
    const pending = await countPending(sessionUser.id).catch(() => 0);
    setPendingCount(pending);
    if (pending > 0 && !confirmLogout) {
      setConfirmLogout(true);
      return;
    }
    await executeLogout();
  };

  const handleDeleteAccount = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/user/profile", { method: "DELETE" });
      if (!res.ok) {
        throw new Error("Failed to delete account");
      }
      await Promise.all([
        userNotes.clearForUser(sessionUser.id),
        syncMeta.clearForUser(sessionUser.id),
      ]);
      await signOut();
      onClose();
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete account");
      setBusy(false);
    }
  };

  const usedBytes = profile?.stats.storageUsedBytes ?? 0;
  const quotaBytes = profile?.stats.storageQuotaBytes ?? 100 * 1024 * 1024;
  const usagePct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));

  return (
    <>
    <Dialog
      open={open}
      onClose={onClose}
      TransitionComponent={DialogTransition}
      scroll="paper"
      maxWidth="sm"
      fullWidth
      PaperProps={{
        elevation: 0,
        className:
          "!rounded-[28px] !p-0 !max-w-[460px] !overflow-hidden flex flex-col !max-h-[calc(100dvh-2rem)] border border-stone-200/80 dark:border-stone-800 !bg-[#f9f9f5] dark:!bg-stone-900 shadow-2xl",
      }}
    >
      <div className="relative overflow-y-auto mori-scrollbar p-5 sm:p-6">
      <IconButton
        onClick={onClose}
        aria-label="Close profile dialog"
        size="small"
        className="!absolute top-4 right-4 sm:top-5 sm:right-5 !text-stone-500 hover:!bg-stone-200/60 dark:hover:!bg-stone-800 !rounded-xl shrink-0 z-10"
      >
        <Close className="!text-[20px]" />
      </IconButton>

      {/* Header */}
      <div className="flex flex-col items-center text-center sm:flex-row sm:items-center sm:text-left gap-2.5 sm:gap-3.5 sm:pr-10 mb-5">
        {sessionUser.image ? (
          <img
            src={sessionUser.image}
            alt={sessionUser.name}
            className="w-14 h-14 rounded-full object-cover ring-2 ring-white dark:ring-stone-800 shadow-sm shrink-0"
          />
        ) : (
          <div className="w-14 h-14 rounded-full bg-[#fbe89d] dark:bg-stone-800 flex items-center justify-center text-lg font-bold text-stone-900 dark:text-stone-100 ring-2 ring-white dark:ring-stone-800 shadow-sm shrink-0">
            {(sessionUser.name || sessionUser.email || "M")[0].toUpperCase()}
          </div>
        )}
        <div className="min-w-0 w-full sm:flex-1">
          {editingName ? (
            <form
              onSubmit={async (e) => {
                await handleSaveName(e);
                setEditingName(false);
              }}
              className="flex items-center gap-1.5 w-full max-w-[280px] sm:max-w-none mx-auto sm:mx-0"
            >
              <input
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setNameInput(profile?.user.name || sessionUser.name || "");
                    setEditingName(false);
                  }
                }}
                placeholder="Display name"
                maxLength={80}
                autoFocus
                className="min-w-0 flex-1 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-800 px-3 py-1.5 text-sm font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400/60"
              />
              <button
                type="submit"
                disabled={savingName || !nameInput.trim()}
                aria-label="Save display name"
                title="Save"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 transition-opacity"
              >
                <Check className="!text-[16px]" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setNameInput(profile?.user.name || sessionUser.name || "");
                  setEditingName(false);
                }}
                aria-label="Cancel editing"
                title="Cancel"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0 transition-colors"
              >
                <Close className="!text-[16px]" />
              </button>
            </form>
          ) : (
            <div className="flex items-center justify-center sm:justify-start gap-1.5 min-w-0">
              <span aria-hidden="true" className="w-6 shrink-0 sm:hidden" />
              <h2 className="text-[17px] font-bold leading-tight tracking-tight text-stone-900 dark:text-stone-100 truncate">
                {nameInput || sessionUser.name || "mori. User"}
              </h2>
              <button
                type="button"
                onClick={() => setEditingName(true)}
                aria-label="Edit display name"
                title="Edit display name"
                className="inline-flex items-center justify-center w-6 h-6 rounded-full text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
              >
                <EditOutlined className="!text-[14px]" />
              </button>
            </div>
          )}
          <p className="text-xs text-stone-500 dark:text-stone-400 truncate mt-0.5">
            {sessionUser.email}
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Bento Stats & Storage */}
      <div className="mb-4 space-y-2">
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-2xl bg-[#fbe89d]/75 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-900/40 px-3 py-3 text-center flex flex-col items-center">
            <StickyNote2Outlined className="!text-[20px] text-stone-700/75 dark:text-amber-300/80 mb-1" />
            <div className="text-base font-extrabold tracking-tight text-stone-900 dark:text-amber-100 leading-none">
              {profile?.stats.notes ?? localNotes.length}
            </div>
            <div className="text-[11px] font-medium text-stone-700/85 dark:text-amber-300/85 mt-1 leading-none">
              Notes
            </div>
          </div>
          <div className="rounded-2xl bg-[#cbe5fa]/75 dark:bg-sky-950/40 border border-sky-200/60 dark:border-sky-900/40 px-3 py-3 text-center flex flex-col items-center">
            <CheckCircleOutlineRounded className="!text-[20px] text-stone-700/75 dark:text-sky-300/80 mb-1" />
            <div className="text-base font-extrabold tracking-tight text-stone-900 dark:text-sky-100 leading-none">
              {profile?.stats.tasks ?? localTasks.length}
            </div>
            <div className="text-[11px] font-medium text-stone-700/85 dark:text-sky-300/85 mt-1 leading-none">
              Tasks
            </div>
          </div>
          <div className="rounded-2xl bg-[#c4f99b]/70 dark:bg-emerald-950/40 border border-emerald-200/60 dark:border-emerald-900/40 px-3 py-3 text-center flex flex-col items-center">
            <LocalOfferOutlined className="!text-[20px] text-stone-700/75 dark:text-emerald-300/80 mb-1" />
            <div className="text-base font-extrabold tracking-tight text-stone-900 dark:text-emerald-100 leading-none">
              {profile?.stats.tags ?? 0}
            </div>
            <div className="text-[11px] font-medium text-stone-700/85 dark:text-emerald-300/85 mt-1 leading-none">
              Tags
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-stone-800/50 border border-stone-200/70 dark:border-stone-800 px-3.5 py-2.5">
          <div className="flex justify-between text-xs font-medium text-stone-600 dark:text-stone-400 mb-1.5">
            <span>Image Storage</span>
            <span>
              {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-stone-100 dark:bg-stone-700 overflow-hidden">
            <div
              className="h-full rounded-full bg-stone-900 dark:bg-stone-200 transition-all duration-300"
              style={{ width: `${usagePct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Appearance Theme Cards */}
      <div className="mb-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5 px-0.5">
          Appearance
        </div>
        <div
          role="radiogroup"
          aria-label="Theme preference"
          className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-stone-100/90 dark:bg-stone-800/70 border border-stone-200/70 dark:border-stone-800"
        >
          {(
            [
              { id: "light", label: "Light", Icon: LightModeOutlined },
              { id: "dark", label: "Dark", Icon: DarkModeOutlined },
              { id: "system", label: "System", Icon: ContrastOutlined },
            ] as {
              id: ThemeMode;
              label: string;
              Icon: React.ElementType;
            }[]
          ).map(({ id, label, Icon }) => {
            const active = themeMode === id;
            return (
              <button
                key={id}
                ref={attachHapticRef}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  triggerHaptic("light");
                  dispatch(themeActions.setThemeMode(id));
                }}
                className={`h-9 rounded-xl flex items-center justify-center gap-1.5 text-[13px] transition-all cursor-pointer select-none ${
                  active
                    ? "bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.4)]"
                    : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 font-medium"
                }`}
              >
                <Icon className="!text-[16px]" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Preferences Card */}
      <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-stone-800/50 divide-y divide-stone-200/70 dark:divide-stone-800 mb-4">
        {/* Always open notes in full screen */}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-stone-100 dark:bg-stone-700/70 text-stone-700 dark:text-stone-200 flex items-center justify-center shrink-0">
              <OpenInFull className="!text-[16px]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                Full-screen notes
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                Always open notes in expanded view
              </div>
            </div>
          </div>
          <button
            ref={attachHapticRef}
            type="button"
            role="switch"
            aria-checked={alwaysOpenFullscreen}
            aria-label="Always open notes in full screen"
            onClick={() => {
              triggerHaptic("light");
              dispatch(modalActions.setAlwaysOpenFullscreen(!alwaysOpenFullscreen));
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-stone-400/60 dark:focus:ring-stone-500 ${
              alwaysOpenFullscreen
                ? "bg-stone-900 dark:bg-stone-100"
                : "bg-stone-200 dark:bg-stone-700"
            }`}
          >
            <span
              style={{
                transform: alwaysOpenFullscreen
                  ? "translateX(20px)"
                  : "translateX(0px)",
              }}
              className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow-sm transition-transform duration-200 ease-in-out ${
                alwaysOpenFullscreen
                  ? "bg-white dark:bg-stone-900"
                  : "bg-white dark:bg-stone-300"
              }`}
            />
          </button>
        </div>

        {/* Haptic feedback */}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-stone-100 dark:bg-stone-700/70 text-stone-700 dark:text-stone-200 flex items-center justify-center shrink-0">
              <VibrationOutlined className="!text-[16px]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                Haptic feedback
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                Tactile taps on supported mobile browsers
              </div>
            </div>
          </div>
          <button
            ref={attachHapticRef}
            type="button"
            role="switch"
            aria-checked={hapticsEnabled}
            aria-label="Enable haptic feedback"
            onClick={() => {
              const next = !hapticsEnabled;
              setHapticsEnabled(next);
              if (next) triggerHaptic("light");
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-stone-400/60 dark:focus:ring-stone-500 ${
              hapticsEnabled
                ? "bg-stone-900 dark:bg-stone-100"
                : "bg-stone-200 dark:bg-stone-700"
            }`}
          >
            <span
              style={{
                transform: hapticsEnabled
                  ? "translateX(20px)"
                  : "translateX(0px)",
              }}
              className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow-sm transition-transform duration-200 ease-in-out ${
                hapticsEnabled
                  ? "bg-white dark:bg-stone-900"
                  : "bg-white dark:bg-stone-300"
              }`}
            />
          </button>
        </div>

        {/* Task Reminders (Web Push) */}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-stone-100 dark:bg-stone-700/70 text-stone-700 dark:text-stone-200 flex items-center justify-center shrink-0">
              <NotificationsNoneOutlined className="!text-[16px]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                Task reminders
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                {iosNeedsInstall
                  ? "Add to Home Screen in Safari first"
                  : "Push notifications on this device"}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pushEnabled && (
              <button
                ref={attachHapticRef}
                type="button"
                disabled={pushBusy}
                onClick={async () => {
                  triggerHaptic("light");
                  setPushBusy(true);
                  setError(null);
                  const res = await sendTestPushNotification();
                  setPushBusy(false);
                  if (!res.ok) {
                    setError(res.error || "Failed to send test notification");
                  } else {
                    setPushTestSent(true);
                    setTimeout(() => setPushTestSent(false), 2500);
                  }
                }}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                {pushTestSent ? "Sent!" : "Test"}
              </button>
            )}
            <button
              ref={attachHapticRef}
              type="button"
              role="switch"
              aria-checked={pushEnabled}
              aria-label="Enable task reminder notifications"
              disabled={pushBusy}
              onClick={async () => {
                triggerHaptic("light");
                setPushBusy(true);
                setError(null);
                if (pushEnabled) {
                  const res = await unsubscribeFromPushNotifications();
                  if (res.ok) {
                    setPushEnabled(false);
                  } else {
                    setError(res.error || "Failed to disable notifications");
                  }
                } else {
                  const res = await subscribeToPushNotifications();
                  if (res.ok) {
                    setPushEnabled(true);
                  } else {
                    setError(res.error || "Failed to enable notifications");
                  }
                }
                setPushBusy(false);
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-stone-400/60 dark:focus:ring-stone-500 disabled:opacity-50 ${
                pushEnabled
                  ? "bg-stone-900 dark:bg-stone-100"
                  : "bg-stone-200 dark:bg-stone-700"
              }`}
            >
              <span
                style={{
                  transform: pushEnabled
                    ? "translateX(20px)"
                    : "translateX(0px)",
                }}
                className={`pointer-events-none inline-block h-5 w-5 rounded-full shadow-sm transition-transform duration-200 ease-in-out ${
                  pushEnabled
                    ? "bg-white dark:bg-stone-900"
                    : "bg-white dark:bg-stone-300"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Personal Gemini AI */}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#dec8fa]/70 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 flex items-center justify-center shrink-0">
              <AutoAwesome className="!text-[16px]" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                Personal Gemini AI
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                {profile?.gemini
                  ? !profile.gemini.enabled
                    ? "Paused"
                    : profile.gemini.hasPersonalKey
                    ? `Personal key (${profile.gemini.maskedKey})`
                    : profile.gemini.hasServerFallback
                    ? "Enabled (default key)"
                    : "Add your API key for live tags"
                  : "Live tag suggestions"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGeminiDialogOpen(true)}
            className="shrink-0 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800 px-3 py-1.5 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors cursor-pointer"
          >
            Configure
          </button>
        </div>
      </div>

      {guestCount > 0 && (
        <div className="mb-4 rounded-2xl border border-amber-200/90 dark:border-amber-900/50 bg-[#fbe89d]/55 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-stone-800 dark:text-amber-200 flex items-center justify-between gap-2">
          <span className="font-medium">
            {guestCount} local guest {guestCount === 1 ? "note" : "notes"} on
            this device
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const gNotes = await guestNotes.getAll();
                await syncLocalToCloud(gNotes, localTasks);
                setGuestCount(0);
                const res = await fetch("/api/user/profile");
                if (res.ok) {
                  setProfile((await res.json()) as ProfileData);
                }
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : "Failed to sync notes"
                );
              } finally {
                setBusy(false);
              }
            }}
            className="shrink-0 rounded-xl bg-stone-900 dark:bg-amber-200 text-white dark:text-stone-900 px-3 py-1.5 text-[11px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            Sync now
          </button>
        </div>
      )}

      {confirmLogout && (
        <div className="mb-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 space-y-2">
          <div className="flex items-center gap-1.5 font-semibold">
            <WarningAmberOutlined className="!text-[16px]" />
            <span>
              {pendingCount} unsynced{" "}
              {pendingCount === 1 ? "change" : "changes"} on this device
            </span>
          </div>
          <p>Logging out may lose unsynced edits on this device.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmLogout(false)}
              className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 py-1.5 font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={executeLogout}
              disabled={busy}
              className="flex-1 rounded-xl bg-amber-600 text-white py-1.5 font-medium cursor-pointer"
            >
              Log Out Anyway
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="space-y-2.5 pt-1">
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center justify-center gap-2 rounded-2xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800/60 py-2.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <DownloadOutlined className="!text-[16px]" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={handleLogoutClick}
            disabled={busy}
            className="flex items-center justify-center gap-2 rounded-2xl bg-stone-200/75 dark:bg-stone-800 py-2.5 text-xs font-semibold text-stone-800 dark:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors cursor-pointer"
          >
            <LogoutOutlined className="!text-[16px]" />
            <span>Log Out</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleDeleteAccount}
          disabled={busy}
          className="w-full flex items-center justify-center gap-1.5 rounded-2xl border border-red-200/80 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-100/80 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
        >
          <DeleteOutline className="!text-[16px]" />
          <span>
            {confirmDelete
              ? "Click again to permanently delete account"
              : "Delete Account"}
          </span>
        </button>
      </div>
      </div>
    </Dialog>

    <GeminiSettingsDialog
      open={geminiDialogOpen}
      onClose={() => {
        setGeminiDialogOpen(false);
        void (async () => {
          try {
            const res = await fetch("/api/user/profile");
            if (res.ok) {
              setProfile((await res.json()) as ProfileData);
            }
          } catch {}
        })();
      }}
    />
    </>
  );
};

export default ProfileModal;
