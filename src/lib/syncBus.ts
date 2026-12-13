export type SyncScope = "notes" | "tasks" | "all";

export interface SyncBusEvent {
  scope: SyncScope;
  noteCursor?: number;
  taskCursor?: number;
  ts: number;
}

type SyncListener = (event: SyncBusEvent) => void;

const globalForSyncBus = globalThis as unknown as {
  __moriSyncListeners?: Map<string, Set<SyncListener>>;
};

function getListenerMap(): Map<string, Set<SyncListener>> {
  if (!globalForSyncBus.__moriSyncListeners) {
    globalForSyncBus.__moriSyncListeners = new Map();
  }
  return globalForSyncBus.__moriSyncListeners;
}

export function subscribeUserSync(
  userId: string,
  listener: SyncListener
): () => void {
  const map = getListenerMap();
  let set = map.get(userId);
  if (!set) {
    set = new Set();
    map.set(userId, set);
  }
  set.add(listener);

  return () => {
    const current = map.get(userId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      map.delete(userId);
    }
  };
}

export function notifyUserSync(
  userId: string,
  scope: SyncScope = "all",
  cursors?: { noteCursor?: number; taskCursor?: number }
): void {
  const set = getListenerMap().get(userId);
  if (!set || set.size === 0) return;

  const event: SyncBusEvent = {
    scope,
    noteCursor: cursors?.noteCursor,
    taskCursor: cursors?.taskCursor,
    ts: Date.now(),
  };

  for (const listener of set) {
    try {
      listener(event);
    } catch {
      // Ignore closed stream listener errors
    }
  }
}
