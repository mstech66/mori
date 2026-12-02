"use client";

import store, { hydrationPromise } from "@/store/Index";
import { noteActions, type NoteItem } from "@/store/Note";
import { taskActions, type TaskItem } from "@/store/Task";
import { guestNotes, userNotes, syncMeta } from "./db";
import { resolveNoteImagesForCloud } from "./imageUpload";
import {
  acknowledgeMutation,
  enqueueCreate,
  enqueueDelete,
  enqueueUpdate,
  generateMutationId,
} from "./syncQueue";

interface RemoteNote extends NoteItem {
  version?: number;
  deletedAt?: number | null;
  syncCursor?: number;
}

interface RemoteTask extends TaskItem {
  version?: number;
  deletedAt?: number | null;
  syncCursor?: number;
}

export type SyncStatus = "idle" | "syncing" | "synced" | "error";
export const MORI_SYNC_STATUS_EVENT = "mori:sync-status";

function emitSyncStatus(status: SyncStatus) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<{ status: SyncStatus }>(MORI_SYNC_STATUS_EVENT, {
        detail: { status },
      })
    );
  }
}

let activeUserId: string | null = null;
let isApplyingRemote = false;
let lastSyncedNotes: NoteItem[] | null = null;
let lastSyncedTasks: TaskItem[] | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribeStore: (() => void) | null = null;
let focusHandler: (() => void) | null = null;

function toNoteItem(remote: RemoteNote): NoteItem {
  return {
    id: remote.id,
    title: remote.title ?? null,
    content: remote.content ?? null,
    color: remote.color ?? "#ffffff",
    type: remote.type === "photo" ? "photo" : "text",
    images: Array.isArray(remote.images) ? remote.images : undefined,
    tag: remote.tag,
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
  };
}

function toTaskItem(remote: RemoteTask): TaskItem {
  return {
    id: remote.id,
    title: remote.title,
    completed: Boolean(remote.completed),
    section: remote.section ?? "today",
    tags: Array.isArray(remote.tags) ? remote.tags : [],
    sourceNote: remote.sourceNote,
    dueDisplay: remote.dueDisplay ?? "",
    completedAt: remote.completedAt,
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
  };
}

