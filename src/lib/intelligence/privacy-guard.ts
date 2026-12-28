export { assertNoRowLevelData } from "./ai";

/**
 * Transparent documentation of exactly what metadata/aggregates may reach each external provider.
 * Note: DataLens enforces Zero-Row Privacy + optional small-group suppression. It does NOT claim
 * formal differential privacy.
 */
export const PROVIDER_PRIVACY_POLICY = {
  gemini: {
    permitted: [
      "Schema names, table/view names, column names, data types, PK/FK constraints, indexes, DB comments",
      "Estimated row counts (catalog statistics only)",
      "Deterministic quality findings & user-approved glossary definitions",
      "Per-chart aggregate summary numbers (min, max, sum, avg, trend %, pointCount) for Ask-this-Chart",
    ],
    prohibited: [
      "Raw database rows or sample records",
      "Database credentials or connection URIs",
      "Sensitive column values (emails, phones, tokens, passwords, SSNs)",
    ],
  },
  mixedbread: {
    permitted: [
      "Structured schema/table/column/relationship/glossary/quality documentation strings for 1024-dim embeddings",
    ],
    prohibited: [
      "Raw database rows, query results, or connection credentials",
    ],
  },
  pgvector: {
    permitted: [
      "1024-dim vectors of metadata documentation documents inside knowledge_embeddings",
    ],
    prohibited: [
      "Raw customer rows or permanent query result dumps",
    ],
  },
  groq: {
    permitted: [
      "Metadata-only schema context for legacy/fallback chat and report flows",
    ],
    prohibited: [
      "Raw database rows, sample values, or credentials",
    ],
  },
} as const;

/**
 * Scrubs connection-URI passwords, API keys, and bearer tokens from error messages and logs.
 */
export function redactSecretsFromText(input: string): string {
  if (!input) return "";
  return input
    // Redact user:password@ inside any URI scheme
    .replace(/([a-zA-Z][a-zA-Z0-9+.-]*:\/\/)([^:@\s]+):([^@\s]+)@/g, "$1***:***@")
    // Redact common API key formats
    .replace(/\b(AIza[0-9A-Za-z_-]{20,})\b/g, "[REDACTED_API_KEY]")
    .replace(/\b(sk-[0-9A-Za-z_-]{16,})\b/g, "[REDACTED_API_KEY]")
    .replace(/\b(gsk_[0-9A-Za-z_-]{16,})\b/g, "[REDACTED_API_KEY]")
    .replace(/\b(mxb_[0-9A-Za-z_-]{16,})\b/g, "[REDACTED_API_KEY]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED_TOKEN]");
}

/**
 * Converts a database/Drizzle error into a concise, UI-safe message.
 * Never leaks raw `params:` (such as 1024-dim embedding vectors), connection URIs,
 * API keys, or giant SQL statements to client UIs.
 */
export function formatSafeDatabaseError(err: unknown, maxLength = 240): string {
  const anyErr = err as {
    message?: unknown;
    cause?: { message?: unknown; code?: unknown };
  } | null;
  const causeMsg =
    anyErr && typeof anyErr.cause?.message === "string" ? anyErr.cause.message.trim() : "";
  const rawMsg =
    err instanceof Error
      ? err.message
      : typeof anyErr?.message === "string"
        ? anyErr.message
        : String(err ?? "Unknown database error");

  let base = causeMsg || rawMsg;

  // Strip Drizzle query `params: [...]` tail if it ever appears without a separate cause
  const paramsIdx = base.search(/\s+params:\s*/i);
  if (paramsIdx !== -1) {
    base = base.slice(0, paramsIdx).trim();
  }

  // If we only have a giant `Failed query: insert into ... values (...)` without a cause, keep verb + target
  if (!causeMsg && /^Failed query:\s*/i.test(base) && base.length > maxLength) {
    const match = base.match(/^Failed query:\s*([a-z]+\s+(?:into\s+|from\s+)?["`\w.]+)/i);
    base = match ? `Database query failed (${match[1]}).` : "Database query failed.";
  }

  // Attach Postgres SQLSTATE code when available and informative
  const code = typeof anyErr?.cause?.code === "string" ? anyErr.cause.code : "";
  if (code && causeMsg && !base.includes(code)) {
    base = `${base} (code ${code})`;
  }

  const scrubbed = redactSecretsFromText(base).replace(/\s+/g, " ").trim();
  if (!scrubbed) return "Database operation failed.";
  return scrubbed.length > maxLength ? `${scrubbed.slice(0, maxLength - 1).trimEnd()}…` : scrubbed;
}

/**
 * Aggregate disclosure protection: suppresses rows whose group count falls below `minGroupSize`
 * (replaces count with null and marks `suppressed: true`).
 * Explicitly NOT formal differential privacy — deterministic small-group suppression only.
 */
export function suppressSmallGroups<T extends Record<string, unknown>>(
  rows: T[],
  countKey: string,
  minGroupSize = 5
): { rows: T[]; suppressedCount: number } {
  const safeMin = Math.max(1, Math.floor(minGroupSize));
  let suppressedCount = 0;

  const filtered = rows.map((row) => {
    const raw = row[countKey];
    const num = typeof raw === "number" ? raw : Number(raw);
    if (Number.isFinite(num) && num > 0 && num < safeMin) {
      suppressedCount++;
      return { ...row, [countKey]: null, _suppressed: true };
    }
    return row;
  });

  return { rows: filtered, suppressedCount };
}
