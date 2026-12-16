import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/syncServer";
import {
  isWebPushConfigured,
  sendPushToSubscriptions,
  sendPushToUser,
} from "@/lib/webPushServer";

const TEST_PAYLOAD = {
  title: "Task reminders enabled",
  body: "You'll be notified here when tasks are due.",
  url: "/tasks",
  tag: "mori-test-notification",
};

export async function POST(request: NextRequest) {
  const user = await requireSessionUser(request);

  if (!isWebPushConfigured()) {
    return NextResponse.json(
      { error: "Web Push is not configured on the server" },
      { status: 503 }
    );
  }

  let endpoint: string | undefined;
  try {
    const body = await request.json();
    if (typeof body?.endpoint === "string" && body.endpoint.trim()) {
      endpoint = body.endpoint.trim();
    }
  } catch {
    // Optional body
  }

  if (user && !endpoint) {
    const result = await sendPushToUser(user.id, TEST_PAYLOAD);
    if (result.sent === 0) {
      return NextResponse.json(
        {
          error: "No active push subscriptions found for your account",
          ...result,
        },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, ...result });
  }

  if (!endpoint) {
    return NextResponse.json(
      { error: "No active push subscription found for this device" },
      { status: 404 }
    );
  }

  const sub = await prisma.pushSubscription.findUnique({
    where: { endpoint },
  });

  if (!sub) {
    return NextResponse.json(
      { error: "No active push subscription found for this device" },
      { status: 404 }
    );
  }

  const result = await sendPushToSubscriptions([sub], TEST_PAYLOAD);
  if (result.sent === 0) {
    return NextResponse.json(
      { error: "Failed to deliver test notification to this device", ...result },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, ...result });
}
