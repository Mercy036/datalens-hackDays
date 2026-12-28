"use client";

type ClientCacheEntry<T> = {
  value: T;
  expiresAt: number;
};

const PREFIX = "dl:c:v1";

function makeKey(userId: string | null | undefined, scope: string, key: string): string {
  const safeUser = (userId || "guest").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeScope = scope.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${PREFIX}:u:${safeUser}:s:${safeScope}:${key}`;
}

export function getClientCache<T>(
  userId: string | null | undefined,
  scope: string,
  key: string
): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(makeKey(userId, scope, key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClientCacheEntry<T>;
    if (!parsed || typeof parsed.expiresAt !== "number" || Date.now() > parsed.expiresAt) {
      window.localStorage.removeItem(makeKey(userId, scope, key));
      return null;
    }
    return parsed.value;
  } catch {
    return null;
  }
}

export function setClientCache<T>(
  userId: string | null | undefined,
  scope: string,
  key: string,
  value: T,
  ttlSeconds: number = 120
): void {
  if (typeof window === "undefined") return;
  try {
    const entry: ClientCacheEntry<T> = {
      value,
      expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
    };
    window.localStorage.setItem(makeKey(userId, scope, key), JSON.stringify(entry));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearClientCacheScope(
  userId: string | null | undefined,
  scope?: string
): void {
  if (typeof window === "undefined") return;
  try {
    const safeUser = (userId || "guest").replace(/[^a-zA-Z0-9_-]/g, "_");
    const targetPrefix = scope
      ? `${PREFIX}:u:${safeUser}:s:${scope.replace(/[^a-zA-Z0-9_-]/g, "_")}:`
      : `${PREFIX}:u:${safeUser}:`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(targetPrefix)) toRemove.push(k);
    }
    for (const k of toRemove) window.localStorage.removeItem(k);
  } catch {
    // ignore
  }
}
