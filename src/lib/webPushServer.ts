import * as webpush from "web-push";
import { prisma } from "@/lib/prisma";

let vapidConfigured = false;

export function getVapidPublicKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ||
    process.env.NEXT_VAPID_KEY ||
    process.env.VAPID_PUBLIC_KEY ||
    undefined
  );
}

export function isWebPushConfigured(): boolean {
  return Boolean(getVapidPublicKey() && process.env.VAPID_PRIVATE_KEY);
}

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const publicKey = getVapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    return false;
  }
  const subject = process.env.VAPID_SUBJECT || "mailto:hello@mori.app";
  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export interface PushSubscriptionRecord {
  id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export async function sendPushToSubscriptions(
  subscriptions: PushSubscriptionRecord[],
  payload: PushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  if (!ensureVapidConfigured()) {
    throw new Error("VAPID keys are not configured");
  }

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const jsonPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/tasks",
    tag: payload.tag || "mori-task-reminder",
  });

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          jsonPayload
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === "object" && err !== null && "statusCode" in err
            ? Number((err as { statusCode: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          if (sub.id) {
            await prisma.pushSubscription
              .delete({ where: { id: sub.id } })
              .catch(() => {});
          }
          removed += 1;
        } else {
          failed += 1;
          console.error("[webPushServer] Failed to send push:", err);
        }
      }
    })
  );

  return { sent, failed, removed };
}

export async function sendPushToUser(
  userId: string,
  payload: PushPayload
): Promise<{ sent: number; failed: number; removed: number }> {
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { userId },
  });

  return sendPushToSubscriptions(subscriptions, payload);
}
