"use client";

import store, { hydrationPromise } from "@/store/Index";
import { noteActions, type NoteItem } from "@/store/Note";
import { taskActions, type TaskItem } from "@/store/Task";
import { guestNotes, userNotes, syncMeta } from "./db";
import { markNotesPersisted, setPersistenceUserId } from "./persistence";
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
let initialSyncSucceeded = false;
let lastSyncedNotes: NoteItem[] | null = null;
let lastSyncedTasks: TaskItem[] | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let ssePullTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightPush: Promise<void> | null = null;
let inFlightPull: Promise<void> | null = null;
let pullAgain = false;
let lastKnownNoteCursor = 0;
let lastKnownTaskCursor = 0;
let lastSelfPushAt = 0;
let lastPullSucceededAt = 0;
let eventSource: EventSource | null = null;
let sseReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let sseErrorBackoffMs = 0;
let broadcastChannel: BroadcastChannel | null = null;

const MIN_FOCUS_PULL_INTERVAL_MS = 10_000;
const SSE_ROTATE_RECONNECT_MS = 5_000;
const SSE_INITIAL_ERROR_BACKOFF_MS = 15_000;
const SSE_MAX_ERROR_BACKOFF_MS = 5 * 60_000;
const inFlightNoteIds = new Set<string>();
const inFlightTaskIds = new Set<string>();
let unsubscribeStore: (() => void) | null = null;
let focusHandler: (() => void) | null = null;
let offlineHandler: (() => void) | null = null;
let visibilityHandler: (() => void) | null = null;
let pagehideHandler: (() => void) | null = null;

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let index = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (index < items.length) {
        const current = items[index++];
        await worker(current);
      }
    }
  );
  await Promise.all(workers);
}

function areNoteImagesEqual(a?: string[], b?: string[]): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    if (listA[i] !== listB[i]) return false;
  }
  return true;
}

function areNotesDataEqual(x: NoteItem, y: NoteItem): boolean {
  return (
    String(x.id) === String(y.id) &&
    (x.title ?? null) === (y.title ?? null) &&
    (x.content ?? null) === (y.content ?? null) &&
    (x.color ?? "#ffffff") === (y.color ?? "#ffffff") &&
    (x.type === "photo" ? "photo" : "text") ===
      (y.type === "photo" ? "photo" : "text") &&
    (x.tag ?? "") === (y.tag ?? "") &&
    Boolean(x.pinned) === Boolean(y.pinned) &&
    (x.pinOrder ?? null) === (y.pinOrder ?? null) &&
    areNoteImagesEqual(x.images, y.images)
  );
}

function areNotesEquivalent(a: NoteItem[], b: NoteItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      !areNotesDataEqual(x, y) ||
      x.updatedAt !== y.updatedAt ||
      x.createdAt !== y.createdAt
    ) {
      return false;
    }
  }
  return true;
}

function areTasksDataEqual(x: TaskItem, y: TaskItem): boolean {
  return (
    x.id === y.id &&
    x.title === y.title &&
    Boolean(x.completed) === Boolean(y.completed) &&
    (x.section ?? "today") === (y.section ?? "today") &&
    (x.dueDisplay ?? "") === (y.dueDisplay ?? "") &&
    (x.sourceNote ?? null) === (y.sourceNote ?? null) &&
    (x.completedAt ?? null) === (y.completedAt ?? null) &&
    JSON.stringify(x.tags ?? []) === JSON.stringify(y.tags ?? []) &&
    JSON.stringify(x.subtasks ?? []) === JSON.stringify(y.subtasks ?? [])
  );
}

function areTasksEquivalent(a: TaskItem[], b: TaskItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (!areTasksDataEqual(x, y) || x.updatedAt !== y.updatedAt) {
      return false;
    }
  }
  return true;
}

