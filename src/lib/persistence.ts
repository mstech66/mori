/**
 * Persistence layer — bridges Redux state ↔ IndexedDB.
 *
 * Guest mode:  Notes live in the `guest_notes` store (never wiped on logout).
 * Logged-in:   Notes live in `user_notes` (cleared on logout for privacy).
 * App state:   Theme, selectedTag, etc. live in `app_state` (always preserved).
 *
 * This replaces the old LocalStorage.ts which used idb-keyval with a single
 * serialized JSON blob.
 */

import { guestNotes, userNotes, appState } from "./db";
import type { NoteItem, NotesState } from "@/store/Note";
import type { ThemeMode, ThemeState } from "@/store/Theme";
import { getSystemTheme } from "@/store/Theme";
import type { TaskState } from "@/store/Task";
import type { ModalSize } from "@/store/Modal";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PersistedState {
  notes?: NotesState;
  theme?: ThemeState;
  tasks?: TaskState;
  alwaysOpenNotesFullscreen?: boolean;
  noteModalSize?: ModalSize | null;
}

// Track active authenticated user so cloud notes persist to `user_notes`
// instead of polluting `guest_notes`.
let persistenceUserId: string | null = null;

export function setPersistenceUserId(userId: string | null): void {
  if (persistenceUserId !== userId) {
    persistenceUserId = userId;
    lastSavedNotes = null;
  }
}

export function markNotesPersisted(notes: NoteItem[]): void {
  lastSavedNotes = notes;
}

// Track last persisted references so unchanged slices/notes are not rewritten
let lastSavedNotes: NoteItem[] | null = null;
let lastSavedSelectedTag: string | undefined;
let lastSavedTheme: ThemeState | undefined;
let lastSavedTasks: TaskState | undefined;
let lastSavedAlwaysOpenFullscreen: boolean | undefined;
let lastSavedNoteModalSize: ModalSize | null | undefined;

// ---------------------------------------------------------------------------
// Load — called once at store creation to rehydrate Redux
// ---------------------------------------------------------------------------

/**
 * Loads persisted state from IndexedDB.
 * Returns `undefined` on the server or if nothing is stored yet.
 */
