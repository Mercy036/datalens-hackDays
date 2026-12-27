export type WorkspaceRole = "owner" | "admin" | "developer" | "analyst" | "viewer";

export type WorkspacePermission =
  | "view_metadata"
  | "manage_connections"
  | "edit_docs"
  | "approve_docs"
  | "edit_glossary"
  | "manage_metrics"
  | "execute_sql"
  | "manage_dashboards"
  | "manage_integrations"
  | "view_audit_logs"
  | "manage_team";

const ROLE_PERMISSIONS: Record<WorkspaceRole, WorkspacePermission[]> = {
  owner: [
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

export function getPermissionsForRole(role: WorkspaceRole): WorkspacePermission[] {
  return ROLE_PERMISSIONS[role] ?? ROLE_PERMISSIONS.viewer;
}

export const ALL_WORKSPACE_ROLES: WorkspaceRole[] = [
  "owner",
  "admin",
  "developer",
  "analyst",
  "viewer",
];
