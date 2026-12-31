import Link from "next/link";
import StatusCard from "@/components/ui/StatusCard";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center px-6 py-16 bg-canvas-light text-stone-900 dark:bg-canvas-dark dark:text-stone-100">
      <StatusCard
        title="Page not found"
        description="This page doesn't exist or may have moved."
      >
        <Link
          href="/"
          className="rounded-full bg-stone-900 text-stone-50 dark:bg-stone-100 dark:text-stone-900 px-5 py-2 text-sm font-medium hover:opacity-90 transition-opacity"
        >
          Home
        </Link>
        <Link
          href="/notes"
          className="rounded-full border border-stone-300 dark:border-stone-700 px-5 py-2 text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          Notes
        </Link>
        <Link
          href="/tasks"
          className="rounded-full border border-stone-300 dark:border-stone-700 px-5 py-2 text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
        >
          Tasks
        </Link>
      </StatusCard>
    </main>
  );
}