async function fetchAllRemoteNotes(cursor = 0): Promise<{
  notes: RemoteNote[];
  newCursor: number;
  fullResyncRequired: boolean;
}> {
  const all: RemoteNote[] = [];
  let currentCursor = cursor;
  let hasMore = true;

  while (hasMore) {
    const res = await fetch(`/api/notes?cursor=${currentCursor}`);
    if (res.status === 410) {
      return { notes: [], newCursor: 0, fullResyncRequired: true };
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch notes (${res.status})`);
    }
    const data = (await res.json()) as {
      notes: RemoteNote[];
      newCursor: number;
      hasMore: boolean;
    };
    all.push(...data.notes);
    currentCursor = data.newCursor ?? currentCursor;
    hasMore = Boolean(data.hasMore);
  }

  return { notes: all, newCursor: currentCursor, fullResyncRequired: false };
}

async function fetchAllRemoteTasks(cursor = 0): Promise<{
  tasks: RemoteTask[];
  newCursor: number;
}> {
  const all: RemoteTask[] = [];
  let currentCursor = cursor;
  let hasMore = true;

  while (hasMore) {
    const res = await fetch(`/api/tasks?cursor=${currentCursor}`);
    if (res.status === 410) {
      return fetchAllRemoteTasks(0);
    }
    if (!res.ok) {
      throw new Error(`Failed to fetch tasks (${res.status})`);
    }
    const data = (await res.json()) as {
      tasks: RemoteTask[];
      newCursor: number;
      hasMore: boolean;
    };
    all.push(...data.tasks);
    currentCursor = data.newCursor ?? currentCursor;
    hasMore = Boolean(data.hasMore);
  }

  return { tasks: all, newCursor: currentCursor };
}

/**
 * Merges local guest notes and tasks into the authenticated user's Neon account.
 */
export async function syncLocalToCloud(
  notesToMerge: NoteItem[],
  tasksToMerge: TaskItem[] = []
): Promise<{
  syncedIds: Array<string | number>;
  remappedIds: Array<{ oldId: string | number; newId: string }>;
  syncedTaskIds: string[];
}> {
  if (notesToMerge.length === 0 && tasksToMerge.length === 0) {
    return { syncedIds: [], remappedIds: [], syncedTaskIds: [] };
  }

  const preparedNotes = await Promise.all(
    notesToMerge.map(async (n) => {
      if (!n.images || n.images.length === 0) return n;
      const { images } = await resolveNoteImagesForCloud(n.images);
      return { ...n, images };
    })
  );

  const res = await fetch("/api/notes/merge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      notes: preparedNotes,
      tasks: tasksToMerge,
    }),
  });

  if (!res.ok) {
    throw new Error(`Failed to merge local data (${res.status})`);
  }

  const result = (await res.json()) as {
    syncedIds: Array<string | number>;
    remappedIds: Array<{ oldId: string | number; newId: string }>;
    syncedTaskIds: string[];
  };

  const pruneIds = [
    ...result.syncedIds,
    ...result.remappedIds.map((r) => r.oldId),
  ];
  if (pruneIds.length > 0) {
    await guestNotes.deleteMany(pruneIds);
  }

  return result;
}

async function pullAndReconcile(userId: string): Promise<void> {
  if (activeUserId !== userId) return;

  const meta = await syncMeta.get(userId);
  const startCursor = meta?.fullResyncRequired ? 0 : meta?.lastCursor ?? 0;

  let notePull = await fetchAllRemoteNotes(startCursor);
  if (notePull.fullResyncRequired) {
    await userNotes.clearForUser(userId);
    notePull = await fetchAllRemoteNotes(0);
  }

  const taskPull = await fetchAllRemoteTasks(0);

  if (activeUserId !== userId) return;

  const activeRemoteNotes = notePull.notes.filter((n) => !n.deletedAt);
  const deletedNoteIds = new Set(
    notePull.notes.filter((n) => Boolean(n.deletedAt)).map((n) => String(n.id))
  );

  const activeRemoteTasks = taskPull.tasks.filter((t) => !t.deletedAt);
  const deletedTaskIds = new Set(
    taskPull.tasks.filter((t) => Boolean(t.deletedAt)).map((t) => t.id)
  );

  const currentNotes = store.getState().notes.notes;
  const currentTasks = store.getState().tasks.tasks;

  const mergedNotesMap = new Map<string, NoteItem>();
  for (const n of currentNotes) {
    if (!deletedNoteIds.has(String(n.id))) {
      mergedNotesMap.set(String(n.id), n);
    }
  }
  for (const rn of activeRemoteNotes) {
    const idStr = String(rn.id);
    const local = mergedNotesMap.get(idStr);
    const remoteItem = toNoteItem(rn);
    if (!local || (remoteItem.updatedAt ?? 0) >= (local.updatedAt ?? 0)) {
      mergedNotesMap.set(idStr, remoteItem);
    }
  }

  const nextNotes = Array.from(mergedNotesMap.values()).sort(
    (a, b) =>
      (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
  );

  const mergedTasksMap = new Map<string, TaskItem>();
  for (const t of currentTasks) {
    if (!deletedTaskIds.has(t.id)) {
      mergedTasksMap.set(t.id, t);
    }
  }
  for (const rt of activeRemoteTasks) {
    mergedTasksMap.set(rt.id, toTaskItem(rt));
  }
  const nextTasks = Array.from(mergedTasksMap.values());

  isApplyingRemote = true;
  try {
    store.dispatch(noteActions.hydrate({ notes: nextNotes }));
    store.dispatch(taskActions.hydrateTasks({ tasks: nextTasks }));
    lastSyncedNotes = store.getState().notes.notes;
    lastSyncedTasks = store.getState().tasks.tasks;
  } finally {
    isApplyingRemote = false;
  }

  await Promise.all([
    userNotes.putAll(nextNotes.map((n) => ({ ...n, userId }))),
    syncMeta.set({
      userId,
      lastCursor: notePull.newCursor,
      fullResyncRequired: false,
    }),
  ]);
}

async function pushNoteChanges(
  userId: string,
  prevNotes: NoteItem[],
  currentNotes: NoteItem[]
): Promise<void> {
  const prevMap = new Map(prevNotes.map((n) => [String(n.id), n]));
  const currMap = new Map(currentNotes.map((n) => [String(n.id), n]));

  // Deleted notes
  for (const prev of prevNotes) {
    const idStr = String(prev.id);
    if (!currMap.has(idStr)) {
      const mutationId = await enqueueDelete(userId, prev.id);
      try {
        const res = await fetch(`/api/notes/${encodeURIComponent(idStr)}`, {
          method: "DELETE",
        });
        if (res.ok || res.status === 404) {
          await acknowledgeMutation(mutationId);
        }
      } catch (err) {
        console.warn("[Mori Sync] Failed to delete note in cloud:", err);
      }
    }
  }

  // Created or updated notes
  for (const curr of currentNotes) {
    const idStr = String(curr.id);
    const prev = prevMap.get(idStr);

    if (!prev) {
      const mutationId = await enqueueCreate(userId, curr);
      try {
        const { images, imageMeta } = await resolveNoteImagesForCloud(curr.images);
        const res = await fetch("/api/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...curr, images, imageMeta, id: idStr, mutationId }),
        });
        if (res.ok) {
          await acknowledgeMutation(mutationId);
        }
      } catch (err) {
        console.warn("[Mori Sync] Failed to create note in cloud:", err);
      }
    } else if (prev !== curr) {
      const mutationId = await enqueueUpdate(userId, curr, 1);
      try {
        const { images, imageMeta } = await resolveNoteImagesForCloud(curr.images);
        const payload = { ...curr, images, imageMeta, mutationId };
        const res = await fetch(`/api/notes/${encodeURIComponent(idStr)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.status === 404) {
          const createRes = await fetch("/api/notes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...payload, id: idStr }),
          });
          if (createRes.ok) {
            await acknowledgeMutation(mutationId);
          }
        } else if (res.ok) {
          await acknowledgeMutation(mutationId);
        }
      } catch (err) {
        console.warn("[Mori Sync] Failed to update note in cloud:", err);
      }
    }
  }
}

