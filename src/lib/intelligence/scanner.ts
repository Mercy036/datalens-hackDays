import {
  type ColumnNode,
  type ConstraintNode,
  type DatabaseSnapshot,
  type DbDialect,
  type IndexNode,
  type RelationshipEdge,
  type ScanResult,
  type SchemaNode,
  type TableNode,
  type TableType,
  DatabaseSnapshotSchema,
  SCHEMA_CONTRACT_VERSION,
  tableKey,
} from "./types";
import { computeSnapshotHash, computeTableHash } from "./diff";
import { quoteQualifiedTable } from "../security/sql-safety";
import { getMySQLDriverOptions, getPostgresDriverOptions } from "../security/network";

const getPostgres = async () => (await import("postgres")).default;
const getMySQL = async () => (await import("mysql2/promise")).default;
const getSnowflake = async () => (await import("snowflake-sdk")).default;

export type ScanOptions = {
  includePolymorphic?: boolean;
  schemas?: string[];
  connectTimeoutSec?: number;
};

export function detectDialect(uri: string): DbDialect | null {
  const normalized = uri.trim().toLowerCase();
  if (normalized.startsWith("postgres://") || normalized.startsWith("postgresql://")) {
    return "postgres";
  }
  if (normalized.startsWith("mysql://") || normalized.startsWith("mysql2://")) {
    return "mysql";
  }
  if (normalized.startsWith("snowflake://")) {
    return "snowflake";
  }
  return null;
}

function normalizeTableType(raw: string | null | undefined): TableType {
  const upper = (raw ?? "").toUpperCase();
  if (upper.includes("MATERIALIZED")) return "materialized_view";
  if (upper.includes("VIEW")) return "view";
  if (upper.includes("TABLE") || upper === "r") return "table";
  return "unknown";
}

function finalizeSnapshot(
  connectionId: string,
  dialect: DbDialect,
  databaseName: string | null,
  tables: TableNode[],
  relationships: RelationshipEdge[],
  schemaComments: Map<string, string | null>,
  startedAt: number
): DatabaseSnapshot {
  const hashedTables = tables.map((t) => ({
    ...t,
    schemaHash: computeTableHash(t),
  }));

  const schemaCounts = new Map<string, number>();
  let viewCount = 0;
  let tableCount = 0;
  let columnCount = 0;
  let indexCount = 0;
  let totalEstimatedRows = 0;

  for (const t of hashedTables) {
    schemaCounts.set(t.schema, (schemaCounts.get(t.schema) ?? 0) + 1);
    if (t.type === "view" || t.type === "materialized_view") viewCount++;
    else tableCount++;
    columnCount += t.columns.length;
    indexCount += t.indexes.length;
    if (t.rowCount && t.rowCount > 0) totalEstimatedRows += t.rowCount;
  }

  const schemas: SchemaNode[] = Array.from(schemaCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) => ({
      name,
      comment: schemaComments.get(name) ?? null,
      tableCount: count,
    }));

  const snapshot: DatabaseSnapshot = {
    contractVersion: SCHEMA_CONTRACT_VERSION,
    connectionId,
    dialect,
    databaseName,
    scannedAt: new Date().toISOString(),
    scanDurationMs: Date.now() - startedAt,
    snapshotHash: computeSnapshotHash(hashedTables, relationships),
    schemas,
    tables: hashedTables,
    relationships,
    stats: {
      schemaCount: schemas.length,
      tableCount,
      viewCount,
      columnCount,
      relationshipCount: relationships.length,
      indexCount,
      totalEstimatedRows,
    },
  };

  return DatabaseSnapshotSchema.parse(snapshot);
}

