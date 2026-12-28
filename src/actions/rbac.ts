"use server";

import crypto from "crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import { auditLogs, connectionRoles, connections, user, workspaceMembers } from "@/src/db/schema";
import {
  getCurrentSessionUserId,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { decryptCredential, encryptCredential } from "@/src/lib/security/credentials";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  getFirstAllowedRoute,
  mapStageNameToLegacyRole,
  type SidebarFeatureKey,
} from "@/src/lib/security/rbac";
import { ensureRbacSchema } from "@/src/lib/security/rbac-schema";

export type RbacStageInput = {
  id?: string;
  name: string;
  allowedFeatures: SidebarFeatureKey[];
  emails: string[];
};

export type RbacSetupInput = {
  enabled: boolean;
  stages: RbacStageInput[];
};

function hashJoinSecret(secret: string): string {
  return crypto.createHash("sha256").update(secret.trim()).digest("hex");
}

function generateJoinSecret(): string {
  return `dl_join_${crypto.randomBytes(14).toString("base64url")}`;
}

function sanitizeFeatures(features: string[]): SidebarFeatureKey[] {
  const valid = new Set<string>(ALL_SIDEBAR_FEATURE_KEYS);
  return Array.from(new Set(features.filter((f): f is SidebarFeatureKey => valid.has(f))));
}

/**
 * Persists custom RBAC stages, feature permissions, authorized member emails,
 * and generates a shareable Secret Key for a connection.
 */
