import { z } from "zod";
import type { DatabaseSnapshot, DbDialect, TableNode } from "./types";

export const JoinTypeSchema = z.enum(["INNER", "LEFT", "RIGHT", "FULL OUTER"]);
export type JoinType = z.infer<typeof JoinTypeSchema>;

export const JoinOperatorSchema = z.enum(["=", "!=", "<", "<=", ">", ">="]);
export type JoinOperator = z.infer<typeof JoinOperatorSchema>;

export const AggregationSchema = z.enum([
  "NONE",
  "COUNT",
  "COUNT_DISTINCT",
  "SUM",
  "AVG",
  "MIN",
  "MAX",
]);
export type Aggregation = z.infer<typeof AggregationSchema>;

export const FilterOperatorSchema = z.enum([
  "=",
  "!=",
  "<",
  "<=",
  ">",
  ">=",
  "LIKE",
  "ILIKE",
  "IN",
  "IS NULL",
  "IS NOT NULL",
]);
export type FilterOperator = z.infer<typeof FilterOperatorSchema>;

export const VisualTableNodeSchema = z.object({
  id: z.string().min(1),
  schema: z.string().min(1),
  name: z.string().min(1),
  alias: z.string().min(1),
  position: z.object({ x: z.number(), y: z.number() }),
  collapsed: z.boolean().default(false),
});
export type VisualTableNode = z.infer<typeof VisualTableNodeSchema>;

export const VisualJoinEdgeSchema = z.object({
  id: z.string().min(1),
  sourceTableId: z.string().min(1),
  sourceColumn: z.string().min(1),
  targetTableId: z.string().min(1),
  targetColumn: z.string().min(1),
  joinType: JoinTypeSchema.default("INNER"),
  operator: JoinOperatorSchema.default("="),
  isVerifiedFk: z.boolean().default(false),
  constraintName: z.string().nullable().default(null),
});
export type VisualJoinEdge = z.infer<typeof VisualJoinEdgeSchema>;

export const VisualSelectItemSchema = z.object({
  id: z.string().min(1),
  tableId: z.string().min(1),
  column: z.string().min(1),
  alias: z.string().default(""),
  aggregation: AggregationSchema.default("NONE"),
});
export type VisualSelectItem = z.infer<typeof VisualSelectItemSchema>;

export const VisualFilterRuleSchema = z.object({
  id: z.string().min(1),
  logic: z.enum(["AND", "OR"]).default("AND"),
  tableId: z.string().min(1),
  column: z.string().min(1),
  operator: FilterOperatorSchema.default("="),
  value: z.string().default(""),
  groupId: z.string().nullable().default(null),
});
export type VisualFilterRule = z.infer<typeof VisualFilterRuleSchema>;

export const VisualFilterGroupSchema = z.object({
  id: z.string().min(1),
  logic: z.enum(["AND", "OR"]).default("AND"),
  innerLogic: z.enum(["AND", "OR"]).default("OR"),
});
export type VisualFilterGroup = z.infer<typeof VisualFilterGroupSchema>;

export const VisualHavingRuleSchema = z.object({
  id: z.string().min(1),
  logic: z.enum(["AND", "OR"]).default("AND"),
  aggregation: AggregationSchema.default("COUNT"),
  tableId: z.string().min(1),
  column: z.string().min(1),
  operator: z.enum(["=", "!=", "<", "<=", ">", ">="]).default(">"),
  value: z.string().default("0"),
});
export type VisualHavingRule = z.infer<typeof VisualHavingRuleSchema>;

export const VisualOrderBySchema = z.object({
  id: z.string().min(1),
  tableId: z.string().min(1),
  column: z.string().min(1),
  aggregation: AggregationSchema.default("NONE"),
  direction: z.enum(["ASC", "DESC"]).default("ASC"),
});
export type VisualOrderBy = z.infer<typeof VisualOrderBySchema>;

export const VisualQueryStateSchema = z.object({
  tables: z.array(VisualTableNodeSchema).default([]),
  joins: z.array(VisualJoinEdgeSchema).default([]),
  selects: z.array(VisualSelectItemSchema).default([]),
  distinct: z.boolean().default(false),
  filters: z.array(VisualFilterRuleSchema).default([]),
  filterGroups: z.array(VisualFilterGroupSchema).default([]),
  groupBy: z.array(z.object({ tableId: z.string(), column: z.string() })).default([]),
  having: z.array(VisualHavingRuleSchema).default([]),
  orderBy: z.array(VisualOrderBySchema).default([]),
  limit: z.number().int().min(1).max(1000).nullable().default(100),
  offset: z.number().int().min(0).max(100000).nullable().default(null),
});
export type VisualQueryState = z.infer<typeof VisualQueryStateSchema>;