export async function loadPersistedState(): Promise<PersistedState | undefined> {
  if (typeof window === "undefined") return undefined;

  try {
    const [
      storedNotes,
      storedTheme,
      storedSelectedTag,
      storedTasks,
      storedAlwaysOpenFullscreen,
      storedNoteModalSize,
    ] = await Promise.all([
      guestNotes.getAll(),
      appState.get<ThemeState>("theme"),
      appState.get<string>("selectedTag"),
      appState.get<TaskState>("tasks"),
      appState.get<boolean>("alwaysOpenNotesFullscreen"),
      appState.get<ModalSize | null>("noteModalSize"),
    ]);

    // Normalize legacy notes (imageUrl → images array) and sort newest-first
    const normalizedNotes: NoteItem[] = (storedNotes ?? [])
      .map((n) => {
        const updated = { ...n };
        if (!updated.images && updated.imageUrl) {
          updated.images = [updated.imageUrl];
        }
        return updated;
      })
      .sort(
        (a, b) =>
          (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
      );

    let themeMode: ThemeMode = "system";
    if (storedTheme && storedTheme.mode) {
      themeMode = storedTheme.mode;
    } else if (typeof window !== "undefined") {
      try {
        const lsMode = localStorage.getItem("mori-theme-mode") as ThemeMode | null;
        if (lsMode === "system" || lsMode === "light" || lsMode === "dark") {
          themeMode = lsMode;
        } else if (storedTheme && storedTheme.isDarkMode) {
          themeMode = "dark";
        }
      } catch {}
    }

    const isDarkMode = themeMode === "system" ? getSystemTheme() : themeMode === "dark";

    const hydratedNotes: NotesState = {
      notes: normalizedNotes,
      selectedTag: storedSelectedTag ?? "All",
    };
    const hydratedTheme: ThemeState = {
      mode: themeMode,
      isDarkMode,
    };

    lastSavedNotes = normalizedNotes;
    lastSavedSelectedTag = hydratedNotes.selectedTag;
    lastSavedTheme = hydratedTheme;
    lastSavedTasks = storedTasks;
    lastSavedAlwaysOpenFullscreen = storedAlwaysOpenFullscreen;
    lastSavedNoteModalSize = storedNoteModalSize;

    return {
      notes: hydratedNotes,
      theme: hydratedTheme,
      tasks: storedTasks,
      alwaysOpenNotesFullscreen: storedAlwaysOpenFullscreen,
      noteModalSize: storedNoteModalSize,
    };
  } catch (error) {
    console.warn("[Mori] Failed to load persisted state from IndexedDB:", error);
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Save — called on every Redux state change (debounced by the store)
// ---------------------------------------------------------------------------

/**
 * Persists changed Redux slices to IndexedDB.
 * Notes are diffed against the last saved snapshot so only added/modified/deleted
 * notes are written to `guest_notes`; theme, selectedTag, and tasks are only
 * written when their references change.
 */
export async function savePersistedState(state: PersistedState): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    const promises: Promise<void>[] = [];

    // Persist theme if changed
    if (state.theme && state.theme !== lastSavedTheme) {
      lastSavedTheme = state.theme;
      promises.push(appState.set("theme", state.theme));
      try {
        localStorage.setItem("mori-theme-mode", state.theme.mode);
      } catch {}
    }

    // Persist selected tag if changed
    if (
      state.notes?.selectedTag !== undefined &&
      state.notes.selectedTag !== lastSavedSelectedTag
    ) {
      lastSavedSelectedTag = state.notes.selectedTag;
      promises.push(appState.set("selectedTag", state.notes.selectedTag));
    }

    // Persist notes incrementally using reference equality to either user_notes or guest_notes
    if (state.notes?.notes && state.notes.notes !== lastSavedNotes) {
      const currentNotes = state.notes.notes;
      const prevNotes = lastSavedNotes;
      const targetUserId = persistenceUserId;
      lastSavedNotes = currentNotes;

      if (targetUserId) {
        if (prevNotes === null) {
          promises.push(
            userNotes.putAll(currentNotes.map((n) => ({ ...n, userId: targetUserId })))
          );
        } else {
          const prevMap = new Map(prevNotes.map((n) => [n.id, n]));
          const currentIds = new Set(currentNotes.map((n) => n.id));

          const removedIds = prevNotes
            .filter((n) => !currentIds.has(n.id))
            .map((n) => n.id);
          const changedNotes = currentNotes.filter((n) => prevMap.get(n.id) !== n);

          if (removedIds.length > 0) {
            promises.push(userNotes.deleteMany(targetUserId, removedIds));
          }
          if (changedNotes.length > 0) {
            promises.push(
              userNotes.putAll(
                changedNotes.map((n) => ({ ...n, userId: targetUserId }))
              )
            );
          }
        }
      } else if (prevNotes === null) {
        promises.push(
          (async () => {
            await guestNotes.clear();
            await guestNotes.putAll(currentNotes);
          })()
        );
      } else {
        const prevMap = new Map(prevNotes.map((n) => [n.id, n]));
        const currentIds = new Set(currentNotes.map((n) => n.id));

        const removedIds = prevNotes
          .filter((n) => !currentIds.has(n.id))
          .map((n) => n.id);
        const changedNotes = currentNotes.filter((n) => prevMap.get(n.id) !== n);

        if (removedIds.length > 0) {
          promises.push(guestNotes.deleteMany(removedIds));
        }
        if (changedNotes.length > 0) {
          promises.push(guestNotes.putAll(changedNotes));
        }
      }
    }

    // Persist tasks if changed
    if (state.tasks && state.tasks !== lastSavedTasks) {
      lastSavedTasks = state.tasks;
      promises.push(appState.set("tasks", state.tasks));
    }

    // Persist note fullscreen preference if changed
    if (
      state.alwaysOpenNotesFullscreen !== undefined &&
      state.alwaysOpenNotesFullscreen !== lastSavedAlwaysOpenFullscreen
    ) {
      lastSavedAlwaysOpenFullscreen = state.alwaysOpenNotesFullscreen;
      promises.push(
        appState.set(
          "alwaysOpenNotesFullscreen",
          state.alwaysOpenNotesFullscreen
        )
      );
    }

    // Persist note modal size if changed
    if (
      state.noteModalSize !== undefined &&
      state.noteModalSize !== lastSavedNoteModalSize
    ) {
      lastSavedNoteModalSize = state.noteModalSize;
      promises.push(appState.set("noteModalSize", state.noteModalSize));
    }

    if (promises.length > 0) {
      await Promise.all(promises);
    }
  } catch (error) {
    lastSavedNotes = null;
    lastSavedSelectedTag = undefined;
    lastSavedTheme = undefined;
    lastSavedTasks = undefined;
    lastSavedAlwaysOpenFullscreen = undefined;
    lastSavedNoteModalSize = undefined;
    console.warn("[Mori] Failed to save state to IndexedDB:", error);
  }
}