function toNoteItem(remote: NoteItem): NoteItem {
  return {
    id: remote.id,
    title: remote.title ?? null,
    content: remote.content ?? null,
    color: remote.color ?? "#ffffff",
    type: remote.type === "photo" ? "photo" : "text",
    pinned: Boolean(remote.pinned),
    pinOrder: typeof remote.pinOrder === "number" ? remote.pinOrder : undefined,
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
    subtasks: Array.isArray(remote.subtasks) ? remote.subtasks : [],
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
  getId: (item: T) => string,
  isEqual?: (a: T, b: T) => boolean
): Set<string> {
  const dirty = new Set<string>(inFlight);
  if (!synced) return dirty;

  const syncedMap = new Map(synced.map((item) => [getId(item), item]));
  const currentMap = new Map(current.map((item) => [getId(item), item]));

  for (const [id, curr] of currentMap) {
    const syncedItem = syncedMap.get(id);
    if (!syncedItem) {
      dirty.add(id);
    } else if (syncedItem !== curr && (!isEqual || !isEqual(syncedItem, curr))) {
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

  if (inFlightPull) {
    pullAgain = true;
    await inFlightPull;
    return;
  }

  const exec = async () => {
    do {
      pullAgain = false;
      await pullAndReconcileOnce(userId);
    } while (pullAgain && activeUserId === userId);
  };

  inFlightPull = exec().finally(() => {
    inFlightPull = null;
  });
  await inFlightPull;
}

async function pullAndReconcileOnce(userId: string): Promise<void> {
  if (activeUserId !== userId) return;

  // Flush any pending or in-flight local pushes before pulling remote state
  await flushPendingPush();
  if (activeUserId !== userId) return;

  const meta = await syncMeta.get(userId);
  const prePullNotesCount = store.getState().notes.notes.length;
  const prePullTasksCount = store.getState().tasks.tasks.length;
  // Never rely on an incremental cursor if local state has no cached notes/tasks
  const startCursor =
    meta?.fullResyncRequired || prePullNotesCount === 0
      ? 0
      : meta?.lastCursor ?? 0;
  const taskStartCursor =
    meta?.fullResyncRequired || prePullTasksCount === 0
      ? 0
      : meta?.lastTaskCursor ?? 0;

  let [notePull, taskPull] = await Promise.all([
    fetchAllRemoteNotes(startCursor),
    fetchAllRemoteTasks(taskStartCursor),
  ]);

  if (notePull.fullResyncRequired) {
    await userNotes.clearForUser(userId);
    notePull = await fetchAllRemoteNotes(0);
  }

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
    (n) => String(n.id),
    areNotesDataEqual
  );
  const dirtyTaskIds = getDirtyIds(
    currentTasks,
    lastSyncedTasks,
    inFlightTaskIds,
    (t) => t.id,
    areTasksDataEqual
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
      const preserved =
        local &&
        areNotesDataEqual(local, remoteItem) &&
        local.updatedAt === remoteItem.updatedAt &&
        local.createdAt === remoteItem.createdAt
          ? local
          : remoteItem;
      mergedNotesMap.set(idStr, preserved);
      baselineNotesMap.set(idStr, preserved);
    } else {
      // Kept local note is strictly newer than remote; keep baseline at remote so it pushes
      hasUnsyncedNotes = true;
    }
  }
  if (startCursor === 0) {
    for (const n of mergedNotesMap.values()) {
      if (!remoteNoteIds.has(String(n.id))) {
        hasUnsyncedNotes = true;
        break;
      }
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
      const preserved =
        local &&
        areTasksDataEqual(local, remoteItem) &&
        local.updatedAt === remoteItem.updatedAt
          ? local
          : remoteItem;
      mergedTasksMap.set(rt.id, preserved);
      baselineTasksMap.set(rt.id, preserved);
    } else {
      hasUnsyncedTasks = true;
    }
  }
  if (taskStartCursor === 0) {
    for (const t of mergedTasksMap.values()) {
      if (!remoteTaskIds.has(t.id)) {
        hasUnsyncedTasks = true;
        break;
      }
    }
  }
  const nextTasks = Array.from(mergedTasksMap.values());

  const notesChanged = !areNotesEquivalent(currentNotes, nextNotes);
  const tasksChanged = !areTasksEquivalent(currentTasks, nextTasks);

  isApplyingRemote = true;
  try {
    if (notesChanged) {
      store.dispatch(noteActions.hydrate({ notes: nextNotes }));
    }
    if (tasksChanged) {
      store.dispatch(taskActions.hydrateTasks({ tasks: nextTasks }));
    }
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

  const cursorChanged =
    !meta ||
    Boolean(meta.fullResyncRequired) ||
    notePull.newCursor !== meta.lastCursor ||
    taskPull.newCursor !== meta.lastTaskCursor;

  lastKnownNoteCursor = notePull.newCursor;
  lastKnownTaskCursor = taskPull.newCursor;

  const shouldPersistNotes = notesChanged || activeRemoteNotes.length > 0;
  await Promise.all([
    shouldPersistNotes
      ? userNotes.putAll(nextNotes.map((n) => ({ ...n, userId })))
      : Promise.resolve(),
    deletedNoteIds.size > 0
      ? userNotes.deleteMany(userId, Array.from(deletedNoteIds))
      : Promise.resolve(),
    cursorChanged
      ? syncMeta.set({
          userId,
          lastCursor: notePull.newCursor,
          lastTaskCursor: taskPull.newCursor,
          fullResyncRequired: false,
        })
      : Promise.resolve(),
  ]);
  markNotesPersisted(store.getState().notes.notes);
}

let onlineHandler: (() => void) | null = null;

function schedulePush() {
  if (!activeUserId) return;
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
  }
  pushTimer = setTimeout(() => {
    void flushPendingPush();
  }, 350);
}

async function pushNoteChanges(
  userId: string,
  prevNotes: NoteItem[],
  currentNotes: NoteItem[]
): Promise<Set<string>> {
  const prevMap = new Map(prevNotes.map((n) => [String(n.id), n]));
  const currMap = new Map(currentNotes.map((n) => [String(n.id), n]));
  const failedIds = new Set<string>();

  const deletedNotes = prevNotes.filter((prev) => !currMap.has(String(prev.id)));
  const createdOrUpdated = currentNotes.filter((curr) => {
    const prev = prevMap.get(String(curr.id));
    if (!prev) return true;
    if (prev === curr) return false;
    return !areNotesDataEqual(prev, curr);
  });

  await Promise.all([
    runWithConcurrency(deletedNotes, 5, async (prev) => {
      const idStr = String(prev.id);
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
    }),
    runWithConcurrency(createdOrUpdated, 5, async (curr) => {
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
      } else {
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
    }),
  ]);

  return failedIds;
}

async function pushTaskChanges(
  prevTasks: TaskItem[],
  currentTasks: TaskItem[]
): Promise<Set<string>> {
  const prevMap = new Map(prevTasks.map((t) => [t.id, t]));
  const currMap = new Map(currentTasks.map((t) => [t.id, t]));
  const failedIds = new Set<string>();

  const deletedTasks = prevTasks.filter((prev) => !currMap.has(prev.id));
  const createdOrUpdated = currentTasks.filter((curr) => {
    const prev = prevMap.get(curr.id);
    if (!prev) return true;
    if (prev === curr) return false;
    return !areTasksDataEqual(prev, curr);
  });

  await Promise.all([
    runWithConcurrency(deletedTasks, 5, async (prev) => {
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
    }),
    runWithConcurrency(createdOrUpdated, 5, async (curr) => {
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
            console.warn(
              `[Mori Sync] Failed to create task ${curr.id}: HTTP ${res.status}`,
              await res.text().catch(() => "")
            );
          }
        } catch (err) {
          failedIds.add(curr.id);
          console.warn("[Mori Sync] Failed to create task in cloud:", err);
        } finally {
          inFlightTaskIds.delete(curr.id);
        }
      } else {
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
              console.warn(
                `[Mori Sync] Failed to recreate missing task ${curr.id}: HTTP ${createRes.status}`,
                await createRes.text().catch(() => "")
              );
            }
          } else if (!res.ok) {
            failedIds.add(curr.id);
            console.warn(
              `[Mori Sync] Failed to update task ${curr.id}: HTTP ${res.status}`,
              await res.text().catch(() => "")
            );
          }
        } catch (err) {
          failedIds.add(curr.id);
          console.warn("[Mori Sync] Failed to update task in cloud:", err);
        } finally {
          inFlightTaskIds.delete(curr.id);
        }
      }
    }),
  ]);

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
      if (!hadFailures) {
        lastSelfPushAt = Date.now();
        broadcastChannel?.postMessage({ userId, ts: lastSelfPushAt });
      }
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

