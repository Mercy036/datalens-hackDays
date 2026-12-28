import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { getTableName } from "drizzle-orm";

process.env.DATABASE_URL ||= "postgresql://unused:unused@127.0.0.1:1/unused";

describe("Phase 2: Workspace Schema & Dual-Write", () => {
  it("defines workspaces and workspace_memberships tables with nullable connections.workspace_id", async () => {
    const { workspaces, workspaceMemberships, connections } = await import(
      "../../../db/schema"
    );
    assert.equal(getTableName(workspaces), "workspaces");
    assert.equal(getTableName(workspaceMemberships), "workspace_memberships");
    assert.equal(connections.workspaceId.name, "workspace_id");
    assert.equal(connections.workspaceId.notNull, false);
  });

  it("generates deterministic, isolated personal workspace IDs and slugs per user", async () => {
    const {
      buildPersonalWorkspaceId,
      buildPersonalWorkspaceSlug,
      buildOwnerMembershipId,
      derivePersonalWorkspaceName,
      WORKSPACE_MEMBERSHIP_ROLES,
    } = await import("../workspaces");

    assert.deepEqual([...WORKSPACE_MEMBERSHIP_ROLES], [
      "owner",
      "admin",
      "editor",
      "analyst",
      "viewer",
    ]);

    const a1 = buildPersonalWorkspaceId("user-a");
    const a2 = buildPersonalWorkspaceId("user-a");
    const b1 = buildPersonalWorkspaceId("user-b");
    assert.equal(a1, a2);
    assert.notEqual(a1, b1);

    assert.equal(buildPersonalWorkspaceSlug("user-a"), buildPersonalWorkspaceSlug("user-a"));
    assert.notEqual(buildPersonalWorkspaceSlug("user-a"), buildPersonalWorkspaceSlug("user-b"));
    assert.notEqual(
      buildOwnerMembershipId(a1, "user-a"),
      buildOwnerMembershipId(b1, "user-b")
    );
    assert.equal(derivePersonalWorkspaceName("Alice Doe"), "Alice's Workspace");
    assert.equal(derivePersonalWorkspaceName(""), "Personal Workspace");
  });

  it("plans backfill strictly for unassigned connections into their owner's personal workspace", async () => {
    const { planBackfillConnections, buildPersonalWorkspaceId } = await import("../workspaces");
    const plan = planBackfillConnections([
      { id: "c1", userId: "u1", workspaceId: null },
      { id: "c2", userId: "u1", workspaceId: "ws_existing" },
      { id: "c3", userId: "u2", workspaceId: null },
    ]);

    assert.equal(plan.skippedCount, 1);
    assert.deepEqual(plan.userIds.sort(), ["u1", "u2"]);
    assert.deepEqual(plan.assignments, [
      { connectionId: "c1", userId: "u1", workspaceId: buildPersonalWorkspaceId("u1") },
      { connectionId: "c3", userId: "u2", workspaceId: buildPersonalWorkspaceId("u2") },
    ]);
  });

  it("sets workspaceId on every connections insert site across the codebase", () => {
    const files = [
      "src/actions/db.ts",
      "src/actions/onboarding.ts",
      "src/actions/understanding.ts",
      "src/app/api/bridge/sync/route.ts",
    ];
    for (const rel of files) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      const matches = [...src.matchAll(/\.insert\(connections\)\.values\(\{([\s\S]*?)\}\)/g)];
      assert.ok(matches.length >= 1, `Expected insert(connections) in ${rel}`);
      for (const m of matches) {
        assert.match(m[1], /\bworkspaceId\b/, `Missing workspaceId in insert(connections) inside ${rel}`);
      }
    }
  });

  it("keeps migration SQL additive and never converts legacy workspace_members rows", () => {
    const sql = fs.readFileSync(
      path.join(process.cwd(), "drizzle/0003_phase2_workspaces.sql"),
      "utf8"
    );
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "workspaces"/);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS "workspace_memberships"/);
    assert.match(sql, /ADD COLUMN IF NOT EXISTS "workspace_id"/);
    assert.equal(/"workspace_members"/.test(sql), false, "Migration must not touch legacy workspace_members");

    const script = fs.readFileSync(
      path.join(process.cwd(), "scripts/backfill-workspaces.ts"),
      "utf8"
    );
    assert.equal(script.includes("workspaceMembers"), false, "Backfill must never read legacy workspaceMembers");
    assert.equal(script.includes("--dry-run"), true);
  });
});
