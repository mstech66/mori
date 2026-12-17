import { configureStore } from "@reduxjs/toolkit";
import notesReducer, { noteActions } from "./Note";
import modalReducer, { modalActions } from "./Modal";
import themeReducer from "./Theme";
import viewReducer from "./View";
import tasksReducer, { taskActions } from "./Task";
import { loadPersistedState, savePersistedState } from "@/lib/persistence";
import { TypedUseSelectorHook, useDispatch, useSelector } from "react-redux";

// ---------------------------------------------------------------------------
// Store — created with empty initial state; hydrated async from IndexedDB
// ---------------------------------------------------------------------------

export const store = configureStore({
  reducer: {
    notes: notesReducer,
    modal: modalReducer,
    theme: themeReducer,
    view: viewReducer,
    tasks: tasksReducer,
  },
});

// ---------------------------------------------------------------------------
// Persistence subscriber — debounced writes to IndexedDB with flush on close
// ---------------------------------------------------------------------------

if (typeof window !== "undefined") {
  let saveTimer: ReturnType<typeof setTimeout> | null = null;

  const flushPersistence = () => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    void savePersistedState({
      notes: store.getState().notes,
      theme: store.getState().theme,
      tasks: store.getState().tasks,
      alwaysOpenNotesFullscreen: store.getState().modal.alwaysOpenFullscreen,
      noteModalSize: store.getState().modal.modalSize,
    });
  };

  store.subscribe(() => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(flushPersistence, 300);
  });

  window.addEventListener("pagehide", () => {
    if (saveTimer !== null) {
      flushPersistence();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && saveTimer !== null) {
      flushPersistence();
    }
  });
}

// ---------------------------------------------------------------------------
// Async hydration from IndexedDB
// ---------------------------------------------------------------------------

/** Resolves when the store has been hydrated from IndexedDB. */
export let hydrationPromise: Promise<void>;

if (typeof window !== "undefined") {
  hydrationPromise = loadPersistedState().then((persisted) => {
    if (persisted) {
      if (persisted.notes) {
        // Restore notes
        store.dispatch(noteActions.hydrate(persisted.notes));
      }
      if (persisted.theme) {
        // Restore theme
        store.dispatch({
          type: "theme/hydrate",
          payload: persisted.theme,
        });
      }
      if (persisted.tasks) {
        // Restore tasks
        store.dispatch(taskActions.hydrateTasks(persisted.tasks));
      }
      if (typeof persisted.alwaysOpenNotesFullscreen === "boolean") {
        store.dispatch(
          modalActions.setAlwaysOpenFullscreen(
            persisted.alwaysOpenNotesFullscreen
          )
        );
      }
      if (
        persisted.noteModalSize &&
        typeof persisted.noteModalSize.width === "number" &&
        typeof persisted.noteModalSize.height === "number"
      ) {
        store.dispatch(modalActions.setModalSize(persisted.noteModalSize));
      }
    }
  });
} else {
  hydrationPromise = Promise.resolve();
}

// ---------------------------------------------------------------------------
// Typed hooks & exports
// ---------------------------------------------------------------------------

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

export const useAppDispatch = () => useDispatch<AppDispatch>();
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

export default store;