async function runCloudPullAndMark(userId: string): Promise<void> {
  await pullAndReconcile(userId);
  if (activeUserId === userId) {
    initialSyncSucceeded = true;
    lastPullSucceededAt = Date.now();
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    emitSyncStatus("synced");
  }
}

function triggerThrottledPull(userId: string, label: string): void {
  if (activeUserId !== userId) return;
  if (inFlightPull) return;
  if (
    initialSyncSucceeded &&
    Date.now() - lastPullSucceededAt < MIN_FOCUS_PULL_INTERVAL_MS
  ) {
    return;
  }
  emitSyncStatus("syncing");
  void runCloudPullAndMark(userId).catch((err) => {
    console.warn(`[Mori Sync] ${label} pull failed:`, err);
    if (activeUserId === userId) emitSyncStatus("error");
  });
}

function scheduleRealtimePull(userId: string): void {
  if (activeUserId !== userId) return;
  if (ssePullTimer !== null) {
    clearTimeout(ssePullTimer);
  }
  ssePullTimer = setTimeout(() => {
    ssePullTimer = null;
    if (activeUserId !== userId) return;
    void runCloudPullAndMark(userId).catch((err) => {
      console.warn("[Mori Sync] Realtime pull failed:", err);
    });
  }, 150);
}

function disconnectRealtimeStream(): void {
  if (sseReconnectTimer !== null) {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = null;
  }
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function scheduleStreamReconnect(userId: string, delayMs: number): void {
  if (
    activeUserId !== userId ||
    document.visibilityState !== "visible" ||
    navigator.onLine === false
  ) {
    return;
  }
  if (sseReconnectTimer !== null) {
    clearTimeout(sseReconnectTimer);
  }
  sseReconnectTimer = setTimeout(() => {
    sseReconnectTimer = null;
    connectRealtimeStream(userId);
  }, delayMs);
}

function connectRealtimeStream(userId: string): void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") return;
  if (activeUserId !== userId) return;
  if (document.visibilityState !== "visible" || navigator.onLine === false) return;

  disconnectRealtimeStream();

  const url = `/api/sync/stream?noteCursor=${lastKnownNoteCursor}&taskCursor=${lastKnownTaskCursor}`;
  const es = new EventSource(url);
  eventSource = es;

  es.onopen = () => {
    if (activeUserId === userId && eventSource === es) {
      sseErrorBackoffMs = 0;
    }
  };

  es.addEventListener("sync", (evt) => {
    if (activeUserId !== userId) return;
    try {
      const data = JSON.parse((evt as MessageEvent<string>).data) as {
        noteCursor?: number;
        taskCursor?: number;
      };
      if (
        data.noteCursor &&
        data.noteCursor <= lastKnownNoteCursor &&
        (!data.taskCursor || data.taskCursor <= lastKnownTaskCursor)
      ) {
        return;
      }
    } catch {
      // Ignore parse errors and pull anyway
    }
    // Skip redundant immediate pull if this tab just pushed within the last 500ms
    if (Date.now() - lastSelfPushAt < 500 && !inFlightPush) {
      return;
    }
    scheduleRealtimePull(userId);
  });

  es.addEventListener("timeout", () => {
    if (activeUserId !== userId || eventSource !== es) return;
    sseErrorBackoffMs = 0;
    disconnectRealtimeStream();
    scheduleStreamReconnect(userId, SSE_ROTATE_RECONNECT_MS);
  });

  es.onerror = () => {
    if (activeUserId !== userId || eventSource !== es) return;
    // Manage reconnects manually with backoff and fresh cursors so errors
    // (like DB quota exhaustion or offline blips) never trigger a reconnect storm.
    disconnectRealtimeStream();
    const delay =
      sseErrorBackoffMs > 0
        ? Math.min(sseErrorBackoffMs * 2, SSE_MAX_ERROR_BACKOFF_MS)
        : SSE_INITIAL_ERROR_BACKOFF_MS;
    sseErrorBackoffMs = delay;
    scheduleStreamReconnect(userId, delay);
  };
}

