/**
 * Mori IndexedDB — Segmented multi-store database layer.
 *
 * Database: "mori_local_db" (v1)
 * ├── Store: "guest_notes"            — Guest creations. Never wiped on logout.
 * ├── Store: "user_notes"             — Cached cloud notes (keyed by noteId, scoped per userId).
 * ├── Store: "sync_queue"             — Queued mutations with idempotency keys (scoped per userId).
 * ├── Store: "sync_meta"              — Last known syncCursor, full-resync flag (scoped per userId).
 * └── Store: "app_state"              — Non-user-specific persisted state (theme, etc.).
 *
 * User-scoped stores use a compound key [userId, entityId] so that a single
 * object store can hold data for multiple users while remaining easy to clear
 * per-user on logout.
 */

import type { NoteItem } from "@/store/Note";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DB_NAME = "mori_local_db";
const DB_VERSION = 1;

/** Object-store names */
export const Stores = {
  GUEST_NOTES: "guest_notes",
  USER_NOTES: "user_notes",
  SYNC_QUEUE: "sync_queue",
  SYNC_META: "sync_meta",
  APP_STATE: "app_state",
} as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SyncQueueEntry {
  /** Idempotency key — a UUID generated per mutation. */
  mutationId: string;
  /** The user who owns this mutation. */
  userId: string;
  /** "create" | "update" | "delete" */
  action: "create" | "update" | "delete";
  /** The note payload (full for create/update, only { id } for delete). */
  payload: NoteItem;
  /** Base version number for optimistic concurrency (updates only). */
  baseVersion?: number;
  /** Epoch-ms timestamp when the mutation was queued. */
  queuedAt: number;
  /** Number of times this mutation has been retried. */
  retryCount: number;
}

export interface SyncMeta {
  userId: string;
  /** The last syncCursor received from the server for notes. */
  lastCursor: number;
  /** The last syncCursor received from the server for tasks. */
  lastTaskCursor?: number;
  /** Whether a full resync has been requested (e.g. 410 Gone). */
  fullResyncRequired: boolean;
}

// ---------------------------------------------------------------------------
// Database singleton
// ---------------------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB is not available"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      // guest_notes — keyed by note id (string)
      if (!db.objectStoreNames.contains(Stores.GUEST_NOTES)) {
        db.createObjectStore(Stores.GUEST_NOTES, { keyPath: "id" });
      }

      // user_notes — compound key [userId, id]
      if (!db.objectStoreNames.contains(Stores.USER_NOTES)) {
        const userNotesStore = db.createObjectStore(Stores.USER_NOTES, {
          keyPath: ["userId", "id"],
        });
        userNotesStore.createIndex("by_user", "userId", { unique: false });
      }

      // sync_queue — keyed by mutationId
      if (!db.objectStoreNames.contains(Stores.SYNC_QUEUE)) {
        const syncQueueStore = db.createObjectStore(Stores.SYNC_QUEUE, {
          keyPath: "mutationId",
        });
        syncQueueStore.createIndex("by_user", "userId", { unique: false });
      }

      // sync_meta — keyed by userId
      if (!db.objectStoreNames.contains(Stores.SYNC_META)) {
        db.createObjectStore(Stores.SYNC_META, { keyPath: "userId" });
      }

      // app_state — generic key-value store for theme, etc.
      if (!db.objectStoreNames.contains(Stores.APP_STATE)) {
        db.createObjectStore(Stores.APP_STATE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

async function getStore(
  storeName: string,
  mode: IDBTransactionMode = "readonly"
): Promise<IDBObjectStore> {
  const db = await openDB();
  const tx = db.transaction(storeName, mode);
  return tx.objectStore(storeName);
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Wait for a transaction to complete. */
function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
  });
}

// ---------------------------------------------------------------------------
// Guest Notes Store
// ---------------------------------------------------------------------------

