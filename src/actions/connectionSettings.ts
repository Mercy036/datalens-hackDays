"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import {
  aiDashboards,
  aiEvaluations,
  auditLogs,
  bridgeSessions,
  connectionRoles,
  connections,
  databaseUnderstandings,
  docComments,
  entities,
  metrics,
  savedQueries,
  schemaDocImages,
  user,
  workspaceMembers,
} from "@/src/db/schema";
import {
  DEMO_CONNECTION_ID,
  getCurrentSessionUserId,
  requireWorkspacePermission,
  resolveAuthorizedConnection,
  toSafeConnectionDTO,
} from "@/src/lib/security/connections";
import { decryptCredential } from "@/src/lib/security/credentials";
import { quoteIdentifier } from "@/src/lib/security/sql-safety";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import { invalidateConnectionCache } from "@/src/lib/cache/cache";

const DELETE_CONFIRMATION_PHRASE = "delete my connection";
const getPostgres = async () => (await import("postgres")).default;

export type UserProfileSettingsDTO = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: string | null;
};

export async function getUserProfileSettingsAction(): Promise<{
  success: boolean;
  data?: UserProfileSettingsDTO;
  error?: string;
}> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) return { success: false, error: "Please sign in first." };

    const [u] = await db
      .select()
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);

    if (!u) return { success: false, error: "User record not found." };

    return {
      success: true,
      data: {
        id: u.id,
        name: u.name,
        email: u.email,
        emailVerified: Boolean(u.emailVerified),
        image: u.image ?? null,
        createdAt: u.createdAt?.toISOString() ?? null,
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

export async function updateUserProfileSettingsAction(input: {
  name: string;
}): Promise<{ success: boolean; name?: string; error?: string }> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) return { success: false, error: "Please sign in first." };

    const name = input.name.trim();
    if (!name) return { success: false, error: "Display name cannot be empty." };
    if (name.length > 80) return { success: false, error: "Display name must be 80 characters or fewer." };

    await db
      .update(user)
      .set({ name, updatedAt: new Date() })
      .where(eq(user.id, userId));

    revalidatePath("/dashboard/settings");
    return { success: true, name };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

export type ConnectionSettingsDTO = {
  id: string;
  name: string;
  provider: string;
  environment: string;
  description: string | null;
  redactedUri: string;
  hasCustomNeo4j: boolean;
  needsReconnect: boolean;
  isDemo: boolean;
  isOwner: boolean;
  roleName: string | null;
  lastScannedAt: string | null;
  latestScanVersion: number;
  createdAt: string | null;
  updatedAt: string | null;
  understandingStatus: "none" | "draft" | "approved";
  counts: {
    tables: number;
    dashboards: number;
    metrics: number;
    savedQueries: number;
  };
};

export async function getConnectionSettingsAction(
  connectionId: string
): Promise<{ success: boolean; data?: ConnectionSettingsDTO; error?: string }> {
  try {
    if (connectionId === DEMO_CONNECTION_ID || connectionId === "demo-mode") {
      return {
        success: true,
        data: {
          id: DEMO_CONNECTION_ID,
          name: "Demo eCommerce Database",
          provider: "postgres",
          environment: "cloud",
          description: "Read-only built-in sample database for exploring DataLens AI.",
          redactedUri: "sample://demo-ecommerce (managed)",
          hasCustomNeo4j: false,
          needsReconnect: false,
          isDemo: true,
          isOwner: false,
          roleName: "Demo Viewer",
          lastScannedAt: null,
          latestScanVersion: 0,
          createdAt: null,
          updatedAt: null,
          understandingStatus: "approved",
          counts: { tables: 0, dashboards: 0, metrics: 0, savedQueries: 0 },
        },
      };
    }

    const userId = await getCurrentSessionUserId();
    if (!userId) {
      return { success: false, error: "Please sign in to view connection settings." };
    }

    const resolved = await resolveAuthorizedConnection(connectionId, userId);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const [row] = await db
      .select()
      .from(connections)
      .where(eq(connections.id, resolved.id))
      .limit(1);

    if (!row) {
      return { success: false, error: "Connection not found." };
    }

    const safe = toSafeConnectionDTO(row, {
      isOwner: resolved.isOwner,
      workspaceRole: resolved.workspaceRole,
      roleName: resolved.roleName,
      allowedFeatures: resolved.allowedFeatures,
    });

    const [[tableCnt], [dashCnt], [metricCnt], [queryCnt], [understandingRow]] = await Promise.all([
      db.select({ n: count() }).from(entities).where(eq(entities.connectionId, row.id)),
      db.select({ n: count() }).from(aiDashboards).where(eq(aiDashboards.connectionId, row.id)),
      db.select({ n: count() }).from(metrics).where(eq(metrics.connectionId, row.id)),
      db.select({ n: count() }).from(savedQueries).where(eq(savedQueries.connectionId, row.id)),
      db
        .select({ status: databaseUnderstandings.status })
        .from(databaseUnderstandings)
        .where(eq(databaseUnderstandings.connectionId, row.id))
        .limit(1),
    ]);

    return {
      success: true,
      data: {
        id: row.id,
        name: row.name,
        provider: row.provider,
        environment: safe.environment,
        description: row.description,
        redactedUri: safe.redactedUri,
        hasCustomNeo4j: safe.hasCustomNeo4j,
        needsReconnect: Boolean(safe.needsReconnect),
        isDemo: false,
        isOwner: resolved.isOwner,
        roleName: resolved.roleName,
        lastScannedAt: row.lastScannedAt?.toISOString() ?? null,
        latestScanVersion: row.latestScanVersion,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        understandingStatus: understandingRow
          ? understandingRow.status === "approved"
            ? "approved"
            : "draft"
          : "none",
        counts: {
          tables: Number(tableCnt?.n ?? 0),
          dashboards: Number(dashCnt?.n ?? 0),
          metrics: Number(metricCnt?.n ?? 0),
          savedQueries: Number(queryCnt?.n ?? 0),
        },
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

export async function updateConnectionSettingsAction(
  connectionId: string,
  input: { name: string; description?: string }
): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) return { success: false, error: "Please sign in first." };
    if (connectionId === DEMO_CONNECTION_ID || connectionId === "demo-mode") {
      return { success: false, error: "The built-in demo connection cannot be modified." };
    }

    const name = input.name.trim();
    if (!name) return { success: false, error: "Connection name cannot be empty." };
    if (name.length > 100) return { success: false, error: "Connection name must be 100 characters or fewer." };
    const description = input.description?.trim().slice(0, 500) || null;

    const resolved = await requireWorkspacePermission(connectionId, "manage_connections", userId);
    if (!resolved) {
      return { success: false, error: "Unauthorized or insufficient role to update connection settings." };
    }

    const updated = await db
      .update(connections)
      .set({ name, description, updatedAt: new Date() })
      .where(eq(connections.id, resolved.id))
      .returning({ id: connections.id });

    if (updated.length === 0) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    await db.insert(auditLogs).values({
      userId,
      connectionId: resolved.id,
      action: "connection.updated",
      status: "success",
      details: { name },
    });

    await invalidateConnectionCache(userId, resolved.id);
    if (resolved.userId && resolved.userId !== userId) {
      await invalidateConnectionCache(resolved.userId, resolved.id);
    }
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/settings/${connectionId}`);
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

export async function deleteConnectionWithConfirmAction(
  connectionId: string,
  confirmationText: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) return { success: false, error: "Please sign in first." };
    if (connectionId === DEMO_CONNECTION_ID || connectionId === "demo-mode") {
      return { success: false, error: "The built-in demo connection cannot be deleted." };
    }

    const resolved = await requireWorkspacePermission(connectionId, "delete_connection", userId);
    if (!resolved || !resolved.isOwner) {
      return {
        success: false,
        error: "Unauthorized. Only the connection owner can delete this connection.",
      };
    }

    const [target] = await db
      .select({
        id: connections.id,
        name: connections.name,
        provider: connections.provider,
        tableUri: connections.tableUri,
      })
      .from(connections)
      .where(and(eq(connections.id, connectionId), eq(connections.userId, userId)))
      .limit(1);

    if (!target) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const typed = confirmationText.trim();
    const matchesRepoName = typed === target.name.trim();
    const matchesLegacyPhrase = typed.toLowerCase() === DELETE_CONFIRMATION_PHRASE;
    if (!matchesRepoName && !matchesLegacyPhrase) {
      return {
        success: false,
        error: `Please type "${target.name}" exactly to confirm deletion.`,
      };
    }

    // If this was a Hosted CSV/Excel schema, drop the isolated Postgres schema cleanly.
    try {
      const plainUri = decryptCredential(target.tableUri);
      if (plainUri.startsWith("hosted-csv://") && process.env.DATABASE_URL?.trim()) {
        const schemaName = plainUri.slice("hosted-csv://".length).trim();
        if (/^ds_[a-z0-9_]+$/i.test(schemaName)) {
          const postgres = await getPostgres();
          const sqlClient = postgres(process.env.DATABASE_URL.trim(), { ssl: "require", max: 1 });
          try {
            await sqlClient.unsafe(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName, "postgres")} CASCADE`);
          } finally {
            await sqlClient.end({ timeout: 5 });
          }
        }
      }
    } catch {
      // Non-fatal schema cleanup failure shouldn't block deleting metadata row
    }

    // Delete connection row (cascades schema_knowledge, entities, fields, table_indexes,
    // relationships, schema_scans, quality_findings, glossary_terms, knowledge_embeddings,
    // database_understandings, dashboard_intents, connection_roles).
    await db
      .delete(connections)
      .where(and(eq(connections.id, connectionId), eq(connections.userId, userId)));

    // Explicitly clean up non-FK tables scoped to this connectionId.
    await Promise.all([
      db.delete(aiDashboards).where(eq(aiDashboards.connectionId, connectionId)),
      db.delete(savedQueries).where(eq(savedQueries.connectionId, connectionId)),
      db.delete(schemaDocImages).where(eq(schemaDocImages.connectionId, connectionId)),
      db.delete(metrics).where(eq(metrics.connectionId, connectionId)),
      db.delete(aiEvaluations).where(eq(aiEvaluations.connectionId, connectionId)),
      db.delete(workspaceMembers).where(eq(workspaceMembers.connectionId, connectionId)),
      db.delete(connectionRoles).where(eq(connectionRoles.connectionId, connectionId)),
      db.delete(docComments).where(eq(docComments.connectionId, connectionId)),
      db.delete(bridgeSessions).where(and(eq(bridgeSessions.connectionId, connectionId), eq(bridgeSessions.userId, userId))),
    ]);

    await db.insert(auditLogs).values({
      userId,
      connectionId,
      action: "connection.deleted",
      status: "success",
      details: { name: target.name, provider: target.provider },
    });

    await invalidateConnectionCache(userId, connectionId);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/tables");
    revalidatePath("/dashboard/settings");
    revalidatePath("/connect");
    return { success: true };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}
