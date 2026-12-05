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
let inFlightPush: Promise<void> | null = null;
const inFlightNoteIds = new Set<string>();
const inFlightTaskIds = new Set<string>();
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

function getDirtyIds<T>(
  current: T[],
  synced: T[] | null,
  inFlight: Set<string>,
  getId: (item: T) => string
): Set<string> {
  const dirty = new Set<string>(inFlight);
  if (!synced) return dirty;

  const syncedMap = new Map(synced.map((item) => [getId(item), item]));
  const currentMap = new Map(current.map((item) => [getId(item), item]));

  for (const [id, curr] of currentMap) {
    if (syncedMap.get(id) !== curr) {
      dirty.add(id);
    }
  }
  for (const id of syncedMap.keys()) {
    if (!currentMap.has(id)) {
      dirty.add(id);
    }
  }
  return dirty;
}

function buildReconciledSnapshot<T>(
  prevItems: T[],
  currentItems: T[],
  failedIds: Set<string>,
  getId: (item: T) => string
): T[] {
  if (failedIds.size === 0) return currentItems;
  const prevMap = new Map(prevItems.map((item) => [getId(item), item]));
  const currMap = new Map(currentItems.map((item) => [getId(item), item]));
  const next: T[] = [];

  for (const curr of currentItems) {
    const id = getId(curr);
    if (!failedIds.has(id)) {
      next.push(curr);
    } else {
      const prev = prevMap.get(id);
      if (prev) next.push(prev);
    }
  }
  for (const prev of prevItems) {
    const id = getId(prev);
    if (!currMap.has(id) && failedIds.has(id)) {
      next.push(prev);
    }
  }
  return next;
}

