import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/src/db";
import { user, workspaceMemberships, workspaces } from "@/src/db/schema";

export const WORKSPACE_MEMBERSHIP_ROLES = [
  "owner",
  "admin",
  "editor",
  "analyst",
  "viewer",
] as const;

export type WorkspaceMembershipRole = (typeof WORKSPACE_MEMBERSHIP_ROLES)[number];

function hashUserKey(userId: string): string {
  return crypto.createHash("sha256").update(userId).digest("hex");
}

/**
 * Deterministic IDs make personal workspace creation and backfill idempotent
 * under concurrent requests without needing distributed locks.
 */
export function buildPersonalWorkspaceId(userId: string): string {
  return `ws_personal_${hashUserKey(userId).slice(0, 24)}`;
}

export function buildPersonalWorkspaceSlug(userId: string): string {
  return `personal-${hashUserKey(userId).slice(0, 16)}`;
}

export function buildOwnerMembershipId(workspaceId: string, userId: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${workspaceId}:${userId}`)
    .digest("hex")
    .slice(0, 24);
  return `wm_${digest}`;
}

export function derivePersonalWorkspaceName(displayName?: string | null): string {
  const trimmed = displayName?.trim();
  if (!trimmed) return "Personal Workspace";
  const first = trimmed.split(/\s+/)[0];
  return first ? `${first}'s Workspace` : "Personal Workspace";
}

/**
 * Ensures the user has a personal workspace and an "owner" row in
 * `workspace_memberships`. Never touches or converts legacy per-connection rows.
 */
export async function ensurePersonalWorkspace(
  userId: string,
  displayName?: string | null
): Promise<{ workspaceId: string }> {
  const workspaceId = buildPersonalWorkspaceId(userId);
  const slug = buildPersonalWorkspaceSlug(userId);
  const membershipId = buildOwnerMembershipId(workspaceId, userId);

  let resolvedName = displayName?.trim() || null;
  if (!resolvedName) {
    try {
      const [u] = await db
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      resolvedName = u?.name ?? null;
    } catch {
      resolvedName = null;
    }
  }

  await db
    .insert(workspaces)
    .values({
      id: workspaceId,
      name: derivePersonalWorkspaceName(resolvedName),
      slug,
      isPersonal: true,
      createdBy: userId,
    })
    .onConflictDoNothing();

  await db
    .insert(workspaceMemberships)
    .values({
      id: membershipId,
      workspaceId,
      userId,
      role: "owner",
      invitedBy: userId,
    })
    .onConflictDoNothing();

  // Confirm personal workspace exists for this user even if a legacy slug conflict occurred
  const [ws] = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.id, workspaceId), eq(workspaces.createdBy, userId)))
    .limit(1);

  return { workspaceId: ws?.id ?? workspaceId };
}

export type BackfillConnectionRow = {
  id: string;
  userId: string;
  workspaceId: string | null;
};

export type BackfillPlan = {
  userIds: string[];
  assignments: Array<{ connectionId: string; userId: string; workspaceId: string }>;
  skippedCount: number;
};

/**
 * Pure planner for Phase 2 connection backfill.
 * Only assigns connections whose `workspaceId` is currently null, placing each
 * connection strictly into its owning user's personal workspace.
 */
export function planBackfillConnections(rows: BackfillConnectionRow[]): BackfillPlan {
  const userSet = new Set<string>();
  const assignments: BackfillPlan["assignments"] = [];
  let skippedCount = 0;

  for (const row of rows) {
    if (row.workspaceId) {
      skippedCount += 1;
      continue;
    }
    if (!row.userId) {
      skippedCount += 1;
      continue;
    }
    userSet.add(row.userId);
    assignments.push({
      connectionId: row.id,
      userId: row.userId,
      workspaceId: buildPersonalWorkspaceId(row.userId),
    });
  }

  return {
    userIds: Array.from(userSet),
    assignments,
    skippedCount,
  };
}
