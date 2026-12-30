import { NextRequest } from "next/server";
import { requireSessionUser, unauthorizedResponse } from "@/lib/syncServer";
import { subscribeUserSync, type SyncBusEvent } from "@/lib/syncBus";

export const dynamic = "force-dynamic";

const STREAM_MAX_DURATION_MS = 50_000;
const HEARTBEAT_INTERVAL_MS = 20_000;

/**
 * GET /api/sync/stream
 * Server-Sent Events stream for instant in-process sync notifications.
 * Intentionally avoids periodic database polling so serverless Postgres (Neon)
 * can suspend when idle and stay well within compute and transfer quotas.
 * Cross-instance updates are picked up on tab focus/visibility and manual sync.
 */
export async function GET(request: NextRequest) {
  const user = await requireSessionUser(request);
  if (!user) return unauthorizedResponse();

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;
      let unsubscribe: (() => void) | null = null;

      const cleanup = () => {
        if (closed) return;
        closed = true;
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

      heartbeatTimer = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          cleanup();
        }
      }, HEARTBEAT_INTERVAL_MS);

      // Signal clean rotation before serverless timeout so the client reconnects
      // with fresh cursors instead of treating it as an error.
      maxDurationTimer = setTimeout(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode("event: timeout\ndata: {}\n\n"));
          } catch {
            // Stream already closed
          }
        }
        cleanup();
      }, STREAM_MAX_DURATION_MS);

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
