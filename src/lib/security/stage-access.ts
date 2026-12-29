import { and, eq, sql } from "drizzle-orm";
import { db } from "@/src/db";
import {
  connectionDepartments,
  connectionRoles,
  connections,
  customDashboardMembers,
  workspaceMembers,
} from "@/src/db/schema";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  mapStageNameToLegacyRole,
  type SidebarFeatureKey,
  type WorkspaceRole,
} from "./rbac";
import { ensureRbacSchema } from "./rbac-schema";

export type StageMembershipResolution = {
  roleName: string;
  department: string | null;
  workspaceRole: WorkspaceRole;
  allowedFeatures: SidebarFeatureKey[];
};

/**
 * Resolves access granted via the owner's custom RBAC stage roster & Secret Key join flow.
 * Only rows with a non-null `userId` matched to the authenticated session are accepted
 * (pending unjoined email invites do NOT grant access until joined with the Secret Key).
 */
export async function resolveStageRbacMembership(
  conn: typeof connections.$inferSelect,
  sessionUserId: string
): Promise<StageMembershipResolution | null> {
  await ensureRbacSchema();

  const [membership] = await db
    .select()
    .from(workspaceMembers)
    .where(
      and(
        eq(workspaceMembers.connectionId, conn.id),
        eq(workspaceMembers.userId, sessionUserId)
      )
    )
    .limit(1);

  if (!membership) return null;

  let roleName = membership.roleName || membership.role || "Member";
  const department = membership.department?.trim() || null;
  let workspaceRole: WorkspaceRole = mapStageNameToLegacyRole(roleName);
  let allowedFeatures: SidebarFeatureKey[] = [...ALL_SIDEBAR_FEATURE_KEYS];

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
      workspaceRole = mapStageNameToLegacyRole(roleRow.name);
      const validSet = new Set<string>(ALL_SIDEBAR_FEATURE_KEYS);
      allowedFeatures = (
        Array.isArray(roleRow.allowedFeatures) ? roleRow.allowedFeatures : []
      ).filter((f): f is SidebarFeatureKey => validSet.has(f));
    }

    // If member belongs to a department that defines custom RBAC features, apply those features
    if (department) {
      const [deptRow] = await db
        .select()
        .from(connectionDepartments)
        .where(
          and(
            eq(connectionDepartments.connectionId, conn.id),
            sql`LOWER(${connectionDepartments.name}) = ${department.toLowerCase()}`
          )
        )
        .limit(1);
      if (deptRow && Array.isArray(deptRow.allowedFeatures)) {
        const validSet = new Set<string>(ALL_SIDEBAR_FEATURE_KEYS);
        allowedFeatures = deptRow.allowedFeatures.filter(
          (f): f is SidebarFeatureKey => validSet.has(f)
        );
      }
    }

    // If member is assigned to one or more custom dashboard groups, ensure "dashboard" is accessible
    if (!allowedFeatures.includes("dashboard")) {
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
  }

  return { roleName, department, workspaceRole, allowedFeatures };
}
