import {
  quoteIdentifier,
  quoteQualifiedTable,
} from "@/src/lib/security/sql-safety";
import {
  detectDialect,
  scanDatabase,
  snapshotToLegacyMetadata,
} from "@/src/lib/intelligence/scanner";
import { getPostgresDriverOptions } from "@/src/lib/security/network";

// Server-only internal module (intentionally NO "use server" directive).
// Callers MUST authorize the connection via resolveAuthorizedConnection() first.

const getPostgres = async () => (await import("postgres")).default;
const getMySQL = async () => (await import("mysql2/promise")).default;

export function splitSchemaAndTable(rawName: string): { schema: string | null; table: string } {
  const cleaned = rawName.trim();
  const dotIdx = cleaned.indexOf(".");
  if (dotIdx > 0 && dotIdx < cleaned.length - 1) {
    return {
      schema: cleaned.slice(0, dotIdx).replace(/^["`]|["`]$/g, ""),
      table: cleaned.slice(dotIdx + 1).replace(/^["`]|["`]$/g, ""),
    };
  }
  return { schema: null, table: cleaned.replace(/^["`]|["`]$/g, "") };
}

export async function resolvePostgresTarget(
  sqlConn: ReturnType<Awaited<ReturnType<typeof getPostgres>>>,
  rawTableName: string,
  preferredSchema?: string | null
): Promise<{ schema: string; table: string; quoted: string }> {
  const parsed = splitSchemaAndTable(rawTableName);
  const targetSchema = parsed.schema ?? (preferredSchema?.trim() || null);
  if (targetSchema) {
    return {
      schema: targetSchema,
      table: parsed.table,
      quoted: quoteQualifiedTable(targetSchema, parsed.table, "postgres"),
    };
  }

  try {
    const rows = await sqlConn`
      SELECT n.nspname AS schema_name, c.relname AS table_name
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'v', 'm')
        AND n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
        AND (c.relname = ${parsed.table} OR LOWER(c.relname) = LOWER(${parsed.table}))
      ORDER BY (c.relname = ${parsed.table}) DESC, (n.nspname = 'public') DESC, n.nspname ASC
      LIMIT 1;
    `;
    if (rows.length > 0) {
      const schema = String(rows[0].schema_name);
      const table = String(rows[0].table_name);
      return {
        schema,
        table,
        quoted: quoteQualifiedTable(schema, table, "postgres"),
      };
    }
  } catch {
    // Fall back to unqualified quoting below
  }

  return {
    schema: "public",
    table: parsed.table,
    quoted: quoteIdentifier(parsed.table, "postgres"),
  };
}

export async function getDatabaseMetadata(connectionString: string, schemas?: string[]) {
  const uri = connectionString?.trim();
  if (!uri) return { success: false as const, error: "Connection string is required." };

  const result = await scanDatabase("ad-hoc", uri, { includePolymorphic: false, schemas });
  if (!result.success) {
    return { success: false as const, error: result.error };
  }

  const { schema, counts } = snapshotToLegacyMetadata(result.snapshot);
  return { success: true as const, data: { schema, counts, snapshot: result.snapshot } };
}

export async function getDatabaseRelations(uri: string, schemas?: string[]) {
  const trimmed = uri?.trim();
  if (!trimmed) return { success: false as const, error: "Connection string is required." };

  const result = await scanDatabase("ad-hoc", trimmed, { includePolymorphic: true, schemas });
  if (!result.success) {
    return { success: false as const, error: result.error };
  }

  const { schema, relations } = snapshotToLegacyMetadata(result.snapshot);
  return { success: true as const, data: { schema, relations, snapshot: result.snapshot } };
}

export async function getTableDetails(
  connectionString: string,
  tableName: string,
  preferredSchema?: string | null
) {
  const postgres = await getPostgres();
  const sqlConnection = postgres(connectionString, getPostgresDriverOptions(connectionString, 10));
  try {
    const target = await resolvePostgresTarget(sqlConnection, tableName, preferredSchema);
    const columns = await sqlConnection`
      SELECT column_name as name, data_type as type, is_nullable, column_default
      FROM information_schema.columns 
      WHERE table_name = ${target.table} AND table_schema = ${target.schema}
      ORDER BY ordinal_position;
    `;
    return { success: true, data: columns };
  } catch (error: any) {
    return { success: false, error: error.message };
  } finally {
    await sqlConnection.end();
  }
}

export async function getSingleTableDetails(
  connectionString: string,
  tableName: string,
  preferredSchema?: string | null
) {
  const dialect = detectDialect(connectionString) ?? "postgres";
  if (dialect !== "postgres") {
    const scan = await scanDatabase("ad-hoc", connectionString);
    if (!scan.success) return { success: false, error: scan.error };
    const parsed = splitSchemaAndTable(tableName);
    const table = scan.snapshot.tables.find(
      (t) =>
        t.name === parsed.table &&
        (!parsed.schema || t.schema === parsed.schema)
    );
    if (!table) return { success: false, error: `Table "${tableName}" not found.` };
    return {
      success: true,
      data: table.columns.map((c) => ({
        table_name: table.name,
        name: c.name,
        type: c.dataType,
        is_nullable: c.nullable ? "YES" : "NO",
        column_default: c.defaultValue,
        is_primary_key: c.isPrimaryKey,
        is_foreign_key: c.isForeignKey,
        foreign_table_name: c.references?.table ?? null,
        foreign_column_name: c.references?.column ?? null,
      })),
    };
  }

  const postgres = await getPostgres();
  const sqlConnection = postgres(connectionString, getPostgresDriverOptions(connectionString, 10));
  try {
    const target = await resolvePostgresTarget(sqlConnection, tableName, preferredSchema);
    const columns = await sqlConnection`
      SELECT 
          c.table_name, 
          c.column_name as name, 
          c.data_type as type,
          c.is_nullable,
          c.column_default,
          CASE WHEN pk.column_name IS NOT NULL THEN true ELSE false END AS is_primary_key,
          CASE WHEN fk.column_name IS NOT NULL THEN true ELSE false END AS is_foreign_key,
          fk.foreign_table_name,
          fk.foreign_column_name
      FROM information_schema.columns c
      LEFT JOIN (
          SELECT kcu.table_name, kcu.column_name
          FROM information_schema.table_constraints tco
          JOIN information_schema.key_column_usage kcu 
            ON kcu.constraint_name = tco.constraint_name 
           AND kcu.constraint_schema = tco.constraint_schema
          WHERE tco.constraint_type = 'PRIMARY KEY' AND tco.table_schema = ${target.schema}
      ) pk ON c.table_name = pk.table_name AND c.column_name = pk.column_name
      LEFT JOIN (
           SELECT
              tc.table_name, kcu.column_name,
              ccu.table_name AS foreign_table_name,
              ccu.column_name AS foreign_column_name
          FROM information_schema.table_constraints AS tc
          JOIN information_schema.key_column_usage AS kcu
            ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
          JOIN information_schema.constraint_column_usage AS ccu
            ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
          WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = ${target.schema}
      ) fk ON c.table_name = fk.table_name AND c.column_name = fk.column_name
      WHERE c.table_name = ${target.table} AND c.table_schema = ${target.schema}
      ORDER BY c.ordinal_position;
    `;
    return { success: true, data: columns };
  } catch (error: any) {
    return { success: false, error: error.message };
  } finally {
    await sqlConnection.end();
  }
}

export async function getTableRows(
  connectionString: string,
  tableName: string,
  page = 1,
  pageSize = 50,
  preferredSchema?: string | null
) {
  const safePage = Math.max(1, Math.floor(Number(page) || 1));
  const safePageSize = Math.max(1, Math.min(200, Math.floor(Number(pageSize) || 50)));
  const offset = (safePage - 1) * safePageSize;
  const dialect = detectDialect(connectionString) ?? "postgres";

  if (dialect === "mysql") {
    const mysql = await getMySQL();
    let connection;
    try {
      connection = await mysql.createConnection({ uri: connectionString, connectTimeout: 10_000 });
      const parsed = splitSchemaAndTable(tableName);
      const quoted = quoteQualifiedTable(parsed.schema, parsed.table, "mysql");
      const [rows]: any = await connection.execute(
        `SELECT * FROM ${quoted} LIMIT ? OFFSET ?`,
        [safePageSize, offset]
      );
      return { success: true, data: JSON.parse(JSON.stringify(rows)) };
    } catch (error: any) {
      return { success: false, error: error.message };
    } finally {
      if (connection) await connection.end();
    }
  }

  const postgres = await getPostgres();
  const sqlConnection = postgres(connectionString, getPostgresDriverOptions(connectionString, 10));
  try {
    const target = await resolvePostgresTarget(sqlConnection, tableName, preferredSchema);
    const data = await sqlConnection.unsafe(
      `SELECT * FROM ${target.quoted} LIMIT $1 OFFSET $2`,
      [safePageSize, offset]
    );
    return { success: true, data: JSON.parse(JSON.stringify(data)) };
  } catch (error: any) {
    return { success: false, error: error.message };
  } finally {
    await sqlConnection.end();
  }
}

export async function getTableQuality(
  connectionString: string,
  tableName: string,
  columns: any[]
) {
  const postgres = await getPostgres();
  const sqlConn = postgres(connectionString, { max: 1, connect_timeout: 10 });

  try {
    const safeCols = columns.filter((col) => col && (col.column_name || col.name));
    if (safeCols.length === 0) {
      return { success: false, error: "No columns provided for quality audit." };
    }

    const projections = safeCols
      .map((col) => {
        const name = String(col.column_name || col.name);
        const quotedCol = quoteIdentifier(name, "postgres");
        const countAlias = quoteIdentifier(`${name}_count`, "postgres");
        const uniqueAlias = quoteIdentifier(`${name}_unique`, "postgres");
        const avgAlias = quoteIdentifier(`${name}_avg`, "postgres");
        const type = String(col.data_type || col.type || "").toLowerCase();
        const isNumeric = [
          "integer",
          "numeric",
          "real",
          "double precision",
          "bigint",
          "decimal",
          "smallint",
        ].some((t) => type.includes(t));

        return `
        COUNT(${quotedCol}) as ${countAlias},
        COUNT(DISTINCT ${quotedCol}) as ${uniqueAlias}
        ${isNumeric ? `, AVG(${quotedCol})::float as ${avgAlias}` : ""}
      `;
      })
      .join(", ");

    const preferredSchema = safeCols[0]?.table_schema ? String(safeCols[0].table_schema) : null;
    const target = await resolvePostgresTarget(sqlConn, tableName, preferredSchema);
    const [stats] = await sqlConn.unsafe(
      `SELECT COUNT(*) as total_rows, ${projections} FROM ${target.quoted}`
    );

    const metrics = safeCols.map((col) => {
      const name = String(col.column_name || col.name);
      const countVal = Number(stats[`${name}_count`]);
      const total = Number(stats.total_rows);

      return {
        column: name,
        type: col.data_type || col.type,
        completeness: total > 0 ? (countVal / total) * 100 : 0,
        uniqueness: total > 0 ? (Number(stats[`${name}_unique`]) / total) * 100 : 0,
        avg: stats[`${name}_avg`] ?? null,
      };
    });

    return { success: true, data: { totalRows: stats.total_rows, metrics } };
  } catch (e: any) {
    return { success: false, error: e.message };
  } finally {
    await sqlConn.end();
  }
}
