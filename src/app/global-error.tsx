"use client";

import React, { useEffect } from "react";
import StatusCard from "@/components/ui/StatusCard";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[GlobalError]", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen flex items-center justify-center px-6 py-16 bg-canvas-light text-stone-900 dark:bg-canvas-dark dark:text-stone-100 antialiased">
        <StatusCard
          title="Unexpected error"
          description="Something interrupted the app shell. Reloading usually clears it right up."
          detail={error.digest ? `Ref: ${error.digest}` : undefined}
        >
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-full bg-stone-900 text-stone-50 dark:bg-stone-100 dark:text-stone-900 px-5 py-2 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
          >
            Reload app
          </button>
        </StatusCard>
      </body>
    </html>
  );
}