export const guestNotes = {
  async getAll(): Promise<NoteItem[]> {
    const store = await getStore(Stores.GUEST_NOTES);
    return promisify(store.getAll());
  },

  async put(note: NoteItem): Promise<void> {
    const store = await getStore(Stores.GUEST_NOTES, "readwrite");
    store.put(note);
    await txDone(store.transaction);
  },

  async putAll(notes: NoteItem[]): Promise<void> {
    if (notes.length === 0) return;
    const db = await openDB();
    const tx = db.transaction(Stores.GUEST_NOTES, "readwrite");
    const store = tx.objectStore(Stores.GUEST_NOTES);
    for (const note of notes) {
      store.put(note);
    }
    await txDone(tx);
  },

  async delete(id: string | number): Promise<void> {
    const store = await getStore(Stores.GUEST_NOTES, "readwrite");
    store.delete(IDBKeyRange.only(id));
    await txDone(store.transaction);
  },

  async deleteMany(ids: (string | number)[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await openDB();
    const tx = db.transaction(Stores.GUEST_NOTES, "readwrite");
    const store = tx.objectStore(Stores.GUEST_NOTES);
    for (const id of ids) {
      store.delete(IDBKeyRange.only(id));
    }
    await txDone(tx);
  },

  async clear(): Promise<void> {
    const store = await getStore(Stores.GUEST_NOTES, "readwrite");
    store.clear();
    await txDone(store.transaction);
  },

  async count(): Promise<number> {
    const store = await getStore(Stores.GUEST_NOTES);
    return promisify(store.count());
  },
};

// ---------------------------------------------------------------------------
// User Notes Store (cloud-cached notes, scoped by userId)
// ---------------------------------------------------------------------------

/** Extended note type with userId for the user_notes store. */
export interface UserNote extends NoteItem {
  userId: string;
  version?: number;
  syncCursor?: number;
  deletedAt?: string | null;
}

export const userNotes = {
  async getAllForUser(userId: string): Promise<UserNote[]> {
    const store = await getStore(Stores.USER_NOTES);
    const index = store.index("by_user");
    return promisify(index.getAll(IDBKeyRange.only(userId)));
  },

  async get(userId: string, noteId: string | number): Promise<UserNote | undefined> {
    const store = await getStore(Stores.USER_NOTES);
    return promisify(store.get([userId, noteId]));
  },

  async put(note: UserNote): Promise<void> {
    const store = await getStore(Stores.USER_NOTES, "readwrite");
    store.put(note);
    await txDone(store.transaction);
  },

  async putAll(notes: UserNote[]): Promise<void> {
    if (notes.length === 0) return;
    const db = await openDB();
    const tx = db.transaction(Stores.USER_NOTES, "readwrite");
    const store = tx.objectStore(Stores.USER_NOTES);
    for (const note of notes) {
      store.put(note);
    }
    await txDone(tx);
  },

  async delete(userId: string, noteId: string | number): Promise<void> {
    const store = await getStore(Stores.USER_NOTES, "readwrite");
    store.delete([userId, noteId]);
    await txDone(store.transaction);
  },

  async deleteMany(userId: string, noteIds: (string | number)[]): Promise<void> {
    if (noteIds.length === 0) return;
    const db = await openDB();
    const tx = db.transaction(Stores.USER_NOTES, "readwrite");
    const store = tx.objectStore(Stores.USER_NOTES);
    for (const noteId of noteIds) {
      store.delete([userId, noteId]);
    }
    await txDone(tx);
  },

  async clearForUser(userId: string): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(Stores.USER_NOTES, "readwrite");
    const store = tx.objectStore(Stores.USER_NOTES);
    const index = store.index("by_user");
    const keys = await promisify(index.getAllKeys(IDBKeyRange.only(userId)));
    for (const key of keys) {
      store.delete(key);
    }
    await txDone(tx);
  },
};

// ---------------------------------------------------------------------------
// Sync Queue Store
// ---------------------------------------------------------------------------

