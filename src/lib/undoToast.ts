export const MORI_UNDO_TOAST_EVENT = "mori:undo-toast";

export interface UndoToastPayload {
  label: string;
  onUndo: () => void;
  durationMs?: number;
}

/**
 * Dispatches a global non-blocking Undo toast notification.
 */
export function showUndoToast(payload: UndoToastPayload): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<UndoToastPayload>(MORI_UNDO_TOAST_EVENT, {
      detail: payload,
    })
  );
}
