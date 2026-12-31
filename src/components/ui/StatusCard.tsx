import React from "react";

interface StatusCardProps {
  title: string;
  description: string;
  detail?: string;
  children?: React.ReactNode;
}

/**
 * Shared centered card for error boundaries, not-found pages, and similar
 * full-screen fallback states.
 */
export default function StatusCard({
  title,
  description,
  detail,
  children,
}: StatusCardProps) {
  return (
    <div className="w-full max-w-md rounded-3xl border border-stone-200/80 dark:border-stone-800 bg-white/80 dark:bg-stone-900/80 p-8 shadow-sm text-center space-y-5">
      <div className="text-2xl font-semibold tracking-tight">mori.</div>
      <div className="space-y-2">
        <h1 className="text-lg font-medium">{title}</h1>
        <p className="text-sm text-stone-600 dark:text-stone-400">
          {description}
        </p>
        {detail && (
          <p className="text-[11px] font-mono text-stone-400 dark:text-stone-500 pt-1">
            {detail}
          </p>
        )}
      </div>
      {children && (
        <div className="flex items-center justify-center gap-3 pt-1">
          {children}
        </div>
      )}
    </div>
  );
}
