"use client";

export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/",
    });
    return registration;
  } catch (err) {
    console.warn("[pushClient] Service worker registration failed:", err);
    return null;
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    if (!registration) return null;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeToPushNotifications(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!isPushSupported()) {
    if (isIosDevice() && !isStandalonePwa()) {
      return {
        ok: false,
        error:
          "On iPhone/iPad, tap Share → Add to Home Screen first, then open Mori from your Home Screen to enable notifications.",
      };
    }
    return {
      ok: false,
      error: "Push notifications are not supported in this browser.",
    };
  }

  let publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) {
    try {
      const cfgRes = await fetch("/api/notifications/subscribe");
      if (cfgRes.ok) {
        const cfg = await cfgRes.json().catch(() => ({}));
        if (typeof cfg.publicKey === "string" && cfg.publicKey) {
          publicKey = cfg.publicKey;
        }
      }
    } catch {}
  }

  if (!publicKey) {
    return {
      ok: false,
      error: "Push notifications are not configured on the server.",
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      error:
        permission === "denied"
          ? "Notification permission was denied. Please allow notifications in your browser or device settings."
          : "Notification permission was not granted.",
    };
  }

  const registration =
    (await registerServiceWorker()) || (await navigator.serviceWorker.ready);
  if (!registration) {
    return { ok: false, error: "Could not register service worker." };
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const timezone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

  const res = await fetch("/api/notifications/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      timezone,
    }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    return {
      ok: false,
      error: data.error || "Failed to save notification subscription.",
    };
  }

  return { ok: true };
}

/**
 * Automatically ensures push notifications are subscribed when supported and
 * not explicitly denied by the browser/device. Safe to call on mount or after
 * sign-in without throwing on browsers that require a user gesture.
 */
export async function ensurePushNotificationsEnabled(): Promise<boolean> {
  if (!isPushSupported()) return false;
  if (Notification.permission === "denied") return false;
  try {
    const res = await subscribeToPushNotifications();
    return res.ok;
  } catch {
    return false;
  }
}

export async function unsubscribeFromPushNotifications(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const subscription = await getCurrentPushSubscription();
    const endpoint = subscription?.endpoint;
    if (subscription) {
      await subscription.unsubscribe();
    }
    const res = await fetch("/api/notifications/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(endpoint ? { endpoint } : {}),
    });
    if (!res.ok) {
      return { ok: false, error: "Failed to remove subscription." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Failed to unsubscribe." };
  }
}

export async function isPushSubscribedOnServer(
  endpoint: string
): Promise<boolean> {
  try {
    const res = await fetch(
      `/api/notifications/subscribe?endpoint=${encodeURIComponent(endpoint)}`
    );
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    return Boolean(data.subscribed);
  } catch {
    return false;
  }
}

export async function sendTestPushNotification(): Promise<{
  ok: boolean;
  error?: string;
}> {
  try {
    const sub = await getCurrentPushSubscription();
    const endpoint = sub?.endpoint;

    let res = await fetch("/api/notifications/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(endpoint ? { endpoint } : {}),
    });

    if (res.status === 404 && sub) {
      // Self-heal if the browser holds a subscription that wasn't saved to DB yet
      const timezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const syncRes = await fetch("/api/notifications/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), timezone }),
      });
      if (syncRes.ok) {
        res = await fetch("/api/notifications/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
      }
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || "Failed to send test notification." };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Network error sending test notification." };
  }
}