async function pullAndReconcile(userId: string): Promise<void> {
  if (activeUserId !== userId) return;

  // Flush any pending or in-flight local pushes before pulling remote state
  await flushPendingPush();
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

  // Read fresh Redux state AFTER awaits so edits made during the fetch are never lost
  const currentNotes = store.getState().notes.notes;
  const currentTasks = store.getState().tasks.tasks;

  const dirtyNoteIds = getDirtyIds(
    currentNotes,
    lastSyncedNotes,
    inFlightNoteIds,
    (n) => String(n.id)
  );
  const dirtyTaskIds = getDirtyIds(
    currentTasks,
    lastSyncedTasks,
    inFlightTaskIds,
    (t) => t.id
  );

  const mergedNotesMap = new Map<string, NoteItem>();
  const baselineNotesMap = new Map<string, NoteItem>();
  let hasUnsyncedNotes = dirtyNoteIds.size > 0;

  for (const n of currentNotes) {
    const idStr = String(n.id);
    if (!deletedNoteIds.has(idStr) || dirtyNoteIds.has(idStr)) {
      mergedNotesMap.set(idStr, n);
      if (lastSyncedNotes && !dirtyNoteIds.has(idStr)) {
        baselineNotesMap.set(idStr, n);
      }
    }
  }
  const remoteNoteIds = new Set<string>();
  for (const rn of activeRemoteNotes) {
    const idStr = String(rn.id);
    remoteNoteIds.add(idStr);
    const local = mergedNotesMap.get(idStr);
    const remoteItem = toNoteItem(rn);
    baselineNotesMap.set(idStr, remoteItem);

    if (dirtyNoteIds.has(idStr)) {
      continue;
    }
    if (!local || (remoteItem.updatedAt ?? 0) >= (local.updatedAt ?? 0)) {
      mergedNotesMap.set(idStr, remoteItem);
    } else {
      // Kept local note is strictly newer than remote; keep baseline at remote so it pushes
      hasUnsyncedNotes = true;
    }
  }
  for (const n of mergedNotesMap.values()) {
    if (!remoteNoteIds.has(String(n.id))) {
      hasUnsyncedNotes = true;
      break;
    }
  }

  const nextNotes = Array.from(mergedNotesMap.values()).sort(
    (a, b) =>
      (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
  );

  const mergedTasksMap = new Map<string, TaskItem>();
  const baselineTasksMap = new Map<string, TaskItem>();
  let hasUnsyncedTasks = dirtyTaskIds.size > 0;

  for (const t of currentTasks) {
    if (!deletedTaskIds.has(t.id) || dirtyTaskIds.has(t.id)) {
      mergedTasksMap.set(t.id, t);
    }
  }
  const remoteTaskIds = new Set<string>();
  for (const rt of activeRemoteTasks) {
    remoteTaskIds.add(rt.id);
    const local = mergedTasksMap.get(rt.id);
    const remoteItem = toTaskItem(rt);
    baselineTasksMap.set(rt.id, remoteItem);

    if (dirtyTaskIds.has(rt.id)) {
      continue;
    }
    if (!local || (remoteItem.updatedAt ?? 0) >= (local.updatedAt ?? 0)) {
      mergedTasksMap.set(rt.id, remoteItem);
    } else {
      hasUnsyncedTasks = true;
    }
  }
  for (const t of mergedTasksMap.values()) {
    if (!remoteTaskIds.has(t.id)) {
      hasUnsyncedTasks = true;
      break;
    }
  }
  const nextTasks = Array.from(mergedTasksMap.values());

  isApplyingRemote = true;
  try {
    store.dispatch(noteActions.hydrate({ notes: nextNotes }));
    store.dispatch(taskActions.hydrateTasks({ tasks: nextTasks }));
    lastSyncedNotes = hasUnsyncedNotes
      ? Array.from(baselineNotesMap.values())
      : store.getState().notes.notes;
    lastSyncedTasks = hasUnsyncedTasks
      ? Array.from(baselineTasksMap.values())
      : store.getState().tasks.tasks;
  } finally {
    isApplyingRemote = false;
  }

  // If any local changes were preserved over remote, schedule a push
  if (hasUnsyncedNotes || hasUnsyncedTasks) {
    schedulePush();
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

let onlineHandler: (() => void) | null = null;

function schedulePush() {
  if (!activeUserId) return;
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
  }
  pushTimer = setTimeout(() => {
    void flushPendingPush();
  }, 600);
}

async function pushNoteChanges(
  userId: string,
  prevNotes: NoteItem[],
  currentNotes: NoteItem[]
): Promise<Set<string>> {
  const prevMap = new Map(prevNotes.map((n) => [String(n.id), n]));
  const currMap = new Map(currentNotes.map((n) => [String(n.id), n]));
  const failedIds = new Set<string>();

  // Deleted notes
  for (const prev of prevNotes) {
    const idStr = String(prev.id);
    if (!currMap.has(idStr)) {
      inFlightNoteIds.add(idStr);
      const mutationId = await enqueueDelete(userId, prev.id);
      try {
        const res = await fetch(`/api/notes/${encodeURIComponent(idStr)}`, {
          method: "DELETE",
        });
        if (res.ok || res.status === 404) {
          await acknowledgeMutation(mutationId);
        } else {
          failedIds.add(idStr);
        }
      } catch (err) {
        failedIds.add(idStr);
        console.warn("[Mori Sync] Failed to delete note in cloud:", err);
      } finally {
        inFlightNoteIds.delete(idStr);
      }
    }
  }

  // Created or updated notes
  for (const curr of currentNotes) {
    const idStr = String(curr.id);
    const prev = prevMap.get(idStr);

    if (!prev) {
      inFlightNoteIds.add(idStr);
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
        } else {
          failedIds.add(idStr);
        }
      } catch (err) {
        failedIds.add(idStr);
        console.warn("[Mori Sync] Failed to create note in cloud:", err);
      } finally {
        inFlightNoteIds.delete(idStr);
      }
    } else if (prev !== curr) {
      inFlightNoteIds.add(idStr);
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
          } else {
            failedIds.add(idStr);
          }
        } else if (res.ok) {
          await acknowledgeMutation(mutationId);
        } else {
          failedIds.add(idStr);
        }
      } catch (err) {
        failedIds.add(idStr);
        console.warn("[Mori Sync] Failed to update note in cloud:", err);
      } finally {
        inFlightNoteIds.delete(idStr);
      }
    }
  }

  return failedIds;
}

