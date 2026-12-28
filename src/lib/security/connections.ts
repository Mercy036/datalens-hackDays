import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/db";
import { connections } from "@/src/db/schema";
import { auth } from "@/src/lib/auth-server";
import { decryptCredential, redactUri } from "./credentials";
import { classifyConnectionEnvironment, type ConnectionEnvironment } from "./network";
import { detectDialect } from "../intelligence/scanner";
import type { DbDialect } from "../intelligence/types";

export const DEMO_CONNECTION_ID = "demo-neon-db";

export type SafeConnectionDTO = {
  id: string;
  userId: string;
  name: string;
  provider: string;
  environment: ConnectionEnvironment;
  description: string | null;
  redactedUri: string;
  hasCustomNeo4j: boolean;
  needsReconnect?: boolean;
  isDemo: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ResolvedConnection = {
  id: string;
  name: string;
  provider: string;
  environment: ConnectionEnvironment;
  dialect: DbDialect;
  uri: string;
  userId: string | null;
  hasCustomNeo4j: boolean;
  isDemo: boolean;
};

export async function getCurrentSessionUserId(): Promise<string | null> {
  try {
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

export function getDemoFallbackUri(): string {
  return (
    process.env.FALLBACK_DATABASE_URL ||
    process.env.NEXT_PUBLIC_FALLBACK_URI ||
    ""
  ).trim();
}

export function toSafeConnectionDTO(row: typeof connections.$inferSelect): SafeConnectionDTO {
  let redacted = "***";
  let env: ConnectionEnvironment = (row.environment === "local" ? "local" : "cloud");
  let needsReconnect = false;
  try {
    const plain = decryptCredential(row.tableUri);
    redacted = redactUri(plain);
    env = row.environment === "schema_only" || row.environment === "bridge" ? "local" : classifyConnectionEnvironment(plain);
  } catch {
    needsReconnect = row.environment !== "schema_only" && row.environment !== "bridge";
    redacted = needsReconnect ? "Needs reconnect (encryption key mismatch)" : "Stored schema";
  }
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    provider: row.provider,
    environment: env,
    description: row.description,
    redactedUri: redacted,
    hasCustomNeo4j: Boolean(row.neo4jUri),
    needsReconnect,
    isDemo: false,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Resolves a connection URI server-side with strict ownership checks.
 * Never returns plaintext credentials to the client.
 */
export async function resolveAuthorizedConnection(
  connectionId: string,
  explicitUserId?: string | null
): Promise<ResolvedConnection | null> {
  if (!connectionId) return null;

  if (connectionId === DEMO_CONNECTION_ID || connectionId === "demo-mode") {
    const uri = getDemoFallbackUri();
    if (!uri) return null;
    const dialect = detectDialect(uri) ?? "postgres";
    return {
      id: DEMO_CONNECTION_ID,
      name: "Demo eCommerce Database",
      provider: dialect,
      environment: classifyConnectionEnvironment(uri),
      dialect,
      uri,
      userId: null,
      hasCustomNeo4j: false,
      isDemo: true,
    };
  }

  const sessionUserId = await getCurrentSessionUserId();
  if (sessionUserId && explicitUserId && sessionUserId !== explicitUserId) {
    return null;
  }
  const userId = sessionUserId ?? explicitUserId ?? null;
  if (!userId) return null;

  const [conn] = await db
    .select()
    .from(connections)
    .where(and(eq(connections.id, connectionId), eq(connections.userId, userId)))
    .limit(1);

  if (!conn) return null;

  let uri: string;
  try {
    uri = decryptCredential(conn.tableUri);
  } catch {
    if (conn.environment === "schema_only" || conn.environment === "bridge") {
      uri = `${conn.environment}://stored`;
    } else {
      console.warn(`[Security] Failed to decrypt credentials for connection ${conn.id}; skipping.`);
      return null;
    }
  }
  const dialect = detectDialect(uri) ?? "postgres";

  return {
    id: conn.id,
    name: conn.name,
    provider: conn.provider,
    environment: classifyConnectionEnvironment(uri),
    dialect,
    uri,
    userId: conn.userId,
    hasCustomNeo4j: Boolean(conn.neo4jUri),
    isDemo: false,
  };
}
