import { extractReferencedTables } from "../security/sql-safety";
import type { DatabaseSnapshot } from "./types";

export type PlanBottleneck = {
  severity: "critical" | "warning" | "info";
  kind:
    | "seq_scan"
    | "expensive_join"
    | "sort_operation"
    | "nested_loop"
    | "select_star"
    | "missing_limit"
    | "missing_where"
    | "repeated_subquery"
    | "high_estimated_cost";
  target: string | null;
  title: string;
  evidence: string;
  recommendation: string;
};

export type IndexRecommendation = {
  table: string;
  columns: string[];
  reason: string;
  suggestedDdl: string;
  tradeOff: string;
  evidenceType: "unindexed_fk" | "query_filter_or_join";
};

export type ParsedPlanNode = {
  nodeType: string;
  relation?: string;
  alias?: string;
  startupCost?: number;
  totalCost?: number;
  planRows?: number;
  planWidth?: number;
  filter?: string;
  indexName?: string;
  joinType?: string;
  children: ParsedPlanNode[];
};

export type SqlPerformanceAnalysis = {
  dialect: string;
  isEstimatedOnly: true;
  estimatedTotalCost: number | null;
  estimatedRows: number | null;
  complexityScore: number; // 1-100 deterministic heuristic
  complexityLevel: "low" | "moderate" | "high";
  referencedTables: string[];
  planTree: ParsedPlanNode | null;
  bottlenecks: PlanBottleneck[];
  indexRecommendations: IndexRecommendation[];
  optimizationNotes: string[];
  summary: string;
};

function parsePgPlanNode(raw: Record<string, unknown>): ParsedPlanNode {
  const childrenRaw = Array.isArray(raw["Plans"]) ? (raw["Plans"] as Record<string, unknown>[]) : [];
  return {
    nodeType: String(raw["Node Type"] ?? "Unknown"),
    relation: typeof raw["Relation Name"] === "string" ? raw["Relation Name"] : undefined,
    alias: typeof raw["Alias"] === "string" ? raw["Alias"] : undefined,
    startupCost: typeof raw["Startup Cost"] === "number" ? raw["Startup Cost"] : undefined,
    totalCost: typeof raw["Total Cost"] === "number" ? raw["Total Cost"] : undefined,
    planRows: typeof raw["Plan Rows"] === "number" ? raw["Plan Rows"] : undefined,
    planWidth: typeof raw["Plan Width"] === "number" ? raw["Plan Width"] : undefined,
    filter: typeof raw["Filter"] === "string" ? raw["Filter"] : undefined,
    indexName: typeof raw["Index Name"] === "string" ? raw["Index Name"] : undefined,
    joinType: typeof raw["Join Type"] === "string" ? raw["Join Type"] : undefined,
    children: childrenRaw.map(parsePgPlanNode),
  };
}

export function parsePostgresExplainJson(jsonPayload: unknown): ParsedPlanNode | null {
  try {
    const arr = Array.isArray(jsonPayload) ? jsonPayload : [jsonPayload];
    const first = arr[0] as Record<string, unknown> | undefined;
    const plan = (first?.["Plan"] ?? first) as Record<string, unknown> | undefined;
    if (!plan || typeof plan !== "object") return null;
    return parsePgPlanNode(plan);
  } catch {
    return null;
  }
}

export function parseMysqlExplainJson(jsonPayload: unknown): ParsedPlanNode | null {
  try {
    const root = jsonPayload as Record<string, unknown> | undefined;
    const qb = root?.["query_block"] as Record<string, unknown> | undefined;
    if (!qb) return null;
    const tableObj = qb["table"] as Record<string, unknown> | undefined;
    const costInfo = qb["cost_info"] as Record<string, unknown> | undefined;
    const totalCost =
      typeof costInfo?.["query_cost"] === "string"
        ? Number(costInfo["query_cost"])
        : typeof costInfo?.["query_cost"] === "number"
          ? costInfo["query_cost"]
          : undefined;

    const children: ParsedPlanNode[] = [];
    if (tableObj) {
      children.push({
        nodeType: String(tableObj["access_type"] ?? "table_scan"),
        relation: typeof tableObj["table_name"] === "string" ? tableObj["table_name"] : undefined,
        planRows: typeof tableObj["rows_examined_per_scan"] === "number" ? tableObj["rows_examined_per_scan"] : undefined,
        filter: typeof tableObj["attached_condition"] === "string" ? tableObj["attached_condition"] : undefined,
        indexName: typeof tableObj["key"] === "string" ? tableObj["key"] : undefined,
        children: [],
      });
    }
    if (Array.isArray(qb["nested_loop"])) {
      for (const nl of qb["nested_loop"] as Record<string, unknown>[]) {
        const t = nl?.["table"] as Record<string, unknown> | undefined;
        if (!t) continue;
        children.push({
          nodeType: String(t["access_type"] ?? "nested_loop"),
          relation: typeof t["table_name"] === "string" ? t["table_name"] : undefined,
          planRows: typeof t["rows_examined_per_scan"] === "number" ? t["rows_examined_per_scan"] : undefined,
          filter: typeof t["attached_condition"] === "string" ? t["attached_condition"] : undefined,
          indexName: typeof t["key"] === "string" ? t["key"] : undefined,
          children: [],
        });
      }
    }

    return {
      nodeType: "Query Block",
      totalCost: Number.isFinite(totalCost) ? totalCost : undefined,
      children,
    };
  } catch {
    return null;
  }
}

