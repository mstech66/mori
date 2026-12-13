import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSessionUser, unauthorizedResponse } from "@/lib/syncServer";
import { subscribeUserSync, type SyncBusEvent } from "@/lib/syncBus";

export const dynamic = "force-dynamic";

const STREAM_MAX_DURATION_MS = 50_000;
const DB_POLL_INTERVAL_MS = 3_000;
const HEARTBEAT_INTERVAL_MS = 20_000;

/**
 * GET /api/sync/stream?noteCursor=0&taskCursor=0
 * Server-Sent Events stream for real-time note & task sync across open devices.
 * Combines instant in-process notifications with a lightweight indexed cursor
 * check so updates propagate even across separate serverless instances.
 */
export async function GET(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  let lastNoteCursor = Math.max(
    0,
    Number(request.nextUrl.searchParams.get("noteCursor")) || 0
  );
  let lastTaskCursor = Math.max(
    0,
    Number(request.nextUrl.searchParams.get("taskCursor")) || 0
  );

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;
      let unsubscribe: (() => void) | null = null;

      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        if (maxDurationTimer) clearTimeout(maxDurationTimer);
        if (unsubscribe) unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      const sendEvent = (event: SyncBusEvent) => {
        if (closed) return;
        if (event.noteCursor && event.noteCursor > lastNoteCursor) {
          lastNoteCursor = event.noteCursor;
        }
        if (event.taskCursor && event.taskCursor > lastTaskCursor) {
          lastTaskCursor = event.taskCursor;
        }
        try {
          controller.enqueue(
            encoder.encode(`event: sync\ndata: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          cleanup();
        }
      };

      // Initial comment so the browser opens the stream immediately
      try {
        controller.enqueue(encoder.encode(": connected\n\n"));
      } catch {
        cleanup();
        return;
      }

      unsubscribe = subscribeUserSync(user.id, sendEvent);

      // Lightweight indexed MAX(syncCursor) check for multi-instance / serverless deployments
      let checking = false;
      pollTimer = setInterval(() => {
        if (closed || checking) return;
        checking = true;
        void Promise.all([
          prisma.note.aggregate({
            where: { userId: user.id },
            _max: { syncCursor: true },
          }),
          prisma.task.aggregate({
            where: { userId: user.id },
            _max: { syncCursor: true },
          }),
        ])
          .then(([noteAgg, taskAgg]) => {
            if (closed) return;
            const maxNote = Number(noteAgg._max.syncCursor ?? 0);
            const maxTask = Number(taskAgg._max.syncCursor ?? 0);
            const notesChanged = maxNote > lastNoteCursor;
            const tasksChanged = maxTask > lastTaskCursor;

            if (notesChanged || tasksChanged) {
              sendEvent({
                scope:
                  notesChanged && tasksChanged
                    ? "all"
                    : notesChanged
                      ? "notes"
                      : "tasks",
                noteCursor: maxNote,
                taskCursor: maxTask,
                ts: Date.now(),
              });
            }
          })
          .catch(() => {
            // Ignore transient DB errors during background check
          })
          .finally(() => {
            checking = false;
          });
      }, DB_POLL_INTERVAL_MS);

      heartbeatTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          cleanup();
        }
      }, HEARTBEAT_INTERVAL_MS);

      // Cleanly close before serverless timeout so EventSource reconnects smoothly
      maxDurationTimer = setTimeout(cleanup, STREAM_MAX_DURATION_MS);

      request.signal.addEventListener("abort", cleanup, { once: true });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
