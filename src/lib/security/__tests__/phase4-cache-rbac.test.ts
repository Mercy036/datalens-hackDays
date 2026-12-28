import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  __resetLocalCacheForTests,
  buildScopedCacheKey,
  getCachedValue,
  invalidateConnectionCache,
  setCachedValue,
} from "../../cache/cache";

describe("Phase 4: Workspace-Scoped Cache & Mutation RBAC", () => {
  it("isolates cached values across workspaces even for same userId and connectionId", async () => {
    __resetLocalCacheForTests();

    await setCachedValue("u1", "c1", "widget", "w1", { count: 10 }, 60, "ws-a");
    await setCachedValue("u1", "c1", "widget", "w1", { count: 99 }, 60, "ws-b");

    const hitA = await getCachedValue<{ count: number }>("u1", "c1", "widget", "w1", 60, "ws-a");
    const hitB = await getCachedValue<{ count: number }>("u1", "c1", "widget", "w1", 60, "ws-b");
    const missLegacy = await getCachedValue<{ count: number }>("u1", "c1", "widget", "w1", 60);

    assert.equal(hitA.hit, true);
    if (hitA.hit) assert.equal(hitA.data.count, 10);
    assert.equal(hitB.hit, true);
    if (hitB.hit) assert.equal(hitB.data.count, 99);
    assert.equal(missLegacy.hit, false);

    // Invalidating ws-a MUST NOT evict ws-b
    await invalidateConnectionCache("u1", "c1", "ws-a");
    const afterA = await getCachedValue("u1", "c1", "widget", "w1", 60, "ws-a");
    const afterB = await getCachedValue<{ count: number }>("u1", "c1", "widget", "w1", 60, "ws-b");
    assert.equal(afterA.hit, false);
    assert.equal(afterB.hit, true);
    if (afterB.hit) assert.equal(afterB.data.count, 99);

    // Legacy key format remains preserved when workspaceId is omitted
    assert.match(buildScopedCacheKey("u1", "c1", 1, "widget", "k"), /^dl:v1:u:u1:c:c1:/);
    assert.match(buildScopedCacheKey("u1", "c1", 1, "widget", "k", "ws-a"), /^dl:v2:w:ws-a:u:u1:c:c1:/);
  });

  it("enforces requireWorkspacePermission on SQL execution and mutation actions", () => {
    const checks: Array<[string, string]> = [
      ["src/actions/db.ts", 'requireWorkspacePermission(connectionId, "execute_sql"'],
      ["src/actions/visualSql.ts", 'requireWorkspacePermission(connectionId, "execute_sql"'],
      ["src/actions/dashboardAgent.ts", 'requireWorkspacePermission(connectionId, "execute_sql"'],
      ["src/actions/dashboardAgent.ts", 'requireWorkspacePermission(connectionId, "manage_dashboards"'],
      ["src/actions/dictionary.ts", 'requireWorkspacePermission(connectionId, "edit_docs"'],
      ["src/actions/intelligence.ts", 'requireWorkspacePermission(input.connectionId, "approve_docs"'],
      ["src/actions/intelligence.ts", 'requireWorkspacePermission(input.connectionId, "edit_glossary"'],
      ["src/actions/enterprise.ts", 'requireWorkspacePermission(input.connectionId, "manage_metrics"'],
      ["src/actions/enterprise.ts", 'requireWorkspacePermission(input.connectionId, "edit_docs"'],
      ["src/actions/metadata.ts", 'requireWorkspacePermission(connectionId, "manage_connections"'],
      ["src/actions/connectionSettings.ts", 'requireWorkspacePermission(connectionId, "delete_connection"'],
    ];

    for (const [relPath, expected] of checks) {
      const src = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
      assert.equal(src.includes(expected), true, `Missing "${expected}" in ${relPath}`);
    }
  });
});
