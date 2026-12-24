"use client";

import { flushSync } from "react-dom";

const MORPH_NAME = "mori-active-note";
const CARD_ATTR = "data-note-morph-id";
const NEW_NOTE_ATTR = "data-new-note-trigger";

type ViewTransitionLike = {
  finished: Promise<void>;
  ready: Promise<void>;
  updateCallbackDone: Promise<void>;
};

type DocumentWithVT = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
};

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const isIosOrCoarseMobile = (): boolean => {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const isIos =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIos) return true;
  return Boolean(window.matchMedia?.("(pointer: coarse)").matches);
};

export function supportsNoteViewTransition(): boolean {
  if (typeof document === "undefined") return false;
  if (prefersReducedMotion()) return false;
  // iOS WebKit and coarse-pointer mobile browsers jitter when compositing
  // full-screen View Transition snapshots over backdrop-blur layers and
  // dynamic viewport (keyboard) resizes; use GPU transform/opacity instead.
  if (isIosOrCoarseMobile()) return false;
  return typeof (document as DocumentWithVT).startViewTransition === "function";
}

function clearAllMorphNames() {
  if (typeof document === "undefined") return;
  document
    .querySelectorAll<HTMLElement>(`[style*="view-transition-name"]`)
    .forEach((el) => {
      if (el.style.viewTransitionName === MORPH_NAME) {
        el.style.viewTransitionName = "";
      }
    });
}

function isElementVisible(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === "function") {
    return el.checkVisibility({ visibilityProperty: true });
  }
  if (window.getComputedStyle(el).visibility === "hidden") {
    return false;
  }
  let node: HTMLElement | null = el;
  while (node) {
    if (node.style.display === "none" || node.classList.contains("invisible")) {
      return false;
    }
    node = node.parentElement;
  }
  return true;
}

function isUsableCard(el: HTMLElement | null): el is HTMLElement {
  if (!el || !el.isConnected) return false;
  if (!isElementVisible(el)) return false;
  const rect = el.getBoundingClientRect();
  return (
    rect.width >= 10 &&
    rect.height >= 10 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function findCardEl(
  noteId?: string | number | null,
  preferredEl?: HTMLElement | null
): HTMLElement | null {
  if (typeof document === "undefined") return null;

  if (isUsableCard(preferredEl ?? null)) {
    return preferredEl!;
  }

  if (noteId === undefined || noteId === null) {
    return null;
  }

  const escaped =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(String(noteId))
      : String(noteId).replace(/"/g, '\\"');
  const candidates = document.querySelectorAll<HTMLElement>(
    `[${CARD_ATTR}="${escaped}"]`
  );
  for (const el of candidates) {
    if (isUsableCard(el)) {
      return el;
    }
  }
  return null;
}

function findNewNoteTriggerEl(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const candidates = document.querySelectorAll<HTMLElement>(
    `[${NEW_NOTE_ATTR}="true"]`
  );
  for (const el of candidates) {
    if (isUsableCard(el)) {
      return el;
    }
  }
  return null;
}

function findModalPaperEl(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLElement>(".mori-note-modal-paper");
}

let activeVT: (ViewTransitionLike & { skipTransition?: () => void }) | null =
  null;

function finishActiveTransition() {
  if (activeVT) {
    try {
      activeVT.skipTransition?.();
    } catch {
      // ignore if already finished
    }
    activeVT = null;
  }
  clearAllMorphNames();
}

/**
 * Runs a native GPU View Transition morph from the tapped note card
 * (or New Note button / standalone zoom-fade) into the open NoteModal paper.
 */
export function openNoteWithViewTransition(
  noteId: string | number | undefined,
  openAction: () => void,
  sourceEl?: HTMLElement | null
) {
  const doc = document as DocumentWithVT;
  if (!supportsNoteViewTransition()) {
    openAction();
    return;
  }

  if (activeVT) {
    finishActiveTransition();
  }

  const cardEl =
    noteId !== undefined ? findCardEl(noteId, sourceEl) : isUsableCard(sourceEl ?? null) ? sourceEl! : null;

  if (cardEl) {
    cardEl.style.viewTransitionName = MORPH_NAME;
  }

  try {
    const vt = doc.startViewTransition!(() => {
      if (cardEl) {
        cardEl.style.viewTransitionName = "";
      }
      flushSync(() => {
        openAction();
      });
      const paperEl = findModalPaperEl();
      if (paperEl) {
        paperEl.style.viewTransitionName = MORPH_NAME;
      }
    }) as ViewTransitionLike & { skipTransition?: () => void };

    activeVT = vt;
    vt.finished.finally(() => {
      if (activeVT === vt) {
        activeVT = null;
        clearAllMorphNames();
      }
    });
  } catch {
    clearAllMorphNames();
    activeVT = null;
    openAction();
  }
}

/**
 * Runs a native GPU View Transition morph from the open NoteModal paper
 * right back into its original note card, the New Note button, or a smooth fade.
 */
export function closeNoteWithViewTransition(
  noteIdOrGetter:
    | string
    | number
    | undefined
    | (() => string | number | undefined),
  closeAction: () => void
) {
  const doc = document as DocumentWithVT;
  if (!supportsNoteViewTransition()) {
    closeAction();
    return;
  }

  if (activeVT) {
    finishActiveTransition();
  }

  const paperEl = findModalPaperEl();
  if (!paperEl) {
    closeAction();
    return;
  }

  paperEl.style.viewTransitionName = MORPH_NAME;

  try {
    const vt = doc.startViewTransition!(() => {
      paperEl.style.viewTransitionName = "";
      flushSync(() => {
        closeAction();
      });
      const resolvedId =
        typeof noteIdOrGetter === "function" ? noteIdOrGetter() : noteIdOrGetter;
      const targetEl =
        (resolvedId !== undefined ? findCardEl(resolvedId) : null) ??
        findNewNoteTriggerEl();
      if (targetEl) {
        targetEl.style.viewTransitionName = MORPH_NAME;
      }
    }) as ViewTransitionLike & { skipTransition?: () => void };

    activeVT = vt;
    vt.finished.finally(() => {
      if (activeVT === vt) {
        activeVT = null;
        clearAllMorphNames();
      }
    });
  } catch {
    clearAllMorphNames();
    activeVT = null;
    closeAction();
  }
}