function scheduleInitialRetry(userId: string): void {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
  }
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (activeUserId !== userId || initialSyncSucceeded) return;
    emitSyncStatus("syncing");
    void runCloudPullAndMark(userId).catch((err) => {
      console.warn("[Mori Sync] Retry pull failed:", err);
      if (activeUserId === userId) emitSyncStatus("error");
    });
  }, 4000);
}

/**
 * Starts cloud synchronization for an authenticated user.
 */
export async function startCloudSync(userId: string): Promise<void> {
  if (activeUserId === userId) return;
  stopCloudSync();
  activeUserId = userId;
  initialSyncSucceeded = false;
  setPersistenceUserId(userId);

  await hydrationPromise;
  if (activeUserId !== userId) return;

  // Hydrate cached user_notes immediately from IndexedDB so notes appear
  // instantaneously on startup/restart even if the network is slow or offline.
  const [localGuestNotes, cachedUserNotes, existingMeta] = await Promise.all([
    guestNotes.getAll(),
    userNotes.getAllForUser(userId),
    syncMeta.get(userId),
  ]);
  if (activeUserId !== userId) return;

  if (cachedUserNotes.length > 0) {
    const cachedMap = new Map<string, NoteItem>();
    for (const cn of cachedUserNotes) {
      cachedMap.set(String(cn.id), toNoteItem(cn));
    }
    for (const gn of store.getState().notes.notes) {
      const idStr = String(gn.id);
      const existing = cachedMap.get(idStr);
      if (!existing || (gn.updatedAt ?? 0) >= (existing.updatedAt ?? 0)) {
        cachedMap.set(idStr, gn);
      }
    }
    const hydratedList = Array.from(cachedMap.values()).sort(
      (a, b) =>
        (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
    );
    isApplyingRemote = true;
    try {
      store.dispatch(noteActions.hydrate({ notes: hydratedList }));
      markNotesPersisted(store.getState().notes.notes);
    } finally {
      isApplyingRemote = false;
    }
  }

  emitSyncStatus("syncing");
  try {
    // 1. Only merge genuine guest notes (or local tasks on first-time login)
    const state = store.getState();
    const localNotesToMerge = localGuestNotes;
    const localTasksToMerge = !existingMeta ? state.tasks.tasks : [];

    if (localNotesToMerge.length > 0 || localTasksToMerge.length > 0) {
      await syncLocalToCloud(localNotesToMerge, localTasksToMerge);
    }

    // 2. Pull authoritative cloud state and reconcile with Redux
    await runCloudPullAndMark(userId);
  } catch (err) {
    console.warn("[Mori Sync] Initial sync failed:", err);
    lastSyncedNotes = store.getState().notes.notes;
    lastSyncedTasks = store.getState().tasks.tasks;
    if (activeUserId === userId) {
      emitSyncStatus("error");
      scheduleInitialRetry(userId);
    }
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

  // 4. Re-sync when window regains focus (throttled to avoid duplicate pulls with visibilitychange)
  focusHandler = () => {
    triggerThrottledPull(userId, "Focus");
  };
  window.addEventListener("focus", focusHandler);

  // 5. Retry initial pull or pending pushes when connectivity returns, and reconnect SSE
  onlineHandler = () => {
    if (activeUserId !== userId) return;
    connectRealtimeStream(userId);
    if (!initialSyncSucceeded) {
      emitSyncStatus("syncing");
      void runCloudPullAndMark(userId).catch((err) => {
        console.warn("[Mori Sync] Online pull failed:", err);
        if (activeUserId === userId) emitSyncStatus("error");
      });
    } else {
      void flushPendingPush();
    }
  };
  window.addEventListener("online", onlineHandler);

  offlineHandler = () => {
    disconnectRealtimeStream();
  };
  window.addEventListener("offline", offlineHandler);

  // 6. Flush pending local pushes on hide/unload; pause/resume SSE with tab visibility
  visibilityHandler = () => {
    if (activeUserId !== userId) return;
    if (document.visibilityState === "hidden") {
      if (pushTimer !== null) {
        void flushPendingPush();
      }
      disconnectRealtimeStream();
    } else if (document.visibilityState === "visible") {
      connectRealtimeStream(userId);
      triggerThrottledPull(userId, "Visibility");
    }
  };
  document.addEventListener("visibilitychange", visibilityHandler);

  pagehideHandler = () => {
    if (pushTimer !== null) {
      void flushPendingPush();
    }
    disconnectRealtimeStream();
  };
  window.addEventListener("pagehide", pagehideHandler);

  // 7. Real-time cross-device SSE stream + same-browser BroadcastChannel
  connectRealtimeStream(userId);

  if (typeof BroadcastChannel !== "undefined") {
    broadcastChannel = new BroadcastChannel("mori-sync");
    broadcastChannel.onmessage = (evt: MessageEvent<{ userId?: string }>) => {
      if (activeUserId === userId && evt.data?.userId === userId) {
        scheduleRealtimePull(userId);
      }
    };
  }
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
  initialSyncSucceeded = false;
  setPersistenceUserId(null);
  lastSyncedNotes = null;
  lastSyncedTasks = null;
  lastKnownNoteCursor = 0;
  lastKnownTaskCursor = 0;
  lastPullSucceededAt = 0;
  sseErrorBackoffMs = 0;
  inFlightPush = null;
  inFlightPull = null;
  pullAgain = false;
  inFlightNoteIds.clear();
  inFlightTaskIds.clear();
  disconnectRealtimeStream();
  if (broadcastChannel) {
    broadcastChannel.close();
    broadcastChannel = null;
  }
  emitSyncStatus("idle");
  if (pushTimer !== null) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (ssePullTimer !== null) {
    clearTimeout(ssePullTimer);
    ssePullTimer = null;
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
  if (offlineHandler) {
    window.removeEventListener("offline", offlineHandler);
    offlineHandler = null;
  }
  if (visibilityHandler) {
    document.removeEventListener("visibilitychange", visibilityHandler);
    visibilityHandler = null;
  }
  if (pagehideHandler) {
    window.removeEventListener("pagehide", pagehideHandler);
    pagehideHandler = null;
  }
}
