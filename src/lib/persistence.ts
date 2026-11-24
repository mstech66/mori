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

import { guestNotes, appState } from "./db";
import type { NoteItem, NotesState } from "@/store/Note";
import type { ThemeMode, ThemeState } from "@/store/Theme";
import { getSystemTheme } from "@/store/Theme";
import type { TaskState } from "@/store/Task";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PersistedState {
  notes?: NotesState;
  theme?: ThemeState;
  tasks?: TaskState;
}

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
    const [storedNotes, storedTheme, storedSelectedTag, storedTasks] = await Promise.all([
      guestNotes.getAll(),
      appState.get<ThemeState>("theme"),
      appState.get<string>("selectedTag"),
      appState.get<TaskState>("tasks"),
    ]);

    // Normalize legacy notes (imageUrl → images array)
    const normalizedNotes: NoteItem[] = (storedNotes ?? []).map((n) => {
      const updated = { ...n };
      if (!updated.images && updated.imageUrl) {
        updated.images = [updated.imageUrl];
      }
      return updated;
    });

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

    return {
      notes: {
        notes: normalizedNotes,
        selectedTag: storedSelectedTag ?? "All",
      },
      theme: {
        mode: themeMode,
        isDarkMode,
      },
      tasks: storedTasks,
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
 * Persists current Redux state to IndexedDB.
 * Notes go to `guest_notes`; theme/tag go to `app_state`.
 */
export async function savePersistedState(state: PersistedState): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    const promises: Promise<void>[] = [];

    // Persist theme
    if (state.theme) {
      promises.push(appState.set("theme", state.theme));
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem("mori-theme-mode", state.theme.mode);
        } catch {}
      }
    }

    // Persist selected tag
    if (state.notes?.selectedTag) {
      promises.push(appState.set("selectedTag", state.notes.selectedTag));
    }

    // Persist guest notes — full replace strategy:
    // Clear existing guest notes and write the full current list.
    // This keeps IndexedDB consistent with Redux as the source of truth.
    if (state.notes?.notes) {
      promises.push(
        (async () => {
          await guestNotes.clear();
          await guestNotes.putAll(state.notes!.notes);
        })()
      );
    }

    // Persist tasks
    if (state.tasks) {
      promises.push(appState.set("tasks", state.tasks));
    }

    await Promise.all(promises);
  } catch (error) {
    console.warn("[Mori] Failed to save state to IndexedDB:", error);
  }
}
