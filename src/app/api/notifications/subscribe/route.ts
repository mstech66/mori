import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSessionUser } from "@/lib/syncServer";
import { getVapidPublicKey, isWebPushConfigured } from "@/lib/webPushServer";

export async function GET(request: NextRequest) {
  const user = await requireSessionUser(request);
  const endpoint = request.nextUrl.searchParams.get("endpoint")?.trim();

  if (!user && !endpoint) {
    return NextResponse.json({
      configured: isWebPushConfigured(),
      publicKey: getVapidPublicKey() ?? null,
      subscribed: false,
      subscriptionCount: 0,
    });
  }

  const count = await prisma.pushSubscription.count({
    where: {
      ...(user ? { userId: user.id } : {}),
      ...(endpoint ? { endpoint } : {}),
    },
  });

  return NextResponse.json({
    configured: isWebPushConfigured(),
    publicKey: getVapidPublicKey() ?? null,
    subscribed: count > 0,
    subscriptionCount: count,
  });
}

export async function POST(request: NextRequest) {
  const user = await requireSessionUser(request);

  if (!isWebPushConfigured()) {
    return NextResponse.json(
      { error: "Web Push is not configured on the server" },
      { status: 503 }
    );
  }

  let body: {
    subscription?: {
      endpoint?: string;
      keys?: {
        p256dh?: string;
        auth?: string;
      };
    };
    timezone?: string;
  };

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const endpoint = body.subscription?.endpoint?.trim();
  const p256dh = body.subscription?.keys?.p256dh?.trim();
  const auth = body.subscription?.keys?.auth?.trim();

  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json(
      { error: "Valid push subscription is required" },
      { status: 400 }
    );
  }

  const userAgent = request.headers.get("user-agent") || undefined;
  const timezone =
    typeof body.timezone === "string" && body.timezone.trim()
      ? body.timezone.trim()
      : undefined;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.pushSubscription.upsert({
        where: { endpoint },
        create: {
          userId: user ? user.id : null,
          endpoint,
          p256dh,
          auth,
          userAgent,
        },
        update: {
          ...(user ? { userId: user.id } : {}),
          p256dh,
          auth,
          userAgent,
        },
      });

      if (user && timezone) {
        await tx.user.update({
          where: { id: user.id },
          data: { timezone },
        });
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[POST /api/notifications/subscribe] Failed:", err);
    return NextResponse.json(
      { error: "Failed to save notification subscription" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const user = await requireSessionUser(request);

  let endpoint: string | undefined;
  try {
    const body = await request.json();
    if (typeof body?.endpoint === "string") {
      endpoint = body.endpoint.trim();
    }
  } catch {
    // Allow deleting all subscriptions for signed-in user if no body is provided
  }

  if (!user && !endpoint) {
    return NextResponse.json({ ok: true });
  }

  await prisma.pushSubscription.deleteMany({
    where: {
      ...(user ? { userId: user.id } : {}),
      ...(endpoint ? { endpoint } : {}),
    },
  });

  return NextResponse.json({ ok: true });
}
