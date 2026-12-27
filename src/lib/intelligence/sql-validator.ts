import {
  DEFAULT_ROW_LIMIT,
  enforceRowLimit,
  extractReferencedTables,
  validateReadOnlySql,
} from "../security/sql-safety";
import type { DatabaseSnapshot, DbDialect } from "./types";

export type SchemaValidatedSqlResult = {
  valid: boolean;
  safeSql: string;
  dialect: DbDialect;
  statementType?: string;
  referencedTables: string[];
  unknownTables: string[];
  errors: string[];
  warnings: string[];
};

/**
 * Validates AI- or user-generated SQL for:
 * 1. Read-only single-statement safety
 * 2. Table existence against the canonical DatabaseSnapshot (catches hallucinations)
 * 3. Automatic LIMIT clamping
 */
export function validateSqlAgainstSnapshot(
  sql: string,
  snapshot: DatabaseSnapshot | null,
  dialect: DbDialect = snapshot?.dialect ?? "postgres",
  maxRows: number = DEFAULT_ROW_LIMIT
): SchemaValidatedSqlResult {
  const safety = validateReadOnlySql(sql, dialect);
  if (!safety.valid) {
    return {
      valid: false,
      safeSql: sql,
      dialect,
      statementType: safety.statementType,
      referencedTables: [],
      unknownTables: [],
      errors: [safety.reason ?? "Query failed safety validation."],
      warnings: safety.warnings,
    };
  }

  const referencedTables = extractReferencedTables(safety.normalizedSql);
  const unknownTables: string[] = [];

  if (snapshot && snapshot.tables.length > 0 && safety.statementType !== "SHOW" && safety.statementType !== "DESCRIBE") {
    const knownNames = new Set<string>();
    for (const t of snapshot.tables) {
      knownNames.add(t.name.toLowerCase());
      knownNames.add(`${t.schema}.${t.name}`.toLowerCase());
    }
    for (const ref of referencedTables) {
      const lower = ref.toLowerCase();
      const shortName = lower.includes(".") ? lower.split(".").pop()! : lower;
      // Ignore standard metadata catalog schemas
      if (lower.startsWith("information_schema.") || lower.startsWith("pg_catalog.")) {
        continue;
      }
      if (!knownNames.has(lower) && !knownNames.has(shortName)) {
        unknownTables.push(ref);
      }
    }
  }

  const errors: string[] = [];
  if (unknownTables.length > 0) {
    errors.push(
      `Referenced table(s) not found in the connected schema: ${unknownTables.join(", ")}.`
    );
  }

  const safeSql = enforceRowLimit(safety.normalizedSql, maxRows, dialect);
  return {
    valid: errors.length === 0,
    safeSql,
    dialect,
    statementType: safety.statementType,
    referencedTables,
    unknownTables,
    errors,
    warnings: safety.warnings,
  };
}