async function pushTaskChanges(
  prevTasks: TaskItem[],
  currentTasks: TaskItem[]
): Promise<Set<string>> {
  const prevMap = new Map(prevTasks.map((t) => [t.id, t]));
  const currMap = new Map(currentTasks.map((t) => [t.id, t]));
  const failedIds = new Set<string>();

  // Deleted tasks
  for (const prev of prevTasks) {
    if (!currMap.has(prev.id)) {
      inFlightTaskIds.add(prev.id);
      try {
        const res = await fetch(`/api/tasks/${encodeURIComponent(prev.id)}`, {
          method: "DELETE",
        });
        if (!res.ok && res.status !== 404) {
          failedIds.add(prev.id);
        }
      } catch (err) {
        failedIds.add(prev.id);
        console.warn("[Mori Sync] Failed to delete task in cloud:", err);
      } finally {
        inFlightTaskIds.delete(prev.id);
      }
    }
  }

  // Created or updated tasks
  for (const curr of currentTasks) {
    const prev = prevMap.get(curr.id);
    const mutationId = generateMutationId();

    if (!prev) {
      inFlightTaskIds.add(curr.id);
      try {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...curr, mutationId }),
        });
        if (!res.ok) {
          failedIds.add(curr.id);
        }
      } catch (err) {
        failedIds.add(curr.id);
        console.warn("[Mori Sync] Failed to create task in cloud:", err);
      } finally {
        inFlightTaskIds.delete(curr.id);
      }
    } else if (prev !== curr) {
      inFlightTaskIds.add(curr.id);
      try {
        const res = await fetch(`/api/tasks/${encodeURIComponent(curr.id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...curr, mutationId }),
        });
        if (res.status === 404) {
          const createRes = await fetch("/api/tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...curr, mutationId }),
          });
          if (!createRes.ok) {
            failedIds.add(curr.id);
          }
        } else if (!res.ok) {
          failedIds.add(curr.id);
        }
      } catch (err) {
        failedIds.add(curr.id);
        console.warn("[Mori Sync] Failed to update task in cloud:", err);
      } finally {
        inFlightTaskIds.delete(curr.id);
      }
    }
  }

  return failedIds;
}

async function flushPendingPush(): Promise<void> {
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }

  if (inFlightPush) {
    await inFlightPush;
  }

  const userId = activeUserId;
  if (!userId || isApplyingRemote) return;

  const state = store.getState();
  const currentNotes = state.notes.notes;
  const currentTasks = state.tasks.tasks;

  const hasNoteChanges = Boolean(lastSyncedNotes && currentNotes !== lastSyncedNotes);
  const hasTaskChanges = Boolean(lastSyncedTasks && currentTasks !== lastSyncedTasks);

  if (!hasNoteChanges && !hasTaskChanges) return;

  const prevNotes = lastSyncedNotes;
  const prevTasks = lastSyncedTasks;

  const run = async () => {
    emitSyncStatus("syncing");
    try {
      const [failedNoteIds, failedTaskIds] = await Promise.all([
        hasNoteChanges && prevNotes
          ? pushNoteChanges(userId, prevNotes, currentNotes)
          : Promise.resolve(new Set<string>()),
        hasTaskChanges && prevTasks
          ? pushTaskChanges(prevTasks, currentTasks)
          : Promise.resolve(new Set<string>()),
      ]);

      if (activeUserId !== userId) return;

      if (hasNoteChanges && prevNotes) {
        lastSyncedNotes = buildReconciledSnapshot(
          prevNotes,
          currentNotes,
          failedNoteIds,
          (n) => String(n.id)
        );
      }
      if (hasTaskChanges && prevTasks) {
        lastSyncedTasks = buildReconciledSnapshot(
          prevTasks,
          currentTasks,
          failedTaskIds,
          (t) => t.id
        );
      }

      const hadFailures = failedNoteIds.size > 0 || failedTaskIds.size > 0;
      emitSyncStatus(hadFailures ? "error" : "synced");

      // If more local edits happened while this push was in-flight, schedule another push
      const latest = store.getState();
      if (
        !hadFailures &&
        ((lastSyncedNotes && latest.notes.notes !== lastSyncedNotes) ||
          (lastSyncedTasks && latest.tasks.tasks !== lastSyncedTasks))
      ) {
        schedulePush();
      }
    } catch {
      if (activeUserId === userId) emitSyncStatus("error");
    }
  };

  inFlightPush = run().finally(() => {
    inFlightPush = null;
  });
  await inFlightPush;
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
    schedulePush();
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

  // 5. Retry pending pushes when connectivity returns
  onlineHandler = () => {
    if (activeUserId === userId) {
      void flushPendingPush();
    }
  };
  window.addEventListener("online", onlineHandler);
}

/**
 * Manually triggers a cloud sync (flushes pending local changes and pulls remote state).
 * Returns true if an authenticated user sync ran, or false in guest/local mode.
 */
export async function triggerManualSync(): Promise<boolean> {
  const userId = activeUserId;
  if (!userId) return false;

  emitSyncStatus("syncing");
  try {
    await pullAndReconcile(userId);
    if (activeUserId === userId) emitSyncStatus("synced");
    return true;
  } catch (err) {
    console.warn("[Mori Sync] Manual pull failed:", err);
    if (activeUserId === userId) emitSyncStatus("error");
    throw err;
  }
}

/**
 * Stops cloud synchronization (e.g., on logout).
 */
export function stopCloudSync(): void {
  activeUserId = null;
  lastSyncedNotes = null;
  lastSyncedTasks = null;
  inFlightPush = null;
  inFlightNoteIds.clear();
  inFlightTaskIds.clear();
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
  if (onlineHandler) {
    window.removeEventListener("online", onlineHandler);
    onlineHandler = null;
  }
}
