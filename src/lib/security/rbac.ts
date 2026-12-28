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

export type SidebarFeatureKey =
  | "dashboard"
  | "chat"
  | "studio"
  | "intelligence"
  | "tables"
  | "glossary"
  | "metrics"
  | "performance"
  | "lineage"
  | "quality"
  | "changes"
  | "playground"
  | "impact"
  | "query"
  | "evaluations"
  | "team"
  | "integrations";

export interface SidebarFeatureMeta {
  key: SidebarFeatureKey;
  label: string;
  group: "Workspace" | "Intelligence" | "Engineering" | "Governance";
  description: string;
}

export const SIDEBAR_FEATURES: SidebarFeatureMeta[] = [
  { key: "dashboard", label: "Dashboard", group: "Workspace", description: "Auto-built charts, filters & Q&A" },
  { key: "chat", label: "Chat", group: "Workspace", description: "Zero-Row AI schema chat" },
  { key: "studio", label: "SQL Studio", group: "Workspace", description: "Text-to-SQL & visual charts" },
  { key: "intelligence", label: "Semantics", group: "Intelligence", description: "Business domains & review queue" },
  { key: "tables", label: "Tables", group: "Intelligence", description: "Schema explorer & AI dictionary" },
  { key: "glossary", label: "Glossary", group: "Intelligence", description: "Business terms & definitions" },
  { key: "metrics", label: "Metrics", group: "Intelligence", description: "Metric registry & formulas" },
  { key: "performance", label: "Performance", group: "Engineering", description: "EXPLAIN plan & index advisor" },
  { key: "lineage", label: "Lineage", group: "Engineering", description: "ER diagram & column lineage" },
  { key: "quality", label: "Quality", group: "Engineering", description: "Table data quality profiler" },
  { key: "changes", label: "Changes", group: "Engineering", description: "Versioned schema diffs" },
  { key: "playground", label: "Playground", group: "Engineering", description: "Interactive schema sandbox" },
  { key: "impact", label: "Impact", group: "Engineering", description: "Blast radius simulator" },
  { key: "query", label: "Query", group: "Engineering", description: "Direct read-only SQL runner" },
  { key: "evaluations", label: "Evaluations", group: "Governance", description: "AI safety & retrieval evals" },
  { key: "team", label: "Team", group: "Governance", description: "Members, RBAC stages & audit log" },
  { key: "integrations", label: "MCP", group: "Governance", description: "MCP config & privacy policy" },
];

export const ALL_SIDEBAR_FEATURE_KEYS: SidebarFeatureKey[] = SIDEBAR_FEATURES.map((f) => f.key);

export interface DefaultRbacStageTemplate {
  name: string;
  allowedFeatures: SidebarFeatureKey[];
}

export const DEFAULT_RBAC_STAGES: DefaultRbacStageTemplate[] = [
  {
    name: "Member",
    allowedFeatures: ["dashboard", "chat", "tables", "glossary"],
  },
  {
    name: "Manager",
    allowedFeatures: [
      "dashboard",
      "chat",
      "studio",
      "intelligence",
      "tables",
      "glossary",
      "metrics",
      "lineage",
      "quality",
      "changes",
    ],
  },
  {
    name: "Admin",
    allowedFeatures: [...ALL_SIDEBAR_FEATURE_KEYS],
  },
];

export function mapStageNameToLegacyRole(stageName: string): WorkspaceRole {
  const lower = stageName.trim().toLowerCase();
  if (lower.includes("owner")) return "owner";
  if (lower.includes("admin")) return "admin";
  if (lower.includes("manager") || lower.includes("lead") || lower.includes("dev")) return "developer";
  if (lower.includes("analyst") || lower.includes("member") || lower.includes("editor")) return "analyst";
  return "viewer";
}

export function getFirstAllowedRoute(connectionId: string, allowedFeatures: string[]): string {
  const set = new Set(allowedFeatures);
  const enc = encodeURIComponent(connectionId);
  if (set.has("dashboard")) return "/dashboard";
  if (set.has("tables")) return `/dashboard/tables/${enc}`;
  if (set.has("chat")) return `/dashboard/chat/${enc}`;
  if (set.has("studio")) return `/dashboard/studio/${enc}`;
  if (set.has("intelligence")) return `/dashboard/intelligence/${enc}`;
  if (set.has("lineage")) return `/dashboard/lineage/${enc}`;
  if (set.has("quality")) return `/dashboard/quality/${enc}`;
  if (set.has("glossary")) return `/dashboard/glossary/${enc}`;
  if (set.has("metrics")) return `/dashboard/metrics/${enc}`;
  if (set.has("performance")) return `/dashboard/performance/${enc}`;
  if (set.has("changes")) return `/dashboard/changes/${enc}`;
  if (set.has("playground")) return `/dashboard/playground/${enc}`;
  if (set.has("impact")) return `/dashboard/impact/${enc}`;
  if (set.has("query")) return "/dashboard/query";
  if (set.has("evaluations")) return `/dashboard/evaluations/${enc}`;
  if (set.has("team")) return `/dashboard/team/${enc}`;
  if (set.has("integrations")) return `/dashboard/integrations/${enc}`;
  return "/dashboard";
}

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