export async function applyRbacSetupForConnection(
  connectionId: string,
  ownerUserId: string,
  rbac: RbacSetupInput
): Promise<{ success: boolean; joinSecret?: string | null; error?: string }> {
  try {
    await ensureRbacSchema();
    if (!rbac.enabled) {
      await db
        .update(connections)
        .set({ rbacEnabled: false, updatedAt: new Date() })
        .where(eq(connections.id, connectionId));
      return { success: true, joinSecret: null };
    }

    const stages = rbac.stages.filter((s) => s.name.trim().length > 0);
    if (stages.length === 0) {
      return { success: false, error: "Add at least one RBAC stage (e.g. Member, Manager, Admin)." };
    }

    // Reuse existing secret if already generated, otherwise mint a new one
    const [existingConn] = await db
      .select({
        joinSecretEncrypted: connections.joinSecretEncrypted,
        joinSecretHash: connections.joinSecretHash,
      })
      .from(connections)
      .where(eq(connections.id, connectionId))
      .limit(1);

    let joinSecret: string;
    if (existingConn?.joinSecretEncrypted) {
      try {
        joinSecret = decryptCredential(existingConn.joinSecretEncrypted);
      } catch {
        joinSecret = generateJoinSecret();
      }
    } else {
      joinSecret = generateJoinSecret();
    }

    await db
      .update(connections)
      .set({
        rbacEnabled: true,
        joinSecretHash: hashJoinSecret(joinSecret),
        joinSecretEncrypted: encryptCredential(joinSecret),
        updatedAt: new Date(),
      })
      .where(eq(connections.id, connectionId));

    // Replace stages cleanly and re-map/insert member rows
    await db.delete(connectionRoles).where(eq(connectionRoles.connectionId, connectionId));
    await db.delete(workspaceMembers).where(eq(workspaceMembers.connectionId, connectionId));

    const seenEmails = new Set<string>();
    for (let idx = 0; idx < stages.length; idx++) {
      const stage = stages[idx];
      const stageName = stage.name.trim();
      const roleId = crypto.randomUUID();
      const features = sanitizeFeatures(stage.allowedFeatures);

      await db.insert(connectionRoles).values({
        id: roleId,
        connectionId,
        name: stageName,
        allowedFeatures: features,
        sortOrder: idx,
      });

      const legacyRole = mapStageNameToLegacyRole(stageName);
      for (const rawEmail of stage.emails) {
        const cleanEmail = rawEmail.trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes("@") || seenEmails.has(cleanEmail)) continue;
        seenEmails.add(cleanEmail);

        // If a registered user already has this email, keep userId null until they join with secret key
        await db.insert(workspaceMembers).values({
          id: crypto.randomUUID(),
          connectionId,
          email: cleanEmail,
          role: legacyRole,
          roleId,
          roleName: stageName,
          invitedBy: ownerUserId,
        });
      }
    }

    await db.insert(auditLogs).values({
      userId: ownerUserId,
      connectionId,
      action: "rbac_configured",
      status: "success",
      details: { stageCount: stages.length, invitedMembers: seenEmails.size },
    }).catch(() => {});

    return { success: true, joinSecret };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Joins an existing connection using the owner-provided Secret Key.
 * Matches the signed-in user's email against the connection's RBAC stages.
 */
export async function joinConnectionBySecretAction(secretKey: string): Promise<
  | {
      success: true;
      connectionId: string;
      connectionName: string;
      isOwner: boolean;
      roleName: string;
      allowedFeatures: string[];
      redirectPath: string;
    }
  | {
      success: false;
      error: string;
    }
> {
  try {
    await ensureRbacSchema();
    const userId = await getCurrentSessionUserId();
    if (!userId) {
      return { success: false, error: "Please sign in first to join a connection." };
    }

    const trimmed = secretKey?.trim();
    if (!trimmed) {
      return { success: false, error: "Please enter the connection secret key." };
    }

    const [currentUser] = await db
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);

    if (!currentUser?.email) {
      return { success: false, error: "Could not verify your account email address." };
    }

    const secretHash = hashJoinSecret(trimmed);
    const [conn] = await db
      .select()
      .from(connections)
      .where(eq(connections.joinSecretHash, secretHash))
      .limit(1);

    if (!conn) {
      return {
        success: false,
        error: "Invalid secret key. Please verify the key shared by the connection owner.",
      };
    }

    if (conn.userId === userId) {
      return {
        success: true,
        connectionId: conn.id,
        connectionName: conn.name,
        isOwner: true,
        roleName: "Owner",
        allowedFeatures: [...ALL_SIDEBAR_FEATURE_KEYS],
        redirectPath: "/dashboard",
      };
    }

    const userEmail = currentUser.email.trim().toLowerCase();
    const [membership] = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.connectionId, conn.id),
          sql`LOWER(${workspaceMembers.email}) = ${userEmail}`
        )
      )
      .limit(1);

    if (!membership) {
      return {
        success: false,
        error:
          "You do not have access to this connection yet. Please ask the connection owner to add your email and grant you access.",
      };
    }

    // Link this user to the connection membership so they can access allowed features
    await db
      .update(workspaceMembers)
      .set({
        userId,
        joinedAt: membership.joinedAt ?? new Date(),
        updatedAt: new Date(),
      })
      .where(eq(workspaceMembers.id, membership.id));

    let roleName = membership.roleName || membership.role || "Member";
    let allowedFeatures: string[] = [...ALL_SIDEBAR_FEATURE_KEYS];

    if (membership.roleId) {
      const [roleRow] = await db
        .select()
        .from(connectionRoles)
        .where(eq(connectionRoles.id, membership.roleId))
        .limit(1);
      if (roleRow) {
        roleName = roleRow.name;
        allowedFeatures = Array.isArray(roleRow.allowedFeatures) ? roleRow.allowedFeatures : [];
      }
    } else if (conn.rbacEnabled) {
      const [roleRow] = await db
        .select()
        .from(connectionRoles)
        .where(
          and(
            eq(connectionRoles.connectionId, conn.id),
            sql`LOWER(${connectionRoles.name}) = ${roleName.toLowerCase()}`
          )
        )
        .limit(1);
      if (roleRow) {
        roleName = roleRow.name;
        allowedFeatures = Array.isArray(roleRow.allowedFeatures) ? roleRow.allowedFeatures : [];
      }
    }

    await db
      .insert(auditLogs)
      .values({
        userId,
        connectionId: conn.id,
        action: "workspace_member_joined",
        status: "success",
        details: { email: userEmail, stage: roleName },
      })
      .catch(() => {});

    revalidatePath("/dashboard");
    return {
      success: true,
      connectionId: conn.id,
      connectionName: conn.name,
      isOwner: false,
      roleName,
      allowedFeatures,
      redirectPath: getFirstAllowedRoute(conn.id, allowedFeatures),
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export type ConnectionRoleDTO = {
  id: string;
  name: string;
  allowedFeatures: SidebarFeatureKey[];
  sortOrder: number;
};

export async function getRbacConfigAction(connectionId: string): Promise<{
  success: boolean;
  data?: {
    isOwner: boolean;
    rbacEnabled: boolean;
    joinSecret: string | null;
    stages: ConnectionRoleDTO[];
    members: Array<{
      id: string;
      email: string;
      roleId: string | null;
      roleName: string;
      joined: boolean;
      createdAt: string;
    }>;
  };
  error?: string;
}> {
  try {
    await ensureRbacSchema();
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) return { success: false, error: "Unauthorized." };

    const [conn] = await db
      .select({
        userId: connections.userId,
        rbacEnabled: connections.rbacEnabled,
        joinSecretEncrypted: connections.joinSecretEncrypted,
      })
      .from(connections)
      .where(eq(connections.id, resolved.id))
      .limit(1);

    if (!conn) return { success: false, error: "Connection not found." };

    const [roleRows, memberRows] = await Promise.all([
      db
        .select()
        .from(connectionRoles)
        .where(eq(connectionRoles.connectionId, resolved.id))
        .orderBy(asc(connectionRoles.sortOrder), asc(connectionRoles.createdAt)),
      db
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.connectionId, resolved.id))
        .orderBy(asc(workspaceMembers.createdAt)),
    ]);

    let joinSecret: string | null = null;
    if (resolved.isOwner && conn.joinSecretEncrypted) {
      try {
        joinSecret = decryptCredential(conn.joinSecretEncrypted);
      } catch {
        joinSecret = null;
      }
    }

    return {
      success: true,
      data: {
        isOwner: resolved.isOwner,
        rbacEnabled: conn.rbacEnabled,
        joinSecret,
        stages: roleRows.map((r) => ({
          id: r.id,
          name: r.name,
          allowedFeatures: sanitizeFeatures(Array.isArray(r.allowedFeatures) ? r.allowedFeatures : []),
          sortOrder: r.sortOrder,
        })),
        members: memberRows.map((m) => ({
          id: m.id,
          email: m.email,
          roleId: m.roleId ?? null,
          roleName: m.roleName || m.role,
          joined: Boolean(m.userId),
          createdAt: m.createdAt.toISOString(),
        })),
      },
    };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function saveRbacStagesAction(
  connectionId: string,
  enabled: boolean,
  stages: RbacStageInput[]
): Promise<{ success: boolean; joinSecret?: string | null; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner || !resolved.userId) {
      return { success: false, error: "Only the connection owner can configure RBAC stages." };
    }
    const res = await applyRbacSetupForConnection(resolved.id, resolved.userId, {
      enabled,
      stages,
    });
    revalidatePath(`/dashboard/team/${resolved.id}`);
    revalidatePath("/dashboard");
    return res;
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function regenerateJoinSecretAction(
  connectionId: string
): Promise<{ success: boolean; joinSecret?: string; error?: string }> {
  try {
    await ensureRbacSchema();
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner) {
      return { success: false, error: "Only the connection owner can regenerate the secret key." };
    }
    const nextSecret = generateJoinSecret();
    await db
      .update(connections)
      .set({
        rbacEnabled: true,
        joinSecretHash: hashJoinSecret(nextSecret),
        joinSecretEncrypted: encryptCredential(nextSecret),
        updatedAt: new Date(),
      })
      .where(eq(connections.id, resolved.id));

    revalidatePath(`/dashboard/team/${resolved.id}`);
    return { success: true, joinSecret: nextSecret };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function assignMemberToStageAction(
  connectionId: string,
  email: string,
  roleId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await ensureRbacSchema();
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner || !resolved.userId) {
      return { success: false, error: "Only the connection owner can assign members." };
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      return { success: false, error: "Enter a valid email address." };
    }

    const [stage] = await db
      .select()
      .from(connectionRoles)
      .where(and(eq(connectionRoles.id, roleId), eq(connectionRoles.connectionId, resolved.id)))
      .limit(1);

    if (!stage) return { success: false, error: "Selected stage not found." };

    const [existing] = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.connectionId, resolved.id),
          sql`LOWER(${workspaceMembers.email}) = ${cleanEmail}`
        )
      )
      .limit(1);

    const legacyRole = mapStageNameToLegacyRole(stage.name);
    if (existing) {
      await db
        .update(workspaceMembers)
        .set({
          role: legacyRole,
          roleId: stage.id,
          roleName: stage.name,
          updatedAt: new Date(),
        })
        .where(eq(workspaceMembers.id, existing.id));
    } else {
      await db.insert(workspaceMembers).values({
        id: crypto.randomUUID(),
        connectionId: resolved.id,
        email: cleanEmail,
        role: legacyRole,
        roleId: stage.id,
        roleName: stage.name,
        invitedBy: resolved.userId,
      });
    }

    revalidatePath(`/dashboard/team/${resolved.id}`);
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}
