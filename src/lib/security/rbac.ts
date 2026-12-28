export type WorkspaceRole =
  | "owner"
  | "admin"
  | "editor"
  | "developer"
  | "analyst"
  | "viewer";

export type AssignableWorkspaceRole = "admin" | "editor" | "analyst" | "viewer";

export type WorkspacePermission =
  | "view_metadata"
  | "manage_connections"
  | "delete_connection"
  | "edit_docs"
  | "approve_docs"
  | "edit_glossary"
  | "manage_metrics"
  | "execute_sql"
  | "manage_dashboards"
  | "manage_integrations"
  | "view_audit_logs"
  | "manage_team";

const ROLE_RANK: Record<WorkspaceRole, number> = {
  owner: 100,
  admin: 80,
  editor: 60,
  developer: 60,
  analyst: 40,
  viewer: 10,
};

const ROLE_PERMISSIONS: Record<WorkspaceRole, WorkspacePermission[]> = {
  owner: [
    "view_metadata",
    "manage_connections",
    "delete_connection",
    "edit_docs",
    "approve_docs",
    "edit_glossary",
    "manage_metrics",
    "execute_sql",
    "manage_dashboards",
    "manage_integrations",
    "view_audit_logs",
    "manage_team",
  ],
  admin: [
    "view_metadata",
    "manage_connections",
    "edit_docs",
    "approve_docs",
    "edit_glossary",
    "manage_metrics",
    "execute_sql",
    "manage_dashboards",
    "manage_integrations",
    "view_audit_logs",
    "manage_team",
  ],
  editor: [
    "view_metadata",
    "edit_docs",
    "edit_glossary",
    "manage_metrics",
    "execute_sql",
    "manage_dashboards",
    "manage_integrations",
  ],
  developer: [
    "view_metadata",
    "edit_docs",
    "edit_glossary",
    "manage_metrics",
    "execute_sql",
    "manage_dashboards",
    "manage_integrations",
  ],
  analyst: [
    "view_metadata",
    "edit_docs",
    "edit_glossary",
    "manage_metrics",
    "execute_sql",
    "manage_dashboards",
  ],
  viewer: ["view_metadata"],
};

export function hasPermission(role: WorkspaceRole, permission: WorkspacePermission): boolean {
  return (ROLE_PERMISSIONS[role] ?? []).includes(permission);
}

export function hasMinRole(userRole: WorkspaceRole, minRole: WorkspaceRole): boolean {
  return (ROLE_RANK[userRole] ?? 0) >= (ROLE_RANK[minRole] ?? Number.MAX_SAFE_INTEGER);
}

export function normalizeWorkspaceRole(raw: string | null | undefined): WorkspaceRole {
  const lower = (raw || "").trim().toLowerCase();
  if (lower in ROLE_PERMISSIONS) return lower as WorkspaceRole;
  return "viewer";
}

export function getPermissionsForRole(role: WorkspaceRole): WorkspacePermission[] {
  return ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.viewer;
}

export const ALL_WORKSPACE_ROLES: WorkspaceRole[] = [
  "owner",
  "admin",
  "editor",
  "analyst",
  "viewer",
];

export const ASSIGNABLE_WORKSPACE_ROLES: AssignableWorkspaceRole[] = [
  "admin",
  "editor",
  "analyst",
  "viewer",
];
