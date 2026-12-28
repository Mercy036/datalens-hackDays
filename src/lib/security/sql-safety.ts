import type { DbDialect } from "../intelligence/types";

export const DEFAULT_ROW_LIMIT = 100;
export const MAX_ROW_LIMIT = 1000;
export const DEFAULT_QUERY_TIMEOUT_MS = 10_000;

const ALLOWED_START_KEYWORDS = new Set([
  "SELECT",
  "WITH",
  "SHOW",
  "DESCRIBE",
  "DESC",
  "EXPLAIN",
]);

const FORBIDDEN_KEYWORDS = [
  "INSERT",
  "UPDATE",
  "DELETE",
  "DROP",
  "TRUNCATE",
  "ALTER",
  "CREATE",
  "GRANT",
  "REVOKE",
  "COPY",
  "CALL",
  "EXEC",
  "EXECUTE",
  "MERGE",
  "REPLACE",
  "UPSERT",
  "VACUUM",
  "REINDEX",
  "CLUSTER",
  "COMMENT",
  "LOCK",
  "SET",
  "RESET",
  "PREPARE",
  "DEALLOCATE",
  "DO",
  "LISTEN",
  "NOTIFY",
  "UNLISTEN",
  "LOAD",
  "ATTACH",
  "DETACH",
  "PRAGMA",
  "INTO",
] as const;

const FORBIDDEN_FUNCTIONS = [
  "pg_sleep",
  "pg_read_file",
  "pg_read_binary_file",
  "pg_write_file",
  "pg_ls_dir",
  "pg_stat_file",
  "pg_terminate_backend",
  "pg_cancel_backend",
  "dblink",
  "dblink_exec",
  "lo_import",
  "lo_export",
  "lo_unlink",
  "load_file",
  "sleep",
  "benchmark",
] as const;

export type SqlValidationResult = {
  valid: boolean;
  reason?: string;
  normalizedSql: string;
  statementType?: string;
  warnings: string[];
};

/**
 * Strips SQL single-line comments, block comments, and string literal contents
 * so keyword/statement checks cannot be fooled by obfuscation or false-positives inside strings.
 */
export function stripSqlLiteralsAndComments(
  sql: string,
  dialect: DbDialect = "postgres"
): string {
  let out = "";
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-line comment --
    if (ch === "-" && next === "-") {
      while (i < len && sql[i] !== "\n") i++;
      out += " ";
      continue;
    }

    // MySQL single-line comment #
    if (dialect === "mysql" && ch === "#") {
      while (i < len && sql[i] !== "\n") i++;
      out += " ";
      continue;
    }

    // Block comment /* ... */
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i += 2;
      out += " ";
      continue;
    }

    // Single-quoted string '...' (handle escaped '' and \')
    if (ch === "'") {
      out += "''";
      i++;
      while (i < len) {
        if (sql[i] === "\\" && i + 1 < len) {
          i += 2;
          continue;
        }
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      continue;
    }

    // Postgres dollar-quoted string $tag$...$tag$
    if (ch === "$") {
      const rest = sql.slice(i);
      const tagMatch = rest.match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const endIdx = sql.indexOf(tag, i + tag.length);
        if (endIdx !== -1) {
          out += "''";
          i = endIdx + tag.length;
          continue;
        }
      }
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Safely quotes a SQL identifier (schema, table, or column name) for the target dialect.
 * Rejects empty names, null bytes, and excessively long identifiers.
 */
export function quoteIdentifier(name: string, dialect: DbDialect = "postgres"): string {
  if (typeof name !== "string" || name.length === 0 || name.length > 256) {
    throw new Error(`Invalid SQL identifier: "${name}"`);
  }
  if (name.includes("\0")) {
    throw new Error("SQL identifier contains null byte.");
  }

  if (dialect === "mysql") {
    return `\`${name.replace(/`/g, "``")}\``;
  }
  // Postgres and Snowflake use ANSI double quotes
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Safely formats a schema-qualified table reference.
 */
