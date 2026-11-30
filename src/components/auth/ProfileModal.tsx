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
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import GeminiSettingsDialog from "@/components/ai/GeminiSettingsDialog";
import { signOut } from "@/lib/auth-client";
import { countPending } from "@/lib/syncQueue";
import { guestNotes, syncMeta, userNotes } from "@/lib/db";
import { stopCloudSync, syncLocalToCloud } from "@/lib/syncEngine";
import { useAppSelector } from "@/store/Index";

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
      maxWidth="xs"
      fullWidth
      PaperProps={{
        elevation: 0,
        className:
          "!rounded-3xl !p-6 border border-stone-200/80 dark:border-stone-800 !bg-white dark:!bg-stone-900 shadow-2xl",
      }}
    >
      <div className="flex items-start justify-between gap-4 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          {sessionUser.image ? (
            <img
              src={sessionUser.image}
              alt={sessionUser.name}
              className="w-11 h-11 rounded-full object-cover border border-stone-200 dark:border-stone-700 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-full bg-stone-200 dark:bg-stone-800 flex items-center justify-center text-base font-bold text-stone-700 dark:text-stone-200 shrink-0">
              {(sessionUser.name || sessionUser.email || "M")[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-base font-bold text-stone-900 dark:text-stone-100 truncate">
              {sessionUser.name || "Mori User"}
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
              {sessionUser.email}
            </p>
          </div>
        </div>
        <IconButton
          onClick={onClose}
          aria-label="Close profile dialog"
          size="small"
          className="!text-stone-500 hover:!bg-stone-100 dark:hover:!bg-stone-800"
        >
          <Close className="!text-[20px]" />
        </IconButton>
      </div>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Display Name */}
      <form onSubmit={handleSaveName} className="mb-5">
        <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
          Display Name
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            maxLength={80}
            className="flex-1 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/70 px-3 py-2 text-sm text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400 dark:focus:ring-stone-600"
          />
          <button
            type="submit"
            disabled={savingName || !nameInput.trim()}
            className="rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 px-3.5 py-2 text-xs font-semibold hover:bg-stone-800 dark:hover:bg-stone-200 disabled:opacity-50 transition-colors flex items-center gap-1"
          >
            {nameSaved ? <Check className="!text-[16px]" /> : "Save"}
          </button>
        </div>
      </form>

      {/* Stats & Storage */}
      <div className="rounded-2xl bg-stone-100/80 dark:bg-stone-800/60 p-3.5 mb-4 space-y-3">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div>
            <div className="text-base font-bold text-stone-900 dark:text-stone-100">
              {profile?.stats.notes ?? localNotes.length}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Notes
            </div>
          </div>
          <div>
            <div className="text-base font-bold text-stone-900 dark:text-stone-100">
              {profile?.stats.tasks ?? localTasks.length}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Tasks
            </div>
          </div>
          <div>
            <div className="text-base font-bold text-stone-900 dark:text-stone-100">
              {profile?.stats.tags ?? 0}
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Tags
            </div>
          </div>
        </div>

        <div>
          <div className="flex justify-between text-[11px] text-stone-500 dark:text-stone-400 mb-1">
            <span>Image Storage</span>
            <span>
              {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-stone-700 overflow-hidden">
            <div
              className="h-full rounded-full bg-stone-800 dark:bg-stone-200 transition-all"
              style={{ width: `${usagePct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Personal Gemini AI */}
      <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-800/40 px-3.5 py-2.5 mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <AutoAwesome className="!text-[16px]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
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
          className="shrink-0 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 px-3 py-1.5 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors cursor-pointer"
        >
          Configure
        </button>
      </div>

      {guestCount > 0 && (
        <div className="mb-4 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>
            {guestCount} local guest {guestCount === 1 ? "note" : "notes"} found
            on this device.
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
            className="shrink-0 rounded-lg bg-amber-800 dark:bg-amber-200 text-white dark:text-stone-900 px-2.5 py-1 font-medium hover:opacity-90 disabled:opacity-50"
          >
            Sync now
          </button>
        </div>
      )}

      {confirmLogout && (
        <div className="mb-4 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-2">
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
              className="flex-1 rounded-xl border border-stone-300 dark:border-stone-700 py-1.5 font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={executeLogout}
              disabled={busy}
              className="flex-1 rounded-xl bg-amber-600 text-white py-1.5 font-medium"
            >
              Log Out Anyway
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="space-y-2">
        <button
          type="button"
          onClick={handleExportJson}
          className="w-full flex items-center justify-center gap-2 rounded-2xl border border-stone-200 dark:border-stone-700 py-2.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          <DownloadOutlined className="!text-[17px]" />
          <span>Export Notes & Tasks (JSON)</span>
        </button>

        <button
          type="button"
          onClick={handleLogoutClick}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 rounded-2xl bg-stone-100 dark:bg-stone-800 py-2.5 text-xs font-semibold text-stone-800 dark:text-stone-100 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors"
        >
          <LogoutOutlined className="!text-[17px]" />
          <span>Log Out</span>
        </button>

        <button
          type="button"
          onClick={handleDeleteAccount}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 rounded-2xl py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
        >
          <DeleteOutline className="!text-[17px]" />
          <span>
            {confirmDelete
              ? "Click again to permanently delete account"
              : "Delete Account"}
          </span>
        </button>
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