async function pushTaskChanges(
  prevTasks: TaskItem[],
  currentTasks: TaskItem[]
): Promise<void> {
  const prevMap = new Map(prevTasks.map((t) => [t.id, t]));
  const currMap = new Map(currentTasks.map((t) => [t.id, t]));

  // Deleted tasks
  for (const prev of prevTasks) {
    if (!currMap.has(prev.id)) {
      try {
        await fetch(`/api/tasks/${encodeURIComponent(prev.id)}`, {
          method: "DELETE",
        });
      } catch (err) {
        console.warn("[Mori Sync] Failed to delete task in cloud:", err);
      }
    }
  }

  // Created or updated tasks
  for (const curr of currentTasks) {
    const prev = prevMap.get(curr.id);
    const mutationId = generateMutationId();

    if (!prev) {
      try {
        await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...curr, mutationId }),
        });
      } catch (err) {
        console.warn("[Mori Sync] Failed to create task in cloud:", err);
      }
    } else if (prev !== curr) {
      try {
        const res = await fetch(`/api/tasks/${encodeURIComponent(curr.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...curr, mutationId }),
        });
        if (res.status === 404) {
          await fetch("/api/tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...curr, mutationId }),
          });
        }
      } catch (err) {
        console.warn("[Mori Sync] Failed to update task in cloud:", err);
      }
    }
  }
}

function flushPendingPush() {
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  const userId = activeUserId;
  if (!userId || isApplyingRemote) return;

  const state = store.getState();
  const currentNotes = state.notes.notes;
  const currentTasks = state.tasks.tasks;

  const pushes: Promise<void>[] = [];

  if (lastSyncedNotes && currentNotes !== lastSyncedNotes) {
    const prev = lastSyncedNotes;
    lastSyncedNotes = currentNotes;
    pushes.push(pushNoteChanges(userId, prev, currentNotes));
  }

  if (lastSyncedTasks && currentTasks !== lastSyncedTasks) {
    const prev = lastSyncedTasks;
    lastSyncedTasks = currentTasks;
    pushes.push(pushTaskChanges(prev, currentTasks));
  }

  if (pushes.length > 0) {
    emitSyncStatus("syncing");
    void Promise.all(pushes)
      .then(() => {
        if (activeUserId === userId) emitSyncStatus("synced");
      })
      .catch(() => {
        if (activeUserId === userId) emitSyncStatus("error");
      });
  }
}

/**
 * Starts cloud synchronization for an authenticated user.
 */
export async function startCloudSync(userId: string): Promise<void> {
  if (activeUserId === userId) return;
  stopCloudSync();
  activeUserId = userId;

  await hydrationPromise;
  if (activeUserId !== userId) return;

  emitSyncStatus("syncing");
  try {
    // 1. Merge any local guest notes and local tasks into Neon
    const [localGuestNotes, state] = await Promise.all([
      guestNotes.getAll(),
      Promise.resolve(store.getState()),
    ]);

    const localNotesToMerge =
      localGuestNotes.length > 0 ? localGuestNotes : state.notes.notes;
    const localTasksToMerge = state.tasks.tasks;

    if (localNotesToMerge.length > 0 || localTasksToMerge.length > 0) {
      await syncLocalToCloud(localNotesToMerge, localTasksToMerge);
    }

    // 2. Pull authoritative cloud state and reconcile with Redux
    await pullAndReconcile(userId);
    if (activeUserId === userId) emitSyncStatus("synced");
  } catch (err) {
    console.warn("[Mori Sync] Initial sync failed:", err);
    lastSyncedNotes = store.getState().notes.notes;
    lastSyncedTasks = store.getState().tasks.tasks;
    if (activeUserId === userId) emitSyncStatus("error");
  }

  if (activeUserId !== userId) return;

  // 3. Subscribe to Redux mutations to push changes to Neon
  unsubscribeStore = store.subscribe(() => {
    if (!activeUserId || isApplyingRemote) return;
    const state = store.getState();
    if (
      state.notes.notes === lastSyncedNotes &&
      state.tasks.tasks === lastSyncedTasks
    ) {
      return;
    }
    if (pushTimer !== null) {
      clearTimeout(pushTimer);
    }
    pushTimer = setTimeout(flushPendingPush, 600);
  });

  // 4. Re-sync when window regains focus
  focusHandler = () => {
    if (activeUserId === userId) {
      emitSyncStatus("syncing");
      void pullAndReconcile(userId)
        .then(() => {
          if (activeUserId === userId) emitSyncStatus("synced");
        })
        .catch((err) => {
          console.warn("[Mori Sync] Focus pull failed:", err);
          if (activeUserId === userId) emitSyncStatus("error");
        });
    }
  };
  window.addEventListener("focus", focusHandler);
}

/**
 * Stops cloud synchronization (e.g., on logout).
 */
export function stopCloudSync(): void {
  activeUserId = null;
  lastSyncedNotes = null;
  lastSyncedTasks = null;
  emitSyncStatus("idle");
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (unsubscribeStore) {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  if (focusHandler) {
    window.removeEventListener("focus", focusHandler);
    focusHandler = null;
  }
}