export function quoteQualifiedTable(
  schema: string | null | undefined,
  table: string,
  dialect: DbDialect = "postgres"
): string {
  if (schema && schema.trim().length > 0) {
    return `${quoteIdentifier(schema.trim(), dialect)}.${quoteIdentifier(table, dialect)}`;
  }
  return quoteIdentifier(table, dialect);
}

/**
 * Validates that a SQL string is a single, read-only query without mutating keywords,
 * multi-statement injection, or dangerous side-effect functions.
 */
export function validateReadOnlySql(
  sql: string,
  dialect: DbDialect = "postgres"
): SqlValidationResult {
  const warnings: string[] = [];
  if (typeof sql !== "string" || !sql.trim()) {
    return { valid: false, reason: "SQL query is empty.", normalizedSql: "", warnings };
  }

  const trimmed = sql.trim();
  const stripped = stripSqlLiteralsAndComments(trimmed, dialect).trim();

  if (!stripped) {
    return { valid: false, reason: "SQL query contains only comments.", normalizedSql: "", warnings };
  }

  // Strip a single trailing semicolon before checking for multi-statement injection
  const withoutTrailingSemi = stripped.replace(/;\s*$/, "").trim();
  if (withoutTrailingSemi.includes(";")) {
    return {
      valid: false,
      reason: "Multiple SQL statements are not permitted.",
      normalizedSql: trimmed,
      warnings,
    };
  }

  const firstWordMatch = withoutTrailingSemi.match(/^([A-Za-z]+)/);
  const statementType = firstWordMatch?.[1]?.toUpperCase();
  if (!statementType || !ALLOWED_START_KEYWORDS.has(statementType)) {
    return {
      valid: false,
      reason: `Only read-only queries (${Array.from(ALLOWED_START_KEYWORDS).join(", ")}) are permitted. Got "${statementType ?? "UNKNOWN"}".`,
      normalizedSql: trimmed,
      statementType,
      warnings,
    };
  }

  // Check forbidden keywords as standalone tokens (not part of column names or string literals)
  for (const kw of FORBIDDEN_KEYWORDS) {
    // Allow SELECT ... INTO only if blocked; block INSERT/UPDATE/DELETE/etc. everywhere
    const regex = new RegExp(`\\b${kw}\\b`, "i");
    if (regex.test(withoutTrailingSemi)) {
      return {
        valid: false,
        reason: `Forbidden SQL keyword "${kw}" detected. Only read-only queries are allowed.`,
        normalizedSql: trimmed,
        statementType,
        warnings,
      };
    }
  }

  // Check dangerous server-side functions
  for (const fn of FORBIDDEN_FUNCTIONS) {
    const fnRegex = new RegExp(`\\b${fn}\\s*\\(`, "i");
    if (fnRegex.test(withoutTrailingSemi)) {
      return {
        valid: false,
        reason: `Forbidden function "${fn}()" is blocked for safety.`,
        normalizedSql: trimmed,
        statementType,
        warnings,
      };
    }
  }

  // Warn on SELECT * without WHERE or LIMIT on non-metadata queries
  const cleanNormalized = trimmed.replace(/;\s*$/, "").trim();
  if (dialect === "snowflake" && statementType === "SHOW") {
    warnings.push("Snowflake SHOW statements bypass row limit wrapping.");
  }

  return {
    valid: true,
    normalizedSql: cleanNormalized,
    statementType,
    warnings,
  };
}

/**
 * Enforces a maximum row limit on SELECT/WITH queries.
 * - If the query has a trailing numeric LIMIT <= maxRows, it is preserved.
 * - If the query has a LIMIT > maxRows, it is clamped down to maxRows.
 * - Otherwise, the query is safely capped with LIMIT maxRows.
 */
