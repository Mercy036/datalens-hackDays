import {
  DASHBOARD_GENERATOR_VERSION,
  type ChartLocalStats,
  type DashboardFilterSpec,
  type DashboardSpec,
  type DashboardWidgetSpec,
  type FilterValueMap,
} from "./dashboard-types";
import type { ColumnNode, DatabaseSnapshot, DbDialect, TableNode } from "./types";
import { quoteIdentifier, quoteQualifiedTable } from "../security/sql-safety";

/**
 * Computes strictly local summary statistics from executed chart rows in TypeScript.
 * These aggregates (min/max/avg/trend/count) let the per-chart Q&A assistant explain
 * "what is happening" WITHOUT ever sending raw row-level records to any AI provider.
 */
export function computeChartStats(
  rows: Record<string, unknown>[],
  xKey?: string,
  yKey?: string
): ChartLocalStats {
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      pointCount: 0,
      numericColumn: yKey || null,
      min: null,
      max: null,
      sum: null,
      avg: null,
      firstValue: null,
      lastValue: null,
      trendDirection: "unknown",
      trendPct: null,
      topLabel: null,
      bottomLabel: null,
      columns: [],
    };
  }

  const columns = Object.keys(rows[0] ?? {});
  const resolvedYKey =
    (yKey && columns.includes(yKey) ? yKey : null) ??
    columns.find((c) => {
      const val = rows[0][c];
      return typeof val === "number" || (typeof val === "string" && val.trim() !== "" && !Number.isNaN(Number(val)));
    }) ??
    null;

  const resolvedXKey =
    (xKey && columns.includes(xKey) ? xKey : null) ??
    columns.find((c) => c !== resolvedYKey) ??
    null;

  if (!resolvedYKey) {
    return {
      pointCount: rows.length,
      numericColumn: null,
      min: null,
      max: null,
      sum: null,
      avg: null,
      firstValue: null,
      lastValue: null,
      trendDirection: "unknown",
      trendPct: null,
      topLabel: null,
      bottomLabel: null,
      columns,
    };
  }

  const pairs = rows
    .map((r) => {
      const raw = r[resolvedYKey];
      const num = typeof raw === "number" ? raw : Number(raw);
      return {
        label: resolvedXKey != null ? String(r[resolvedXKey] ?? "") : "",
        value: Number.isFinite(num) ? num : null,
      };
    })
    .filter((p): p is { label: string; value: number } => p.value !== null);

  if (pairs.length === 0) {
    return {
      pointCount: rows.length,
      numericColumn: resolvedYKey,
      min: null,
      max: null,
      sum: null,
      avg: null,
      firstValue: null,
      lastValue: null,
      trendDirection: "unknown",
      trendPct: null,
      topLabel: null,
      bottomLabel: null,
      columns,
    };
  }

  let minPair = pairs[0];
  let maxPair = pairs[0];
  let sum = 0;
  for (const p of pairs) {
    sum += p.value;
    if (p.value < minPair.value) minPair = p;
    if (p.value > maxPair.value) maxPair = p;
  }

  const avg = sum / pairs.length;
  const firstValue = pairs[0].value;
  const lastValue = pairs[pairs.length - 1].value;

  let trendDirection: ChartLocalStats["trendDirection"] = "flat";
  let trendPct: number | null = null;
  if (pairs.length >= 2) {
    if (lastValue > firstValue) trendDirection = "up";
    else if (lastValue < firstValue) trendDirection = "down";
    else trendDirection = "flat";

    if (firstValue !== 0) {
      trendPct = Number((((lastValue - firstValue) / Math.abs(firstValue)) * 100).toFixed(1));
    }
  } else {
    trendDirection = "unknown";
  }

  return {
    pointCount: rows.length,
    numericColumn: resolvedYKey,
    min: Number(minPair.value.toFixed(2)),
    max: Number(maxPair.value.toFixed(2)),
    sum: Number(sum.toFixed(2)),
    avg: Number(avg.toFixed(2)),
    firstValue: Number(firstValue.toFixed(2)),
    lastValue: Number(lastValue.toFixed(2)),
    trendDirection,
    trendPct,
    topLabel: maxPair.label || null,
    bottomLabel: minPair.label || null,
    columns,
  };
}

/**
 * Safely injects user-supplied dashboard filters into a read-only widget SQL query
 * using strictly parameterized bindings ($1/$2 for Postgres, ? for MySQL/Snowflake).
 */
