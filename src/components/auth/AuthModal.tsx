"use client";

import React, { useState } from "react";
import { Dialog, IconButton } from "@mui/material";
import {
  Close,
  CloudOutlined,
  Google,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { signIn } from "@/lib/auth-client";

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

const AuthModal: React.FC<AuthModalProps> = ({ open, onClose }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await signIn.social({
        provider: "google",
        callbackURL: "/",
      });
      if (res?.error) {
        const status = res.error.status;
        if (res.error.message) {
          setError(res.error.message);
        } else if (typeof status === "number" && status >= 500) {
          setError(
            "Unable to sign in right now due to a server or database error. Please try again later."
          );
        } else if (
          status === 404 ||
          res.error.code === "PROVIDER_NOT_FOUND"
        ) {
          setError(
            "Google sign-in is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to your environment variables."
          );
        } else {
          setError("Unable to sign in with Google. Please try again.");
        }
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
          "!rounded-3xl !p-6 !bg-white/80 dark:!bg-stone-900/80 !bg-none backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/80 dark:border-stone-800 shadow-2xl",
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

      <p className="mt-4 text-center text-[11px] text-stone-400 dark:text-stone-500">
        Guest mode remains available offline without an account.
      </p>
    </Dialog>
  );
};

export default AuthModal;
