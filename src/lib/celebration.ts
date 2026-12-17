export const MORI_CELEBRATE_ALL_DONE_EVENT = "mori:celebrate-all-done";

export interface CelebrationPayload {
  completedCount: number;
}

/**
 * Triggers the global "All done for today" confetti + chime + banner celebration.
 */
export function triggerAllDoneCelebration(completedCount: number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<CelebrationPayload>(MORI_CELEBRATE_ALL_DONE_EVENT, {
      detail: { completedCount },
    })
  );
}