export const syncQueue = {
  async getAllForUser(userId: string): Promise<SyncQueueEntry[]> {
    const store = await getStore(Stores.SYNC_QUEUE);
    const index = store.index("by_user");
    return promisify(index.getAll(IDBKeyRange.only(userId)));
  },

  async enqueue(entry: SyncQueueEntry): Promise<void> {
    const store = await getStore(Stores.SYNC_QUEUE, "readwrite");
    store.put(entry);
    await txDone(store.transaction);
  },

  async dequeue(mutationId: string): Promise<void> {
    const store = await getStore(Stores.SYNC_QUEUE, "readwrite");
    store.delete(mutationId);
    await txDone(store.transaction);
  },

  async updateRetry(mutationId: string): Promise<void> {
    const store = await getStore(Stores.SYNC_QUEUE, "readwrite");
    const existing: SyncQueueEntry | undefined = await promisify(store.get(mutationId));
    if (existing) {
      existing.retryCount += 1;
      store.put(existing);
    }
    await txDone(store.transaction);
  },

  async countForUser(userId: string): Promise<number> {
    const store = await getStore(Stores.SYNC_QUEUE);
    const index = store.index("by_user");
    return promisify(index.count(IDBKeyRange.only(userId)));
  },

  async clearForUser(userId: string): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(Stores.SYNC_QUEUE, "readwrite");
    const store = tx.objectStore(Stores.SYNC_QUEUE);
    const index = store.index("by_user");
    const keys = await promisify(index.getAllKeys(IDBKeyRange.only(userId)));
    for (const key of keys) {
      store.delete(key);
    }
    await txDone(tx);
  },
};

// ---------------------------------------------------------------------------
// Sync Meta Store
// ---------------------------------------------------------------------------

export const syncMeta = {
  async get(userId: string): Promise<SyncMeta | undefined> {
    const store = await getStore(Stores.SYNC_META);
    return promisify(store.get(userId));
  },

  async set(meta: SyncMeta): Promise<void> {
    const store = await getStore(Stores.SYNC_META, "readwrite");
    store.put(meta);
    await txDone(store.transaction);
  },

  async updateCursor(userId: string, cursor: number): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(Stores.SYNC_META, "readwrite");
    const store = tx.objectStore(Stores.SYNC_META);
    const existing: SyncMeta | undefined = await promisify(store.get(userId));
    store.put({
      userId,
      lastCursor: cursor,
      fullResyncRequired: existing?.fullResyncRequired ?? false,
    });
    await txDone(tx);
  },

  async setFullResyncRequired(userId: string, required: boolean): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(Stores.SYNC_META, "readwrite");
    const store = tx.objectStore(Stores.SYNC_META);
    const existing: SyncMeta | undefined = await promisify(store.get(userId));
    store.put({
      userId,
      lastCursor: existing?.lastCursor ?? 0,
      fullResyncRequired: required,
    });
    await txDone(tx);
  },

  async clearForUser(userId: string): Promise<void> {
    const store = await getStore(Stores.SYNC_META, "readwrite");
    store.delete(userId);
    await txDone(store.transaction);
  },
};

// ---------------------------------------------------------------------------
// App State Store (theme, selectedTag, etc.)
// ---------------------------------------------------------------------------

export const appState = {
  async get<T>(key: string): Promise<T | undefined> {
    const store = await getStore(Stores.APP_STATE);
    return promisify(store.get(key));
  },

  async set<T>(key: string, value: T): Promise<void> {
    const store = await getStore(Stores.APP_STATE, "readwrite");
    store.put(value, key);
    await txDone(store.transaction);
  },

  async delete(key: string): Promise<void> {
    const store = await getStore(Stores.APP_STATE, "readwrite");
    store.delete(key);
    await txDone(store.transaction);
  },
};

// ---------------------------------------------------------------------------
// Logout Utilities
// ---------------------------------------------------------------------------

/**
 * Clears all user-scoped data on logout.
 * Preserves guest_notes and app_state (theme, etc.).
 */
export async function clearUserData(userId: string): Promise<void> {
  await Promise.all([
    userNotes.clearForUser(userId),
    syncQueue.clearForUser(userId),
    syncMeta.clearForUser(userId),
  ]);
}

/**
 * Returns the count of pending (unsynced) mutations for a user.
 * Used by the logout safeguard dialog.
 */
export async function getPendingMutationCount(userId: string): Promise<number> {
  return syncQueue.countForUser(userId);
}
