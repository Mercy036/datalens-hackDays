export type ConnectProgressSnapshot = {
  id: string;
  step: number;
  totalSteps: number;
  percent: number;
  label: string;
  detail: string;
  done?: boolean;
  error?: string;
  updatedAt: number;
};

declare global {
  // eslint-disable-next-line no-var
  var __datalensConnectProgress: Map<string, ConnectProgressSnapshot> | undefined;
}

function getStore(): Map<string, ConnectProgressSnapshot> {
  if (!globalThis.__datalensConnectProgress) {
    globalThis.__datalensConnectProgress = new Map();
  }
  return globalThis.__datalensConnectProgress;
}

export function reportConnectProgress(
  id: string | null | undefined,
  update: Omit<ConnectProgressSnapshot, "id" | "updatedAt">
) {
  if (!id) return;
  const store = getStore();
  const now = Date.now();
  // Prune stale entries older than 10 minutes
  for (const [key, val] of store.entries()) {
    if (now - val.updatedAt > 10 * 60 * 1000) {
      store.delete(key);
    }
  }
  store.set(id, {
    id,
    ...update,
    updatedAt: now,
  });
}

export function readConnectProgress(id: string): ConnectProgressSnapshot | null {
  const store = getStore();
  const entry = store.get(id);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt > 10 * 60 * 1000) {
    store.delete(id);
    return null;
  }
  return entry;
}
