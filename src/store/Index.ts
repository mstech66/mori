import { configureStore } from "@reduxjs/toolkit";
import notesReducer from "./Note";
import modalReducer from "./Modal";
import themeReducer from "./Theme";
import viewReducer from "./View";
import tasksReducer, { taskActions } from "./Task";
import { debounce } from "@mui/material";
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
// Persistence subscriber — debounced writes to IndexedDB
// ---------------------------------------------------------------------------

if (typeof window !== "undefined") {
  store.subscribe(
    debounce(() => {
      savePersistedState({
        notes: store.getState().notes,
        theme: store.getState().theme,
        tasks: store.getState().tasks,
      });
    }, 1000)
  );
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
        store.dispatch({
          type: "notes/hydrate",
          payload: persisted.notes,
        });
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
