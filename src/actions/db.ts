"use server";

import { db } from "../db";
import { auditLogs, connectionRoles, connections, workspaceMembers } from "../db/schema";
import { revalidatePath } from "next/cache";
import { eq, and, sql, count, ne, inArray } from "drizzle-orm";
import {
  decryptCredential,
  encryptCredential,
  fingerprintCredential,
  redactUri,
} from "@/src/lib/security/credentials";
import {
  resolveAuthorizedConnection,
  toSafeConnectionDTO,
  type SafeConnectionDTO,
} from "@/src/lib/security/connections";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  type SidebarFeatureKey,
} from "@/src/lib/security/rbac";
import { ensureRbacSchema } from "@/src/lib/security/rbac-schema";
import {
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_ROW_LIMIT,
  enforceRowLimit,
  quoteIdentifier,
  quoteQualifiedTable,
  validateHostedSchemaSql,
  validateReadOnlySql,
} from "@/src/lib/security/sql-safety";
import {
  detectDialect,
  scanDatabase,
  snapshotToLegacyMetadata,
} from "@/src/lib/intelligence/scanner";
import { loadStoredSnapshot } from "@/src/lib/intelligence/persistence";
import {
  classifyConnectionEnvironment,
  getMySQLDriverOptions,
  getPostgresDriverOptions,
} from "@/src/lib/security/network";

// --- Lazy Loader Helpers (Prevents Client-Side Bundle Errors) ---
const getPostgres = async () => (await import("postgres")).default;
const getMySQL = async () => (await import("mysql2/promise")).default;
const getSnowflake = async () => (await import("snowflake-sdk")).default;

