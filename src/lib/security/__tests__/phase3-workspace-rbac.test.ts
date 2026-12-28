import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

process.env.DATABASE_URL ||= "postgresql://unused:unused@127.0.0.1:1/unused";
process.env.BETTER_AUTH_SECRET ||= "test-only-secret-not-for-prod";
process.env.GEMINI_API_KEY ||= "test-only-unused";
process.env.GROQ_API_KEY ||= "test-only-unused";

describe("Phase 3: Workspace RBAC, Owner-Only Deletion & Isolation", () => {
  it("enforces owner-only connection deletion and role hierarchy", async () => {
    const {
      hasPermission,
      hasMinRole,
      normalizeWorkspaceRole,
      ASSIGNABLE_WORKSPACE_ROLES,
    } = await import("../rbac");

    // Owner-only connection deletion
    assert.equal(hasPermission("owner", "delete_connection"), true);
    assert.equal(hasPermission("admin", "delete_connection"), false);
    assert.equal(hasPermission("editor", "delete_connection"), false);
    assert.equal(hasPermission("analyst", "delete_connection"), false);
    assert.equal(hasPermission("viewer", "delete_connection"), false);

    // Non-owner assignable roles never include owner
    assert.equal(ASSIGNABLE_WORKSPACE_ROLES.includes("owner" as any), false);
    assert.deepEqual([...ASSIGNABLE_WORKSPACE_ROLES], ["admin", "editor", "analyst", "viewer"]);

    // Rank checks
    assert.equal(hasMinRole("owner", "admin"), true);
    assert.equal(hasMinRole("admin", "editor"), true);
    assert.equal(hasMinRole("editor", "analyst"), true);
    assert.equal(hasMinRole("analyst", "viewer"), true);
    assert.equal(hasMinRole("viewer", "analyst"), false);
    assert.equal(hasMinRole("admin", "owner"), false);

    // Unknown role defaults safely to least privilege
    assert.equal(normalizeWorkspaceRole("superadmin"), "viewer");
    assert.equal(normalizeWorkspaceRole("EDITOR"), "editor");
  });

  it("blocks cross-workspace, unauthenticated, and wrong-user access in evaluateConnectionAccess()", async () => {
    const { evaluateConnectionAccess } = await import("../connections");

    // Unauthenticated rejected
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: null,
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: null,
      }).allowed,
      false
    );

    // Owner always allowed (even for delete_connection)
    const ownerCheck = evaluateConnectionAccess({
      sessionUserId: "owner-1",
      connectionOwnerId: "owner-1",
      connectionWorkspaceId: "ws-a",
      membership: null,
      requiredPermission: "delete_connection",
    });
    assert.equal(ownerCheck.allowed, true);
    if (ownerCheck.allowed) assert.equal(ownerCheck.role, "owner");

    // Same-workspace admin can manage_team & manage_connections, CANNOT delete_connection
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "admin-1",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: { workspaceId: "ws-a", userId: "admin-1", role: "admin" },
        requiredPermission: "manage_team",
      }).allowed,
      true
    );
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "admin-1",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: { workspaceId: "ws-a", userId: "admin-1", role: "admin" },
        requiredPermission: "delete_connection",
      }).allowed,
      false
    );

    // Same-workspace viewer can read metadata, CANNOT execute SQL or manage team
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "viewer-1",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: { workspaceId: "ws-a", userId: "viewer-1", role: "viewer" },
        requiredPermission: "view_metadata",
      }).allowed,
      true
    );
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "viewer-1",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: { workspaceId: "ws-a", userId: "viewer-1", role: "viewer" },
        requiredPermission: "execute_sql",
      }).allowed,
      false
    );

    // CROSS-WORKSPACE ISOLATION: member of ws-b MUST be denied on ws-a
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "user-b",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: { workspaceId: "ws-b", userId: "user-b", role: "admin" },
        requiredPermission: "view_metadata",
      }).allowed,
      false
    );

    // Membership row belonging to a different user MUST be denied
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "attacker",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: "ws-a",
        membership: { workspaceId: "ws-a", userId: "admin-1", role: "admin" },
        requiredPermission: "view_metadata",
      }).allowed,
      false
    );

    // Unassigned connection (workspaceId = null) denies non-owners
    assert.equal(
      evaluateConnectionAccess({
        sessionUserId: "admin-1",
        connectionOwnerId: "owner-1",
        connectionWorkspaceId: null,
        membership: { workspaceId: "ws-a", userId: "admin-1", role: "admin" },
        requiredPermission: "view_metadata",
      }).allowed,
      false
    );
  });

  it("uses workspace_memberships (never legacy workspace_members) in auth and team actions", () => {
    const connSrc = fs.readFileSync(
      path.join(process.cwd(), "src/lib/security/connections.ts"),
      "utf8"
    );
    const entSrc = fs.readFileSync(
      path.join(process.cwd(), "src/actions/enterprise.ts"),
      "utf8"
    );
    assert.equal(connSrc.includes("workspaceMemberships"), true);
    assert.equal(/\bworkspaceMembers\b/.test(connSrc), false);
    assert.equal(entSrc.includes("workspaceMemberships"), true);
    assert.equal(/\bworkspaceMembers\b/.test(entSrc), false);
    assert.equal(entSrc.includes("manage_team"), true);
    assert.equal(entSrc.includes("The workspace owner cannot be removed"), true);
  });

  it("rejects unauthenticated and demo calls on team and connection deletion actions", async () => {
    const {
      getWorkspaceCollaborationAction,
      addWorkspaceMemberAction,
      updateWorkspaceMemberRoleAction,
      removeWorkspaceMemberAction,
    } = await import("../../../actions/enterprise");
    const { deleteConnection } = await import("../../../actions/db");
    const { deleteConnectionWithConfirmAction } = await import(
      "../../../actions/connectionSettings"
    );

    assert.equal((await getWorkspaceCollaborationAction("conn-a")).success, false);
    assert.equal((await addWorkspaceMemberAction("conn-a", "bob@example.com", "editor")).success, false);
    assert.equal((await addWorkspaceMemberAction("demo-neon-db", "bob@example.com", "editor")).success, false);
    assert.equal((await updateWorkspaceMemberRoleAction("conn-a", "m1", "admin")).success, false);
    assert.equal((await removeWorkspaceMemberAction("conn-a", "m1")).success, false);
    assert.equal((await deleteConnection("conn-a", "victim-owner")).success, false);
    assert.equal(
      (await deleteConnectionWithConfirmAction("conn-a", "delete my connection")).success,
      false
    );

    const {
      assignMemberDepartmentAction,
      createDepartmentAction,
      deleteDepartmentAction,
      updateDepartmentPermissionsAction,
    } = await import("../../../actions/rbac");
    assert.equal((await assignMemberDepartmentAction("conn-a", "m1", "Finance")).success, false);
    assert.equal((await assignMemberDepartmentAction("demo-neon-db", "m1", "Legal")).success, false);
    assert.equal((await createDepartmentAction("conn-a", "Procurement")).success, false);
    assert.equal((await deleteDepartmentAction("conn-a", "d1")).success, false);
    assert.equal((await updateDepartmentPermissionsAction("conn-a", "d1", ["dashboard"])).success, false);
  });
});