export function applyWidgetFilters(
  baseSql: string,
  widget: DashboardWidgetSpec,
  filterValues: FilterValueMap,
  dialect: DbDialect
): { sql: string; params: unknown[] } {
  const cleanSql = baseSql.trim().replace(/;\s*$/, "").trim();
  const mappings = widget.filterColumns ?? [];
  if (mappings.length === 0 || !filterValues) {
    return { sql: cleanSql, params: [] };
  }

  const clauses: string[] = [];
  const params: unknown[] = [];

  const placeholder = (idx: number) => (dialect === "postgres" ? `$${idx}` : "?");

  for (const map of mappings) {
    const fv = filterValues[map.filterId];
    if (!fv) continue;

    // Validate column reference strictly to prevent SQL injection via columnRef
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)?$/.test(map.columnRef)) {
      continue;
    }

    const parts = map.columnRef.split(".");
    const safeCol = parts.map((p) => quoteIdentifier(p, dialect)).join(".");

    if (fv.from && /^\d{4}-\d{2}-\d{2}$/.test(fv.from)) {
      params.push(fv.from);
      clauses.push(`${safeCol} >= ${placeholder(params.length)}`);
    }
    if (fv.to && /^\d{4}-\d{2}-\d{2}$/.test(fv.to)) {
      params.push(fv.to);
      clauses.push(`${safeCol} <= ${placeholder(params.length)}`);
    }
    if (fv.value && fv.value.trim().length > 0 && fv.value.trim().length <= 120) {
      params.push(fv.value.trim());
      clauses.push(`${safeCol} = ${placeholder(params.length)}`);
    }
  }

  if (clauses.length === 0) {
    return { sql: cleanSql, params: [] };
  }

  // Only inject WHERE clauses on simple single SELECT queries without UNION
  if (/\bUNION\b/i.test(cleanSql)) {
    return { sql: cleanSql, params: [] };
  }

  const cond = clauses.join(" AND ");
  const whereMatch = cleanSql.match(/\bWHERE\b/i);
  if (whereMatch && whereMatch.index !== undefined) {
    const insertPos = whereMatch.index + whereMatch[0].length;
    return {
      sql: `${cleanSql.slice(0, insertPos)} (${cond}) AND ${cleanSql.slice(insertPos)}`,
      params,
    };
  }

  const tailMatch = cleanSql.match(/\b(GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT)\b/i);
  if (tailMatch && tailMatch.index !== undefined) {
    return {
      sql: `${cleanSql.slice(0, tailMatch.index)} WHERE ${cond} ${cleanSql.slice(tailMatch.index)}`,
      params,
    };
  }

  return { sql: `${cleanSql} WHERE ${cond}`, params };
}

