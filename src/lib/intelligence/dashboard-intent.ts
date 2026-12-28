import { z } from "zod";
import type { DatabaseUnderstanding } from "./understanding-types";

export const ExtractedGoalInterpretationSchema = z.object({
  summary: z.string().default(""),
  suggestedKpis: z.array(z.string()).default([]),
  suggestedDimensions: z.array(z.string()).default([]),
  suggestedVisualizations: z.array(z.string()).default([]),
  suggestedObjectives: z.array(z.string()).default([]),
});
export type ExtractedGoalInterpretation = z.infer<typeof ExtractedGoalInterpretationSchema>;

export const TableCombinationChartTypeSchema = z.enum([
  "auto",
  "kpi",
  "bar",
  "line",
  "area",
  "pie",
  "scatter",
  "radar",
  "composed",
  "table",
]);
export type TableCombinationChartType = z.infer<typeof TableCombinationChartTypeSchema>;

export const TableCombinationSchema = z.object({
  id: z.string(),
  label: z.string().default(""),
  leftTable: z.string().min(1),
  leftColumn: z.string().min(1),
  joinType: z.enum(["INNER", "LEFT", "RIGHT"]).default("INNER"),
  rightTable: z.string().min(1),
  rightColumn: z.string().min(1),
  extraColumns: z.array(z.string()).default([]),
  chartType: TableCombinationChartTypeSchema.default("auto"),
  tags: z.array(z.string()).default([]),
  note: z.string().default(""),
  isVerifiedFk: z.boolean().default(false),
});
export type TableCombination = z.infer<typeof TableCombinationSchema>;

export const DashboardFocusSelectionSchema = z.object({
  preferredTables: z.array(z.string()).default([]),
  preferredColumns: z.array(z.string()).default([]),
  customTags: z.array(z.string()).default([]),
  tableCombinations: z.array(TableCombinationSchema).default([]),
});
export type DashboardFocusSelection = z.infer<typeof DashboardFocusSelectionSchema>;

export type SchemaExplorerColumn = {
  name: string;
  dataType: string;
  isPrimaryKey?: boolean;
  isForeignKey?: boolean;
};

export type SchemaExplorerTable = {
  schema: string;
  name: string;
  fullName: string;
  purpose?: string;
  columns: SchemaExplorerColumn[];
};

export type SchemaExplorerRelationship = {
  sourceTable: string;
  sourceColumn: string;
  targetTable: string;
  targetColumn: string;
};

export type SchemaExplorerSummary = {
  tables: SchemaExplorerTable[];
  relationships: SchemaExplorerRelationship[];
};

export const DepartmentAccessRuleSchema = z.object({
  department: z.string().min(1),
  role: z.enum(["owner", "admin", "editor", "analyst", "viewer"]).default("viewer"),
  canViewDashboard: z.boolean().default(true),
  canExecuteSql: z.boolean().default(false),
  canEditDocs: z.boolean().default(false),
  canExport: z.boolean().default(true),
  allowedEmails: z.array(z.string()).default([]),
});
export type DepartmentAccessRule = z.infer<typeof DepartmentAccessRuleSchema>;

export function defaultAccessRuleForDepartment(department: string): DepartmentAccessRule {
  const d = department.toLowerCase();
  if (/(owner|founder|ceo|executive)/.test(d)) {
    return {
      department,
      role: "admin",
      canViewDashboard: true,
      canExecuteSql: true,
      canEditDocs: true,
      canExport: true,
      allowedEmails: [],
    };
  }
  if (/(analyst|data|engineering|bi)/.test(d)) {
    return {
      department,
      role: "analyst",
      canViewDashboard: true,
      canExecuteSql: true,
      canEditDocs: true,
      canExport: true,
      allowedEmails: [],
    };
  }
  if (/(manager|finance|sales|marketing|operations)/.test(d)) {
    return {
      department,
      role: "editor",
      canViewDashboard: true,
      canExecuteSql: false,
      canEditDocs: true,
      canExport: true,
      allowedEmails: [],
    };
  }
  return {
    department,
    role: "viewer",
    canViewDashboard: true,
    canExecuteSql: false,
    canEditDocs: false,
    canExport: true,
    allowedEmails: [],
  };
}

/**
 * Keeps department RBAC rows synchronized with selected audience departments
 * without losing any role, permission toggle, or email list already edited.
 */