function splitSchemaAndTable(rawName: string): { schema: string | null; table: string } {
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

async function resolvePostgresTarget(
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

async function recordAuditLog(entry: {
  userId?: string | null;
  connectionId?: string | null;
  action: string;
  status: "success" | "blocked" | "error";
  details?: Record<string, unknown>;
  durationMs?: number;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: entry.userId ?? null,
      connectionId: entry.connectionId ?? null,
      action: entry.action,
      status: entry.status,
      details: entry.details ?? null,
      durationMs: entry.durationMs ?? null,
    });
  } catch {
    // Best-effort until audit_logs migration is applied in all environments
  }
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

// --- Safe connectionId-scoped Server Actions (never expose URIs to clients) ---

export async function getConnectionMetadataAction(connectionId: string) {
  const resolved = await resolveAuthorizedConnection(connectionId);
  if (!resolved) {
    return { success: false as const, error: "Unauthorized or connection not found." };
  }
  if (resolved.uri.startsWith("schema-upload://") || resolved.uri.startsWith("local-bridge://")) {
    const stored = await loadStoredSnapshot(resolved.id);
    if (!stored) return { success: false as const, error: "No stored schema metadata found." };
    const { schema, counts } = snapshotToLegacyMetadata(stored);
    return { success: true as const, data: { schema, counts, snapshot: stored } };
  }
  return getDatabaseMetadata(
    resolved.uri,
    resolved.hostedSchema ? [resolved.hostedSchema] : undefined
  );
}

export async function getConnectionRelationsAction(connectionId: string) {
  const resolved = await resolveAuthorizedConnection(connectionId);
  if (!resolved) {
    return { success: false as const, error: "Unauthorized or connection not found." };
  }
  if (resolved.uri.startsWith("schema-upload://") || resolved.uri.startsWith("local-bridge://")) {
    const stored = await loadStoredSnapshot(resolved.id);
    if (!stored) return { success: false as const, error: "No stored schema metadata found." };
    const { schema, relations } = snapshotToLegacyMetadata(stored);
    return { success: true as const, data: { schema, relations, snapshot: stored } };
  }

  const liveRes = await getDatabaseRelations(
    resolved.uri,
    resolved.hostedSchema ? [resolved.hostedSchema] : undefined
  );
  if (!liveRes.success) return liveRes;

  // Merge any inferred relationships stored in canonical snapshot (e.g. CSV/Excel inferred FKs)
  if (!resolved.isDemo) {
    try {
      const stored = await loadStoredSnapshot(resolved.id);
      if (stored && stored.relationships.length > 0) {
        const existingKeys = new Set(
          liveRes.data.relations.map(
            (r) => `${r.source_table}.${r.source_column}->${r.target_table}.${r.target_column}`.toLowerCase()
          )
        );
        const mergedRels = [...liveRes.data.relations];
        for (const sr of stored.relationships) {
          const k = `${sr.sourceTable}.${sr.sourceColumn}->${sr.targetTable}.${sr.targetColumn}`.toLowerCase();
          if (!existingKeys.has(k)) {
            existingKeys.add(k);
            mergedRels.push({
              source_schema: sr.sourceSchema,
              source_table: sr.sourceTable,
              source_column: sr.sourceColumn,
              target_schema: sr.targetSchema,
              target_table: sr.targetTable,
              target_column: sr.targetColumn,
              relation_type: sr.relationType,
              constraint_name: sr.constraintName,
            });
          }
        }
        return {
          success: true as const,
          data: { ...liveRes.data, relations: mergedRels },
        };
      }
    } catch {
      // Non-fatal
    }
  }
  return liveRes;
}

export async function getConnectionTableDetailsAction(
  connectionId: string,
  tableName: string
) {
  const resolved = await resolveAuthorizedConnection(connectionId);
  if (!resolved) {
    return { success: false, error: "Unauthorized or connection not found." };
  }
  return getSingleTableDetails(resolved.uri, tableName, resolved.hostedSchema);
}

export async function getConnectionTableRowsAction(
  connectionId: string,
  tableName: string,
  page = 1,
  pageSize = 50
) {
  const resolved = await resolveAuthorizedConnection(connectionId);
  if (!resolved) {
    return { success: false, error: "Unauthorized or connection not found." };
  }
  return getTableRows(resolved.uri, tableName, page, pageSize, resolved.hostedSchema);
}

export async function getConnectionTableQualityAction(
  connectionId: string,
  tableName: string,
  columns: any[]
) {
  const resolved = await resolveAuthorizedConnection(connectionId);
  if (!resolved) {
    return { success: false, error: "Unauthorized or connection not found." };
  }
  const hintedCols = resolved.hostedSchema
    ? columns.map((c) => ({ ...c, table_schema: c?.table_schema ?? resolved.hostedSchema }))
    : columns;
  return getTableQuality(resolved.uri, tableName, hintedCols);
}

export async function getTableDetails(connectionString: string, tableName: string) {
  const postgres = await getPostgres();
  const sqlConnection = postgres(connectionString, getPostgresDriverOptions(connectionString, 10));
  try {
    const target = await resolvePostgresTarget(sqlConnection, tableName);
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

export const getDbInventory = async () => {
  try {
    const tables = await db.execute(
      sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const columns = await db.execute(
      sql`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name`
    );
    return { tables: tables.rows, columns: columns.rows };
  } catch {
    throw new Error("Failed to fetch schema");
  }
};

export const getConnectionStringById = async (id: string, userId: string) => {
  try {
    const [conn] = await db
      .select({ tableUri: connections.tableUri })
      .from(connections)
      .where(and(eq(connections.id, id), eq(connections.userId, userId)))
      .limit(1);
    return conn?.tableUri ? decryptCredential(conn.tableUri) : null;
  } catch {
    return null;
  }
};

export const getSchemaDocumentation = async (connectionId: string, userId: string) => {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId, userId);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const { schemaKnowledge } = await import("../db/schema");
    const docs = await db
      .select({
        tableName: schemaKnowledge.entityName,
        content: schemaKnowledge.markdownContent,
        updatedAt: schemaKnowledge.updatedAt,
      })
      .from(schemaKnowledge)
      .where(eq(schemaKnowledge.connectionId, connectionId))
      .orderBy(schemaKnowledge.entityName);

    return { success: true, data: docs };
  } catch (error: any) {
    console.error("Failed to fetch schema documentation:", error);
    return { success: false, error: error.message };
  }
};

export const saveConnection = async (values: {
  userId: string;
  name: string;
  provider: string;
  uri: string;
}) => {
  try {
    const trimmedUri = values.uri.trim();
    const fingerprint = fingerprintCredential(trimmedUri);

    const existingConns = await db
      .select({ id: connections.id, tableUri: connections.tableUri, uriFingerprint: connections.uriFingerprint })
      .from(connections)
      .where(eq(connections.userId, values.userId));

    const match = existingConns.find((c) => {
      if (c.uriFingerprint && c.uriFingerprint === fingerprint) return true;
      try {
        return decryptCredential(c.tableUri) === trimmedUri;
      } catch {
        return false;
      }
    });

    if (match) return { success: true, id: match.id, alreadyExists: true };

    const encryptedUri = encryptCredential(trimmedUri);
    const environment = classifyConnectionEnvironment(trimmedUri);
    const newId = crypto.randomUUID();
    await db.insert(connections).values({
      id: newId,
      userId: values.userId,
      name: values.name,
      provider: values.provider,
      environment,
      tableUri: encryptedUri,
      uriFingerprint: fingerprint,
    });

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/tables");
    return { success: true, id: newId, alreadyExists: false };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
};

/**
 * Returns safe connection DTOs (owned + joined RBAC workspaces) without exposing raw credentials.
 */
export const getUserConnections = async (
  userId: string
): Promise<{ success: boolean; data?: SafeConnectionDTO[]; error?: string }> => {
  try {
    await ensureRbacSchema();
    const ownedConns = await db
      .select()
      .from(connections)
      .where(eq(connections.userId, userId));

    const memberRows = await db
      .select()
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId));

    const ownedSet = new Set(ownedConns.map((c) => c.id));
    const sharedConnIds = Array.from(
      new Set(memberRows.map((m) => m.connectionId).filter((id) => !ownedSet.has(id)))
    );

    const sharedConns =
      sharedConnIds.length > 0
        ? await db.select().from(connections).where(inArray(connections.id, sharedConnIds))
        : [];

    const roleRows =
      sharedConnIds.length > 0
        ? await db
            .select()
            .from(connectionRoles)
            .where(inArray(connectionRoles.connectionId, sharedConnIds))
        : [];

    const validFeatures = new Set<string>(ALL_SIDEBAR_FEATURE_KEYS);
    const sharedDtos: SafeConnectionDTO[] = sharedConns.map((conn) => {
      const m = memberRows.find((r) => r.connectionId === conn.id);
      const roleName = m?.roleName || m?.role || "Member";
      const matchedRole =
        (m?.roleId ? roleRows.find((r) => r.id === m.roleId) : undefined) ??
        roleRows.find(
          (r) =>
            r.connectionId === conn.id &&
            r.name.toLowerCase() === roleName.toLowerCase()
        );
      const allowedFeatures = conn.rbacEnabled
        ? (Array.isArray(matchedRole?.allowedFeatures) ? matchedRole.allowedFeatures : []).filter(
            (f): f is SidebarFeatureKey => validFeatures.has(f)
          )
        : [...ALL_SIDEBAR_FEATURE_KEYS];

      return toSafeConnectionDTO(conn, {
        isOwner: false,
        roleName: matchedRole?.name ?? roleName,
        allowedFeatures,
      });
    });

    const ownedDtos = ownedConns.map((c) =>
      toSafeConnectionDTO(c, {
        isOwner: true,
        roleName: "Owner",
        allowedFeatures: [...ALL_SIDEBAR_FEATURE_KEYS],
      })
    );

    return { success: true, data: [...ownedDtos, ...sharedDtos] };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
};

export const getDashboardStats = async (userId: string) => {
  try {
    const connRes = await getUserConnections(userId);
    const userConns = connRes.success && connRes.data ? connRes.data : [];
    const connIds = userConns.map((c) => c.id);

    let documentedTables = 0;
    if (connIds.length > 0) {
      const { schemaKnowledge } = await import("../db/schema");
      const [result] = await db
        .select({ value: count() })
        .from(schemaKnowledge)
        .where(
          and(
            inArray(schemaKnowledge.connectionId, connIds),
            ne(schemaKnowledge.entityName, "__business_report__")
          )
        );
      documentedTables = result?.value ?? 0;
    }

    const providers = [...new Set(userConns.map((c) => c.provider))];

    return {
      success: true,
      data: {
        connections: userConns,
        connectionCount: userConns.length,
        documentedTables,
        providerCount: providers.length,
        providers,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
};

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

export async function deleteConnection(connectionId: string, userId: string) {
  try {
    const result = await db
      .delete(connections)
      .where(and(eq(connections.id, connectionId), eq(connections.userId, userId)))
      .returning({ deletedId: connections.id });
    if (result.length === 0) return { success: false, error: "Unauthorized." };
    revalidatePath("/dashboard/connections");
    revalidatePath("/dashboard/tables");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function updateConnectionName(
  connectionId: string,
  userId: string,
  newName: string
) {
  try {
    const result = await db
      .update(connections)
      .set({ name: newName, updatedAt: new Date() })
      .where(and(eq(connections.id, connectionId), eq(connections.userId, userId)))
      .returning({ updatedId: connections.id });

    if (result.length === 0)
      return { success: false, error: "Unauthorized or connection not found." };

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/tables");
    revalidatePath("/dashboard/studio");
    revalidatePath("/dashboard/impact");

    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function runCustomQuery(
  connectionId: string,
  userId: string | undefined,
  sqlText: string,
  params?: any[],
  options: { maxRows?: number; timeoutMs?: number } = {}
) {
  const startedAt = Date.now();
  try {
    const resolved = await resolveAuthorizedConnection(connectionId, userId ?? null);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    // Server-side SQL safety validation (read-only + single-statement + forbidden functions)
    const validation = validateReadOnlySql(sqlText, resolved.dialect);
    if (!validation.valid) {
      await recordAuditLog({
        userId: resolved.userId,
        connectionId: resolved.id,
        action: "query.blocked",
        status: "blocked",
        details: { reason: validation.reason, sqlPreview: sqlText.slice(0, 200) },
      });
      return { success: false, error: `Security Policy: ${validation.reason}` };
    }

    if (resolved.hostedSchema) {
      const schemaGuard = validateHostedSchemaSql(validation.normalizedSql, resolved.hostedSchema);
      if (!schemaGuard.valid) {
        return { success: false, error: `Security Policy: ${schemaGuard.reason}` };
      }
    }

    const maxRows = options.maxRows ?? DEFAULT_ROW_LIMIT;
    const timeoutMs = options.timeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
    const limitedSql = enforceRowLimit(validation.normalizedSql, maxRows, resolved.dialect);

    if (resolved.dialect === "postgres") {
      const postgres = await getPostgres();
      const sqlConnection = postgres(resolved.uri, getPostgresDriverOptions(resolved.uri, 10));
      try {
        const result = await sqlConnection.begin("read only", async (tx) => {
          await tx.unsafe(`SET LOCAL statement_timeout = ${Math.floor(timeoutMs)}`);
          if (resolved.hostedSchema) {
            await tx.unsafe(
              `SET LOCAL search_path TO ${quoteIdentifier(resolved.hostedSchema, "postgres")}`
            );
          }
          return await tx.unsafe(limitedSql, params || []);
        });
        await recordAuditLog({
          userId: resolved.userId,
          connectionId: resolved.id,
          action: "query.execute",
          status: "success",
          details: { dialect: "postgres", rowCount: result.length, sqlPreview: limitedSql.slice(0, 200) },
          durationMs: Date.now() - startedAt,
        });
        return { success: true, data: JSON.parse(JSON.stringify(result)), appliedSql: limitedSql };
      } finally {
        await sqlConnection.end();
      }
    }

    if (resolved.dialect === "mysql") {
      const mysql = await getMySQL();
      let conn;
      try {
        conn = await mysql.createConnection(getMySQLDriverOptions(resolved.uri, 10_000));
        await conn.execute(`SET SESSION MAX_EXECUTION_TIME = ${Math.floor(timeoutMs)}`).catch(() => {});
        const [rows] = await conn.execute(limitedSql, params || []);
        const data = JSON.parse(JSON.stringify(rows));
        await recordAuditLog({
          userId: resolved.userId,
          connectionId: resolved.id,
          action: "query.execute",
          status: "success",
          details: { dialect: "mysql", rowCount: Array.isArray(data) ? data.length : 0 },
          durationMs: Date.now() - startedAt,
        });
        return { success: true, data, appliedSql: limitedSql };
      } finally {
        if (conn) await conn.end();
      }
    }

    if (resolved.dialect === "snowflake") {
      const snowflake = await getSnowflake();
      const url = new URL(resolved.uri);
      const connection = snowflake.createConnection({
        account: url.hostname,
        username: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database: url.pathname.split("/")[1],
        schema: url.pathname.split("/")[2] || "PUBLIC",
        warehouse: url.searchParams.get("warehouse") || undefined,
      });
      await new Promise<void>((res, rej) => connection.connect((err) => (err ? rej(err) : res())));
      try {
        const rows = await new Promise<any[]>((res, rej) => {
          connection.execute({
            sqlText: limitedSql,
            complete: (err, _stmt, data) => (err ? rej(err) : res((data as any[]) ?? [])),
          });
        });
        await recordAuditLog({
          userId: resolved.userId,
          connectionId: resolved.id,
          action: "query.execute",
          status: "success",
          details: { dialect: "snowflake", rowCount: rows.length },
          durationMs: Date.now() - startedAt,
        });
        return { success: true, data: JSON.parse(JSON.stringify(rows)), appliedSql: limitedSql };
      } finally {
        await new Promise<void>((resolve) => connection.destroy(() => resolve()));
      }
    }

    return { success: false, error: `Unsupported dialect: ${resolved.dialect}` };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function analyzeImpactAction(query: string) {
  try {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new Error("GROQ_API_KEY is not configured on the server.");
    }

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        messages: [
          {
            role: "system",
            content:
              'Analyze the provided SQL query. Identify table relationships as a graph. Determine the \'depth\' (number of joins/hops). Provide a JSON response: { "depth": number, "relations": ["tableA -> tableB"], "impact": "description" }',
          },
          { role: "user", content: query },
        ],
        response_format: { type: "json_object" },
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error?.message || "Groq API Error");
    }

    if (data.choices && data.choices.length > 0) {
      return { success: true, data: JSON.parse(data.choices[0].message.content) };
    }

    return { success: false, error: "No analysis generated from Groq." };
  } catch (err: any) {
    console.error("Groq Analysis Failed", err);
    return { success: false, error: err.message || "Groq Analysis Failed" };
  }
}

export async function inspectConnectionSchema(
  connectionId: string,
  userId?: string,
  options: { sampleRows?: number; includeSamples?: boolean } = {}
) {
  const { sampleRows = 3, includeSamples = false } = options;
  const safeSampleRows = Math.max(0, Math.min(10, Math.floor(sampleRows)));

  try {
    const resolved = await resolveAuthorizedConnection(connectionId, userId ?? null);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const scanResult = await scanDatabase(resolved.id, resolved.uri, {
      includePolymorphic: false,
    });
    if (!scanResult.success) {
      return { success: false, error: scanResult.error };
    }

    const { snapshot } = scanResult;
    const tableDetails: Record<string, { rowCount: number; sample: any[]; columns: any[] }> = {};

    let sqlConn: ReturnType<Awaited<ReturnType<typeof getPostgres>>> | null = null;
    if (includeSamples && safeSampleRows > 0 && resolved.dialect === "postgres") {
      const postgres = await getPostgres();
      sqlConn = postgres(resolved.uri, { max: 1, connect_timeout: 10 });
    }

    try {
      for (const table of snapshot.tables) {
        let sample: any[] = [];
        if (sqlConn && includeSamples && safeSampleRows > 0) {
          try {
            const qTable = quoteQualifiedTable(table.schema, table.name, "postgres");
            sample = JSON.parse(
              JSON.stringify(await sqlConn.unsafe(`SELECT * FROM ${qTable} LIMIT $1`, [safeSampleRows]))
            );
          } catch {
            sample = [];
          }
        }
        tableDetails[table.name] = {
          rowCount: table.rowCount ?? 0,
          sample,
          columns: table.columns.map((c) => ({
            table_name: table.name,
            column_name: c.name,
            data_type: c.dataType,
            is_nullable: c.nullable ? "YES" : "NO",
            column_default: c.defaultValue,
          })),
        };
      }
    } finally {
      if (sqlConn) await sqlConn.end();
    }

    return {
      success: true,
      data: {
        connectionId: resolved.id,
        uri: redactUri(resolved.uri),
        tableCount: snapshot.tables.length,
        tables: snapshot.tables.map((t) => t.name),
        pkFkRelationships: snapshot.relationships,
        tableDetails,
        snapshot,
      },
    };
  } catch (error: any) {
    console.error("[inspectConnectionSchema] Error:", error);
    return { success: false, error: error.message };
  }
}

export async function getSampleRowsAction(
  connectionId: string,
  tableName: string,
  userId?: string,
  schemaName?: string
) {
  const resolved = await resolveAuthorizedConnection(connectionId, userId ?? null);
  if (!resolved) return { success: false, error: "Unauthorized or connection not found." };

  if (resolved.dialect === "postgres") {
    const postgres = await getPostgres();
    const sqlConnection = postgres(resolved.uri, { max: 1, connect_timeout: 10 });
    try {
      const target = await resolvePostgresTarget(
        sqlConnection,
        tableName,
        schemaName ?? resolved.hostedSchema
      );
      const data = await sqlConnection.unsafe(`SELECT * FROM ${target.quoted} LIMIT 2`);
      return { success: true, data: JSON.parse(JSON.stringify(data)) };
    } catch (error: any) {
      return { success: false, error: error.message };
    } finally {
      await sqlConnection.end();
    }
  } else if (resolved.dialect === "mysql") {
    const mysql = await getMySQL();
    let connection;
    try {
      connection = await mysql.createConnection({ uri: resolved.uri, connectTimeout: 10_000 });
      const parsed = splitSchemaAndTable(tableName);
      const quoted = quoteQualifiedTable(schemaName ?? parsed.schema, parsed.table, "mysql");
      const [rows]: any = await connection.execute(`SELECT * FROM ${quoted} LIMIT 2`);
      return { success: true, data: JSON.parse(JSON.stringify(rows)) };
    } catch (error: any) {
      return { success: false, error: error.message };
    } finally {
      if (connection) await connection.end();
    }
  } else if (resolved.dialect === "snowflake") {
    const snowflake = await getSnowflake();
    try {
      const url = new URL(resolved.uri);
      const connection = snowflake.createConnection({
        account: url.hostname,
        username: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database: url.pathname.split("/")[1],
        schema: url.pathname.split("/")[2] || "PUBLIC",
        warehouse: url.searchParams.get("warehouse") || undefined,
      });

      await new Promise<void>((res, rej) => connection.connect((err) => (err ? rej(err) : res())));
      try {
        const parsed = splitSchemaAndTable(tableName);
        const quoted = quoteQualifiedTable(schemaName ?? parsed.schema, parsed.table, "snowflake");
        const rows: any = await new Promise((res, rej) => {
          connection.execute({
            sqlText: `SELECT * FROM ${quoted} LIMIT 2`,
            complete: (err, _stmt, data) => (err ? rej(err) : res(data)),
          });
        });
        return { success: true, data: rows };
      } finally {
        await new Promise<void>((resolve) => connection.destroy(() => resolve()));
      }
    } catch (error: any) {
      return { success: false, error: error.message };
    }
  }
  return { success: false, error: "Unsupported database provider." };
}
