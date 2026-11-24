/**
 * Sync Queue Utilities — mutation idempotency key generation and queue management.
 *
 * Every local mutation (create/update/delete) is wrapped with a unique
 * `mutationId` and queued in the `sync_queue` IndexedDB store before being
 * sent to the server. This ensures:
 *
 * 1. Offline mutations are preserved and retried on reconnect.
 * 2. Lost-response retries are idempotent (server checks `lastMutationId`).
 * 3. The logout safeguard can inspect pending mutations before clearing data.
 */

import { syncQueue, type SyncQueueEntry } from "./db";
import type { NoteItem } from "@/store/Note";

// ---------------------------------------------------------------------------
// Idempotency Key Generation
// ---------------------------------------------------------------------------

/**
 * Generates a unique mutation ID.
 * Uses crypto.randomUUID() where available, with a Date.now()-based fallback.
 */
export function generateMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback for environments without crypto.randomUUID
  return `mut_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
}

// ---------------------------------------------------------------------------
// Queue Operations
// ---------------------------------------------------------------------------

/**
 * Enqueues a "create" mutation.
 */
export async function enqueueCreate(
  userId: string,
  note: NoteItem
): Promise<string> {
  const mutationId = generateMutationId();
  const entry: SyncQueueEntry = {
    mutationId,
    userId,
    action: "create",
    payload: note,
    queuedAt: Date.now(),
    retryCount: 0,
  };
  await syncQueue.enqueue(entry);
  return mutationId;
}

/**
 * Enqueues an "update" mutation with optimistic concurrency version.
 */
export async function enqueueUpdate(
  userId: string,
  note: NoteItem,
  baseVersion: number
): Promise<string> {
  const mutationId = generateMutationId();
  const entry: SyncQueueEntry = {
    mutationId,
    userId,
    action: "update",
    payload: note,
    baseVersion,
    queuedAt: Date.now(),
    retryCount: 0,
  };
  await syncQueue.enqueue(entry);
  return mutationId;
}

/**
 * Enqueues a "delete" mutation (soft-delete).
 */
export async function enqueueDelete(
  userId: string,
  noteId: string | number
): Promise<string> {
  const mutationId = generateMutationId();
  const entry: SyncQueueEntry = {
    mutationId,
    userId,
    action: "delete",
    payload: { id: noteId, title: null, content: null },
    queuedAt: Date.now(),
    retryCount: 0,
  };
  await syncQueue.enqueue(entry);
  return mutationId;
}

/**
 * Retrieves all pending mutations for a user, ordered by queue time.
 */
export async function getPendingMutations(
  userId: string
): Promise<SyncQueueEntry[]> {
  const entries = await syncQueue.getAllForUser(userId);
  return entries.sort((a, b) => a.queuedAt - b.queuedAt);
}

/**
 * Marks a mutation as successfully applied and removes it from the queue.
 */
export async function acknowledgeMutation(mutationId: string): Promise<void> {
  await syncQueue.dequeue(mutationId);
}

/**
 * Increments the retry count for a failed mutation.
 */
export async function markRetry(mutationId: string): Promise<void> {
  await syncQueue.updateRetry(mutationId);
}

/**
 * Returns the count of pending mutations for the logout safeguard check.
 */
export async function countPending(userId: string): Promise<number> {
  return syncQueue.countForUser(userId);
}
