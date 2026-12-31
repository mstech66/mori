import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTaskDueUtcDate } from "@/lib/taskDueParser";
import { isWebPushConfigured, sendPushToUser } from "@/lib/webPushServer";

const LOOKAHEAD_MS = 2 * 60 * 1000; // 2 minutes ahead
const STALE_CUTOFF_MS = 60 * 60 * 1000; // 60 minutes past due

function isAuthorizedCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleCron(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isWebPushConfigured()) {
    return NextResponse.json(
      { error: "Web Push is not configured" },
      { status: 503 }
    );
  }

  const now = new Date();
  const minDueMs = now.getTime() - STALE_CUTOFF_MS;
  const maxDueMs = now.getTime() + LOOKAHEAD_MS;

  const users = await prisma.user.findMany({
    where: {
      pushSubscriptions: { some: {} },
    },
    select: {
      id: true,
      timezone: true,
      tasks: {
        where: {
          completed: false,
          deletedAt: null,
          remindedAt: null,
          section: { in: ["today", "this_week", "later"] },
        },
        select: {
          id: true,
          title: true,
          section: true,
          dueDisplay: true,
          createdAt: true,
        },
      },
    },
  });

  let checkedTasks = 0;
  let remindersSent = 0;

  for (const user of users) {
    for (const task of user.tasks) {
      checkedTasks += 1;
      const dueDate = getTaskDueUtcDate(task, user.timezone);
      if (!dueDate) continue;

      const dueMs = dueDate.getTime();
      if (dueMs >= minDueMs && dueMs <= maxDueMs) {
        const result = await sendPushToUser(user.id, {
          title: task.title,
          body: task.dueDisplay ? `Due · ${task.dueDisplay}` : "Task due",
          url: "/tasks",
          tag: `mori-task-${task.id}`,
        });

        if (result.sent > 0) {
          remindersSent += 1;
          await prisma.task.updateMany({
            where: { userId: user.id, id: task.id },
            data: { remindedAt: now },
          });
        }
      }
    }
  }

  return NextResponse.json({
    ok: true,
    usersChecked: users.length,
    checkedTasks,
    remindersSent,
    timestamp: now.toISOString(),
  });
}

export async function GET(request: NextRequest) {
  return handleCron(request);
}

export async function POST(request: NextRequest) {
  return handleCron(request);
}
