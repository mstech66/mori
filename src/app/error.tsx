"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import StatusCard from "@/components/ui/StatusCard";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[App ErrorBoundary]", error);
  }, [error]);

  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-16 bg-canvas-light text-stone-900 dark:bg-canvas-dark dark:text-stone-100">
      <StatusCard
        title="Something went wrong"
        description="Your notes and tasks are safely stored locally. Try reloading this view or head back home."
        detail={error.digest ? `Ref: ${error.digest}` : undefined}
      >
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-full bg-stone-900 text-stone-50 dark:bg-stone-100 dark:text-stone-900 px-5 py-2 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
        >
          Try again
        </button>
        <Link
          href="/"
          className="rounded-full border border-stone-300 dark:border-stone-700 px-5 py-2 text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          Go home
        </Link>
      </StatusCard>
    </main>
  );
}
