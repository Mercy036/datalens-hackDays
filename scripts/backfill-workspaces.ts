/**
 * Phase 2 Idempotent Workspace Backfill Script
 *
 * Assigns every existing `connections` row where `workspace_id IS NULL` into its
 * owning user's personal workspace, and ensures an `owner` row exists in
 * `workspace_memberships`.
 *
 * SAFETY:
 * - NEVER reads, modifies, or converts legacy per-connection member rows.
 * - Safe to re-run repeatedly (deterministic IDs + onConflictDoNothing).
 * - Supports --dry-run to inspect the plan without writing.
 *
 * Usage:
 *   npx tsx scripts/backfill-workspaces.ts --dry-run
 *   npx tsx scripts/backfill-workspaces.ts
 */
import * as dotenv from "dotenv";
dotenv.config({ path: ".env" });

import { and, eq, isNull } from "drizzle-orm";

async function main() {
  const { db } = await import("../src/db");
  const { connections } = await import("../src/db/schema");
  const { ensurePersonalWorkspace, planBackfillConnections } = await import(
    "../src/lib/security/workspaces"
  );

  const dryRun = process.argv.includes("--dry-run");
  const rows = await db
    .select({
      id: connections.id,
      userId: connections.userId,
      workspaceId: connections.workspaceId,
    })
    .from(connections)
    .where(isNull(connections.workspaceId));

  const plan = planBackfillConnections(rows);
  console.log(
    `[backfill-workspaces] Found ${plan.assignments.length} connection(s) across ${plan.userIds.length} user(s) to backfill (skipped ${plan.skippedCount}).`
  );

  if (dryRun) {
    console.log("[backfill-workspaces] DRY RUN — no writes performed.");
    for (const a of plan.assignments) {
      console.log(`  connection=${a.connectionId} user=${a.userId} -> workspace=${a.workspaceId}`);
    }
    return;
  }

  const workspaceMap = new Map<string, string>();
  for (const userId of plan.userIds) {
    const { workspaceId } = await ensurePersonalWorkspace(userId);
    workspaceMap.set(userId, workspaceId);
  }

  let updated = 0;
  for (const a of plan.assignments) {
    const targetWsId = workspaceMap.get(a.userId);
    if (!targetWsId) continue;
    await db
      .update(connections)
      .set({ workspaceId: targetWsId, updatedAt: new Date() })
      .where(and(eq(connections.id, a.connectionId), isNull(connections.workspaceId)));
    updated += 1;
  }

  console.log(`[backfill-workspaces] Done. Updated ${updated} connection(s).`);
}

main().catch((err) => {
  console.error("[backfill-workspaces] Failed:", err);
  process.exit(1);
});