function walkPlan(node: ParsedPlanNode, visitor: (n: ParsedPlanNode) => void) {
  visitor(node);
  for (const c of node.children) walkPlan(c, visitor);
}

/**
 * Deterministic SQL performance & risk analyzer grounded in parsed EXPLAIN plans
 * and real canonical schema metadata. Always distinguishes estimated plan cost from
 * actual runtime measurements. Never modifies database indexes.
 */
export function analyzeSqlPerformance(
  sql: string,
  dialect: "postgres" | "mysql" | "snowflake",
  planTree: ParsedPlanNode | null,
  snapshot: DatabaseSnapshot | null
): SqlPerformanceAnalysis {
  const cleanSql = sql.trim();
  const referencedTables = extractReferencedTables(cleanSql);
  const bottlenecks: PlanBottleneck[] = [];
  const indexRecommendations: IndexRecommendation[] = [];
  const optimizationNotes: string[] = [];

  // 1. Static SQL risk & pattern analysis (always deterministic)
  const hasSelectStar = /\bSELECT\s+\*/i.test(cleanSql);
  if (hasSelectStar) {
    bottlenecks.push({
      severity: "warning",
      kind: "select_star",
      target: null,
      title: "Uses SELECT * (unbounded column projection)",
      evidence: "Query selects all columns rather than explicit required fields.",
      recommendation: "Project only the columns you need to reduce I/O, network payload, and prevent accidental PII exposure.",
    });
    optimizationNotes.push("Replace `SELECT *` with explicit column names to enable covering indexes and reduce memory usage.");
  }

  const hasLimit = /\bLIMIT\b/i.test(cleanSql) || /\bTOP\s+\d+/i.test(cleanSql);
  const isAggregate = /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(cleanSql) && !/\bGROUP\s+BY\b/i.test(cleanSql);
  if (!hasLimit && !isAggregate) {
    bottlenecks.push({
      severity: "warning",
      kind: "missing_limit",
      target: null,
      title: "No LIMIT clause on non-aggregate query",
      evidence: "Query could return an unexpectedly large result set.",
      recommendation: "Add an explicit `LIMIT` clause (e.g., `LIMIT 100`) or paginate results.",
    });
  }

  const hasWhere = /\bWHERE\b/i.test(cleanSql);
  if (!hasWhere && referencedTables.length > 0 && !isAggregate) {
    bottlenecks.push({
      severity: "info",
      kind: "missing_where",
      target: referencedTables.join(", "),
      title: "No WHERE filter detected",
      evidence: `Query reads across ${referencedTables.join(", ")} without filtering conditions.`,
      recommendation: "Consider adding a selective `WHERE` filter (e.g., date range or indexed key) on large tables.",
    });
  }

  const subqueryCount = (cleanSql.match(/\(\s*SELECT\b/gi) ?? []).length;
  if (subqueryCount >= 2) {
    bottlenecks.push({
      severity: "warning",
      kind: "repeated_subquery",
      target: null,
      title: `Contains ${subqueryCount} nested subqueries`,
      evidence: "Multiple inline subqueries can increase planner complexity or cause repeated scans.",
      recommendation: "Refactor repeated subqueries into CTEs (`WITH ... AS (...)`) or explicit JOINs where semantics match.",
    });
    optimizationNotes.push("Consider lifting repeated subqueries into named CTEs for readability and planner reuse.");
  }

  // 2. Plan-tree bottleneck extraction (estimated costs only!)
  let estimatedTotalCost: number | null = planTree?.totalCost ?? null;
  let estimatedRows: number | null = planTree?.planRows ?? null;

  if (planTree) {
    walkPlan(planTree, (node) => {
      const lowerType = node.nodeType.toLowerCase();
      if (lowerType.includes("seq scan") || lowerType === "all") {
        const rows = node.planRows ?? 0;
        const severity: PlanBottleneck["severity"] = rows >= 5000 ? "critical" : rows >= 500 ? "warning" : "info";
        bottlenecks.push({
          severity,
          kind: "seq_scan",
          target: node.relation ?? null,
          title: `Full table / sequential scan on "${node.relation ?? "table"}"`,
          evidence: `Estimated ${rows.toLocaleString()} rows${node.filter ? ` with filter ${node.filter}` : ""}.`,
          recommendation: node.filter
            ? "Evaluate adding an index matching the filtered column(s) if table cardinality justifies it."
            : "Expected on small tables; add a selective filter or covering index if this table grows.",
        });
      }
      if (lowerType.includes("nested loop") && (node.totalCost ?? 0) > 500) {
        bottlenecks.push({
          severity: "warning",
          kind: "nested_loop",
          target: node.relation ?? null,
          title: "High-cost Nested Loop join (estimated)",
          evidence: `Estimated total cost ${node.totalCost?.toFixed(1)}, rows ${node.planRows ?? "?"}.`,
          recommendation: "Ensure join columns are indexed on the inner relation, or check whether statistics are up to date (ANALYZE).",
        });
      }
      if (lowerType.includes("sort") && (node.planRows ?? 0) >= 1000) {
        bottlenecks.push({
          severity: "info",
          kind: "sort_operation",
          target: null,
          title: "Large Sort operation in estimated plan",
          evidence: `Sorting ~${node.planRows?.toLocaleString()} estimated rows.`,
          recommendation: "An index matching the ORDER BY column(s) can avoid in-memory/disk sorting.",
        });
      }
      if (lowerType.includes("hash join") && (node.totalCost ?? 0) > 2000) {
        bottlenecks.push({
          severity: "warning",
          kind: "expensive_join",
          target: null,
          title: "Expensive Hash Join (estimated)",
          evidence: `Estimated cost ${node.totalCost?.toFixed(1)}.`,
          recommendation: "Filter rows early before joining and verify join key data types match to avoid casts.",
        });
      }
    });

    if (estimatedTotalCost !== null && estimatedTotalCost > 10000) {
      bottlenecks.push({
        severity: "critical",
        kind: "high_estimated_cost",
        target: null,
        title: "High overall estimated query cost",
        evidence: `Planner estimated total cost: ${estimatedTotalCost.toFixed(1)} (not actual runtime).`,
        recommendation: "Review sequential scans, join order, and missing indexes before running against large production datasets.",
      });
    }
  }

  // 3. Index Intelligence grounded in real canonical snapshot
  if (snapshot) {
    const refLower = new Set(referencedTables.map((t) => t.split(".").pop()!.toLowerCase()));
    const relevantTables = snapshot.tables.filter((t) => refLower.has(t.name.toLowerCase()));
    const seenRecs = new Set<string>();

    for (const t of relevantTables) {
      const leadingIndexed = new Set(
        t.indexes.filter((idx) => idx.columns.length > 0).map((idx) => idx.columns[0].toLowerCase())
      );

      for (const col of t.columns) {
        if (!col.isForeignKey) continue;
        if (leadingIndexed.has(col.name.toLowerCase())) continue;
        const recKey = `${t.schema}.${t.name}.${col.name}`;
        if (seenRecs.has(recKey)) continue;
        seenRecs.add(recKey);

        const idxName = `idx_${t.name}_${col.name}`.toLowerCase().replace(/[^a-z0-9_]/g, "_");
        const ddl =
          dialect === "mysql"
            ? `CREATE INDEX \`${idxName}\` ON \`${t.name}\` (\`${col.name}\`);`
            : `CREATE INDEX "${idxName}" ON "${t.schema}"."${t.name}" ("${col.name}");`;

        indexRecommendations.push({
          table: `${t.schema}.${t.name}`,
          columns: [col.name],
          reason: `Foreign key column "${col.name}" is not the leading column of any existing index on "${t.name}".`,
          suggestedDdl: ddl,
          tradeOff: "Improves JOIN and parent-row DELETE/UPDATE speed, but adds slight write overhead on INSERT/UPDATE and extra disk storage.",
          evidenceType: "unindexed_fk",
        });
      }
    }
  }

  const joinCount = (cleanSql.match(/\bJOIN\b/gi) ?? []).length;
  const complexityScore = Math.min(
    100,
    10 +
      referencedTables.length * 8 +
      joinCount * 12 +
      subqueryCount * 15 +
      (hasSelectStar ? 8 : 0) +
      (!hasLimit && !isAggregate ? 10 : 0) +
      (bottlenecks.filter((b) => b.severity === "critical").length * 20)
  );
  const complexityLevel: SqlPerformanceAnalysis["complexityLevel"] =
    complexityScore >= 65 ? "high" : complexityScore >= 35 ? "moderate" : "low";

  const summary = planTree
    ? `Estimated plan analyzed (${bottlenecks.length} finding(s), ${indexRecommendations.length} index suggestion(s)). Costs are planner estimates only — not actual runtime measurements.`
    : `Static analysis completed (${bottlenecks.length} finding(s), ${indexRecommendations.length} index suggestion(s)). No EXPLAIN plan was available from the target engine.`;

  return {
    dialect,
    isEstimatedOnly: true,
    estimatedTotalCost,
    estimatedRows,
    complexityScore,
    complexityLevel,
    referencedTables,
    planTree,
    bottlenecks,
    indexRecommendations,
    optimizationNotes,
    summary,
  };
}
