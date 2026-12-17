export const MORI_FOCUS_HOME_CAPTURE_EVENT = "mori:focus-home-capture";
export const MORI_FOCUS_NOTES_SEARCH_EVENT = "mori:focus-notes-search";
export const MORI_NEW_TASK_EVENT = "mori:new-task";
export const MORI_RELOAD_EVENT = "mori:reload";
export const MORI_VOICE_CAPTURE_EVENT = "mori:voice-capture";

/**
 * Returns true when the event target is an editable field where single-key
 * shortcuts should not hijack typing.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName;
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  if (target.isContentEditable) return true;
  return Boolean(target.closest("[contenteditable='true']"));
}

/**
 * Returns true if any modal or dialog is currently open.
 */
export function hasOpenModal(reduxModalOpen: boolean): boolean {
  if (reduxModalOpen) return true;
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector('[role="dialog"], .MuiModal-root'));
}