// ---------------------------------------------------------------------------
// PostgreSQL Adapter
// ---------------------------------------------------------------------------
async function scanPostgres(
  connectionId: string,
  uri: string,
  options: ScanOptions,
  startedAt: number
): Promise<DatabaseSnapshot> {
  const postgres = await getPostgres();
  const sql = postgres(uri, getPostgresDriverOptions(uri, options.connectTimeoutSec ?? 15));

  try {
    const schemaFilter = options.schemas && options.schemas.length > 0 ? options.schemas : null;

    const [dbInfo] = await sql`SELECT current_database() AS db_name`;
    const databaseName = (dbInfo?.db_name as string) ?? null;

    const schemaRows = await sql`
      SELECT n.nspname AS schema_name, obj_description(n.oid, 'pg_namespace') AS comment
      FROM pg_namespace n
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
        AND n.nspname NOT LIKE 'pg_temp_%'
        AND n.nspname NOT LIKE 'pg_toast_temp_%'
      ORDER BY n.nspname;
    `;
    const allowedSchemas = schemaRows
      .map((r) => String(r.schema_name))
      .filter((s) => !schemaFilter || schemaFilter.includes(s));

    const schemaComments = new Map<string, string | null>();
    for (const r of schemaRows) {
      schemaComments.set(String(r.schema_name), r.comment ? String(r.comment) : null);
    }

    if (allowedSchemas.length === 0) {
      return finalizeSnapshot(connectionId, "postgres", databaseName, [], [], schemaComments, startedAt);
    }

    const tableRows = await sql`
      SELECT
        n.nspname AS table_schema,
        c.relname AS table_name,
        CASE c.relkind
          WHEN 'r' THEN 'table'
          WHEN 'p' THEN 'table'
          WHEN 'v' THEN 'view'
          WHEN 'm' THEN 'materialized_view'
          ELSE 'unknown'
        END AS table_type,
        GREATEST(c.reltuples::bigint, 0) AS row_estimate,
        obj_description(c.oid, 'pg_class') AS table_comment
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'v', 'm')
        AND n.nspname = ANY(${allowedSchemas})
      ORDER BY n.nspname, c.relname;
    `;

    const columnRows = await sql`
      SELECT
        n.nspname AS table_schema,
        c.relname AS table_name,
        a.attname AS column_name,
        pg_catalog.format_type(a.atttypid, a.atttypmod) AS data_type,
        NOT a.attnotnull AS is_nullable,
        pg_get_expr(d.adbin, d.adrelid) AS column_default,
        a.attnum AS ordinal_position,
        col_description(c.oid, a.attnum) AS column_comment
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
      WHERE a.attnum > 0
        AND NOT a.attisdropped
        AND c.relkind IN ('r', 'p', 'v', 'm')
        AND n.nspname = ANY(${allowedSchemas})
      ORDER BY n.nspname, c.relname, a.attnum;
    `;

    const constraintRows = await sql`
      SELECT
        con.conname AS constraint_name,
        con.contype AS constraint_type,
        src_ns.nspname AS source_schema,
        src_cls.relname AS source_table,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        ) AS source_columns,
        tgt_ns.nspname AS target_schema,
        tgt_cls.relname AS target_table,
        ARRAY(
          SELECT a.attname
          FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum
          ORDER BY k.ord
        ) AS target_columns,
        con.confdeltype AS del_type,
        con.confupdtype AS upd_type,
        pg_get_constraintdef(con.oid) AS definition
      FROM pg_constraint con
      JOIN pg_class src_cls ON src_cls.oid = con.conrelid
      JOIN pg_namespace src_ns ON src_ns.oid = src_cls.relnamespace
      LEFT JOIN pg_class tgt_cls ON tgt_cls.oid = con.confrelid
      LEFT JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt_cls.relnamespace
      WHERE con.contype IN ('p', 'f', 'u', 'c')
        AND src_ns.nspname = ANY(${allowedSchemas})
      ORDER BY src_ns.nspname, src_cls.relname, con.conname;
    `;

    const indexRows = await sql`
      SELECT
        n.nspname AS table_schema,
        tbl.relname AS table_name,
        idx_cls.relname AS index_name,
        idx.indisunique AS is_unique,
        idx.indisprimary AS is_primary,
        am.amname AS method,
        pg_get_indexdef(idx.indexrelid) AS definition,
        ARRAY(
          SELECT a.attname
          FROM unnest(idx.indkey) WITH ORDINALITY AS k(attnum, ord)
          LEFT JOIN pg_attribute a ON a.attrelid = tbl.oid AND a.attnum = k.attnum
          WHERE k.attnum > 0
          ORDER BY k.ord
        ) AS columns
      FROM pg_index idx
      JOIN pg_class tbl ON tbl.oid = idx.indrelid
      JOIN pg_namespace n ON n.oid = tbl.relnamespace
      JOIN pg_class idx_cls ON idx_cls.oid = idx.indexrelid
      JOIN pg_am am ON am.oid = idx_cls.relam
      WHERE n.nspname = ANY(${allowedSchemas})
      ORDER BY n.nspname, tbl.relname, idx_cls.relname;
    `;

    const mapFkAction = (code: string | null | undefined): string | null => {
      switch (code) {
        case "a": return "NO ACTION";
        case "r": return "RESTRICT";
        case "c": return "CASCADE";
        case "n": return "SET NULL";
        case "d": return "SET DEFAULT";
        default: return null;
      }
    };

    const pkColumnsByTable = new Map<string, Set<string>>();
    const uniqueColumnsByTable = new Map<string, Set<string>>();
    const fkLookup = new Map<string, { schema: string; table: string; column: string }>();
    const constraintsByTable = new Map<string, ConstraintNode[]>();
    const relationships: RelationshipEdge[] = [];

    for (const row of constraintRows) {
      const srcSchema = String(row.source_schema);
      const srcTable = String(row.source_table);
      const key = tableKey(srcSchema, srcTable);
      const cols = Array.isArray(row.source_columns) ? row.source_columns.map(String) : [];
      const refCols = Array.isArray(row.target_columns) ? row.target_columns.map(String) : [];
      const cType = String(row.constraint_type);

      const list = constraintsByTable.get(key) ?? [];

      if (cType === "p") {
        const pkSet = pkColumnsByTable.get(key) ?? new Set<string>();
        cols.forEach((c) => pkSet.add(c));
        pkColumnsByTable.set(key, pkSet);
        list.push({
          name: String(row.constraint_name),
          type: "PRIMARY KEY",
          columns: cols,
          referencedSchema: null,
          referencedTable: null,
          referencedColumns: [],
          onDelete: null,
          onUpdate: null,
          expression: null,
        });
      } else if (cType === "u") {
        const uqSet = uniqueColumnsByTable.get(key) ?? new Set<string>();
        if (cols.length === 1) uqSet.add(cols[0]);
        uniqueColumnsByTable.set(key, uqSet);
        list.push({
          name: String(row.constraint_name),
          type: "UNIQUE",
          columns: cols,
          referencedSchema: null,
          referencedTable: null,
          referencedColumns: [],
          onDelete: null,
          onUpdate: null,
          expression: null,
        });
      } else if (cType === "c") {
        list.push({
          name: String(row.constraint_name),
          type: "CHECK",
          columns: cols,
          referencedSchema: null,
          referencedTable: null,
          referencedColumns: [],
          onDelete: null,
          onUpdate: null,
          expression: row.definition ? String(row.definition) : null,
        });
      } else if (cType === "f" && row.target_schema && row.target_table) {
        const tgtSchema = String(row.target_schema);
        const tgtTable = String(row.target_table);
        const onDelete = mapFkAction(row.del_type ? String(row.del_type) : null);
        const onUpdate = mapFkAction(row.upd_type ? String(row.upd_type) : null);

        list.push({
          name: String(row.constraint_name),
          type: "FOREIGN KEY",
          columns: cols,
          referencedSchema: tgtSchema,
          referencedTable: tgtTable,
          referencedColumns: refCols,
          onDelete,
          onUpdate,
          expression: null,
        });

        cols.forEach((srcCol, idx) => {
          const tgtCol = refCols[idx];
          if (!tgtCol) return;
          fkLookup.set(`${key}.${srcCol}`, {
            schema: tgtSchema,
            table: tgtTable,
            column: tgtCol,
          });
          const isSingleColUnique =
            cols.length === 1 &&
            ((pkColumnsByTable.get(key)?.has(srcCol) ?? false) ||
              (uniqueColumnsByTable.get(key)?.has(srcCol) ?? false));
          relationships.push({
            constraintName: String(row.constraint_name),
            sourceSchema: srcSchema,
            sourceTable: srcTable,
            sourceColumn: srcCol,
            targetSchema: tgtSchema,
            targetTable: tgtTable,
            targetColumn: tgtCol,
            relationType: isSingleColUnique ? "one_to_one" : "one_to_many",
            onDelete,
            onUpdate,
            provenance: "verified_db",
          });
        });
      }

      constraintsByTable.set(key, list);
    }

    // Refine one_to_one detection after all PK/UNIQUE constraints have been processed
    for (const rel of relationships) {
      if (rel.relationType !== "one_to_one") {
        const key = tableKey(rel.sourceSchema, rel.sourceTable);
        const pkSet = pkColumnsByTable.get(key);
        const uqSet = uniqueColumnsByTable.get(key);
        if ((pkSet?.size === 1 && pkSet.has(rel.sourceColumn)) || uqSet?.has(rel.sourceColumn)) {
          rel.relationType = "one_to_one";
        }
      }
    }

    const indexesByTable = new Map<string, IndexNode[]>();
    for (const row of indexRows) {
      const key = tableKey(String(row.table_schema), String(row.table_name));
      const list = indexesByTable.get(key) ?? [];
      list.push({
        name: String(row.index_name),
        columns: Array.isArray(row.columns) ? row.columns.filter(Boolean).map(String) : [],
        isUnique: Boolean(row.is_unique),
        isPrimary: Boolean(row.is_primary),
        method: row.method ? String(row.method) : null,
        definition: row.definition ? String(row.definition) : null,
      });
      indexesByTable.set(key, list);
    }

    const columnsByTable = new Map<string, ColumnNode[]>();
    for (const row of columnRows) {
      const schema = String(row.table_schema);
      const table = String(row.table_name);
      const key = tableKey(schema, table);
      const colName = String(row.column_name);
      const fkRef = fkLookup.get(`${key}.${colName}`) ?? null;
      const isPrimaryKey = pkColumnsByTable.get(key)?.has(colName) ?? false;
      const isUnique = isPrimaryKey || (uniqueColumnsByTable.get(key)?.has(colName) ?? false);

      const list = columnsByTable.get(key) ?? [];
      list.push({
        name: colName,
        dataType: String(row.data_type),
        nullable: Boolean(row.is_nullable),
        defaultValue: row.column_default != null ? String(row.column_default) : null,
        ordinalPosition: Number(row.ordinal_position),
        isPrimaryKey,
        isForeignKey: Boolean(fkRef),
        isUnique,
        references: fkRef,
        comment: row.column_comment ? String(row.column_comment) : null,
        businessDescription: null,
        technicalDescription: null,
        semanticType: null,
        exampleUsage: null,
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      });
      columnsByTable.set(key, list);
    }

    const tables: TableNode[] = tableRows.map((row) => {
      const schema = String(row.table_schema);
      const name = String(row.table_name);
      const key = tableKey(schema, name);
      const rawEstimate = Number(row.row_estimate ?? 0);
      return {
        schema,
        name,
        type: normalizeTableType(String(row.table_type)),
        rowCount: Number.isFinite(rawEstimate) && rawEstimate >= 0 ? Math.floor(rawEstimate) : null,
        comment: row.table_comment ? String(row.table_comment) : null,
        businessDescription: null,
        technicalPurpose: null,
        columns: columnsByTable.get(key) ?? [],
        indexes: indexesByTable.get(key) ?? [],
        constraints: constraintsByTable.get(key) ?? [],
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      };
    });

    if (options.includePolymorphic) {
      const polyRels = await detectPostgresPolymorphicRelations(sql, tables);
      relationships.push(...polyRels);
    }

    return finalizeSnapshot(connectionId, "postgres", databaseName, tables, relationships, schemaComments, startedAt);
  } finally {
    await sql.end();
  }
}

