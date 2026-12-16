"use client";

import React, { useEffect, useState } from "react";
import { Dialog, IconButton } from "@mui/material";
import {
  AutoAwesome,
  Check,
  Close,
  DeleteOutline,
  KeyOutlined,
} from "@mui/icons-material";
import DialogTransition from "@/components/modal/DialogTransition";
import { useSession } from "@/lib/auth-client";
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODELS,
  getLocalGeminiConfig,
  notifyGeminiConfigChanged,
  saveLocalGeminiConfig,
} from "@/lib/geminiClient";

interface GeminiSettingsDialogProps {
  open: boolean;
  onClose: () => void;
}

const GeminiSettingsDialog: React.FC<GeminiSettingsDialogProps> = ({
  open,
  onClose,
}) => {
  const { data: session } = useSession();
  const isSignedIn = Boolean(session?.user?.id);

  const [prevOpen, setPrevOpen] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [model, setModel] = useState(DEFAULT_GEMINI_MODEL);
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [maskedKey, setMaskedKey] = useState<string | null>(null);
  const [hasPersonalKey, setHasPersonalKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (open && !prevOpen) {
    setPrevOpen(true);
    setError(null);
    setSaved(false);
    setApiKeyInput("");
    if (!isSignedIn) {
      const local = getLocalGeminiConfig();
      setEnabled(local.enabled);
      setModel(local.model);
      setHasPersonalKey(Boolean(local.apiKey));
      setMaskedKey(
        local.apiKey
          ? `${local.apiKey.slice(0, 4)}••••${local.apiKey.slice(-4)}`
          : null
      );
    }
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }

  useEffect(() => {
    if (!open || !isSignedIn) return;

    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/user/profile");
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (data.gemini) {
          setEnabled(Boolean(data.gemini.enabled));
          setModel(data.gemini.model || DEFAULT_GEMINI_MODEL);
          setHasPersonalKey(Boolean(data.gemini.hasPersonalKey));
          setMaskedKey(data.gemini.maskedKey || null);
        }
      } catch {
        // Ignore network errors on load
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, isSignedIn]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      if (!isSignedIn) {
        saveLocalGeminiConfig({
          enabled,
          model,
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        });
        if (apiKeyInput.trim()) {
          const trimmed = apiKeyInput.trim();
          setHasPersonalKey(true);
          setMaskedKey(`${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`);
          setApiKeyInput("");
        }
        setSaved(true);
        setTimeout(() => {
          setSaved(false);
          onClose();
        }, 700);
        return;
      }

      const payload: Record<string, unknown> = {
        geminiEnabled: enabled,
        geminiModel: model,
      };
      if (apiKeyInput.trim()) {
        payload.geminiApiKey = apiKeyInput.trim();
      }

      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to save Gemini settings");
      }

      if (data.gemini) {
        setHasPersonalKey(Boolean(data.gemini.hasPersonalKey));
        setMaskedKey(data.gemini.maskedKey || null);
      }
      setApiKeyInput("");
      notifyGeminiConfigChanged();
      setSaved(true);
      setTimeout(() => {
        setSaved(false);
        onClose();
      }, 700);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save Gemini settings"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setError(null);
    try {
      if (!isSignedIn) {
        saveLocalGeminiConfig({ apiKey: "" });
        setHasPersonalKey(false);
        setMaskedKey(null);
        return;
      }

      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geminiApiKey: null }),
      });
      if (!res.ok) {
        throw new Error("Failed to remove API key");
      }
      setHasPersonalKey(false);
      setMaskedKey(null);
      notifyGeminiConfigChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove API key");
    } finally {
      setSaving(false);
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
          "!rounded-3xl !p-6 !bg-white/78 dark:!bg-stone-900/75 !bg-none backdrop-blur-2xl backdrop-saturate-150 border border-stone-200/80 dark:border-stone-800 shadow-2xl",
      }}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <AutoAwesome className="!text-[19px]" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">
              Personal Gemini AI
            </h2>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              Live tag &amp; title suggestions tailored to your notes &amp; tasks
            </p>
          </div>
        </div>
        <IconButton
          onClick={onClose}
          aria-label="Close Gemini settings"
          size="small"
          className="!text-stone-500 hover:!bg-stone-100 dark:hover:!bg-stone-800"
        >
          <Close className="!text-[20px]" />
        </IconButton>
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        {/* Enable toggle */}
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-stone-100/80 dark:bg-stone-800/60 px-3.5 py-2.5 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">
              Suggest tags while typing
            </div>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Uses only your own notes, tasks, and tag style
            </div>
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 accent-stone-900 dark:accent-stone-100 cursor-pointer"
          />
        </label>

        {/* Model selector */}
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1.5">
            Model
          </label>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/70 px-3 py-2 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-400"
          >
            {GEMINI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {/* API Key */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1">
              <KeyOutlined className="!text-[13px]" />
              <span>Your Gemini API Key</span>
            </label>
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-medium text-amber-700 dark:text-amber-300 hover:underline"
            >
              Get API key
            </a>
          </div>

          {hasPersonalKey && maskedKey && (
            <div className="mb-2 flex items-center justify-between rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-200">
              <span>Saved key: {maskedKey}</span>
              <button
                type="button"
                onClick={handleClearKey}
                disabled={saving}
                className="text-red-600 dark:text-red-400 hover:underline flex items-center gap-0.5 text-[11px] font-medium cursor-pointer"
              >
                <DeleteOutline className="!text-[14px]" />
                <span>Remove</span>
              </button>
            </div>
          )}

          <input
            type="password"
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            placeholder={
              hasPersonalKey
                ? "Enter a new key to replace..."
                : "AIza..."
            }
            autoComplete="off"
            className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/70 px-3 py-2 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-400"
          />
          <p className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400 leading-relaxed">
            {isSignedIn
              ? "Encrypted and stored privately for your account only."
              : "Stored locally in this browser for your guest session."}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-900 px-4 py-2 text-xs font-semibold hover:bg-stone-800 dark:hover:bg-stone-200 disabled:opacity-50 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            {saved ? (
              <>
                <Check className="!text-[15px]" />
                <span>Saved</span>
              </>
            ) : saving ? (
              <span>Saving...</span>
            ) : (
              <span>Save settings</span>
            )}
          </button>
        </div>
      </form>
    </Dialog>
  );
};

export default GeminiSettingsDialog;
