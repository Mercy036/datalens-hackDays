import crypto from "crypto";

type CacheEntry = {
  value: string;
  expiresAt: number;
};

type LruStore = Map<string, CacheEntry>;

const MAX_L1_ENTRIES = 500;
const DEFAULT_TTL_SECONDS = 180; // 3 min default for dashboard widget aggregates

declare global {
  // eslint-disable-next-line no-var
  var __datalensLruCache: LruStore | undefined;
  // eslint-disable-next-line no-var
  var __datalensConnVersions: Map<string, number> | undefined;
}

function getL1Store(): LruStore {
  if (!globalThis.__datalensLruCache) {
    globalThis.__datalensLruCache = new Map();
  }
  return globalThis.__datalensLruCache;
}

function getVersionMemo(): Map<string, number> {
  if (!globalThis.__datalensConnVersions) {
    globalThis.__datalensConnVersions = new Map();
  }
  return globalThis.__datalensConnVersions;
}

export function getCacheBackendStatus(): { l1Memory: true; provider: "local-lru" } {
  return { l1Memory: true, provider: "local-lru" };
}

/**
 * Computes a short deterministic hash for SQL / filter / widget parameters.
 */
export function hashCachePayload(input: unknown): string {
  const serialized = typeof input === "string" ? input : JSON.stringify(input ?? null);
  return crypto.createHash("sha256").update(serialized).digest("hex").slice(0, 20);
}

/**
 * Strict tenant-isolated cache key scoped per user AND per connection.
 */
export function buildScopedCacheKey(
  userId: string | null | undefined,
  connectionId: string,
  version: number,
  namespace: string,
  identifier: string
): string {
  const safeUser = (userId || "demo").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeConn = connectionId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeNs = namespace.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `dl:v1:u:${safeUser}:c:${safeConn}:ep:${version}:${safeNs}:${identifier}`;
}

function buildVersionKey(userId: string | null | undefined, connectionId: string): string {
  const safeUser = (userId || "demo").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeConn = connectionId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `dl:v1:ver:u:${safeUser}:c:${safeConn}`;
}

function l1Get(key: string): string | null {
  const store = getL1Store();
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  // Touch entry for LRU order
  store.delete(key);
  store.set(key, entry);
  return entry.value;
}

function l1Set(key: string, value: string, ttlSeconds: number): void {
  const store = getL1Store();
  if (store.has(key)) store.delete(key);
  store.set(key, {
    value,
    expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
  });
  while (store.size > MAX_L1_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
    else break;
  }
}

function getConnectionEpoch(userId: string | null | undefined, connectionId: string): number {
  const vKey = buildVersionKey(userId, connectionId);
  return getVersionMemo().get(vKey) ?? 1;
}

/**
 * Reads a JSON value from the bounded per-user, per-connection local LRU cache.
 */
export async function getCachedValue<T>(
  userId: string | null | undefined,
  connectionId: string,
  namespace: string,
  identifier: string,
  _ttlSeconds: number = DEFAULT_TTL_SECONDS
): Promise<{ hit: true; data: T; source: "l1" } | { hit: false }> {
  const epoch = getConnectionEpoch(userId, connectionId);
  const key = buildScopedCacheKey(userId, connectionId, epoch, namespace, identifier);

  const l1 = l1Get(key);
  if (l1 !== null) {
    try {
      return { hit: true, data: JSON.parse(l1) as T, source: "l1" };
    } catch {
      getL1Store().delete(key);
    }
  }

  return { hit: false };
}

/**
 * Writes a JSON value into the bounded per-user, per-connection local LRU cache.
 */
export async function setCachedValue<T>(
  userId: string | null | undefined,
  connectionId: string,
  namespace: string,
  identifier: string,
  value: T,
  ttlSeconds: number = DEFAULT_TTL_SECONDS
): Promise<void> {
  const epoch = getConnectionEpoch(userId, connectionId);
  const key = buildScopedCacheKey(userId, connectionId, epoch, namespace, identifier);
  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return;
  }

  // Skip oversized payloads (> 512 KB) to protect server memory
  if (serialized.length > 512_000) return;

  l1Set(key, serialized, Math.max(1, ttlSeconds));
}

/**
 * O(1) invalidation for every cached chart, dashboard, and schema entry belonging
 * to a single (userId, connectionId) pair in the local LRU cache.
 */
export async function invalidateConnectionCache(
  userId: string | null | undefined,
  connectionId: string
): Promise<void> {
  const safeUser = (userId || "demo").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeConn = connectionId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const prefix = `dl:v1:u:${safeUser}:c:${safeConn}:`;
  const store = getL1Store();
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }

  const vKey = buildVersionKey(userId, connectionId);
  const memo = getVersionMemo();
  memo.set(vKey, (memo.get(vKey) ?? 1) + 1);
}

/**
 * Helper for tests: resets in-memory L1 and epoch memoization cleanly.
 */
export function __resetLocalCacheForTests(): void {
  getL1Store().clear();
  getVersionMemo().clear();
}