export function syncDepartmentRbacWithAudience(
  audience: string[],
  customAudience: string,
  existing: DepartmentAccessRule[]
): DepartmentAccessRule[] {
  const wanted = Array.from(
    new Set(
      [...audience, customAudience.trim()]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  const byDept = new Map(existing.map((r) => [r.department.toLowerCase(), r]));
  return wanted.map(
    (dept) => byDept.get(dept.toLowerCase()) ?? defaultAccessRuleForDepartment(dept)
  );
}

export const DashboardIntentConfigSchema = z.object({
  // Section A: Business Objectives
  objectives: z.array(z.string()).default([]),
  customObjective: z.string().default(""),
  plainEnglishGoal: z.string().default(""),
  extractedInterpretation: ExtractedGoalInterpretationSchema.nullable().default(null),

  // Section B: Data Focus, Priority Features & Table Combinations
  preferredTables: z.array(z.string()).default([]),
  preferredColumns: z.array(z.string()).default([]),
  customTags: z.array(z.string()).default([]),
  tableCombinations: z.array(TableCombinationSchema).default([]),

  // Section C: Audience, Detail & Department-Wise RBAC
  audience: z.array(z.string()).default(["Business owner / Founder"]),
  customAudience: z.string().default(""),
  detailLevel: z.enum(["executive", "balanced", "detailed"]).default("balanced"),
  departmentRbac: z.array(DepartmentAccessRuleSchema).default([]),

  // Section D: Visualization Preferences
  autoCharts: z.boolean().default(true),
  visualizationTypes: z.array(z.string()).default(["kpi", "bar", "line", "pie", "table"]),
  chartCountPreset: z.enum(["compact", "standard", "detailed", "custom"]).default("standard"),
  customChartCount: z.number().int().min(3).max(24).default(8),

  // Section E: Metrics & Calculations
  autoMetrics: z.boolean().default(true),
  calculations: z.array(z.string()).default(["Sum & totals", "Average", "Count & distinct count", "Rankings"]),

  // Section F: Analytical Preferences
  dimensions: z.array(z.string()).default([]),
  timeRange: z
    .enum(["7d", "30d", "3m", "6m", "12m", "all", "custom", "ai_recommended"])
    .default("ai_recommended"),
  customTimeRange: z.string().default(""),
  analysisTypes: z.array(z.string()).default(["Trend analysis", "Comparative analysis", "Performance rankings"]),

  // Section G: Final Preferences
  layout: z.enum(["executive", "balanced", "analytical"]).default("balanced"),
  monitoringMode: z.enum(["historical", "realtime"]).default("historical"),
  includeAiSummaries: z.boolean().default(true),
  includeRecommendations: z.boolean().default(true),
  includeFilters: z.boolean().default(true),
});
export type DashboardIntentConfig = z.infer<typeof DashboardIntentConfigSchema>;

export type ContextualIntentSuggestions = {
  examplePrompt: string;
  suggestedObjectives: string[];
  suggestedDimensions: string[];
  suggestedMetrics: string[];
  defaultConfig: DashboardIntentConfig;
};

/**
 * Dynamically derives domain-aware Dashboard Intent suggestions from the
 * user-approved Stage 1 Database Understanding (never generic one-size-fits-all!).
 */
export function deriveContextualIntentSuggestions(
  understanding: DatabaseUnderstanding | null
): ContextualIntentSuggestions {
  const domain = (understanding?.overview.businessDomain ?? "").toLowerCase();
  const tableNames = (understanding?.tables ?? []).map((t) => t.name.toLowerCase()).join(" ");
  const colNames = (understanding?.tables ?? [])
    .flatMap((t) => t.columns.map((c) => c.name.toLowerCase()))
    .join(" ");
  const haystack = `${domain} ${tableNames} ${colNames}`;

  const suggestedObjectives: string[] = ["Overall business performance"];
  const suggestedDimensions: string[] = [];

  if (/(date|time|created_at|updated_at|from_date|to_date|month|year)/.test(haystack)) {
    suggestedDimensions.push("Date & time");
    suggestedObjectives.push("Trend analysis and forecasting");
  }
  if (/(employee|department|salary|title|hr|staff|manager)/.test(haystack)) {
    suggestedObjectives.push("Employee and departmental performance");
    suggestedDimensions.push("Departments", "Employees", "Job titles");
  }
  if (/(revenue|sale|order|payment|invoice|amount|price|dealership|billing)/.test(haystack)) {
    suggestedObjectives.push("Revenue and profitability analysis", "Sales performance");
  }
  if (/(customer|client|user|member|account|segment)/.test(haystack)) {
    suggestedObjectives.push("Customer behaviour and segmentation");
    suggestedDimensions.push("Customer segments");
  }
  if (/(product|sku|inventory|stock|warehouse|supply|delivery|shipment)/.test(haystack)) {
    suggestedObjectives.push("Inventory and supply chain monitoring", "Operational efficiency");
    suggestedDimensions.push("Products & categories");
  }
  if (/(region|city|country|location|branch|store|state|dealership)/.test(haystack)) {
    suggestedDimensions.push("Location & region");
  }
  if (/(channel|source|campaign|medium)/.test(haystack)) {
    suggestedDimensions.push("Sales channels");
  }

  // Ensure sensible fallback dimensions
  if (suggestedDimensions.length === 0) {
    suggestedDimensions.push("Date & time", "Categories", "Primary entities");
  }

  // Tailor plain-English example prompt strictly to this database
  let examplePrompt =
    "I want to monitor overall KPIs, track monthly trends, compare top categories, and spot anomalies across the main tables.";
  if (/(employee|department|salary)/.test(haystack)) {
    examplePrompt =
      "I want to compare headcount and salary spend across departments, track hiring and compensation trends over time, identify highest-paid roles, and monitor manager assignments.";
  } else if (/(dealership|delivery|inventory|vehicle|order)/.test(haystack)) {
    examplePrompt =
      "I want to monitor monthly revenue, compare sales across regions or dealerships, identify top-performing products, track pending deliveries, and understand underperforming segments.";
  } else if (/(patient|clinic|hospital|doctor|appointment)/.test(haystack)) {
    examplePrompt =
      "I want to track patient visit trends, monitor department utilization, identify scheduling bottlenecks, and compare outcomes by location.";
  } else if (/(order|payment|customer)/.test(haystack)) {
    examplePrompt =
      "I want to track monthly revenue, analyze customer acquisition and repeat orders, compare order statuses, and identify top-performing products.";
  }

  const suggestedMetrics = (understanding?.metrics ?? [])
    .filter((m) => m.included)
    .map((m) => m.name)
    .slice(0, 8);

  const uniqueObjectives = Array.from(new Set(suggestedObjectives));
  const uniqueDimensions = Array.from(new Set(suggestedDimensions));

  return {
    examplePrompt,
    suggestedObjectives: uniqueObjectives,
    suggestedDimensions: uniqueDimensions,
    suggestedMetrics,
    defaultConfig: DashboardIntentConfigSchema.parse({
      objectives: uniqueObjectives.slice(0, 3),
      dimensions: uniqueDimensions.slice(0, 4),
    }),
  };
}

/**
 * Formats user-selected priority tables, preferred columns/features, tags, and
 * explicit table-to-table combinations into grounded prompt instructions.
 */
export function buildFocusPromptSection(focus: DashboardFocusSelection): string {
  const lines: string[] = [];

  if (focus.preferredTables.length > 0) {
    lines.push(
      `- Major Priority Tables (build core KPIs & charts around these first): ${focus.preferredTables.join(", ")}`
    );
  }
  if (focus.preferredColumns.length > 0) {
    lines.push(
      `- Preferred Columns / Features (prioritize as metrics, axes, filters, or table columns): ${focus.preferredColumns.join(", ")}`
    );
  }
  if (focus.customTags.length > 0) {
    lines.push(
      `- User Focus Tags / Topics (group, filter, or label relevant widgets around these concepts where supported by schema): ${focus.customTags.join(", ")}`
    );
  }
  if (focus.tableCombinations.length > 0) {
    lines.push(`- Explicit Multi-Table Combinations to Build:`);
    for (const combo of focus.tableCombinations) {
      const tagPart = combo.tags.length > 0 ? ` | Tags: ${combo.tags.join(", ")}` : "";
      const extraPart =
        combo.extraColumns.length > 0
          ? ` | Include fields: ${combo.extraColumns.join(", ")}`
          : "";
      const notePart = combo.note.trim() ? ` | Goal: "${combo.note.trim()}"` : "";
      const fkLabel = combo.isVerifiedFk ? "Verified FK" : "User-defined join";
      const labelPrefix = combo.label.trim() ? `"${combo.label.trim()}" — ` : "";
      lines.push(
        `  * ${labelPrefix}${combo.leftTable}.${combo.leftColumn} ${combo.joinType} JOIN ${combo.rightTable}.${combo.rightColumn} [${fkLabel}] | Preferred chart: ${combo.chartType}${extraPart}${tagPart}${notePart}`
      );
    }
  }

  if (lines.length === 0) return "";
  return `\nDATA FOCUS & TABLE COMBINATIONS (HIGHEST PRIORITY):\n${lines.join("\n")}`;
}

/**
 * Merges Stage 1 (User-Approved Database Understanding) AND Stage 2 (Dashboard Intent Config)
 * into a grounded, unambiguous prompt for the 12-tool AI Dashboard Architect.
 */
export function buildDashboardPromptFromIntent(
  understanding: DatabaseUnderstanding | null,
  intent: DashboardIntentConfig
): string {
  const targetCount =
    intent.chartCountPreset === "compact"
      ? "4-6"
      : intent.chartCountPreset === "standard"
        ? "7-10"
        : intent.chartCountPreset === "detailed"
          ? "11-15"
          : String(intent.customChartCount);

  const parts: string[] = [
    "Build a tailored, high-signal executive & analytical dashboard strictly matching BOTH the user-approved database understanding AND the user's dashboard intent below.",
  ];

  if (understanding) {
    parts.push(`\nSTAGE 1 — APPROVED DATABASE UNDERSTANDING:`);
    parts.push(`- Domain: ${understanding.overview.businessDomain}`);
    parts.push(`- Summary: ${understanding.overview.summary}`);
    if (understanding.additionalContext.organizationDescription) {
      parts.push(`- Organization: ${understanding.additionalContext.organizationDescription}`);
    }
    if (understanding.additionalContext.calculationRules) {
      parts.push(`- Calculation Rules: ${understanding.additionalContext.calculationRules}`);
    }
    const approvedMetrics = understanding.metrics.filter((m) => m.included);
    if (approvedMetrics.length > 0) {
      parts.push(
        `- Approved Metrics:\n${approvedMetrics
          .slice(0, 10)
          .map((m) => `  * ${m.name}: ${m.definition} (SQL: ${m.formulaSql})`)
          .join("\n")}`
      );
    }
    const answered = understanding.ambiguities.filter((a) => a.status === "answered" && a.answer.trim());
    if (answered.length > 0) {
      parts.push(
        `- User Clarifications:\n${answered.map((a) => `  * ${a.target}: ${a.answer}`).join("\n")}`
      );
    }
    const rules = understanding.rules.filter((r) => r.description.trim());
    if (rules.length > 0) {
      parts.push(
        `- Business Rules:\n${rules.slice(0, 8).map((r) => `  * ${r.title}: ${r.description}`).join("\n")}`
      );
    }
  }

  parts.push(`\nSTAGE 2 — USER DASHBOARD INTENT:`);
  if (intent.plainEnglishGoal.trim()) {
    parts.push(`- User Goal: "${intent.plainEnglishGoal.trim()}"`);
  }
  const allObj = [...intent.objectives, intent.customObjective].filter(Boolean);
  if (allObj.length > 0) parts.push(`- Business Objectives: ${allObj.join(", ")}`);
  parts.push(
    `- Audience: ${[...intent.audience, intent.customAudience].filter(Boolean).join(", ")} (Detail level: ${intent.detailLevel})`
  );
  if (intent.departmentRbac.length > 0) {
    parts.push(
      `- Department-Wise Access (RBAC):\n${intent.departmentRbac
        .map((r) => {
          const perms = [
            r.canViewDashboard ? "view" : null,
            r.canExecuteSql ? "sql" : null,
            r.canEditDocs ? "edit_docs" : null,
            r.canExport ? "export" : null,
          ]
            .filter(Boolean)
            .join(", ");
          return `  * ${r.department}: role=${r.role} (${perms || "view"})`;
        })
        .join("\n")}`
    );
  }
  parts.push(`- Target Visualizations: ${targetCount} widgets (prioritize relevance, zero redundancy)`);
  parts.push(
    intent.autoCharts
      ? `- Chart Types: Choose automatically based on the data shape.`
      : `- Preferred Chart Types: ${intent.visualizationTypes.join(", ")}`
  );
  parts.push(
    intent.autoMetrics
      ? `- Calculations: Auto-discover relevant metrics from the schema and approved rules.`
      : `- Prioritized Calculations: ${intent.calculations.join(", ")}`
  );
  if (intent.dimensions.length > 0) {
    parts.push(`- Key Dimensions: ${intent.dimensions.join(", ")}`);
  }
  parts.push(`- Time Range Focus: ${intent.timeRange === "custom" ? intent.customTimeRange || "custom" : intent.timeRange}`);
  if (intent.analysisTypes.length > 0) {
    parts.push(`- Analysis Types: ${intent.analysisTypes.join(", ")}`);
  }
  parts.push(
    `- Layout: ${intent.layout}, Mode: ${intent.monitoringMode}, Filters: ${intent.includeFilters ? "Yes" : "No"}, Written Summaries: ${intent.includeAiSummaries ? "Yes" : "No"}`
  );
  const focusSection = buildFocusPromptSection({
    preferredTables: intent.preferredTables,
    preferredColumns: intent.preferredColumns,
    customTags: intent.customTags,
    tableCombinations: intent.tableCombinations,
  });
  if (focusSection) {
    parts.push(focusSection);
  }
  parts.push(
    `\nCRITICAL: Never invent tables, columns, or unsupported calculations. Only create SQL widgets backed by verified columns in get_data_dictionary.`
  );

  return parts.join("\n");
}
