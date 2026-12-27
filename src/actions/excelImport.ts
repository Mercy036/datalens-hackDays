"use server";

import {
  parseSpreadsheetFile,
  type InferredSqlType,
} from "@/src/lib/connectors/excel-csv";
import {
  getCurrentSessionUserId,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { getMySQLDriverOptions, getPostgresDriverOptions } from "@/src/lib/security/network";
import { quoteIdentifier } from "@/src/lib/security/sql-safety";
import { detectDialect } from "@/src/lib/intelligence/scanner";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import {
  connectAndInitializeDatabase,
  connectFromSqlSchemaAction,
} from "./onboarding";
import { scanAndPersistConnection } from "./metadata";

const getPostgres = async () => (await import("postgres")).default;
const getMySQL = async () => (await import("mysql2/promise")).default;

export type ExcelImportInput = {
  fileName: string;
  fileBase64: string;
  targetMode: "existing_db" | "schema_only";
  targetConnectionId?: string;
  customDbUri?: string;
  connectionName?: string;
  autoEnrichAi?: boolean;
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

export async function importSpreadsheetAction(
  input: ExcelImportInput
): Promise<ExcelImportResult> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) {
      return { success: false, error: "Please sign in before importing spreadsheets." };
    }

    if (!input.fileName?.trim() || !input.fileBase64?.trim()) {
      return { success: false, error: "Spreadsheet file content is required." };
    }

    const base64Clean = input.fileBase64.includes(",")
      ? input.fileBase64.split(",")[1]
      : input.fileBase64;
    const bytes = new Uint8Array(Buffer.from(base64Clean, "base64"));

    const sheets = await parseSpreadsheetFile(input.fileName, bytes);
    if (sheets.length === 0) {
      return {
        success: false,
        error: "No non-empty worksheets or rows were found in the uploaded file.",
      };
    }

    const sheetSummaries: ImportedSheetSummary[] = sheets.map((s) => ({
      sheetName: s.sheetName,
      tableName: s.tableName,
      rowCount: s.rows.length,
      columnCount: s.columns.length,
      csv: s.csv,
    }));

    // Mode A: Offline schema-only registration in DataLens
    if (input.targetMode === "schema_only") {
      const combinedDdl = sheets.map((s) => s.ddlPostgres).join("\n\n");
      const res = await connectFromSqlSchemaAction({
        name:
          input.connectionName?.trim() ||
          input.fileName.replace(/\.[^.]+$/, "") ||
          "Spreadsheet Import",
        ddl: combinedDdl,
        dialect: "postgres",
        autoEnrichAi: input.autoEnrichAi ?? true,
      });
      if (!res.success) {
        return { success: false, error: res.error };
      }
      return {
        success: true,
        connectionId: res.connectionId,
        message: `Converted ${sheets.length} sheet(s) to CSV and registered schema in DataLens.`,
        sheets: sheetSummaries,
      };
    }

    // Mode B: Import converted CSV rows directly into PostgreSQL or MySQL
    let targetUri = input.customDbUri?.trim() || "";
    let existingConnectionId: string | null = null;

    if (!targetUri && input.targetConnectionId) {
      const resolved = await resolveAuthorizedConnection(input.targetConnectionId, userId);
      if (!resolved || resolved.isDemo || resolved.uri.startsWith("offline-ddl://")) {
        return {
          success: false,
          error: "Please select a live PostgreSQL or MySQL connection (not demo/offline) or provide a DB URI.",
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
          for (const sheet of sheets) {
            await tx.unsafe(sheet.ddlPostgres);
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
        for (const sheet of sheets) {
          await conn.execute(sheet.ddlMysql);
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

    // Re-scan or register connection in DataLens so new tables appear everywhere immediately
    let finalConnId = existingConnectionId;
    if (existingConnectionId) {
      await scanAndPersistConnection(existingConnectionId);
    } else {
      const reg = await connectAndInitializeDatabase({
        name:
          input.connectionName?.trim() ||
          `${input.fileName.replace(/\.[^.]+$/, "")} (${dialect})`,
        uri: targetUri,
        provider: dialect === "postgres" ? "postgresql" : "mysql",
        autoEnrichAi: input.autoEnrichAi ?? true,
        syncMode: "refresh",
      });
      if (!reg.success) {
        return { success: false, error: reg.error };
      }
      finalConnId = reg.connectionId;
    }

    const totalRows = sheetSummaries.reduce((acc, s) => acc + s.rowCount, 0);
    return {
      success: true,
      connectionId: finalConnId!,
      message: `Converted ${sheets.length} sheet(s) to CSV and imported ${totalRows.toLocaleString()} row(s) into ${dialect.toUpperCase()}.`,
      sheets: sheetSummaries,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}