async function detectPostgresPolymorphicRelations(
  sql: ReturnType<Awaited<ReturnType<typeof getPostgres>>>,
  tables: TableNode[]
): Promise<RelationshipEdge[]> {
  const results: RelationshipEdge[] = [];
  const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const isMatch = (tableName: string, typeValue: string) => {
    const t = normalizeName(tableName);
    const v = normalizeName(typeValue);
    if (!v) return false;
    return t === v || t === `${v}s` || t === `${v}es` || v === `${t}s` || v === `${t}es`;
  };

  for (const table of tables) {
    if (table.type !== "table") continue;
    const colNames = new Set(table.columns.map((c) => c.name));
    const typeCols = table.columns.filter((c) => c.name.endsWith("_type"));

    for (const typeCol of typeCols) {
      const prefix = typeCol.name.slice(0, -5);
      const idCol = `${prefix}_id`;
      if (!colNames.has(idCol)) continue;

      try {
        const qualifiedTable = quoteQualifiedTable(table.schema, table.name, "postgres");
        const quotedTypeCol = quoteQualifiedTable(null, typeCol.name, "postgres");
        const rows = await sql.unsafe(
          `SELECT DISTINCT ${quotedTypeCol} AS val FROM ${qualifiedTable} WHERE ${quotedTypeCol} IS NOT NULL LIMIT 25`
        );

        const matchedTargets = new Set<string>();
        for (const row of rows) {
          const val = String(row.val ?? "").trim();
          const match = tables.find((t) => isMatch(t.name, val));
          if (match) matchedTargets.add(tableKey(match.schema, match.name));
        }

        for (const targetKey of matchedTargets) {
          const target = tables.find((t) => tableKey(t.schema, t.name) === targetKey);
          if (!target) continue;
          const targetPk = target.columns.find((c) => c.isPrimaryKey)?.name ?? "id";
          results.push({
            constraintName: null,
            sourceSchema: table.schema,
            sourceTable: table.name,
            sourceColumn: idCol,
            targetSchema: target.schema,
            targetTable: target.name,
            targetColumn: targetPk,
            relationType: "polymorphic",
            onDelete: null,
            onUpdate: null,
            provenance: "ai_inferred",
          });
        }
      } catch {
        // Ignore polymorphic scan failures on inaccessible/empty tables
      }
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// MySQL Adapter
// ---------------------------------------------------------------------------
async function scanMySQL(
  connectionId: string,
  uri: string,
  startedAt: number
): Promise<DatabaseSnapshot> {
  const mysql = await getMySQL();
  const conn = await mysql.createConnection(getMySQLDriverOptions(uri, 15_000));

  try {
    const [dbRows] = (await conn.execute(`SELECT DATABASE() AS db_name`)) as [Array<{ db_name: string | null }>, unknown];
    const databaseName = dbRows[0]?.db_name ?? null;
    const activeSchema = databaseName ?? "default";

    const [tableRows] = (await conn.execute(`
      SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, TABLE_ROWS, TABLE_COMMENT
      FROM information_schema.tables
      WHERE TABLE_SCHEMA = DATABASE()
      ORDER BY TABLE_NAME;
    `)) as [Array<Record<string, unknown>>, unknown];

    const [colRows] = (await conn.execute(`
      SELECT
        TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE,
        COLUMN_DEFAULT, ORDINAL_POSITION, COLUMN_KEY, COLUMN_COMMENT
      FROM information_schema.columns
      WHERE TABLE_SCHEMA = DATABASE()
      ORDER BY TABLE_NAME, ORDINAL_POSITION;
    `)) as [Array<Record<string, unknown>>, unknown];

    const [fkRows] = (await conn.execute(`
      SELECT
        kcu.CONSTRAINT_NAME, kcu.TABLE_SCHEMA, kcu.TABLE_NAME, kcu.COLUMN_NAME,
        kcu.REFERENCED_TABLE_SCHEMA, kcu.REFERENCED_TABLE_NAME, kcu.REFERENCED_COLUMN_NAME,
        rc.DELETE_RULE, rc.UPDATE_RULE
      FROM information_schema.key_column_usage kcu
      LEFT JOIN information_schema.referential_constraints rc
        ON rc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME
       AND rc.CONSTRAINT_SCHEMA = kcu.CONSTRAINT_SCHEMA
      WHERE kcu.TABLE_SCHEMA = DATABASE()
        AND kcu.REFERENCED_TABLE_NAME IS NOT NULL
      ORDER BY kcu.TABLE_NAME, kcu.ORDINAL_POSITION;
    `)) as [Array<Record<string, unknown>>, unknown];

    const [statRows] = (await conn.execute(`
      SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, NON_UNIQUE, COLUMN_NAME, SEQ_IN_INDEX, INDEX_TYPE
      FROM information_schema.statistics
      WHERE TABLE_SCHEMA = DATABASE()
      ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX;
    `)) as [Array<Record<string, unknown>>, unknown];

    const fkLookup = new Map<string, { schema: string; table: string; column: string }>();
    const relationships: RelationshipEdge[] = [];
    const constraintsByTable = new Map<string, ConstraintNode[]>();

    for (const r of fkRows) {
      const srcSchema = String(r.TABLE_SCHEMA ?? activeSchema);
      const srcTable = String(r.TABLE_NAME);
      const srcCol = String(r.COLUMN_NAME);
      const tgtSchema = String(r.REFERENCED_TABLE_SCHEMA ?? activeSchema);
      const tgtTable = String(r.REFERENCED_TABLE_NAME);
      const tgtCol = String(r.REFERENCED_COLUMN_NAME);
      const key = tableKey(srcSchema, srcTable);

      fkLookup.set(`${key}.${srcCol}`, { schema: tgtSchema, table: tgtTable, column: tgtCol });

      relationships.push({
        constraintName: r.CONSTRAINT_NAME ? String(r.CONSTRAINT_NAME) : null,
        sourceSchema: srcSchema,
        sourceTable: srcTable,
        sourceColumn: srcCol,
        targetSchema: tgtSchema,
        targetTable: tgtTable,
        targetColumn: tgtCol,
        relationType: "one_to_many",
        onDelete: r.DELETE_RULE ? String(r.DELETE_RULE) : null,
        onUpdate: r.UPDATE_RULE ? String(r.UPDATE_RULE) : null,
        provenance: "verified_db",
      });

      const list = constraintsByTable.get(key) ?? [];
      list.push({
        name: String(r.CONSTRAINT_NAME ?? `${srcTable}_${srcCol}_fk`),
        type: "FOREIGN KEY",
        columns: [srcCol],
        referencedSchema: tgtSchema,
        referencedTable: tgtTable,
        referencedColumns: [tgtCol],
        onDelete: r.DELETE_RULE ? String(r.DELETE_RULE) : null,
        onUpdate: r.UPDATE_RULE ? String(r.UPDATE_RULE) : null,
        expression: null,
      });
      constraintsByTable.set(key, list);
    }

    const indexMap = new Map<string, Map<string, IndexNode>>();
    for (const r of statRows) {
      const key = tableKey(String(r.TABLE_SCHEMA ?? activeSchema), String(r.TABLE_NAME));
      const idxName = String(r.INDEX_NAME);
      const byName = indexMap.get(key) ?? new Map<string, IndexNode>();
      const existing = byName.get(idxName) ?? {
        name: idxName,
        columns: [],
        isUnique: Number(r.NON_UNIQUE) === 0,
        isPrimary: idxName === "PRIMARY",
        method: r.INDEX_TYPE ? String(r.INDEX_TYPE) : null,
        definition: null,
      };
      existing.columns.push(String(r.COLUMN_NAME));
      byName.set(idxName, existing);
      indexMap.set(key, byName);
    }

    const columnsByTable = new Map<string, ColumnNode[]>();
    for (const r of colRows) {
      const schema = String(r.TABLE_SCHEMA ?? activeSchema);
      const table = String(r.TABLE_NAME);
      const key = tableKey(schema, table);
      const colName = String(r.COLUMN_NAME);
      const colKey = String(r.COLUMN_KEY ?? "");
      const fkRef = fkLookup.get(`${key}.${colName}`) ?? null;

      const list = columnsByTable.get(key) ?? [];
      list.push({
        name: colName,
        dataType: String(r.COLUMN_TYPE),
        nullable: String(r.IS_NULLABLE).toUpperCase() === "YES",
        defaultValue: r.COLUMN_DEFAULT != null ? String(r.COLUMN_DEFAULT) : null,
        ordinalPosition: Number(r.ORDINAL_POSITION ?? list.length + 1),
        isPrimaryKey: colKey === "PRI",
        isForeignKey: Boolean(fkRef),
        isUnique: colKey === "PRI" || colKey === "UNI",
        references: fkRef,
        comment: r.COLUMN_COMMENT ? String(r.COLUMN_COMMENT) : null,
        businessDescription: null,
        technicalDescription: null,
        semanticType: null,
        exampleUsage: null,
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      });
      columnsByTable.set(key, list);
    }

    const tables: TableNode[] = tableRows.map((r) => {
      const schema = String(r.TABLE_SCHEMA ?? activeSchema);
      const name = String(r.TABLE_NAME);
      const key = tableKey(schema, name);
      const indexes = Array.from(indexMap.get(key)?.values() ?? []);
      const cols = columnsByTable.get(key) ?? [];
      const constraints = constraintsByTable.get(key) ?? [];
      const pkCols = cols.filter((c) => c.isPrimaryKey).map((c) => c.name);
      if (pkCols.length > 0) {
        constraints.unshift({
          name: "PRIMARY",
          type: "PRIMARY KEY",
          columns: pkCols,
          referencedSchema: null,
          referencedTable: null,
          referencedColumns: [],
          onDelete: null,
          onUpdate: null,
          expression: null,
        });
      }

      const rawRows = r.TABLE_ROWS != null ? Number(r.TABLE_ROWS) : null;
      return {
        schema,
        name,
        type: normalizeTableType(String(r.TABLE_TYPE)),
        rowCount: rawRows != null && Number.isFinite(rawRows) && rawRows >= 0 ? Math.floor(rawRows) : null,
        comment: r.TABLE_COMMENT ? String(r.TABLE_COMMENT) : null,
        businessDescription: null,
        technicalPurpose: null,
        columns: cols,
        indexes,
        constraints,
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      };
    });

    return finalizeSnapshot(connectionId, "mysql", databaseName, tables, relationships, new Map(), startedAt);
  } finally {
    await conn.end();
  }
}

// ---------------------------------------------------------------------------
// Snowflake Adapter
// ---------------------------------------------------------------------------
async function scanSnowflake(
  connectionId: string,
  uri: string,
  startedAt: number
): Promise<DatabaseSnapshot> {
  const snowflake = await getSnowflake();
  const url = new URL(uri);
  const databaseName = url.pathname.split("/")[1] || null;
  const schemaName = url.pathname.split("/")[2] || "PUBLIC";

  const connection = snowflake.createConnection({
    account: url.hostname,
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: databaseName ?? undefined,
    schema: schemaName,
    warehouse: url.searchParams.get("warehouse") || undefined,
  });

  const connect = () =>
    new Promise<void>((res, rej) => connection.connect((err) => (err ? rej(err) : res())));
  const execute = (sqlText: string) =>
    new Promise<Array<Record<string, unknown>>>((res, rej) => {
      connection.execute({
        sqlText,
        complete: (err, _stmt, rows) => (err ? rej(err) : res((rows as Array<Record<string, unknown>>) ?? [])),
      });
    });

  await connect();
  try {
    const tableRows = await execute(`
      SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, ROW_COUNT, COMMENT
      FROM INFORMATION_SCHEMA.TABLES
      WHERE TABLE_SCHEMA != 'INFORMATION_SCHEMA'
      ORDER BY TABLE_SCHEMA, TABLE_NAME
    `);
    const colRows = await execute(`
      SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, ORDINAL_POSITION, COMMENT
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA != 'INFORMATION_SCHEMA'
      ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION
    `);

    const pkMap = new Map<string, Set<string>>();
    try {
      const pkRows = await execute(`SHOW PRIMARY KEYS IN DATABASE`);
      for (const r of pkRows) {
        const key = tableKey(String(r.schema_name ?? schemaName), String(r.table_name));
        const set = pkMap.get(key) ?? new Set<string>();
        set.add(String(r.column_name));
        pkMap.set(key, set);
      }
    } catch {
      // Best-effort if role lacks SHOW PRIMARY KEYS permission
    }

    const relationships: RelationshipEdge[] = [];
    const fkLookup = new Map<string, { schema: string; table: string; column: string }>();
    try {
      const fkRows = await execute(`SHOW IMPORTED KEYS IN DATABASE`);
      for (const r of fkRows) {
        const srcSchema = String(r.fk_schema_name ?? schemaName);
        const srcTable = String(r.fk_table_name);
        const srcCol = String(r.fk_column_name);
        const tgtSchema = String(r.pk_schema_name ?? schemaName);
        const tgtTable = String(r.pk_table_name);
        const tgtCol = String(r.pk_column_name);
        fkLookup.set(`${tableKey(srcSchema, srcTable)}.${srcCol}`, {
          schema: tgtSchema,
          table: tgtTable,
          column: tgtCol,
        });
        relationships.push({
          constraintName: r.fk_name ? String(r.fk_name) : null,
          sourceSchema: srcSchema,
          sourceTable: srcTable,
          sourceColumn: srcCol,
          targetSchema: tgtSchema,
          targetTable: tgtTable,
          targetColumn: tgtCol,
          relationType: "one_to_many",
          onDelete: r.delete_rule ? String(r.delete_rule) : null,
          onUpdate: r.update_rule ? String(r.update_rule) : null,
          provenance: "verified_db",
        });
      }
    } catch {
      // Best-effort if role lacks SHOW IMPORTED KEYS permission
    }

    const columnsByTable = new Map<string, ColumnNode[]>();
    for (const r of colRows) {
      const schema = String(r.TABLE_SCHEMA ?? schemaName);
      const table = String(r.TABLE_NAME);
      const key = tableKey(schema, table);
      const colName = String(r.COLUMN_NAME);
      const fkRef = fkLookup.get(`${key}.${colName}`) ?? null;
      const isPrimaryKey = pkMap.get(key)?.has(colName) ?? false;

      const list = columnsByTable.get(key) ?? [];
      list.push({
        name: colName,
        dataType: String(r.DATA_TYPE),
        nullable: String(r.IS_NULLABLE).toUpperCase() === "YES",
        defaultValue: r.COLUMN_DEFAULT != null ? String(r.COLUMN_DEFAULT) : null,
        ordinalPosition: Number(r.ORDINAL_POSITION ?? list.length + 1),
        isPrimaryKey,
        isForeignKey: Boolean(fkRef),
        isUnique: isPrimaryKey,
        references: fkRef,
        comment: r.COMMENT ? String(r.COMMENT) : null,
        businessDescription: null,
        technicalDescription: null,
        semanticType: null,
        exampleUsage: null,
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      });
      columnsByTable.set(key, list);
    }

    const tables: TableNode[] = tableRows.map((r) => {
      const schema = String(r.TABLE_SCHEMA ?? schemaName);
      const name = String(r.TABLE_NAME);
      const key = tableKey(schema, name);
      const rawRows = r.ROW_COUNT != null ? Number(r.ROW_COUNT) : null;
      return {
        schema,
        name,
        type: normalizeTableType(String(r.TABLE_TYPE)),
        rowCount: rawRows != null && Number.isFinite(rawRows) && rawRows >= 0 ? Math.floor(rawRows) : null,
        comment: r.COMMENT ? String(r.COMMENT) : null,
        businessDescription: null,
        technicalPurpose: null,
        columns: columnsByTable.get(key) ?? [],
        indexes: [],
        constraints: [],
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      };
    });

    return finalizeSnapshot(connectionId, "snowflake", databaseName, tables, relationships, new Map(), startedAt);
  } finally {
    await new Promise<void>((resolve) => connection.destroy(() => resolve()));
  }
}

/**
 * Unified entry point to introspect any supported database into a validated
 * canonical DatabaseSnapshot (v1.0.0).
 */
export async function scanDatabase(
  connectionId: string,
  uri: string,
  options: ScanOptions = {}
): Promise<ScanResult> {
  const startedAt = Date.now();
  const trimmed = uri?.trim();
  if (!trimmed) {
    return { success: false, error: "Connection string is required." };
  }

  const dialect = detectDialect(trimmed);
  if (!dialect) {
    return { success: false, error: "Unsupported database dialect. Supported: PostgreSQL, MySQL, Snowflake." };
  }

  try {
    let snapshot: DatabaseSnapshot;
    if (dialect === "postgres") {
      snapshot = await scanPostgres(connectionId, trimmed, options, startedAt);
    } else if (dialect === "mysql") {
      snapshot = await scanMySQL(connectionId, trimmed, startedAt);
    } else {
      snapshot = await scanSnowflake(connectionId, trimmed, startedAt);
    }
    return { success: true, snapshot };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: `${dialect} scan failed: ${message}` };
  }
}

/**
 * Adapts a canonical DatabaseSnapshot into the legacy flat `{ schema, counts }` format
 * so existing UI views keep working while migrating to the intelligence layer.
 */
export function snapshotToLegacyMetadata(snapshot: DatabaseSnapshot) {
  const schema = snapshot.tables.flatMap((t) =>
    t.columns.map((c) => ({
      table_schema: t.schema,
      table_name: t.name,
      column_name: c.name,
      data_type: c.dataType,
      is_nullable: c.nullable ? "YES" : "NO",
      column_default: c.defaultValue,
      is_primary_key: c.isPrimaryKey,
      is_foreign_key: c.isForeignKey,
      foreign_table_name: c.references?.table ?? null,
      foreign_column_name: c.references?.column ?? null,
      comment: c.comment,
    }))
  );

  const counts = snapshot.tables.map((t) => ({
    table_schema: t.schema,
    table_name: t.name,
    row_count: t.rowCount ?? 0,
  }));

  const relations = snapshot.relationships.map((r) => ({
    source_schema: r.sourceSchema,
    source_table: r.sourceTable,
    source_column: r.sourceColumn,
    target_schema: r.targetSchema,
    target_table: r.targetTable,
    target_column: r.targetColumn,
    relation_type: r.relationType,
    constraint_name: r.constraintName,
  }));

  return { schema, counts, relations };
}