function titleize(raw: string): string {
  return raw
    .replace(/_id$/i, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function isTemporalType(dt: string): boolean {
  const lower = dt.toLowerCase();
  return lower.includes("date") || lower.includes("time") || lower.includes("timestamp");
}

function isNumericType(dt: string): boolean {
  const lower = dt.toLowerCase();
  return (
    lower.includes("int") ||
    lower.includes("numeric") ||
    lower.includes("decimal") ||
    lower.includes("float") ||
    lower.includes("double") ||
    lower.includes("real") ||
    lower.includes("money")
  );
}

function isPiiColumn(colName: string): boolean {
  return /(password|passwd|secret|token|ssn|card|cvv|email|phone|hash|salt|api_key|private_key)/i.test(
    colName
  );
}

function isNumericMeasure(col: ColumnNode): boolean {
  if (!isNumericType(col.dataType) || col.isPrimaryKey || col.isForeignKey) return false;
  if (
    /(^id$|_id$|_no$|_num$|_number$|_code$|_key$|ordinal|position|sequential|sequence|version|year|month|day|port|zip|postal|pin|ssn|phone|fax|sort_order|seq|index|flag|^(val|value|data|count|num)$)/i.test(
      col.name
    )
  ) {
    return false;
  }
  return true;
}

function isHighImpactMeasure(colName: string): boolean {
  return /(salary|wage|compensation|payroll|expenditure|expense|spend|cost|budget|revenue|sales|income|profit|margin|amount|total|price|payment|balance|fee|tax|discount|bonus|commission|subtotal|qty|quantity|hours|duration|score|rating)/i.test(
    colName
  );
}

function isJunctionOrLookupTable(table: TableNode): boolean {
  if (
    /(^|_)(map|mapping|link|rel|relation|junction|bridge|assoc|xref|log|logs|audit|history|session|token|verification|migration|migrations|setting|settings|config|tag|tags|title|titles|role|roles|permission|permissions|dept_emp|dept_manager|department_employee|department_manager)(s)?$/i.test(
      table.name
    )
  ) {
    return true;
  }
  const fkCount = table.columns.filter((c) => c.isForeignKey).length;
  const measureCount = table.columns.filter(isNumericMeasure).length;
  if (fkCount >= 2 && measureCount === 0) {
    return true;
  }
  return false;
}

function isCurrencyName(name: string): boolean {
  if (
    /(installment|sequential|sequence|count|qty|quantity|num|number|days|hours|minutes|seconds|pct|percent|ratio|rate|score|rating)/i.test(
      name
    )
  ) {
    return false;
  }
  return /(price|amount|revenue|total|cost|balance|fee|tax|discount|spend|salary|payment|margin|profit|subtotal|value)/i.test(
    name
  );
}

function isAveragePreferred(name: string): boolean {
  return /(rate|ratio|score|rating|avg|average|percent|pct|age|duration|latency|delay|weight|height|unit_price|price)/i.test(
    name
  );
}

function isLikelyCategorical(colName: string, dt: string): boolean {
  const lowerType = dt.toLowerCase();
  const lowerName = colName.toLowerCase();
  if (
    !lowerType.includes("char") &&
    !lowerType.includes("text") &&
    !lowerType.includes("enum") &&
    !lowerType.includes("bool")
  ) {
    return false;
  }
  if (isPiiColumn(lowerName)) return false;
  if (/(id|uuid|url|link|path|address|street|note|desc|description|body|content|message|bio|summary|comment|json|xml|sql|code|name|title|slug)/i.test(lowerName)) {
    // Allow explicit short category names like country_code, status_code, currency_code
    if (!/(status|type|category|tier|plan|role|method|state|country|region|city|channel|source|segment|currency|priority|level|kind|mode|stage|gender|brand|department|provider|environment|format|severity)/i.test(lowerName)) {
      return false;
    }
  }
  return true;
}

function pickLabelColumn(table: TableNode): ColumnNode | null {
  const candidates = table.columns.filter((c) => !isPiiColumn(c.name));
  return (
    candidates.find((c) => /^(name|title|label|display_name|product_name|category_name|full_name|username|slug)$/i.test(c.name)) ??
    candidates.find((c) => /(name|title|label|status|tier|category|type)/i.test(c.name) && (c.dataType.toLowerCase().includes("char") || c.dataType.toLowerCase().includes("text"))) ??
    candidates.find((c) => c.isPrimaryKey) ??
    candidates[0] ??
    null
  );
}

function pickPrimaryBusinessTables(
  snapshot: DatabaseSnapshot,
  includeAllSelectedTables = false
): TableNode[] {
  if (includeAllSelectedTables) {
    return [...snapshot.tables].sort((a, b) => (b.rowCount ?? 0) - (a.rowCount ?? 0));
  }
  const nonInternal = snapshot.tables.filter(
    (t) =>
      t.type === "table" &&
      !["pg_stat", "neon_auth", "drizzle", "migrations", "schema_migrations", "verification", "session", "account", "ai_dashboards", "knowledge_embeddings", "schema_doc_images"].some(
        (skip) => t.schema.toLowerCase().includes(skip) || t.name.toLowerCase() === skip
      )
  );
  const pool = nonInternal.length > 0 ? nonInternal : snapshot.tables.filter((t) => t.type === "table");
  return [...pool].sort((a, b) => (b.rowCount ?? 0) - (a.rowCount ?? 0));
}

/**
 * Filters a canonical DatabaseSnapshot strictly to a user-chosen subset of tables
 * (for table-scoped custom dashboard groups like Labs, Inventory, Stock, Miscellaneous).
 */
export function buildScopedSnapshotForTables(
  snapshot: DatabaseSnapshot,
  selectedTableNames: string[]
): DatabaseSnapshot {
  const normalizedWanted = new Set(
    selectedTableNames.map((t) => t.trim().toLowerCase()).filter(Boolean)
  );
  const shortWanted = new Set(
    selectedTableNames
      .map((t) => {
        const s = t.trim().toLowerCase();
        return s.includes(".") ? s.split(".").pop()! : s;
      })
      .filter(Boolean)
  );

  const tables = snapshot.tables.filter((t) => {
    const full = `${t.schema}.${t.name}`.toLowerCase();
    const short = t.name.toLowerCase();
    return normalizedWanted.has(full) || shortWanted.has(short);
  });

  const allowedFull = new Set(tables.map((t) => `${t.schema}.${t.name}`.toLowerCase()));
  const allowedShort = new Set(tables.map((t) => t.name.toLowerCase()));

  const relationships = snapshot.relationships.filter((r) => {
    const srcMatch =
      allowedFull.has(`${r.sourceSchema}.${r.sourceTable}`.toLowerCase()) ||
      allowedShort.has(r.sourceTable.toLowerCase());
    const tgtMatch =
      allowedFull.has(`${r.targetSchema}.${r.targetTable}`.toLowerCase()) ||
      allowedShort.has(r.targetTable.toLowerCase());
    return srcMatch && tgtMatch;
  });

  return {
    ...snapshot,
    tables,
    relationships,
    stats: {
      ...snapshot.stats,
      tableCount: tables.filter((t) => t.type === "table").length,
      viewCount: tables.filter((t) => t.type === "view").length,
      columnCount: tables.reduce((acc, t) => acc + t.columns.length, 0),
      relationshipCount: relationships.length,
    },
  };
}

export interface DeterministicDashboardOptions {
  includeAllSelectedTables?: boolean;
  customTitle?: string;
  customDescription?: string;
}

/**
 * Comprehensive, 100% deterministic, zero-hallucination dashboard generator derived
 * directly from the canonical DatabaseSnapshot.
 *
 * Intentionally unrestricted — extracts EVERY meaningful insight available from the schema
 * in the first go:
 *  - KPIs (record counts, SUM/AVG numeric measures, distinct FK entities across ALL business tables)
 *  - Time-series Trends (Area, Line, and Composed Bar+Line charts for ALL temporal tables)
 *  - Distributions & Breakdowns (Pie/Bar category breakdowns, Measure-by-Category aggregations, Table Volume)
 *  - Relationships & Correlations (Cross-table FK JOIN rankings, Scatter numeric correlations, Radar comparisons)
 *  - Non-PII Record Snapshots (Browseable previews for top tables)
 */
export function buildDeterministicStarterDashboard(
  snapshot: DatabaseSnapshot,
  options?: DeterministicDashboardOptions
): DashboardSpec {
  const dialect = snapshot.dialect;
  const businessTables = pickPrimaryBusinessTables(
    snapshot,
    Boolean(options?.includeAllSelectedTables)
  );
  const tableByKey = new Map<string, TableNode>();
  for (const t of snapshot.tables) {
    tableByKey.set(`${t.schema}.${t.name}`.toLowerCase(), t);
    tableByKey.set(t.name.toLowerCase(), t);
  }

  const widgets: DashboardWidgetSpec[] = [];
  const filters: DashboardFilterSpec[] = [];
  const seenIds = new Set<string>();

  const pushWidget = (w: DashboardWidgetSpec) => {
    let uniqueId = w.id;
    let n = 2;
    while (seenIds.has(uniqueId)) {
      uniqueId = `${w.id}-${n++}`;
    }
    seenIds.add(uniqueId);
    widgets.push({ ...w, id: uniqueId });
  };

  const qTable = (t: TableNode) =>
    dialect === "mysql"
      ? quoteIdentifier(t.name, dialect)
      : quoteQualifiedTable(t.schema, t.name, dialect);

  const castText = (expr: string) =>
    dialect === "mysql" ? `CAST(${expr} AS CHAR)` : `CAST(${expr} AS TEXT)`;

  const monthExpr = (qd: string) =>
    dialect === "mysql"
      ? `DATE_FORMAT(${qd}, '%Y-%m')`
      : dialect === "snowflake"
        ? `TO_VARCHAR(DATE_TRUNC('month', ${qd}), 'YYYY-MM')`
        : `TO_CHAR(DATE_TRUNC('month', ${qd}), 'YYYY-MM')`;

  const roundAvgExpr = (qc: string) =>
    dialect === "postgres"
      ? `ROUND(CAST(COALESCE(AVG(${qc}), 0) AS NUMERIC), 2)`
      : `ROUND(COALESCE(AVG(${qc}), 0), 2)`;

  // Track primary temporal filter per table so all widgets on that table share the filter
  const tableDateFilter = new Map<string, { filterId: string; colName: string }>();

  // ---------------------------------------------------------------------------
  // GLOBAL FILTERS: date_range for every temporal business table + key categories
  // ---------------------------------------------------------------------------
  for (const t of businessTables) {
    const tKey = `${t.schema}.${t.name}`.toLowerCase();
    const dateCol =
      t.columns.find((c) => isTemporalType(c.dataType) && /created|order|placed|paid|signup|joined|event|recorded|occurred/i.test(c.name)) ??
      t.columns.find((c) => isTemporalType(c.dataType));
    if (dateCol && filters.length < 6) {
      const filterId = `date_${t.name}`;
      filters.push({
        id: filterId,
        label: `${titleize(t.name)} date`,
        type: "date_range",
        table: `${t.schema}.${t.name}`,
        column: dateCol.name,
      });
      tableDateFilter.set(tKey, { filterId, colName: dateCol.name });
    }
  }

  for (const t of businessTables) {
    if (filters.length >= 8) break;
    const catCol = t.columns.find(
      (c) => isLikelyCategorical(c.name, c.dataType) && /(status|type|tier|category|plan|role|state|priority|severity)/i.test(c.name)
    );
    if (!catCol) continue;
    const filterId = `filter_${t.name}_${catCol.name}`;
    if (filters.some((f) => f.id === filterId)) continue;
    filters.push({
      id: filterId,
      label: `${titleize(t.name)} ${titleize(catCol.name)}`,
      type: "search",
      table: `${t.schema}.${t.name}`,
      column: catCol.name,
    });
  }

  const getDateBinding = (t: TableNode, alias?: string) => {
    const entry = tableDateFilter.get(`${t.schema}.${t.name}`.toLowerCase());
    if (!entry) return [];
    return [{ filterId: entry.filterId, columnRef: alias ? `${alias}.${entry.colName}` : entry.colName }];
  };

  // ---------------------------------------------------------------------------
  // 1. KEY METRICS (KPIs) — High-signal business measures & core entities only
  // ---------------------------------------------------------------------------
  const MAX_KEY_METRICS = 8;
  let kpiCount = 0;

  // 1a. High-impact numeric & financial measures first (e.g. Total Salary, Total Expenditure, Revenue)
  const rankedMeasures: Array<{
    table: TableNode;
    col: ColumnNode;
    priority: number;
  }> = [];

  for (const t of businessTables) {
    for (const col of t.columns.filter(isNumericMeasure)) {
      const highImpact = isHighImpactMeasure(col.name);
      const currency = isCurrencyName(col.name);
      const priority = (currency ? 10 : 0) + (highImpact ? 5 : 0);
      rankedMeasures.push({ table: t, col, priority });
    }
  }
  rankedMeasures.sort((a, b) => b.priority - a.priority);

  for (const { table: t, col } of rankedMeasures) {
    if (kpiCount >= MAX_KEY_METRICS) break;
    const qt = qTable(t);
    const qc = quoteIdentifier(col.name, dialect);
    const dateBinding = getDateBinding(t);
    const useAvg = isAveragePreferred(col.name);
    const currency = isCurrencyName(col.name);

    pushWidget({
      id: `kpi-${useAvg ? "avg" : "sum"}-${t.name}-${col.name}`,
      type: "kpi",
      section: "kpis",
      title: `${useAvg ? "Avg" : "Total"} ${titleize(col.name)}`,
      subtitle: `${useAvg ? "Average" : "Sum"} of ${t.name}.${col.name}`,
      span: 1,
      sql: useAvg
        ? `SELECT ${roundAvgExpr(qc)} AS value FROM ${qt}`
        : `SELECT COALESCE(SUM(${qc}), 0) AS value FROM ${qt}`,
      xKey: "",
      yKey: "value",
      format: currency ? "currency" : "compact",
      reasoning: `Tracks key business measure ${t.name}.${col.name} using ${useAvg ? "AVG" : "SUM"}.`,
      sourceTables: [`${t.schema}.${t.name}`],
      filterColumns: dateBinding,
    });
    kpiCount++;

    // For major compensation/expenditure/revenue totals, also add an Average card when slots remain
    if (
      !useAvg &&
      kpiCount < MAX_KEY_METRICS &&
      /(salary|wage|expenditure|expense|revenue|amount|price|payment|budget|cost)/i.test(col.name)
    ) {
      pushWidget({
        id: `kpi-avg-${t.name}-${col.name}`,
        type: "kpi",
        section: "kpis",
        title: `Average ${titleize(col.name)}`,
        subtitle: `Mean ${col.name} per record in ${t.name}`,
        span: 1,
        sql: `SELECT ${roundAvgExpr(qc)} AS value FROM ${qt}`,
        xKey: "",
        yKey: "value",
        format: currency ? "currency" : "compact",
        reasoning: `Complements Total ${titleize(col.name)} with per-record average in ${t.name}.`,
        sourceTables: [`${t.schema}.${t.name}`],
        filterColumns: dateBinding,
      });
      kpiCount++;
    }
  }

  // 1b. Core entity counts ONLY (exclude junction/lookup/history/title tables & measure-only tables)
  const coreEntityTables = businessTables.filter((t) => {
    if (options?.includeAllSelectedTables) return true;
    if (isJunctionOrLookupTable(t)) return false;
    const nonKeyCols = t.columns.filter(
      (c) => !c.isPrimaryKey && !c.isForeignKey && !isTemporalType(c.dataType)
    );
    const hasOnlyNumericMeasures =
      nonKeyCols.length > 0 && nonKeyCols.every((c) => isNumericMeasure(c));
    if (hasOnlyNumericMeasures && nonKeyCols.length <= 2) {
      return false;
    }
    return true;
  });

  for (const t of coreEntityTables) {
    if (kpiCount >= MAX_KEY_METRICS) break;
    const qt = qTable(t);
    const tLabel = titleize(t.name);
    const dateBinding = getDateBinding(t);

    pushWidget({
      id: `kpi-count-${t.name}`,
      type: "kpi",
      section: "kpis",
      title: `Total ${tLabel}`,
      subtitle: t.businessDescription || `Live record count in ${t.schema}.${t.name}`,
      span: 1,
      sql: `SELECT COUNT(*) AS value FROM ${qt}`,
      xKey: "",
      yKey: "value",
      format: "compact",
      reasoning: `Tracks core entity volume in ${t.schema}.${t.name}.`,
      sourceTables: [`${t.schema}.${t.name}`],
      filterColumns: dateBinding,
    });
    kpiCount++;
  }

  // ---------------------------------------------------------------------------
  // 2. TRENDS & TIME SERIES — Every business table with a temporal column
  // ---------------------------------------------------------------------------
  for (const t of businessTables) {
    const tKey = `${t.schema}.${t.name}`.toLowerCase();
    const dateEntry = tableDateFilter.get(tKey);
    const dateCol = dateEntry
      ? t.columns.find((c) => c.name === dateEntry.colName)
      : t.columns.find((c) => isTemporalType(c.dataType));
    if (!dateCol) continue;

    const qt = qTable(t);
    const qd = quoteIdentifier(dateCol.name, dialect);
    const period = monthExpr(qd);
    const dateBinding = getDateBinding(t);
    const tLabel = titleize(t.name);
    const measures = t.columns.filter(isNumericMeasure);

    // Record volume trend (Area chart)
    pushWidget({
      id: `trend-count-${t.name}-${dateCol.name}`,
      type: "area",
      section: "trends",
      title: `${tLabel} Volume Over Time`,
      subtitle: `Monthly record growth grouped by ${dateCol.name}`,
      span: 2,
      sql: `SELECT ${period} AS period, COUNT(*) AS count FROM ${qt} WHERE ${qd} IS NOT NULL GROUP BY 1 ORDER BY 1 ASC LIMIT 48`,
      xKey: "period",
      yKey: "count",
      format: "number",
      reasoning: `Uses temporal column ${t.name}.${dateCol.name} to track monthly activity.`,
      sourceTables: [`${t.schema}.${t.name}`],
      filterColumns: dateBinding,
    });

    // Composed chart (Bar = volume, Line = numeric measure) when table has numeric measure
    if (measures.length > 0) {
      const m = measures[0];
      const qm = quoteIdentifier(m.name, dialect);
      const useAvg = isAveragePreferred(m.name);
      const aggExpr = useAvg
        ? roundAvgExpr(qm)
        : `COALESCE(SUM(${qm}), 0)`;
      pushWidget({
        id: `composed-${t.name}-${m.name}`,
        type: "composed",
        section: "trends",
        title: `${tLabel}: Volume vs ${useAvg ? "Avg" : "Total"} ${titleize(m.name)}`,
        subtitle: `Monthly record count (bar) alongside ${m.name} (line)`,
        span: 2,
        sql: `SELECT ${period} AS period, COUNT(*) AS volume, ${aggExpr} AS ${quoteIdentifier(m.name, dialect)} FROM ${qt} WHERE ${qd} IS NOT NULL GROUP BY 1 ORDER BY 1 ASC LIMIT 48`,
        xKey: "period",
        yKey: "volume",
        yKey2: m.name,
        format: isCurrencyName(m.name) ? "currency" : "number",
        reasoning: `Combines activity volume and ${m.name} trend on a shared timeline.`,
        sourceTables: [`${t.schema}.${t.name}`],
        filterColumns: dateBinding,
      });
    }

    // Secondary numeric measure line trend if present
    if (measures.length >= 2) {
      const m2 = measures[1];
      const qm2 = quoteIdentifier(m2.name, dialect);
      const useAvg = isAveragePreferred(m2.name);
      pushWidget({
        id: `line-${t.name}-${m2.name}`,
        type: "line",
        section: "trends",
        title: `${useAvg ? "Avg" : "Total"} ${titleize(m2.name)} Trend`,
        subtitle: `Monthly ${m2.name} across ${t.name}`,
        span: 2,
        sql: `SELECT ${period} AS period, ${useAvg ? roundAvgExpr(qm2) : `COALESCE(SUM(${qm2}), 0)`} AS value FROM ${qt} WHERE ${qd} IS NOT NULL GROUP BY 1 ORDER BY 1 ASC LIMIT 48`,
        xKey: "period",
        yKey: "value",
        format: isCurrencyName(m2.name) ? "currency" : "number",
        reasoning: `Tracks secondary financial/operational measure ${t.name}.${m2.name} over time.`,
        sourceTables: [`${t.schema}.${t.name}`],
        filterColumns: dateBinding,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. DISTRIBUTIONS & BREAKDOWNS — Every categorical column + Table Volume comparison
  // ---------------------------------------------------------------------------
  if (businessTables.length >= 2) {
    const unionParts = businessTables.map(
      (t) => `SELECT '${t.name.replace(/'/g, "''")}' AS table_name, COUNT(*) AS row_count FROM ${qTable(t)}`
    );
    pushWidget({
      id: "bar-all-table-volume",
      type: "bar",
      section: "breakdowns",
      title: "Record Volume Across All Tables",
      subtitle: `Live row counts across all ${businessTables.length} business tables`,
      span: businessTables.length > 6 ? 4 : 2,
      sql: `SELECT table_name, row_count FROM (${unionParts.join(" UNION ALL ")}) AS counts ORDER BY row_count DESC LIMIT 25`,
      xKey: "table_name",
      yKey: "row_count",
      format: "compact",
      reasoning: "Compares live record distribution across every business table in the schema.",
      sourceTables: businessTables.map((t) => `${t.schema}.${t.name}`),
      filterColumns: [],
    });
  }

  for (const t of businessTables) {
    const qt = qTable(t);
    const tLabel = titleize(t.name);
    const dateBinding = getDateBinding(t);
    const catCols = t.columns.filter((c) => isLikelyCategorical(c.name, c.dataType));
    const measures = t.columns.filter(isNumericMeasure);

    catCols.forEach((catCol, idx) => {
      const qc = quoteIdentifier(catCol.name, dialect);
      const catLabel = titleize(catCol.name);
      const filterMatch = filters.find(
        (f) => f.table === `${t.schema}.${t.name}` && f.column === catCol.name
      );
      const bindings = [
        ...dateBinding,
        ...(filterMatch ? [{ filterId: filterMatch.id, columnRef: catCol.name }] : []),
      ];

      // Alternate donut pie and bar charts for clean visual variety
      const chartType = idx === 0 ? "pie" : "bar";
      pushWidget({
        id: `${chartType}-${t.name}-${catCol.name}`,
        type: chartType,
        section: "breakdowns",
        title: `${tLabel} by ${catLabel}`,
        subtitle: `Top ${chartType === "pie" ? 8 : 12} distinct values of ${catCol.name}`,
        span: 2,
        sql: `SELECT COALESCE(${castText(qc)}, 'Unknown') AS category, COUNT(*) AS count FROM ${qt} GROUP BY 1 ORDER BY 2 DESC LIMIT ${chartType === "pie" ? 8 : 12}`,
        xKey: "category",
        yKey: "count",
        format: "number",
        reasoning: `Shows distribution across ${t.name}.${catCol.name}.`,
        sourceTables: [`${t.schema}.${t.name}`],
        filterColumns: bindings,
      });

      // Measure aggregated by category (e.g., Total Amount by Status)
      if (idx === 0 && measures.length > 0) {
        const m = measures[0];
        const qm = quoteIdentifier(m.name, dialect);
        const useAvg = isAveragePreferred(m.name);
        pushWidget({
          id: `bar-measure-${t.name}-${m.name}-by-${catCol.name}`,
          type: "bar",
          section: "breakdowns",
          title: `${useAvg ? "Avg" : "Total"} ${titleize(m.name)} by ${catLabel}`,
          subtitle: `${t.name}.${m.name} grouped by ${catCol.name}`,
          span: 2,
          sql: `SELECT COALESCE(${castText(qc)}, 'Unknown') AS category, ${useAvg ? roundAvgExpr(qm) : `COALESCE(SUM(${qm}), 0)`} AS value FROM ${qt} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
          xKey: "category",
          yKey: "value",
          format: isCurrencyName(m.name) ? "currency" : "compact",
          reasoning: `Reveals which ${catCol.name} segments drive ${m.name} in ${t.name}.`,
          sourceTables: [`${t.schema}.${t.name}`],
          filterColumns: bindings,
        });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 4. RELATIONSHIPS & CORRELATIONS — Real FK JOIN rankings, Scatter & Radar
  // ---------------------------------------------------------------------------
  const seenRelPairs = new Set<string>();
  for (const rel of snapshot.relationships) {
    const srcTable = tableByKey.get(`${rel.sourceSchema}.${rel.sourceTable}`.toLowerCase());
    const tgtTable = tableByKey.get(`${rel.targetSchema}.${rel.targetTable}`.toLowerCase());
    if (!srcTable || !tgtTable) continue;
    if (!businessTables.includes(srcTable) || !businessTables.includes(tgtTable)) continue;

    const pairKey = `${srcTable.name}.${rel.sourceColumn}->${tgtTable.name}.${rel.targetColumn}`;
    if (seenRelPairs.has(pairKey)) continue;
    seenRelPairs.add(pairKey);

    const labelCol = pickLabelColumn(tgtTable);
    if (!labelCol) continue;

    const qSrc = qTable(srcTable);
    const qTgt = qTable(tgtTable);
    const qSrcCol = quoteIdentifier(rel.sourceColumn, dialect);
    const qTgtCol = quoteIdentifier(rel.targetColumn, dialect);
    const qLabel = quoteIdentifier(labelCol.name, dialect);
    const dateBinding = getDateBinding(srcTable, "s");
    const srcMeasure = srcTable.columns.find(isNumericMeasure);

    // Top referenced parent entities by linked child count
    pushWidget({
      id: `join-count-${srcTable.name}-${tgtTable.name}`,
      type: "bar",
      section: "relationships",
      title: `Top ${titleize(tgtTable.name)} by ${titleize(srcTable.name)}`,
      subtitle: `Cross-table JOIN via ${srcTable.name}.${rel.sourceColumn} → ${tgtTable.name}.${rel.targetColumn}`,
      span: 2,
      sql: `SELECT COALESCE(${castText(`t.${qLabel}`)}, 'Unknown') AS entity, COUNT(*) AS count FROM ${qSrc} s INNER JOIN ${qTgt} t ON s.${qSrcCol} = t.${qTgtCol} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
      xKey: "entity",
      yKey: "count",
      format: "number",
      reasoning: `Connects ${srcTable.name} and ${tgtTable.name} via verified foreign key to highlight top entities.`,
      sourceTables: [`${srcTable.schema}.${srcTable.name}`, `${tgtTable.schema}.${tgtTable.name}`],
      filterColumns: dateBinding,
    });

    // If child table has a numeric measure, also rank parent entities by total measure
    if (srcMeasure) {
      const qm = quoteIdentifier(srcMeasure.name, dialect);
      const useAvg = isAveragePreferred(srcMeasure.name);
      pushWidget({
        id: `join-measure-${srcTable.name}-${srcMeasure.name}-${tgtTable.name}`,
        type: "bar",
        section: "relationships",
        title: `Top ${titleize(tgtTable.name)} by ${useAvg ? "Avg" : "Total"} ${titleize(srcMeasure.name)}`,
        subtitle: `Aggregates ${srcTable.name}.${srcMeasure.name} per ${tgtTable.name}`,
        span: 2,
        sql: `SELECT COALESCE(${castText(`t.${qLabel}`)}, 'Unknown') AS entity, ${useAvg ? roundAvgExpr(`s.${qm}`) : `COALESCE(SUM(s.${qm}), 0)`} AS value FROM ${qSrc} s INNER JOIN ${qTgt} t ON s.${qSrcCol} = t.${qTgtCol} GROUP BY 1 ORDER BY 2 DESC LIMIT 12`,
        xKey: "entity",
        yKey: "value",
        format: isCurrencyName(srcMeasure.name) ? "currency" : "compact",
        reasoning: `Measures which ${tgtTable.name} records contribute the highest ${srcMeasure.name}.`,
        sourceTables: [`${srcTable.schema}.${srcTable.name}`, `${tgtTable.schema}.${tgtTable.name}`],
        filterColumns: dateBinding,
      });
    }
  }

  // Scatter correlation & Radar multi-metric comparison for tables with 2+ numeric measures
  for (const t of businessTables) {
    const measures = t.columns.filter(isNumericMeasure);
    if (measures.length < 2) continue;

    const qt = qTable(t);
    const m1 = measures[0];
    const m2 = measures[1];
    const qm1 = quoteIdentifier(m1.name, dialect);
    const qm2 = quoteIdentifier(m2.name, dialect);
    const dateBinding = getDateBinding(t);

    pushWidget({
      id: `scatter-${t.name}-${m1.name}-${m2.name}`,
      type: "scatter",
      section: "relationships",
      title: `${titleize(m1.name)} vs ${titleize(m2.name)}`,
      subtitle: `Numeric correlation inside ${t.name} (up to 150 points)`,
      span: 2,
      sql: `SELECT ${qm1} AS ${quoteIdentifier(m1.name, dialect)}, ${qm2} AS ${quoteIdentifier(m2.name, dialect)} FROM ${qt} WHERE ${qm1} IS NOT NULL AND ${qm2} IS NOT NULL LIMIT 150`,
      xKey: m1.name,
      yKey: m2.name,
      format: "number",
      reasoning: `Explores whether ${t.name}.${m1.name} correlates with ${t.name}.${m2.name}.`,
      sourceTables: [`${t.schema}.${t.name}`],
      filterColumns: dateBinding,
    });

    const catCol = t.columns.find((c) => isLikelyCategorical(c.name, c.dataType));
    if (catCol) {
      const qc = quoteIdentifier(catCol.name, dialect);
      pushWidget({
        id: `radar-${t.name}-${catCol.name}`,
        type: "radar",
        section: "relationships",
        title: `${titleize(t.name)} Multi-Metric Profile`,
        subtitle: `Avg ${m1.name} & ${m2.name} across top ${catCol.name} segments`,
        span: 2,
        sql: `SELECT COALESCE(${castText(qc)}, 'Unknown') AS segment, ${roundAvgExpr(qm1)} AS ${quoteIdentifier(m1.name, dialect)}, ${roundAvgExpr(qm2)} AS ${quoteIdentifier(m2.name, dialect)} FROM ${qt} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
        xKey: "segment",
        yKey: m1.name,
        yKey2: m2.name,
        format: "number",
        reasoning: `Compares two key measures simultaneously across ${catCol.name} groups.`,
        sourceTables: [`${t.schema}.${t.name}`],
        filterColumns: dateBinding,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. RECORD SNAPSHOTS — Non-PII summary tables for top business tables
  // ---------------------------------------------------------------------------
  for (const t of businessTables.slice(0, 3)) {
    const safeCols = t.columns.filter((c) => !isPiiColumn(c.name)).slice(0, 7);
    if (safeCols.length < 2) continue;
    const selectCols = safeCols.map((c) => quoteIdentifier(c.name, dialect)).join(", ");
    const dateEntry = tableDateFilter.get(`${t.schema}.${t.name}`.toLowerCase());
    const orderClause = dateEntry
      ? ` ORDER BY ${quoteIdentifier(dateEntry.colName, dialect)} DESC`
      : "";
    pushWidget({
      id: `table-preview-${t.name}`,
      type: "table",
      section: "snapshots",
      title: `${titleize(t.name)} Snapshot`,
      subtitle: `Latest 15 entries from ${t.schema}.${t.name} (sensitive columns excluded)`,
      span: 4,
      sql: `SELECT ${selectCols} FROM ${qTable(t)}${orderClause} LIMIT 15`,
      xKey: safeCols[0].name,
      yKey: safeCols[1].name,
      format: "number",
      reasoning: `Provides a quick browseable view of non-sensitive fields in ${t.name}.`,
      sourceTables: [`${t.schema}.${t.name}`],
      filterColumns: getDateBinding(t),
    });
  }

  return {
    title:
      options?.customTitle?.trim() ||
      `${snapshot.databaseName || "Database"} Complete Intelligence`,
    description:
      options?.customDescription?.trim() ||
      `Comprehensive auto-built dashboard with ${widgets.length} verified insights across ${businessTables.length} business tables and ${snapshot.stats.relationshipCount} relationships (Zero-Row Privacy Mode).`,
    generatedBy: "deterministic",
    generatorVersion: DASHBOARD_GENERATOR_VERSION,
    filters,
    widgets,
  };
}
