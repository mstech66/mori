"use client";

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL:
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
});

export const { useSession, signIn, signOut, updateUser, deleteUser } = authClient;

export interface CachedUserDisplay {
  name?: string | null;
  email?: string | null;
  image?: string | null;
}

const CACHED_USER_KEY = "mori-cached-user";
let cachedSnapshot: CachedUserDisplay | null | undefined;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function subscribeCachedUser(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedUserSnapshot(): CachedUserDisplay | null {
  if (typeof window === "undefined") return null;
  if (cachedSnapshot !== undefined) return cachedSnapshot;
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY);
    if (!raw) {
      cachedSnapshot = null;
      return null;
    }
    const parsed = JSON.parse(raw) as CachedUserDisplay;
    cachedSnapshot = {
      name: parsed?.name ?? null,
      email: parsed?.email ?? null,
      image: parsed?.image ?? null,
    };
    return cachedSnapshot;
  } catch {
    cachedSnapshot = null;
    return null;
  }
}

export function getServerCachedUserSnapshot(): CachedUserDisplay | null {
  return null;
}

export function setCachedUserDisplay(user: CachedUserDisplay | null): void {
  if (typeof window === "undefined") return;
  const next: CachedUserDisplay | null = user
    ? {
        name: user.name ?? null,
        email: user.email ?? null,
        image: user.image ?? null,
      }
    : null;

  const prev = getCachedUserSnapshot();
  if (
    prev === next ||
    (prev &&
      next &&
      prev.name === next.name &&
      prev.email === next.email &&
      prev.image === next.image)
  ) {
    return;
  }

  cachedSnapshot = next;
  try {
    if (next) {
      window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(next));
    } else {
      window.localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // Ignore storage errors (private mode / quota)
  }
  notifyListeners();
}