export function createEmptyVisualQueryState(): VisualQueryState {
  return {
    tables: [],
    joins: [],
    selects: [],
    distinct: false,
    filters: [],
    filterGroups: [],
    groupBy: [],
    having: [],
    orderBy: [],
    limit: 100,
    offset: null,
  };
}

export function quoteIdent(name: string, dialect: DbDialect): string {
  const cleaned = name.replace(/[`"]/g, "");
  if (dialect === "mysql") return `\`${cleaned}\``;
  return `"${cleaned}"`;
}

export function tableRef(table: VisualTableNode, dialect: DbDialect): string {
  const qSchema = quoteIdent(table.schema, dialect);
  const qName = quoteIdent(table.name, dialect);
  // Omit default "public" only if cleaner? Keeping schema-qualified avoids ambiguity across schemas.
  return `${qSchema}.${qName}`;
}

const BLOCKED_ALIASES = new Set(["tit", "ass", "cum", "fuk", "fag", "sex", "dik", "cok", "sht", "piss", "poo"]);

export function generateTableAlias(baseName: string, existingAliases: string[]): string {
  const words = baseName.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase().split("_").filter(Boolean);
  let candidate =
    words.length > 1
      ? words.map((w) => w[0]).join("")
      : (words[0] || "t").slice(0, 3);
  if (BLOCKED_ALIASES.has(candidate)) {
    const w = words[0] || "t";
    candidate = w.length >= 4 ? `${w[0]}${w[2]}${w[w.length - 1]}` : `${w[0]}_${w[w.length - 1]}`;
  }
  if (!/^[a-z]/.test(candidate)) candidate = `t_${candidate}`;
  if (!existingAliases.includes(candidate)) return candidate;
  let i = 2;
  while (existingAliases.includes(`${candidate}${i}`)) i++;
  return `${candidate}${i}`;
}

function normalizeTypeFamily(dataType: string): "int" | "float" | "string" | "bool" | "date" | "uuid" | "other" {
  const t = dataType.toLowerCase();
  if (/(uuid|guid)/.test(t)) return "uuid";
  if (/(bigint|integer|int|smallint|serial|tinyint)/.test(t)) return "int";
  if (/(numeric|decimal|float|double|real|money|number)/.test(t)) return "float";
  if (/(char|text|varchar|clob|enum|citext)/.test(t)) return "string";
  if (/(bool)/.test(t)) return "bool";
  if (/(date|time|timestamp)/.test(t)) return "date";
  return "other";
}

export function areTypesCompatible(typeA: string, typeB: string): { compatible: boolean; note?: string } {
  const famA = normalizeTypeFamily(typeA);
  const famB = normalizeTypeFamily(typeB);
  if (famA === famB) return { compatible: true };
  if ((famA === "int" && famB === "float") || (famA === "float" && famB === "int")) {
    return { compatible: true, note: "Numeric types differ (implicit cast may occur)." };
  }
  if ((famA === "uuid" && famB === "string") || (famA === "string" && famB === "uuid")) {
    return { compatible: true, note: "UUID compared with text (may require casting in PostgreSQL)." };
  }
  return {
    compatible: false,
    note: `Incompatible column types: ${typeA} vs ${typeB}. Verify casting before running.`,
  };
}

export function findSchemaForeignKey(
  snapshot: DatabaseSnapshot | null,
  sourceSchema: string,
  sourceTable: string,
  sourceColumn: string,
  targetSchema: string,
  targetTable: string,
  targetColumn: string
): { isVerifiedFk: boolean; constraintName: string | null } {
  if (!snapshot) return { isVerifiedFk: false, constraintName: null };
  for (const rel of snapshot.relationships) {
    const forward =
      rel.sourceSchema.toLowerCase() === sourceSchema.toLowerCase() &&
      rel.sourceTable.toLowerCase() === sourceTable.toLowerCase() &&
      rel.sourceColumn.toLowerCase() === sourceColumn.toLowerCase() &&
      rel.targetSchema.toLowerCase() === targetSchema.toLowerCase() &&
      rel.targetTable.toLowerCase() === targetTable.toLowerCase() &&
      rel.targetColumn.toLowerCase() === targetColumn.toLowerCase();
    const reverse =
      rel.sourceSchema.toLowerCase() === targetSchema.toLowerCase() &&
      rel.sourceTable.toLowerCase() === targetTable.toLowerCase() &&
      rel.sourceColumn.toLowerCase() === targetColumn.toLowerCase() &&
      rel.targetSchema.toLowerCase() === sourceSchema.toLowerCase() &&
      rel.targetTable.toLowerCase() === sourceTable.toLowerCase() &&
      rel.targetColumn.toLowerCase() === sourceColumn.toLowerCase();
    if (forward || reverse) {
      return { isVerifiedFk: true, constraintName: rel.constraintName ?? "fk_verified" };
    }
  }
  return { isVerifiedFk: false, constraintName: null };
}

function formatAggExpr(agg: Aggregation, colExpr: string): string {
  switch (agg) {
    case "COUNT":
      return `COUNT(${colExpr})`;
    case "COUNT_DISTINCT":
      return `COUNT(DISTINCT ${colExpr})`;
    case "SUM":
      return `SUM(${colExpr})`;
    case "AVG":
      return `AVG(${colExpr})`;
    case "MIN":
      return `MIN(${colExpr})`;
    case "MAX":
      return `MAX(${colExpr})`;
    default:
      return colExpr;
  }
}

function coerceScalarParam(raw: string): string | number | boolean {
  const trimmed = raw.trim();
  if (/^(true|false)$/i.test(trimmed)) return trimmed.toLowerCase() === "true";
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

function sqlLiteralPreview(val: string | number | boolean): string {
  if (typeof val === "number") return String(val);
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  return `'${val.replace(/'/g, "''")}'`;
}

export type CompiledVisualSql = {
  sql: string; // parameterized SQL ($1 / ?)
  previewSql: string; // human-readable SQL with literals
  params: (string | number | boolean)[];
  warnings: string[];
};

export function compileVisualQueryToSql(
  state: VisualQueryState,
  dialect: DbDialect = "postgres"
): CompiledVisualSql {
  const warnings: string[] = [];
  if (state.tables.length === 0) {
    return { sql: "", previewSql: "", params: [], warnings: [] };
  }

  const tableMap = new Map<string, VisualTableNode>(state.tables.map((t) => [t.id, t]));
  const params: (string | number | boolean)[] = [];
  const nextPlaceholder = (val: string | number | boolean): string => {
    params.push(val);
    return dialect === "mysql" ? "?" : `$${params.length}`;
  };

  // SELECT clause
  const selectParts: string[] = [];
  const hasAggregation = state.selects.some((s) => s.aggregation !== "NONE");

  if (state.selects.length === 0) {
    selectParts.push(`${quoteIdent(state.tables[0].alias, dialect)}.*`);
  } else {
    for (const item of state.selects) {
      const t = tableMap.get(item.tableId);
      if (!t) continue;
      const colExpr =
        item.column === "*"
          ? `${quoteIdent(t.alias, dialect)}.*`
          : `${quoteIdent(t.alias, dialect)}.${quoteIdent(item.column, dialect)}`;
      const expr = formatAggExpr(item.aggregation, colExpr);
      const alias = item.alias.trim() ? ` AS ${quoteIdent(item.alias.trim(), dialect)}` : "";
      selectParts.push(`${expr}${alias}`);
    }
  }

  const distinctKw = state.distinct ? "DISTINCT " : "";
  const lines: string[] = [];
  lines.push(`SELECT ${distinctKw}\n  ${selectParts.join(",\n  ")}`);

  // FROM + JOINs (walk connected graph from root table)
  const root = state.tables[0];
  lines.push(`FROM ${tableRef(root, dialect)} AS ${quoteIdent(root.alias, dialect)}`);

  const includedIds = new Set<string>([root.id]);
  const remainingJoins = [...state.joins];
  let progress = true;

  while (remainingJoins.length > 0 && progress) {
    progress = false;
    for (let i = 0; i < remainingJoins.length; i++) {
      const j = remainingJoins[i];
      const srcIn = includedIds.has(j.sourceTableId);
      const tgtIn = includedIds.has(j.targetTableId);
      if (!srcIn && !tgtIn) continue;

      const srcTable = tableMap.get(j.sourceTableId);
      const tgtTable = tableMap.get(j.targetTableId);
      if (!srcTable || !tgtTable) {
        remainingJoins.splice(i, 1);
        i--;
        progress = true;
        continue;
      }

      if (j.joinType === "FULL OUTER" && dialect === "mysql") {
        warnings.push("MySQL does not natively support FULL OUTER JOIN; consider LEFT JOIN UNION RIGHT JOIN.");
      }

      const srcExpr = `${quoteIdent(srcTable.alias, dialect)}.${quoteIdent(j.sourceColumn, dialect)}`;
      const tgtExpr = `${quoteIdent(tgtTable.alias, dialect)}.${quoteIdent(j.targetColumn, dialect)}`;

      if (srcIn && !tgtIn) {
        lines.push(
          `${j.joinType} JOIN ${tableRef(tgtTable, dialect)} AS ${quoteIdent(tgtTable.alias, dialect)} ON ${srcExpr} ${j.operator} ${tgtExpr}`
        );
        includedIds.add(tgtTable.id);
      } else if (!srcIn && tgtIn) {
        lines.push(
          `${j.joinType} JOIN ${tableRef(srcTable, dialect)} AS ${quoteIdent(srcTable.alias, dialect)} ON ${srcExpr} ${j.operator} ${tgtExpr}`
        );
        includedIds.add(srcTable.id);
      } else {
        // Both tables already joined — warn about extra edge condition
        warnings.push(`Additional link ${srcTable.alias}.${j.sourceColumn} ${j.operator} ${tgtTable.alias}.${j.targetColumn} connects already-joined tables.`);
      }

      remainingJoins.splice(i, 1);
      i--;
      progress = true;
    }
  }

  // Any unjoined tables on canvas -> CROSS JOIN with warning
  for (const t of state.tables) {
    if (!includedIds.has(t.id)) {
      warnings.push(`Table "${t.name}" is not connected by any join — added as CROSS JOIN.`);
      lines.push(`CROSS JOIN ${tableRef(t, dialect)} AS ${quoteIdent(t.alias, dialect)}`);
    }
  }

  // Helper to emit a filter rule for both parameterized & preview SQL
  const compileFilterRule = (r: VisualFilterRule, forPreview: boolean): string | null => {
    const t = tableMap.get(r.tableId);
    if (!t || !r.column) return null;
    const colExpr = `${quoteIdent(t.alias, dialect)}.${quoteIdent(r.column, dialect)}`;
    if (r.operator === "IS NULL" || r.operator === "IS NOT NULL") {
      return `${colExpr} ${r.operator}`;
    }
    if (!r.value.trim()) return null;

    const op = r.operator === "ILIKE" && dialect === "mysql" ? "LIKE" : r.operator;
    if (r.operator === "IN") {
      const items = r.value
        .split(",")
        .map((s) => coerceScalarParam(s))
        .filter((s) => String(s).length > 0);
      if (items.length === 0) return null;
      const tokens = items.map((v) => (forPreview ? sqlLiteralPreview(v) : nextPlaceholder(v)));
      return `${colExpr} IN (${tokens.join(", ")})`;
    }
    const coerced = coerceScalarParam(r.value);
    const valExpr = forPreview ? sqlLiteralPreview(coerced) : nextPlaceholder(coerced);
    return `${colExpr} ${op} ${valExpr}`;
  };

  // Build WHERE clauses (ungrouped + nested filter groups)
  const buildWhere = (forPreview: boolean): string | null => {
    const segments: { logic: "AND" | "OR"; expr: string }[] = [];
    for (const r of state.filters.filter((f) => !f.groupId)) {
      const expr = compileFilterRule(r, forPreview);
      if (expr) segments.push({ logic: r.logic, expr });
    }
    for (const g of state.filterGroups) {
      const rules = state.filters.filter((f) => f.groupId === g.id);
      const exprs = rules.map((r) => compileFilterRule(r, forPreview)).filter((x): x is string => Boolean(x));
      if (exprs.length > 0) {
        segments.push({ logic: g.logic, expr: `(${exprs.join(` ${g.innerLogic} `)})` });
      }
    }
    if (segments.length === 0) return null;
    return segments
      .map((s, idx) => (idx === 0 ? s.expr : `${s.logic} ${s.expr}`))
      .join("\n  ");
  };

  const whereParam = buildWhere(false);
  // Keep preview SQL built with its own literal pass so params isn't doubled
  const wherePreview = buildWhere(true);
  if (whereParam) {
    lines.push(`WHERE ${whereParam}`);
  }

  // GROUP BY
  let groupByExprs: string[] = [];
  if (state.groupBy.length > 0) {
    groupByExprs = state.groupBy
      .map((g) => {
        const t = tableMap.get(g.tableId);
        return t ? `${quoteIdent(t.alias, dialect)}.${quoteIdent(g.column, dialect)}` : null;
      })
      .filter((x): x is string => Boolean(x));
  } else if (hasAggregation) {
    // Helpful auto GROUP BY warning if non-aggregated columns exist
    const nonAggCols = state.selects.filter((s) => s.aggregation === "NONE" && s.column !== "*");
    if (nonAggCols.length > 0) {
      warnings.push("Aggregation detected with non-aggregated columns — consider adding GROUP BY.");
    }
  }
  if (groupByExprs.length > 0) {
    lines.push(`GROUP BY ${groupByExprs.join(", ")}`);
  }

  // HAVING
  const buildHaving = (forPreview: boolean): string | null => {
    const parts: string[] = [];
    for (const h of state.having) {
      const t = tableMap.get(h.tableId);
      if (!t || !h.column || !h.value.trim()) continue;
      const colExpr = formatAggExpr(
        h.aggregation,
        `${quoteIdent(t.alias, dialect)}.${quoteIdent(h.column, dialect)}`
      );
      const coerced = coerceScalarParam(h.value);
      const vExpr = forPreview ? sqlLiteralPreview(coerced) : nextPlaceholder(coerced);
      parts.push(parts.length === 0 ? `${colExpr} ${h.operator} ${vExpr}` : `${h.logic} ${colExpr} ${h.operator} ${vExpr}`);
    }
    return parts.length > 0 ? parts.join(" ") : null;
  };
  const havingParam = buildHaving(false);
  const havingPreview = buildHaving(true);
  if (havingParam) {
    lines.push(`HAVING ${havingParam}`);
  }

  // ORDER BY
  if (state.orderBy.length > 0) {
    const orders = state.orderBy
      .map((o) => {
        const t = tableMap.get(o.tableId);
        if (!t || !o.column) return null;
        const expr = formatAggExpr(
          o.aggregation,
          `${quoteIdent(t.alias, dialect)}.${quoteIdent(o.column, dialect)}`
        );
        return `${expr} ${o.direction}`;
      })
      .filter((x): x is string => Boolean(x));
    if (orders.length > 0) lines.push(`ORDER BY ${orders.join(", ")}`);
  }

  // LIMIT & OFFSET
  if (state.limit !== null && state.limit > 0) {
    lines.push(`LIMIT ${Math.floor(state.limit)}`);
  }
  if (state.offset !== null && state.offset > 0) {
    lines.push(`OFFSET ${Math.floor(state.offset)}`);
  }

  const sql = `${lines.join("\n")};`;

  // Rebuild preview lines replacing WHERE/HAVING cleanly
  const previewLines = lines.map((ln) => {
    if (ln.startsWith("WHERE ") && wherePreview) return `WHERE ${wherePreview}`;
    if (ln.startsWith("HAVING ") && havingPreview) return `HAVING ${havingPreview}`;
    return ln;
  });

  return {
    sql,
    previewSql: `${previewLines.join("\n")};`,
    params,
    warnings,
  };
}

export function formatSqlBasic(rawSql: string): string {
  const cleaned = rawSql.trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return cleaned
    .replace(/\s*\b(FROM|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT|OFFSET|INNER JOIN|LEFT JOIN|RIGHT JOIN|FULL OUTER JOIN|CROSS JOIN|UNION ALL|UNION)\b/gi, "\n$1")
    .replace(/\b(SELECT DISTINCT|SELECT)\s+/gi, "$1\n  ")
    .replace(/,\s*/g, ",\n  ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export type ParseSqlToVisualResult =
  | { ok: true; state: VisualQueryState }
  | { ok: false; reason: string };

function unquoteIdent(raw: string): string {
  return raw.trim().replace(/^[`"']+|[`"']+$/g, "");
}

function findTableInSnapshot(snapshot: DatabaseSnapshot | null, rawRef: string): { schema: string; name: string; node?: TableNode } | null {
  const parts = rawRef.split(".").map(unquoteIdent);
  const name = parts.length > 1 ? parts[parts.length - 1] : parts[0];
  const schema = parts.length > 1 ? parts[parts.length - 2] : undefined;
  if (snapshot) {
    const match = snapshot.tables.find(
      (t) =>
        t.name.toLowerCase() === name.toLowerCase() &&
        (!schema || t.schema.toLowerCase() === schema.toLowerCase())
    );
    if (match) return { schema: match.schema, name: match.name, node: match };
  }
  return { schema: schema || "public", name };
}

/**
 * Best-effort faithful parser converting standard SELECT queries back into VisualQueryState.
 * Returns { ok: false, reason } when the query uses constructs outside the visual builder
 * (CTEs, subqueries, UNION, window functions, expressions) so the UI honestly enters SQL-Only Mode.
 */
export function tryParseSqlToVisual(
  rawSql: string,
  snapshot: DatabaseSnapshot | null
): ParseSqlToVisualResult {
  const sql = rawSql.trim().replace(/;\s*$/, "").trim();
  if (!sql) return { ok: true, state: createEmptyVisualQueryState() };

  if (/^WITH\b/i.test(sql)) {
    return { ok: false, reason: "CTEs (WITH clauses) require SQL-Only Mode." };
  }
  if (/\bUNION\b|\bINTERSECT\b|\bEXCEPT\b/i.test(sql)) {
    return { ok: false, reason: "Set operations (UNION/INTERSECT/EXCEPT) require SQL-Only Mode." };
  }
  if (/\bOVER\s*\(/i.test(sql)) {
    return { ok: false, reason: "Window functions (OVER) require SQL-Only Mode." };
  }
  if (/\(\s*SELECT\b/i.test(sql)) {
    return { ok: false, reason: "Subqueries require SQL-Only Mode." };
  }
  if (!/^SELECT\b/i.test(sql)) {
    return { ok: false, reason: "Only SELECT queries can be visualized on the canvas." };
  }

  // Extract main clauses
  const m = sql.match(
    /^SELECT\s+(DISTINCT\s+)?([\s\S]+?)\s+FROM\s+([\s\S]+?)(?=\s+(?:WHERE|GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET)\b|$)([\s\S]*)$/i
  );
  if (!m) return { ok: false, reason: "Query structure could not be mapped cleanly to the canvas." };

  const distinct = Boolean(m[1]);
  const selectRaw = m[2].trim();
  const fromJoinRaw = m[3].trim();
  const tail = m[4] || "";

  const state = createEmptyVisualQueryState();
  state.distinct = distinct;

  // Parse FROM table
  const joinRegex = /\b(INNER|LEFT|RIGHT|FULL\s+OUTER)\s+JOIN\s+([`"\w.]+)(?:\s+(?:AS\s+)?([`"\w]+))?\s+ON\s+([`"\w.]+)\s*(=|!=|<>|<=|>=|<|>)\s*([`"\w.]+)/gi;
  const firstJoinIdx = fromJoinRaw.search(/\b(?:INNER|LEFT|RIGHT|FULL\s+OUTER|CROSS)\s+JOIN\b/i);
  const fromClause = (firstJoinIdx >= 0 ? fromJoinRaw.slice(0, firstJoinIdx) : fromJoinRaw).trim();
  const fromMatch = fromClause.match(/^([`"\w.]+)(?:\s+(?:AS\s+)?([`"\w]+))?$/i);
  if (!fromMatch) return { ok: false, reason: "Unsupported FROM clause syntax." };

  const aliasToTableId = new Map<string, string>();
  const addParsedTable = (rawRef: string, rawAlias: string | undefined, idx: number): VisualTableNode => {
    const resolved = findTableInSnapshot(snapshot, rawRef)!;
    const id = `tbl-${resolved.schema}-${resolved.name}-${idx}`;
    const existingAliases = state.tables.map((t) => t.alias);
    const alias = rawAlias ? unquoteIdent(rawAlias) : generateTableAlias(resolved.name, existingAliases);
    const node: VisualTableNode = {
      id,
      schema: resolved.schema,
      name: resolved.name,
      alias,
      position: { x: 80 + idx * 320, y: 80 + (idx % 2) * 40 },
      collapsed: false,
    };
    state.tables.push(node);
    aliasToTableId.set(alias.toLowerCase(), id);
    aliasToTableId.set(resolved.name.toLowerCase(), id);
    return node;
  };

  addParsedTable(fromMatch[1], fromMatch[2], 0);

  if (firstJoinIdx >= 0) {
    const joinsText = fromJoinRaw.slice(firstJoinIdx);
    let jm: RegExpExecArray | null;
    let joinIdx = 0;
    while ((jm = joinRegex.exec(joinsText)) !== null) {
      const jtRaw = jm[1].toUpperCase().replace(/\s+/g, " ");
      const joinType: JoinType =
        jtRaw === "LEFT" || jtRaw === "RIGHT" || jtRaw === "FULL OUTER" ? jtRaw : "INNER";
      const joinedTbl = addParsedTable(jm[2], jm[3], state.tables.length);
      const lhsParts = jm[4].split(".").map(unquoteIdent);
      const rhsParts = jm[6].split(".").map(unquoteIdent);
      const opRaw = jm[5] === "<>" ? "!=" : jm[5];
      const operator: JoinOperator = (["=", "!=", "<", "<=", ">", ">="].includes(opRaw) ? opRaw : "=") as JoinOperator;

      const srcId = lhsParts.length > 1 ? aliasToTableId.get(lhsParts[0].toLowerCase()) ?? state.tables[0].id : state.tables[0].id;
      const tgtId = rhsParts.length > 1 ? aliasToTableId.get(rhsParts[0].toLowerCase()) ?? joinedTbl.id : joinedTbl.id;
      const srcCol = lhsParts[lhsParts.length - 1];
      const tgtCol = rhsParts[rhsParts.length - 1];
      const srcNode = state.tables.find((t) => t.id === srcId);
      const tgtNode = state.tables.find((t) => t.id === tgtId);
      const fk =
        srcNode && tgtNode
          ? findSchemaForeignKey(snapshot, srcNode.schema, srcNode.name, srcCol, tgtNode.schema, tgtNode.name, tgtCol)
          : { isVerifiedFk: false, constraintName: null };

      state.joins.push({
        id: `join-${joinIdx++}`,
        sourceTableId: srcId,
        sourceColumn: srcCol,
        targetTableId: tgtId,
        targetColumn: tgtCol,
        joinType,
        operator,
        isVerifiedFk: fk.isVerifiedFk,
        constraintName: fk.constraintName,
      });
    }
  }

  // Parse SELECT list
  const selectTokens = selectRaw.split(",").map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < selectTokens.length; i++) {
    const tok = selectTokens[i];
    const asMatch = tok.match(/^([\s\S]+?)(?:\s+AS\s+([`"\w]+))?$/i);
    if (!asMatch) return { ok: false, reason: `Could not parse SELECT item "${tok}".` };
    const expr = asMatch[1].trim();
    const alias = asMatch[2] ? unquoteIdent(asMatch[2]) : "";

    let aggregation: Aggregation = "NONE";
    let colRef = expr;
    const aggMatch = expr.match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(DISTINCT\s+)?([`"\w.*]+)\s*\)$/i);
    if (aggMatch) {
      const fn = aggMatch[1].toUpperCase();
      aggregation = fn === "COUNT" && aggMatch[2] ? "COUNT_DISTINCT" : (fn as Aggregation);
      colRef = aggMatch[3].trim();
    } else if (!/^[`"\w.*]+$/.test(expr)) {
      return { ok: false, reason: `Complex SELECT expression "${expr}" requires SQL-Only Mode.` };
    }

    const parts = colRef.split(".").map(unquoteIdent);
    const colName = parts[parts.length - 1];
    const tblAlias = parts.length > 1 ? parts[0].toLowerCase() : null;
    const tblId = (tblAlias && aliasToTableId.get(tblAlias)) || state.tables[0].id;
    state.selects.push({
      id: `sel-${i}`,
      tableId: tblId,
      column: colName,
      alias,
      aggregation,
    });
  }

  // Parse WHERE (simple top-level AND/OR comparisons)
  const whereMatch = tail.match(/\bWHERE\s+([\s\S]+?)(?=\s+(?:GROUP\s+BY|HAVING|ORDER\s+BY|LIMIT|OFFSET)\b|$)/i);
  if (whereMatch) {
    const parts = whereMatch[1].trim().split(/\s+(AND|OR)\s+/i);
    let currentLogic: "AND" | "OR" = "AND";
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i].trim();
      if (/^(AND|OR)$/i.test(p)) {
        currentLogic = p.toUpperCase() as "AND" | "OR";
        continue;
      }
      const nullM = p.match(/^([`"\w.]+)\s+(IS\s+NOT\s+NULL|IS\s+NULL)$/i);
      if (nullM) {
        const refParts = nullM[1].split(".").map(unquoteIdent);
        const tId = (refParts.length > 1 && aliasToTableId.get(refParts[0].toLowerCase())) || state.tables[0].id;
        state.filters.push({
          id: `flt-${state.filters.length}`,
          logic: currentLogic,
          tableId: tId,
          column: refParts[refParts.length - 1],
          operator: nullM[2].toUpperCase().replace(/\s+/g, " ") as FilterOperator,
          value: "",
          groupId: null,
        });
        continue;
      }
      const cmpM = p.match(/^([`"\w.]+)\s*(=|!=|<>|<=|>=|<|>|ILIKE|LIKE)\s*(.+)$/i);
      if (!cmpM) return { ok: false, reason: `Complex WHERE predicate "${p}" requires SQL-Only Mode.` };
      const refParts = cmpM[1].split(".").map(unquoteIdent);
      const tId = (refParts.length > 1 && aliasToTableId.get(refParts[0].toLowerCase())) || state.tables[0].id;
      const opNorm = (cmpM[2] === "<>" ? "!=" : cmpM[2].toUpperCase()) as FilterOperator;
      state.filters.push({
        id: `flt-${state.filters.length}`,
        logic: currentLogic,
        tableId: tId,
        column: refParts[refParts.length - 1],
        operator: opNorm,
        value: cmpM[3].trim().replace(/^'|'$/g, ""),
        groupId: null,
      });
    }
  }

  // Parse GROUP BY
  const groupMatch = tail.match(/\bGROUP\s+BY\s+([\s\S]+?)(?=\s+(?:HAVING|ORDER\s+BY|LIMIT|OFFSET)\b|$)/i);
  if (groupMatch) {
    for (const gItem of groupMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
      const refParts = gItem.split(".").map(unquoteIdent);
      const tId = (refParts.length > 1 && aliasToTableId.get(refParts[0].toLowerCase())) || state.tables[0].id;
      state.groupBy.push({ tableId: tId, column: refParts[refParts.length - 1] });
    }
  }

  // Parse ORDER BY
  const orderMatch = tail.match(/\bORDER\s+BY\s+([\s\S]+?)(?=\s+(?:LIMIT|OFFSET)\b|$)/i);
  if (orderMatch) {
    for (const oItem of orderMatch[1].split(",").map((s) => s.trim()).filter(Boolean)) {
      const om = oItem.match(/^(?:(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(DISTINCT\s+)?([`"\w.]+)\s*\)|([`"\w.]+))(?:\s+(ASC|DESC))?$/i);
      if (!om) continue;
      const colRef = (om[3] || om[4] || "").split(".").map(unquoteIdent);
      const tId = (colRef.length > 1 && aliasToTableId.get(colRef[0].toLowerCase())) || state.tables[0].id;
      const fn = om[1]?.toUpperCase();
      state.orderBy.push({
        id: `ord-${state.orderBy.length}`,
        tableId: tId,
        column: colRef[colRef.length - 1],
        aggregation: fn ? (fn === "COUNT" && om[2] ? "COUNT_DISTINCT" : (fn as Aggregation)) : "NONE",
        direction: (om[5]?.toUpperCase() === "DESC" ? "DESC" : "ASC"),
      });
    }
  }

  // Parse LIMIT / OFFSET
  const limitM = tail.match(/\bLIMIT\s+(\d+)/i);
  state.limit = limitM ? Math.min(1000, Math.max(1, Number(limitM[1]))) : null;
  const offsetM = tail.match(/\bOFFSET\s+(\d+)/i);
  state.offset = offsetM ? Math.max(0, Number(offsetM[1])) : null;

  return { ok: true, state };
}
