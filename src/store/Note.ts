import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface NoteItem {
  id: string | number;
  title: string | null;
  content: string | null;
  color?: string;
  type?: "text" | "photo";
  photoHeight?: number | string;
  imageUrl?: string | null;
  images?: string[];
  date?: string;
  time?: string;
  tag?: string;
  pinned?: boolean;
  pinOrder?: number;
  createdAt?: number;
  updatedAt?: number;
}

export const MAX_IMAGES_PER_NOTE = 10;

export const getNoteImages = (note?: {
  images?: string[];
  imageUrl?: string | null;
}): string[] => {
  if (!note) return [];
  if (Array.isArray(note.images) && note.images.length > 0) {
    return note.images.filter(Boolean).slice(0, MAX_IMAGES_PER_NOTE);
  }
  if (note.imageUrl) {
    return [note.imageUrl];
  }
  return [];
};

export interface NotesState {
  notes: NoteItem[];
  selectedTag: string;
}

export const DEFAULT_TAGS = [
  "All",
  "Work",
  "Ideas",
  "Home",
  "Travel",
  "Recipes",
  "Reading",
  "Health",
];

export const normalizeTag = (t: string): string =>
  t.trim().replace(/^#+/, "").toLowerCase();

export const noteHasTag = (
  noteTag: string | undefined | null,
  filterTag: string
): boolean => {
  if (!filterTag || filterTag.toLowerCase() === "all") {
    return true;
  }
  if (!noteTag) {
    return false;
  }
  const target = normalizeTag(filterTag);
  const tags = noteTag
    .toLowerCase()
    .split(/[\s,;]+/)
    .map(normalizeTag)
    .filter(Boolean);
  return tags.includes(target);
};

export const initialDefaultNotes: NoteItem[] = [];

const getNextTopPinOrder = (notes: NoteItem[]): number => {
  let minOrder: number | null = null;
  for (const n of notes) {
    if (n.pinned && typeof n.pinOrder === "number") {
      if (minOrder === null || n.pinOrder < minOrder) {
        minOrder = n.pinOrder;
      }
    }
  }
  return minOrder === null ? 0 : minOrder - 1;
};

/**
 * Filters to pinned notes and sorts them by `pinOrder` ascending,
 * falling back to newest `updatedAt` / `createdAt` first.
 */
export const sortPinnedNotes = (notes: NoteItem[]): NoteItem[] =>
  notes
    .filter((n) => Boolean(n.pinned))
    .sort((a, b) => {
      const aHasOrder = typeof a.pinOrder === "number";
      const bHasOrder = typeof b.pinOrder === "number";
      if (aHasOrder && bHasOrder && a.pinOrder !== b.pinOrder) {
        return (a.pinOrder as number) - (b.pinOrder as number);
      }
      if (aHasOrder !== bHasOrder) {
        return aHasOrder ? -1 : 1;
      }
      return (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0);
    });

const initialState: NotesState = {
  notes: [],
  selectedTag: "All",
};

const noteSlice = createSlice({
  name: "notes",
  initialState,
  reducers: {
    addNote(state, action: PayloadAction<NoteItem>) {
      const item = { ...action.payload };
      if (item.pinned && typeof item.pinOrder !== "number") {
        item.pinOrder = getNextTopPinOrder(state.notes);
      }
      state.notes.unshift(item);
    },
    updateNote(state, action: PayloadAction<NoteItem>) {
      const index = state.notes.findIndex((note) => note.id === action.payload.id);
      if (index !== -1) {
        const existing = state.notes[index];
        const updated = { ...existing, ...action.payload };
        const wasPinned = Boolean(existing.pinned);
        const willBePinned = Boolean(updated.pinned);
        if (!wasPinned && willBePinned && typeof action.payload.pinOrder !== "number") {
          updated.pinOrder = getNextTopPinOrder(state.notes);
        } else if (wasPinned && !willBePinned) {
          updated.pinOrder = undefined;
        }
        // If modified with a new updatedAt timestamp, bubble note to top of list
        if (action.payload.updatedAt) {
          state.notes.splice(index, 1);
          state.notes.unshift(updated);
        } else {
          state.notes[index] = updated;
        }
      }
    },
    deleteNote(state, action: PayloadAction<{ id: string | number }>) {
      const id = action.payload.id;
      state.notes = state.notes.filter((note) => note.id !== id);
    },
    restoreNote(
      state,
      action: PayloadAction<{ note: NoteItem; index?: number }>
    ) {
      const { note, index } = action.payload;
      if (state.notes.some((n) => n.id === note.id)) return;
      const restored: NoteItem = {
        ...note,
        updatedAt: Date.now(),
      };
      if (typeof index === "number" && index >= 0 && index <= state.notes.length) {
        state.notes.splice(index, 0, restored);
      } else {
        state.notes.unshift(restored);
      }
    },
    togglePinNote(state, action: PayloadAction<{ id: string | number }>) {
      const note = state.notes.find((n) => n.id === action.payload.id);
      if (note) {
        if (!note.pinned) {
          note.pinned = true;
          note.pinOrder = getNextTopPinOrder(state.notes);
        } else {
          note.pinned = false;
          note.pinOrder = undefined;
        }
        note.updatedAt = Date.now();
      }
    },
    reorderPinnedNotes(
      state,
      action: PayloadAction<{ orderedIds: Array<string | number> }>
    ) {
      const now = Date.now();
      const noteById = new Map(state.notes.map((n) => [String(n.id), n]));
      action.payload.orderedIds.forEach((id, idx) => {
        const note = noteById.get(String(id));
        if (note && note.pinned && note.pinOrder !== idx) {
          note.pinOrder = idx;
          note.updatedAt = now;
        }
      });
    },
    setSelectedTag(state, action: PayloadAction<string>) {
      state.selectedTag = action.payload;
    },
    resetNotes(state) {
      state.notes = [];
      state.selectedTag = "All";
    },
    /** Hydrate notes and selectedTag from IndexedDB on app load. */
    hydrate(state, action: PayloadAction<Partial<NotesState>>) {
      if (Array.isArray(action.payload.notes)) {
        state.notes = action.payload.notes;
      }
      if (typeof action.payload.selectedTag === "string") {
        state.selectedTag = action.payload.selectedTag;
      }
    },
  },
});

export const noteActions = noteSlice.actions;

export default noteSlice.reducer;
