"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import { connections } from "@/src/db/schema";
import {
  buildQualifiedCreateTableDdl,
  inferSpreadsheetSchema,
  parseSpreadsheetFile,
  sanitizeSqlIdentifier,
  type InferredSqlType,
  type ParsedSheet,
} from "@/src/lib/connectors/excel-csv";
import {
  getCurrentSessionUserId,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { encryptCredential, fingerprintCredential } from "@/src/lib/security/credentials";
import { getMySQLDriverOptions, getPostgresDriverOptions } from "@/src/lib/security/network";
import { quoteIdentifier, quoteQualifiedTable } from "@/src/lib/security/sql-safety";
import { detectDialect, scanDatabase } from "@/src/lib/intelligence/scanner";
import { persistCanonicalSnapshot } from "@/src/lib/intelligence/persistence";
import { generateDictionaryForConnection } from "@/src/lib/intelligence/dictionary";
import { indexKnowledgeForConnection } from "@/src/lib/intelligence/retrieval";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import type { DatabaseSnapshot, RelationshipEdge } from "@/src/lib/intelligence/types";
import { buildGraphForInference } from "./graphBuilder";
import { getOrGenerateBusinessReport } from "./rag";
import {
  connectAndInitializeDatabase,
  connectFromSqlSchemaAction,
  type OnboardingStepStatus,
} from "./onboarding";
import { scanAndPersistConnection } from "./metadata";
import { applyRbacSetupForConnection, type RbacSetupInput } from "./rbac";

const getPostgres = async () => (await import("postgres")).default;
const getMySQL = async () => (await import("mysql2/promise")).default;

export type SpreadsheetFilePayload = {
  fileName: string;
  fileBase64: string;
};

export type ExcelImportInput = {
  files?: SpreadsheetFilePayload[];
  fileName?: string;
  fileBase64?: string;
  includedTableNames?: string[];
  tableNameOverrides?: Record<string, string>;
  targetMode: "hosted_workspace" | "existing_db" | "schema_only";
  targetConnectionId?: string;
  customDbUri?: string;
  connectionName?: string;
  autoEnrichAi?: boolean;
  rbac?: RbacSetupInput;
};

export type ImportedSheetSummary = {
  sheetName: string;
  tableName: string;
  rowCount: number;
  columnCount: number;
  csv: string;
};

export type ExcelImportResult =
  | {
      success: true;
      connectionId: string;
      message: string;
      sheets: ImportedSheetSummary[];
      joinSecret?: string | null;
      steps?: OnboardingStepStatus[];
    }
  | {
      success: false;
      error: string;
    };

function coerceCellValue(raw: string, sqlType: InferredSqlType): unknown {
  const trimmed = raw.trim();
  if (!trimmed || /^(null|na|n\/a|none)$/i.test(trimmed)) return null;
  if (sqlType === "INTEGER") {
    const n = Number(trimmed);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (sqlType === "NUMERIC") {
    const n = Number(trimmed.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  if (sqlType === "BOOLEAN") {
    if (/^(true|yes|1)$/i.test(trimmed)) return true;
    if (/^(false|no|0)$/i.test(trimmed)) return false;
    return null;
  }
  return trimmed;
}

function mergeInferredRelationshipsIntoSnapshot(
  snapshot: DatabaseSnapshot,
  inferred: ReturnType<typeof inferSpreadsheetSchema>,
  defaultSchema: string
): DatabaseSnapshot {
  const existingRelKeys = new Set(
    snapshot.relationships.map(
      (r) => `${r.sourceTable}.${r.sourceColumn}->${r.targetTable}.${r.targetColumn}`.toLowerCase()
    )
  );

  const extraRels: RelationshipEdge[] = [];
  for (const r of inferred.relationships) {
    const k = `${r.sourceTable}.${r.sourceColumn}->${r.targetTable}.${r.targetColumn}`.toLowerCase();
    if (existingRelKeys.has(k)) continue;
    existingRelKeys.add(k);
    extraRels.push({
      constraintName: `inferred_fk_${r.sourceTable}_${r.sourceColumn}`,
      sourceSchema: defaultSchema,
      sourceTable: r.sourceTable,
      sourceColumn: r.sourceColumn,
      targetSchema: defaultSchema,
      targetTable: r.targetTable,
      targetColumn: r.targetColumn,
      relationType: r.relationType,
      onDelete: null,
      onUpdate: null,
      provenance: "ai_inferred",
    });
  }

  const allRels = [...snapshot.relationships, ...extraRels];
  const relBySrcCol = new Map<string, RelationshipEdge>();
  for (const rel of allRels) {
    relBySrcCol.set(`${rel.sourceTable}.${rel.sourceColumn}`.toLowerCase(), rel);
  }

  const tables = snapshot.tables.map((t) => {
    const inferredPk = inferred.primaryKeys[t.name] ?? null;
    return {
      ...t,
      columns: t.columns.map((c) => {
        const rel = relBySrcCol.get(`${t.name}.${c.name}`.toLowerCase());
        return {
          ...c,
          isPrimaryKey: c.isPrimaryKey || (inferredPk === c.name),
          isForeignKey: c.isForeignKey || Boolean(rel),
          references:
            c.references ??
            (rel
              ? {
                  schema: rel.targetSchema,
                  table: rel.targetTable,
                  column: rel.targetColumn,
                }
              : null),
        };
      }),
    };
  });

  return {
    ...snapshot,
    tables,
    relationships: allRels,
    stats: {
      ...snapshot.stats,
      relationshipCount: allRels.length,
    },
  };
}

export async function importSpreadsheetAction(
  input: ExcelImportInput
): Promise<ExcelImportResult> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) {
      return { success: false, error: "Please sign in before importing spreadsheets." };
    }

    const rawFiles: SpreadsheetFilePayload[] =
      input.files && input.files.length > 0
        ? input.files
        : input.fileName && input.fileBase64
          ? [{ fileName: input.fileName, fileBase64: input.fileBase64 }]
          : [];

    if (rawFiles.length === 0) {
      return { success: false, error: "Please upload at least one .xlsx, .csv, or .tsv file." };
    }

    const allSheets: ParsedSheet[] = [];
    const usedTableNames = new Set<string>();

    for (const f of rawFiles) {
      const base64Clean = f.fileBase64.includes(",")
        ? f.fileBase64.split(",")[1]
        : f.fileBase64;
      const bytes = new Uint8Array(Buffer.from(base64Clean, "base64"));
      const parsed = await parseSpreadsheetFile(f.fileName, bytes);

      for (const sh of parsed) {
        const requestedName =
          input.tableNameOverrides?.[sh.tableName] ??
          input.tableNameOverrides?.[`${f.fileName}::${sh.sheetName}`] ??
          sh.tableName;
        let uniqueName = sanitizeSqlIdentifier(requestedName, "imported_table");
        if (usedTableNames.has(uniqueName)) {
          let n = 2;
          while (usedTableNames.has(`${uniqueName}_${n}`)) n++;
          uniqueName = `${uniqueName}_${n}`;
        }
        usedTableNames.add(uniqueName);
        if (
          input.includedTableNames &&
          input.includedTableNames.length > 0 &&
          !input.includedTableNames.includes(sh.tableName) &&
          !input.includedTableNames.includes(uniqueName) &&
          !input.includedTableNames.includes(`${f.fileName}::${sh.sheetName}`)
        ) {
          continue;
        }
        allSheets.push({
          ...sh,
          tableName: uniqueName,
        });
      }
    }

    if (allSheets.length === 0) {
      return {
        success: false,
        error: "No non-empty worksheets or rows were found in the uploaded file(s).",
      };
    }

    const inferred = inferSpreadsheetSchema(allSheets);
    const sheetSummaries: ImportedSheetSummary[] = allSheets.map((s) => ({
      sheetName: s.sheetName,
      tableName: s.tableName,
      rowCount: s.rows.length,
      columnCount: s.columns.length,
      csv: s.csv,
    }));

    const primaryFileName = rawFiles[0].fileName.replace(/\.[^.]+$/, "");
    const displayName =
      input.connectionName?.trim() || primaryFileName || "Spreadsheet Database";

    // -------------------------------------------------------------------------
    // Mode 1: Schema-Only offline connection
    // -------------------------------------------------------------------------
    if (input.targetMode === "schema_only") {
      const combinedDdl = allSheets
        .map((s) =>
          buildQualifiedCreateTableDdl(s, null, "postgres", inferred.primaryKeys[s.tableName])
        )
        .join("\n\n");
      const res = await connectFromSqlSchemaAction({
        name: displayName,
        ddl: combinedDdl,
        dialect: "postgres",
        autoEnrichAi: input.autoEnrichAi ?? true,
        rbac: input.rbac,
      });
      if (!res.success) {
        return { success: false, error: res.error };
      }
      return {
        success: true,
        connectionId: res.connectionId,
        message: `Converted ${allSheets.length} sheet(s) to CSV and registered schema in DataLens.`,
        sheets: sheetSummaries,
        joinSecret: res.joinSecret ?? null,
        steps: res.steps,
      };
    }

    // -------------------------------------------------------------------------
    // Mode 2: Standalone Hosted CSV/Excel Workspace (full SQL/Lineage/AI/Quality)
    // -------------------------------------------------------------------------
    if (input.targetMode === "hosted_workspace") {
      const appDbUrl = process.env.DATABASE_URL?.trim();
      if (!appDbUrl) {
        return {
          success: false,
          error: "DATABASE_URL is not configured on the server for hosted spreadsheet workspaces.",
        };
      }

      const connectionId = crypto.randomUUID();
      const hostedSchema = `ds_${connectionId.replace(/-/g, "").slice(0, 10)}`;
      const steps: OnboardingStepStatus[] = [];

      const postgres = await getPostgres();
      const sqlConn = postgres(appDbUrl, getPostgresDriverOptions(appDbUrl, 20));
      try {
        const qSchema = quoteIdentifier(hostedSchema, "postgres");
        await sqlConn.begin(async (tx) => {
          await tx.unsafe(`CREATE SCHEMA IF NOT EXISTS ${qSchema}`);

          for (const sheet of allSheets) {
            const ddl = buildQualifiedCreateTableDdl(
              sheet,
              hostedSchema,
              "postgres",
              inferred.primaryKeys[sheet.tableName]
            );
            await tx.unsafe(ddl);

            if (sheet.rows.length === 0) continue;
            const qTable = quoteQualifiedTable(hostedSchema, sheet.tableName, "postgres");
            const qCols = sheet.columns
              .map((c) => quoteIdentifier(c.name, "postgres"))
              .join(", ");

            const batchSize = 200;
            for (let i = 0; i < sheet.rows.length; i += batchSize) {
              const batch = sheet.rows.slice(i, i + batchSize);
              const params: unknown[] = [];
              const rowPlaceholders: string[] = [];

              for (const row of batch) {
                const phs: string[] = [];
                sheet.columns.forEach((col, colIdx) => {
                  params.push(coerceCellValue(row[colIdx] ?? "", col.sqlType));
                  phs.push(`$${params.length}`);
                });
                rowPlaceholders.push(`(${phs.join(", ")})`);
              }

              await tx.unsafe(
                `INSERT INTO ${qTable} (${qCols}) VALUES ${rowPlaceholders.join(", ")}`,
                params as any[]
              );
            }
          }

          // Best-effort real Postgres FK constraints via SAVEPOINT so dirty CSV rows never abort import
          for (let idx = 0; idx < inferred.relationships.length; idx++) {
            const rel = inferred.relationships[idx];
            const sp = `sp_fk_${idx}`;
            try {
              await tx.unsafe(`SAVEPOINT ${sp}`);
              const srcT = quoteQualifiedTable(hostedSchema, rel.sourceTable, "postgres");
              const tgtT = quoteQualifiedTable(hostedSchema, rel.targetTable, "postgres");
              const srcC = quoteIdentifier(rel.sourceColumn, "postgres");
              const tgtC = quoteIdentifier(rel.targetColumn, "postgres");
              const fkName = quoteIdentifier(
                `fk_${rel.sourceTable}_${rel.sourceColumn}`.slice(0, 60),
                "postgres"
              );
              await tx.unsafe(
                `ALTER TABLE ${srcT} ADD CONSTRAINT ${fkName} FOREIGN KEY (${srcC}) REFERENCES ${tgtT} (${tgtC})`
              );
              await tx.unsafe(`RELEASE SAVEPOINT ${sp}`);
            } catch {
              await tx.unsafe(`ROLLBACK TO SAVEPOINT ${sp}`).catch(() => {});
            }
          }
        });
      } finally {
        await sqlConn.end();
      }

      // Register connection in vault
      const virtualUri = `hosted-csv://${hostedSchema}`;
      await db.insert(connections).values({
        id: connectionId,
        userId,
        name: displayName,
        provider: "spreadsheet",
        environment: "hosted_csv",
        tableUri: encryptCredential(virtualUri),
        uriFingerprint: fingerprintCredential(`${virtualUri}:${connectionId}`),
        description: `Hosted CSV/Excel database (${allSheets.length} table(s) in schema ${hostedSchema}).`,
      });

      // Apply RBAC if enabled
      let joinSecret: string | null = null;
      if (input.rbac?.enabled) {
        const rbacRes = await applyRbacSetupForConnection(connectionId, userId, input.rbac);
        if (rbacRes.success) joinSecret = rbacRes.joinSecret ?? null;
      }

      steps.push({
        step: "vault",
        status: "ok",
        detail: `Created isolated spreadsheet database (${allSheets.length} table(s), ${sheetSummaries.reduce((a, s) => a + s.rowCount, 0).toLocaleString()} rows).`,
      });

      // Scan isolated schema & merge inferred CSV relationships
      const scanRes = await scanDatabase(connectionId, appDbUrl, {
        schemas: [hostedSchema],
        includePolymorphic: true,
      });
      if (!scanRes.success) {
        return { success: false, error: scanRes.error };
      }

      const enrichedSnapshot = mergeInferredRelationshipsIntoSnapshot(
        scanRes.snapshot,
        inferred,
        hostedSchema
      );
      steps.push({
        step: "scan",
        status: "ok",
        detail: `Scanned ${enrichedSnapshot.stats.tableCount} table(s), ${enrichedSnapshot.stats.columnCount} column(s), ${enrichedSnapshot.stats.relationshipCount} relationship(s).`,
      });

      const persistRes = await persistCanonicalSnapshot(connectionId, enrichedSnapshot);
      steps.push({
        step: "persist",
        status: "ok",
        detail: `Saved canonical snapshot v${persistRes.version}.`,
      });

      try {
        const graphRes = await buildGraphForInference(connectionId);
        steps.push({
          step: "graph",
          status: graphRes.success ? "ok" : "warning",
          detail: graphRes.success
            ? graphRes.message ?? "Lineage & Knowledge Graph synced."
            : `Graph sync skipped: ${graphRes.error}`,
        });
      } catch (e: unknown) {
        steps.push({
          step: "graph",
          status: "warning",
          detail: `Graph sync skipped: ${e instanceof Error ? e.message : String(e)}`,
        });
      }

      if (input.autoEnrichAi !== false) {
        try {
          const dictRes = await generateDictionaryForConnection(connectionId);
          steps.push({
            step: "dictionary",
            status: dictRes.success ? "ok" : "warning",
            detail: dictRes.success
              ? `Documented ${dictRes.generatedCount} table(s) (zero row data sent to AI).`
              : `Dictionary skipped: ${dictRes.error}`,
          });
        } catch (e: unknown) {
          steps.push({
            step: "dictionary",
            status: "warning",
            detail: `Dictionary skipped: ${e instanceof Error ? e.message : String(e)}`,
          });
        }
      } else {
        steps.push({ step: "dictionary", status: "skipped", detail: "Skipped by user preference." });
      }

      try {
        const repRes = await getOrGenerateBusinessReport(connectionId, userId);
        steps.push({
          step: "quality",
          status: repRes.success ? "ok" : "warning",
          detail: repRes.success
            ? `Health Score: ${repRes.data?.healthScore ?? "—"}% (Grade ${repRes.data?.grade ?? "—"}).`
            : `Quality check skipped: ${repRes.error}`,
        });
      } catch {
        steps.push({ step: "quality", status: "warning", detail: "Quality audit skipped." });
      }

      if (input.autoEnrichAi !== false) {
        try {
          const idxRes = await indexKnowledgeForConnection(connectionId);
          steps.push({
            step: "index",
            status: idxRes.success ? "ok" : "warning",
            detail: idxRes.success
              ? `Indexed ${idxRes.indexedCount} metadata documents for Hybrid RAG Chat.`
              : `Vector indexing skipped: ${idxRes.error}`,
          });
        } catch {
          steps.push({ step: "index", status: "warning", detail: "Vector indexing skipped." });
        }
      } else {
        steps.push({ step: "index", status: "skipped", detail: "Skipped by user preference." });
      }

      revalidatePath("/dashboard");
      revalidatePath(`/dashboard/tables/${connectionId}`);

      const totalRows = sheetSummaries.reduce((acc, s) => acc + s.rowCount, 0);
      return {
        success: true,
        connectionId,
        message: `Converted ${allSheets.length} sheet(s) to CSV and built full DataLens workspace (${totalRows.toLocaleString()} rows).`,
        sheets: sheetSummaries,
        joinSecret,
        steps,
      };
    }

    // -------------------------------------------------------------------------
    // Mode 3: Import converted CSV rows into an existing PostgreSQL or MySQL DB
    // -------------------------------------------------------------------------
    let targetUri = input.customDbUri?.trim() || "";
    let existingConnectionId: string | null = null;

    if (!targetUri && input.targetConnectionId) {
      const resolved = await resolveAuthorizedConnection(input.targetConnectionId, userId);
      if (
        !resolved ||
        resolved.isDemo ||
        resolved.hostedSchema ||
        resolved.uri.startsWith("schema-upload://") ||
        resolved.uri.startsWith("local-bridge://")
      ) {
        return {
          success: false,
          error: "Please select a live PostgreSQL or MySQL connection or provide a DB URI.",
        };
      }
      targetUri = resolved.uri;
      existingConnectionId = resolved.id;
    }

    if (!targetUri) {
      return {
        success: false,
        error: "Select a target database connection or enter a PostgreSQL/MySQL URI.",
      };
    }

    const dialect = detectDialect(targetUri);
    if (dialect !== "postgres" && dialect !== "mysql") {
      return {
        success: false,
        error: "Direct table import currently supports PostgreSQL and MySQL connections.",
      };
    }

    if (dialect === "postgres") {
      const postgres = await getPostgres();
      const sqlConn = postgres(targetUri, getPostgresDriverOptions(targetUri, 15));
      try {
        await sqlConn.begin(async (tx) => {
          for (const sheet of allSheets) {
            await tx.unsafe(
              buildQualifiedCreateTableDdl(sheet, null, "postgres", inferred.primaryKeys[sheet.tableName])
            );
            if (sheet.rows.length === 0) continue;

            const qTable = quoteIdentifier(sheet.tableName, "postgres");
            const qCols = sheet.columns
              .map((c) => quoteIdentifier(c.name, "postgres"))
              .join(", ");

            const batchSize = 200;
            for (let i = 0; i < sheet.rows.length; i += batchSize) {
              const batch = sheet.rows.slice(i, i + batchSize);
              const params: unknown[] = [];
              const rowPlaceholders: string[] = [];

              for (const row of batch) {
                const phs: string[] = [];
                sheet.columns.forEach((col, colIdx) => {
                  params.push(coerceCellValue(row[colIdx] ?? "", col.sqlType));
                  phs.push(`$${params.length}`);
                });
                rowPlaceholders.push(`(${phs.join(", ")})`);
              }

              await tx.unsafe(
                `INSERT INTO ${qTable} (${qCols}) VALUES ${rowPlaceholders.join(", ")}`,
                params as any[]
              );
            }
          }
        });
      } finally {
        await sqlConn.end();
      }
    } else {
      const mysql = await getMySQL();
      const conn = await mysql.createConnection(getMySQLDriverOptions(targetUri, 15_000));
      try {
        await conn.beginTransaction();
        for (const sheet of allSheets) {
          await conn.execute(
            buildQualifiedCreateTableDdl(sheet, null, "mysql", inferred.primaryKeys[sheet.tableName])
          );
          if (sheet.rows.length === 0) continue;

          const qTable = quoteIdentifier(sheet.tableName, "mysql");
          const qCols = sheet.columns
            .map((c) => quoteIdentifier(c.name, "mysql"))
            .join(", ");

          const batchSize = 200;
          for (let i = 0; i < sheet.rows.length; i += batchSize) {
            const batch = sheet.rows.slice(i, i + batchSize);
            const params: unknown[] = [];
            const rowPlaceholders: string[] = [];

            for (const row of batch) {
              const phs: string[] = [];
              sheet.columns.forEach((col, colIdx) => {
                params.push(coerceCellValue(row[colIdx] ?? "", col.sqlType));
                phs.push("?");
              });
              rowPlaceholders.push(`(${phs.join(", ")})`);
            }

            await conn.execute(
              `INSERT INTO ${qTable} (${qCols}) VALUES ${rowPlaceholders.join(", ")}`,
              params as any[]
            );
          }
        }
        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        throw err;
      } finally {
        await conn.end();
      }
    }

    let finalConnId = existingConnectionId;
    let joinSecret: string | null = null;
    if (existingConnectionId) {
      await scanAndPersistConnection(existingConnectionId);
      await buildGraphForInference(existingConnectionId).catch(() => {});
      if (input.autoEnrichAi !== false) {
        await generateDictionaryForConnection(existingConnectionId).catch(() => {});
        await indexKnowledgeForConnection(existingConnectionId).catch(() => {});
      }
    } else {
      const reg = await connectAndInitializeDatabase({
        name: displayName,
        uri: targetUri,
        provider: dialect === "postgres" ? "postgresql" : "mysql",
        autoEnrichAi: input.autoEnrichAi ?? true,
        syncMode: "refresh",
        rbac: input.rbac,
      });
      if (!reg.success) {
        return { success: false, error: reg.error };
      }
      finalConnId = reg.connectionId;
      joinSecret = reg.joinSecret ?? null;
    }

    const totalRows = sheetSummaries.reduce((acc, s) => acc + s.rowCount, 0);
    return {
      success: true,
      connectionId: finalConnId!,
      message: `Converted ${allSheets.length} sheet(s) to CSV and imported ${totalRows.toLocaleString()} row(s) into ${dialect.toUpperCase()}.`,
      sheets: sheetSummaries,
      joinSecret,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}