export function enforceRowLimit(
  sql: string,
  maxRows: number = DEFAULT_ROW_LIMIT,
  dialect: DbDialect = "postgres"
): string {
  const safeLimit = Math.max(1, Math.min(Math.floor(maxRows), MAX_ROW_LIMIT));
  const clean = sql.trim().replace(/;\s*$/, "").trim();
  const stripped = stripSqlLiteralsAndComments(clean, dialect).trim().replace(/;\s*$/, "").trim();
  const firstWord = stripped.match(/^([A-Za-z]+)/)?.[1]?.toUpperCase();

  // Do not wrap SHOW / DESCRIBE / EXPLAIN
  if (firstWord && firstWord !== "SELECT" && firstWord !== "WITH") {
    return clean;
  }

  // Check for top-level trailing LIMIT N (optionally followed by OFFSET M)
  const limitMatch = clean.match(/\bLIMIT\s+(\d+)(\s+OFFSET\s+\d+)?\s*$/i);
  if (limitMatch) {
    const existingLimit = Number.parseInt(limitMatch[1], 10);
    if (existingLimit <= safeLimit) {
      return clean;
    }
    const offsetClause = limitMatch[2] ?? "";
    return clean.slice(0, limitMatch.index) + `LIMIT ${safeLimit}${offsetClause}`;
  }

  // Postgres/MySQL/Snowflake all accept LIMIT on outer SELECT/WITH
  if (dialect === "postgres" || dialect === "mysql" || dialect === "snowflake") {
    return `${clean} LIMIT ${safeLimit}`;
  }
  return clean;
}

/**
 * Extracts probable table identifiers referenced in FROM / JOIN clauses
 * so Text-to-SQL validation can catch hallucinated table names before execution.
 */
export function extractReferencedTables(sql: string): string[] {
  const stripped = stripSqlLiteralsAndComments(sql);
  // Capture CTE names so we don't flag them as missing physical tables
  const cteNames = new Set<string>();
  const cteRegex = /\b(?:WITH|,)\s+([`"]?[A-Za-z_][A-Za-z0-9_]*[`"]?)\s+AS\s*\(/gi;
  let cteMatch: RegExpExecArray | null;
  while ((cteMatch = cteRegex.exec(stripped)) !== null) {
    cteNames.add(cteMatch[1].replace(/[`"]/g, "").toLowerCase());
  }

  const tables = new Set<string>();
  const refRegex = /\b(?:FROM|JOIN)\s+((?:[`"]?[A-Za-z_][A-Za-z0-9_]*[`"]?\.)?[`"]?[A-Za-z_][A-Za-z0-9_]*[`"]?)/gi;
  let match: RegExpExecArray | null;
  while ((match = refRegex.exec(stripped)) !== null) {
    const raw = match[1].replace(/[`"]/g, "");
    const lower = raw.toLowerCase();
    // Skip subqueries, keywords, and CTE aliases
    if (lower === "select" || lower === "lateral" || lower === "unnest" || cteNames.has(lower)) {
      continue;
    }
    tables.add(raw);
  }
  return Array.from(tables);
}

/**
 * Ensures SQL running on an isolated hosted CSV/Excel schema cannot reference
 * internal application schemas (`public`, `pg_catalog`, `information_schema`,
 * or any other tenant's `ds_*` schema).
 */
export function validateHostedSchemaSql(
  sqlText: string,
  allowedSchema: string
): { valid: boolean; reason?: string } {
  const stripped = stripSqlLiteralsAndComments(sqlText);
  const schemaRefs = stripped.matchAll(/(?:"([^"]+)"|([a-zA-Z_][a-zA-Z0-9_]*))\s*\./g);
  const allowedLower = allowedSchema.toLowerCase();

  for (const m of schemaRefs) {
    const ident = (m[1] ?? m[2] ?? "").toLowerCase();
    if (!ident) continue;
    if (
      ident === "public" ||
      ident === "pg_catalog" ||
      ident === "information_schema" ||
      ident === "pg_toast" ||
      (ident.startsWith("ds_") && ident !== allowedLower)
    ) {
      return {
        valid: false,
        reason: `Access to schema "${ident}" is not permitted on this spreadsheet workspace.`,
      };
    }
  }
  return { valid: true };
}
