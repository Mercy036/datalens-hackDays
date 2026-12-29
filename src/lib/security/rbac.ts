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

export interface DefaultDepartmentTemplate {
  name: string;
  description: string;
  suggestedFeatures: SidebarFeatureKey[];
}

export const DEFAULT_RBAC_DEPARTMENTS: DefaultDepartmentTemplate[] = [
  {
    name: "Accounting",
    description: "General ledger, reconciliations, payables & receivables",
    suggestedFeatures: ["dashboard", "chat", "tables", "glossary", "metrics", "quality"],
  },
  {
    name: "Finance",
    description: "FP&A, revenue, cashflow & expenditure analytics",
    suggestedFeatures: ["dashboard", "chat", "studio", "tables", "glossary", "metrics"],
  },
  {
    name: "Legal",
    description: "Compliance, audit governance & schema impact reviews",
    suggestedFeatures: ["dashboard", "tables", "glossary", "changes", "impact", "team"],
  },
  {
    name: "Sales & Marketing",
    description: "Pipeline, conversion, campaigns & customer metrics",
    suggestedFeatures: ["dashboard", "chat", "studio", "tables", "metrics"],
  },
  {
    name: "Operations",
    description: "Inventory, supply chain, SLA & fulfillment monitoring",
    suggestedFeatures: ["dashboard", "chat", "tables", "quality", "metrics"],
  },
  {
    name: "Engineering",
    description: "SQL studio, EXPLAIN plans, lineage & schema sandbox",
    suggestedFeatures: [
      "dashboard",
      "chat",
      "studio",
      "tables",
      "performance",
      "lineage",
      "quality",
      "changes",
      "playground",
      "impact",
      "query",
    ],
  },
  {
    name: "Human Resources",
    description: "Headcount, compensation, roles & employee analytics",
    suggestedFeatures: ["dashboard", "chat", "tables", "glossary", "metrics"],
  },
  {
    name: "Executive",
    description: "Company-wide KPIs, AI summaries & strategic overview",
    suggestedFeatures: ["dashboard", "chat", "intelligence", "tables", "glossary", "metrics", "team"],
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
