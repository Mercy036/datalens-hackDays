import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/db";
import { connectionRoles, connections, workspaceMembers } from "@/src/db/schema";
import { auth } from "@/src/lib/auth-server";
import { decryptCredential, redactUri } from "./credentials";
import { classifyConnectionEnvironment, type ConnectionEnvironment } from "./network";
import { detectDialect } from "../intelligence/scanner";
import type { DbDialect } from "../intelligence/types";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  type SidebarFeatureKey,
} from "./rbac";
import { ensureRbacSchema } from "./rbac-schema";

export const DEMO_CONNECTION_ID = "demo-neon-db";
const HOSTED_CSV_PREFIX = "hosted-csv://";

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
  isOwner: boolean;
  rbacEnabled: boolean;
  roleName: string | null;
  allowedFeatures: SidebarFeatureKey[];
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
  hostedSchema: string | null;
  userId: string | null;
  hasCustomNeo4j: boolean;
  isDemo: boolean;
  isOwner: boolean;
  rbacEnabled: boolean;
  roleName: string | null;
  allowedFeatures: SidebarFeatureKey[];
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

export function toSafeConnectionDTO(
  row: typeof connections.$inferSelect,
  rbacMeta?: {
    isOwner?: boolean;
    roleName?: string | null;
    allowedFeatures?: SidebarFeatureKey[];
  }
): SafeConnectionDTO {
  let redacted = "***";
  let env: ConnectionEnvironment = row.environment === "local" ? "local" : "cloud";
  let needsReconnect = false;
  try {
    const plain = decryptCredential(row.tableUri);
    if (plain.startsWith(HOSTED_CSV_PREFIX)) {
      const schemaName = plain.slice(HOSTED_CSV_PREFIX.length);
      redacted = `Hosted Spreadsheet (${schemaName})`;
      env = "local";
    } else {
      redacted = redactUri(plain);
      env =
        row.environment === "schema_only" || row.environment === "bridge" || row.environment === "hosted_csv"
          ? "local"
          : classifyConnectionEnvironment(plain);
    }
  } catch {
    needsReconnect =
      row.environment !== "schema_only" &&
      row.environment !== "bridge" &&
      row.environment !== "hosted_csv";
    redacted = needsReconnect ? "Needs reconnect (encryption key mismatch)" : "Stored schema";
  }

  const isOwner = rbacMeta?.isOwner ?? true;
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
    isOwner,
    rbacEnabled: Boolean(row.rbacEnabled),
    roleName: rbacMeta?.roleName ?? (isOwner ? "Owner" : null),
    allowedFeatures: rbacMeta?.allowedFeatures ?? [...ALL_SIDEBAR_FEATURE_KEYS],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Resolves a connection URI server-side with strict ownership or joined-RBAC membership checks.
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
      hostedSchema: null,
      userId: null,
      hasCustomNeo4j: false,
      isDemo: true,
      isOwner: true,
      rbacEnabled: false,
      roleName: null,
      allowedFeatures: [...ALL_SIDEBAR_FEATURE_KEYS],
    };
  }

  await ensureRbacSchema();
  const userId = explicitUserId ?? (await getCurrentSessionUserId());
  if (!userId) return null;

  const [conn] = await db
    .select()
    .from(connections)
    .where(eq(connections.id, connectionId))
    .limit(1);

  if (!conn) return null;

  const isOwner = conn.userId === userId;
  let roleName: string | null = isOwner ? "Owner" : null;
  let allowedFeatures: SidebarFeatureKey[] = [...ALL_SIDEBAR_FEATURE_KEYS];

  if (!isOwner) {
    const [membership] = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.connectionId, conn.id),
          eq(workspaceMembers.userId, userId)
        )
      )
      .limit(1);

    if (!membership) return null;
    roleName = membership.roleName || membership.role || "Member";

    if (conn.rbacEnabled) {
      let roleRow = null;
      if (membership.roleId) {
        const [r] = await db
          .select()
          .from(connectionRoles)
          .where(eq(connectionRoles.id, membership.roleId))
          .limit(1);
        roleRow = r ?? null;
      }
      if (!roleRow && roleName) {
        const [r] = await db
          .select()
          .from(connectionRoles)
          .where(
            and(
              eq(connectionRoles.connectionId, conn.id),
              eq(connectionRoles.name, roleName)
            )
          )
          .limit(1);
        roleRow = r ?? null;
      }
      if (roleRow) {
        roleName = roleRow.name;
        const validSet = new Set<string>(ALL_SIDEBAR_FEATURE_KEYS);
        allowedFeatures = (Array.isArray(roleRow.allowedFeatures) ? roleRow.allowedFeatures : []).filter(
          (f): f is SidebarFeatureKey => validSet.has(f)
        );
      }
    }
  }

  let storedUri: string;
  try {
    storedUri = decryptCredential(conn.tableUri);
  } catch {
    if (conn.environment === "schema_only" || conn.environment === "bridge") {
      storedUri = `${conn.environment}://stored`;
    } else {
      console.warn(`[Security] Failed to decrypt credentials for connection ${conn.id}; skipping.`);
      return null;
    }
  }

  if (storedUri.startsWith(HOSTED_CSV_PREFIX)) {
    const hostedSchema = storedUri.slice(HOSTED_CSV_PREFIX.length).trim();
    const appDbUrl = process.env.DATABASE_URL?.trim();
    if (!hostedSchema || !appDbUrl) return null;

    return {
      id: conn.id,
      name: conn.name,
      provider: conn.provider,
      environment: "local",
      dialect: "postgres",
      uri: appDbUrl,
      hostedSchema,
      userId,
      hasCustomNeo4j: Boolean(conn.neo4jUri),
      isDemo: false,
      isOwner,
      rbacEnabled: Boolean(conn.rbacEnabled),
      roleName,
      allowedFeatures,
    };
  }

  const dialect = detectDialect(storedUri) ?? "postgres";

  return {
    id: conn.id,
    name: conn.name,
    provider: conn.provider,
    environment: classifyConnectionEnvironment(storedUri),
    dialect,
    uri: storedUri,
    hostedSchema: null,
    userId,
    hasCustomNeo4j: Boolean(conn.neo4jUri),
    isDemo: false,
    isOwner,
    rbacEnabled: Boolean(conn.rbacEnabled),
    roleName,
    allowedFeatures,
  };
}
