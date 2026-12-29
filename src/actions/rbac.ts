"use server";

import crypto from "crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import {
  auditLogs,
  connectionDepartments,
  connectionRoles,
  connections,
  customDashboardMembers,
  user,
  workspaceMembers,
} from "@/src/db/schema";
import {
  getCurrentSessionUserId,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { decryptCredential, encryptCredential } from "@/src/lib/security/credentials";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  DEFAULT_RBAC_DEPARTMENTS,
  getFirstAllowedRoute,
  mapStageNameToLegacyRole,
  type SidebarFeatureKey,
} from "@/src/lib/security/rbac";
import { ensureRbacSchema } from "@/src/lib/security/rbac-schema";
import { invalidateConnectionCache } from "@/src/lib/cache/cache";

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

    // Snapshot existing joined memberships so saving/updating RBAC stages
    // NEVER wipes a joined member's `userId` or `joinedAt` (prevents losing access / switching DBs).
    const existingMemberRows = await db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.connectionId, connectionId));

    const preservedByEmail = new Map<
      string,
      {
        userId: string | null;
        joinedAt: Date | null;
        invitedBy: string | null;
        department: string | null;
      }
    >();
    for (const row of existingMemberRows) {
      const key = row.email.trim().toLowerCase();
      if (!preservedByEmail.has(key)) {
        preservedByEmail.set(key, {
          userId: row.userId ?? null,
          joinedAt: row.joinedAt ?? null,
          invitedBy: row.invitedBy ?? null,
          department: row.department ?? null,
        });
      }
    }

    // Replace stages cleanly while preserving existing member joins
    await db.delete(workspaceMembers).where(eq(workspaceMembers.connectionId, connectionId));
    await db.delete(connectionRoles).where(eq(connectionRoles.connectionId, connectionId));

    const seenEmails = new Set<string>();
    const insertedStageIds: Array<{ id: string; name: string }> = [];

    for (let idx = 0; idx < stages.length; idx++) {
      const stage = stages[idx];
      const stageName = stage.name.trim();
      const roleId = stage.id && stage.id.trim().length > 0 ? stage.id.trim() : crypto.randomUUID();
      const features = sanitizeFeatures(stage.allowedFeatures);

      await db.insert(connectionRoles).values({
        id: roleId,
        connectionId,
        name: stageName,
        allowedFeatures: features,
        sortOrder: idx,
      });
      insertedStageIds.push({ id: roleId, name: stageName });

      const legacyRole = mapStageNameToLegacyRole(stageName);
      for (const rawEmail of stage.emails) {
        const cleanEmail = rawEmail.trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes("@") || seenEmails.has(cleanEmail)) continue;
        seenEmails.add(cleanEmail);

        const prior = preservedByEmail.get(cleanEmail);
        await db.insert(workspaceMembers).values({
          id: crypto.randomUUID(),
          connectionId,
          email: cleanEmail,
          role: legacyRole,
          roleId,
          roleName: stageName,
          userId: prior?.userId ?? null,
          department: prior?.department ?? null,
          joinedAt: prior?.joinedAt ?? null,
          invitedBy: prior?.invitedBy ?? ownerUserId,
        });
      }
    }

    // Preserve any already-joined member whose email wasn't typed into a stage chip directly,
    // keeping them attached to their matching or first stage so owner stage edits never kick them out.
    for (const prevRow of existingMemberRows) {
      const cleanEmail = prevRow.email.trim().toLowerCase();
      if (!prevRow.userId || seenEmails.has(cleanEmail)) continue;
      seenEmails.add(cleanEmail);

      const fallbackStage =
        insertedStageIds.find(
          (st) => st.name.toLowerCase() === (prevRow.roleName || "").toLowerCase()
        ) ?? insertedStageIds[0];

      await db.insert(workspaceMembers).values({
        id: crypto.randomUUID(),
        connectionId,
        email: cleanEmail,
        role: fallbackStage ? mapStageNameToLegacyRole(fallbackStage.name) : prevRow.role,
        roleId: fallbackStage?.id ?? null,
        roleName: fallbackStage?.name ?? prevRow.roleName,
        department: prevRow.department ?? null,
        userId: prevRow.userId,
        joinedAt: prevRow.joinedAt,
        invitedBy: prevRow.invitedBy ?? ownerUserId,
      });
    }

    // Invalidate caches for owner + all joined users so updated sidebar features take effect immediately
    await invalidateConnectionCache(ownerUserId, connectionId);
    for (const prevRow of existingMemberRows) {
      if (prevRow.userId) {
        await invalidateConnectionCache(prevRow.userId, connectionId);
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
    }

    if (conn.rbacEnabled && !allowedFeatures.includes("dashboard")) {
      const [assignedDash] = await db
        .select({ id: customDashboardMembers.id })
        .from(customDashboardMembers)
        .where(
          and(
            eq(customDashboardMembers.connectionId, conn.id),
            eq(customDashboardMembers.memberId, membership.id)
          )
        )
        .limit(1);
      if (assignedDash) {
        allowedFeatures = ["dashboard", ...allowedFeatures];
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

    if (conn.rbacEnabled && !allowedFeatures.includes("dashboard")) {
      const [assignedDash] = await db
        .select({ id: customDashboardMembers.id })
        .from(customDashboardMembers)
        .where(
          and(
            eq(customDashboardMembers.connectionId, conn.id),
            eq(customDashboardMembers.memberId, membership.id)
          )
        )
        .limit(1);
      if (assignedDash) {
        allowedFeatures = ["dashboard", ...allowedFeatures];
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

export type ConnectionDepartmentDTO = {
  id: string;
  name: string;
  description: string | null;
  allowedFeatures: SidebarFeatureKey[] | null;
  sortOrder: number;
};

export async function getRbacConfigAction(connectionId: string): Promise<{
  success: boolean;
  data?: {
    isOwner: boolean;
    rbacEnabled: boolean;
    joinSecret: string | null;
    owner: { id: string; name: string; email: string } | null;
    stages: ConnectionRoleDTO[];
    departments: ConnectionDepartmentDTO[];
    members: Array<{
      id: string;
      email: string;
      name: string | null;
      roleId: string | null;
      roleName: string;
      department: string | null;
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

    const [ownerRow] = await db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(eq(user.id, conn.userId))
      .limit(1);

    const [roleRows, memberRows, joinedUsers, initialDeptRows] = await Promise.all([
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
      db.select({ id: user.id, name: user.name, email: user.email }).from(user),
      db
        .select()
        .from(connectionDepartments)
        .where(eq(connectionDepartments.connectionId, resolved.id))
        .orderBy(asc(connectionDepartments.sortOrder), asc(connectionDepartments.createdAt)),
    ]);

    let deptRows = initialDeptRows;
    if (deptRows.length === 0) {
      for (let i = 0; i < DEFAULT_RBAC_DEPARTMENTS.length; i++) {
        const tmpl = DEFAULT_RBAC_DEPARTMENTS[i];
        await db.insert(connectionDepartments).values({
          id: crypto.randomUUID(),
          connectionId: resolved.id,
          name: tmpl.name,
          description: tmpl.description,
          allowedFeatures: null,
          sortOrder: i,
        });
      }
      deptRows = await db
        .select()
        .from(connectionDepartments)
        .where(eq(connectionDepartments.connectionId, resolved.id))
        .orderBy(asc(connectionDepartments.sortOrder), asc(connectionDepartments.createdAt));
    }

    const userById = new Map(joinedUsers.map((u) => [u.id, u]));
    const userByEmail = new Map(joinedUsers.map((u) => [u.email.toLowerCase(), u]));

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
        owner: ownerRow
          ? { id: ownerRow.id, name: ownerRow.name, email: ownerRow.email }
          : null,
        stages: roleRows.map((r) => ({
          id: r.id,
          name: r.name,
          allowedFeatures: sanitizeFeatures(Array.isArray(r.allowedFeatures) ? r.allowedFeatures : []),
          sortOrder: r.sortOrder,
        })),
        departments: deptRows.map((d) => ({
          id: d.id,
          name: d.name,
          description: d.description ?? null,
          allowedFeatures: Array.isArray(d.allowedFeatures)
            ? sanitizeFeatures(d.allowedFeatures)
            : null,
          sortOrder: d.sortOrder,
        })),
        members: memberRows.map((m) => {
          const matchedUser =
            (m.userId ? userById.get(m.userId) : undefined) ??
            userByEmail.get(m.email.toLowerCase());
          return {
            id: m.id,
            email: m.email,
            name: matchedUser?.name ?? null,
            roleId: m.roleId ?? null,
            roleName: m.roleName || m.role,
            department: m.department ?? null,
            joined: Boolean(m.userId),
            createdAt: m.createdAt.toISOString(),
          };
        }),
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

export async function removeRbacMemberAction(
  connectionId: string,
  memberId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    await ensureRbacSchema();
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner) {
      return { success: false, error: "Only the connection owner can remove team members." };
    }

    const [removed] = await db
      .delete(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.id, memberId),
          eq(workspaceMembers.connectionId, resolved.id)
        )
      )
      .returning();

    if (removed?.userId) {
      await invalidateConnectionCache(removed.userId, resolved.id);
    }
    revalidatePath(`/dashboard/team/${resolved.id}`);
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Assigns (or clears) a team member's department via Department RBAC drag-and-drop.
 */
export async function assignMemberDepartmentAction(
  connectionId: string,
  memberId: string,
  departmentName: string | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner || !resolved.userId) {
      return { success: false, error: "Only the connection owner can assign departments." };
    }
    await ensureRbacSchema();

    const cleanDept = departmentName?.trim() ? departmentName.trim() : null;
    const [updated] = await db
      .update(workspaceMembers)
      .set({
        department: cleanDept,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(workspaceMembers.id, memberId),
          eq(workspaceMembers.connectionId, resolved.id)
        )
      )
      .returning();

    if (!updated) {
      return { success: false, error: "Team member not found." };
    }

    if (updated.userId) {
      await invalidateConnectionCache(updated.userId, resolved.id);
    }

    await db
      .insert(auditLogs)
      .values({
        userId: resolved.userId,
        connectionId: resolved.id,
        action: "member_department_assigned",
        status: "success",
        details: { email: updated.email, department: cleanDept },
      })
      .catch(() => {});

    revalidatePath(`/dashboard/team/${resolved.id}`);
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function createDepartmentAction(
  connectionId: string,
  name: string,
  description?: string
): Promise<{ success: boolean; department?: ConnectionDepartmentDTO; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner) {
      return { success: false, error: "Only the connection owner can create departments." };
    }
    await ensureRbacSchema();

    const cleanName = name.trim();
    if (!cleanName) {
      return { success: false, error: "Enter a department name." };
    }

    const existing = await db
      .select()
      .from(connectionDepartments)
      .where(
        and(
          eq(connectionDepartments.connectionId, resolved.id),
          sql`LOWER(${connectionDepartments.name}) = ${cleanName.toLowerCase()}`
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return { success: false, error: `Department "${cleanName}" already exists.` };
    }

    const allDepts = await db
      .select({ id: connectionDepartments.id })
      .from(connectionDepartments)
      .where(eq(connectionDepartments.connectionId, resolved.id));

    const [created] = await db
      .insert(connectionDepartments)
      .values({
        id: crypto.randomUUID(),
        connectionId: resolved.id,
        name: cleanName,
        description: description?.trim() || `Team workspace access for ${cleanName}`,
        allowedFeatures: null,
        sortOrder: allDepts.length,
      })
      .returning();

    revalidatePath(`/dashboard/team/${resolved.id}`);
    return {
      success: true,
      department: {
        id: created.id,
        name: created.name,
        description: created.description ?? null,
        allowedFeatures: null,
        sortOrder: created.sortOrder,
      },
    };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function deleteDepartmentAction(
  connectionId: string,
  departmentId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner) {
      return { success: false, error: "Only the connection owner can remove departments." };
    }
    await ensureRbacSchema();

    const [deleted] = await db
      .delete(connectionDepartments)
      .where(
        and(
          eq(connectionDepartments.id, departmentId),
          eq(connectionDepartments.connectionId, resolved.id)
        )
      )
      .returning();

    if (deleted) {
      const affected = await db
        .update(workspaceMembers)
        .set({ department: null, updatedAt: new Date() })
        .where(
          and(
            eq(workspaceMembers.connectionId, resolved.id),
            sql`LOWER(${workspaceMembers.department}) = ${deleted.name.toLowerCase()}`
          )
        )
        .returning({ userId: workspaceMembers.userId });

      for (const m of affected) {
        if (m.userId) {
          await invalidateConnectionCache(m.userId, resolved.id);
        }
      }
    }

    revalidatePath(`/dashboard/team/${resolved.id}`);
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function updateDepartmentPermissionsAction(
  connectionId: string,
  departmentId: string,
  allowedFeatures: SidebarFeatureKey[] | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.isOwner || !resolved.userId) {
      return { success: false, error: "Only the connection owner can update department permissions." };
    }
    await ensureRbacSchema();

    const nextFeatures = allowedFeatures === null ? null : sanitizeFeatures(allowedFeatures);
    const [updated] = await db
      .update(connectionDepartments)
      .set({
        allowedFeatures: nextFeatures,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(connectionDepartments.id, departmentId),
          eq(connectionDepartments.connectionId, resolved.id)
        )
      )
      .returning();

    if (!updated) {
      return { success: false, error: "Department not found." };
    }

    const deptMembers = await db
      .select({ userId: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.connectionId, resolved.id),
          sql`LOWER(${workspaceMembers.department}) = ${updated.name.toLowerCase()}`
        )
      );

    for (const m of deptMembers) {
      if (m.userId) {
        await invalidateConnectionCache(m.userId, resolved.id);
      }
    }

    await db
      .insert(auditLogs)
      .values({
        userId: resolved.userId,
        connectionId: resolved.id,
        action: "department_rbac_updated",
        status: "success",
        details: {
          department: updated.name,
          customMode: nextFeatures !== null,
          featureCount: nextFeatures?.length ?? null,
        },
      })
      .catch(() => {});

    revalidatePath(`/dashboard/team/${resolved.id}`);
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}
