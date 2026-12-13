"use client";

import React, { useEffect, useState } from "react";
import { Dialog, IconButton } from "@mui/material";
import {
  Close,
  CloudOutlined,
  Google,
  NotificationsNoneOutlined,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { signIn } from "@/lib/auth-client";
import { attachHapticRef, triggerHaptic } from "@/lib/haptics";
import {
  getCurrentPushSubscription,
  isIosDevice,
  isPushSubscribedOnServer,
  isStandalonePwa,
  sendTestPushNotification,
  subscribeToPushNotifications,
  unsubscribeFromPushNotifications,
} from "@/lib/pushClient";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

const AuthModal: React.FC<AuthModalProps> = ({ open, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushTestSent, setPushTestSent] = useState(false);
  const [iosNeedsInstall, setIosNeedsInstall] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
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
  }, [open]);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await signIn.social({
        provider: "google",
        callbackURL: "/",
      });
      if (res?.error) {
        setError(
          res.error.message ||
            "Google sign-in is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reach authentication service."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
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
        <div>
          <div className="flex items-center gap-2 text-stone-500 dark:text-stone-400 text-xs font-medium uppercase tracking-wider mb-1">
            <CloudOutlined className="!text-[15px]" />
            <span>Mori Cloud</span>
          </div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100">
            Sign in to sync
          </h2>
        </div>
        <IconButton
          onClick={onClose}
          aria-label="Close sign-in dialog"
          size="small"
          className="!text-stone-500 hover:!bg-stone-100 dark:hover:!bg-stone-800"
        >
          <Close className="!text-[20px]" />
        </IconButton>
      </div>

      <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed mb-6">
        Sync your notes, tasks, and tags across devices. Your local guest notes
        stay safe on this device and can be imported after signing in.
      </p>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={loading}
        className="w-full flex items-center justify-center gap-2.5 rounded-2xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 hover:bg-stone-800 dark:hover:bg-stone-200 disabled:opacity-60 font-medium text-sm py-3 px-4 transition-colors"
      >
        <Google className="!text-[18px]" />
        <span>{loading ? "Connecting..." : "Continue with Google"}</span>
      </button>

      {/* Guest device push notification switch & test */}
      <div className="mt-4 rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-white dark:bg-stone-700/70 border border-stone-200/70 dark:border-stone-700 text-stone-700 dark:text-stone-200 flex items-center justify-center shrink-0">
            <NotificationsNoneOutlined className="!text-[16px]" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
              Task reminders
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
              {iosNeedsInstall
                ? "Add to Home Screen in Safari first"
                : "Test push notifications on this device"}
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
              className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-stone-700 border border-stone-200/80 dark:border-stone-600 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-600 transition-colors cursor-pointer disabled:opacity-50"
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

      <p className="mt-4 text-center text-[11px] text-stone-400 dark:text-stone-500">
        Guest mode remains available offline without an account.
      </p>
    </Dialog>
  );
};

export default AuthModal;
