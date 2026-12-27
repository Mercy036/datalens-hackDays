import { type DatabaseSnapshot, tableKey } from "./types";

export type QualitySeverity = "critical" | "warning" | "info";

export type DeterministicFinding = {
  ruleCode:
    | "MISSING_PRIMARY_KEY"
    | "UNINDEXED_FOREIGN_KEY"
    | "DUPLICATE_INDEX"
    | "REDUNDANT_INDEX"
    | "ISOLATED_TABLE"
    | "SENSITIVE_COLUMN_REVIEW"
    | "NAMING_INCONSISTENCY"
    | "MISSING_DOCUMENTATION"
    | "WIDE_TABLE";
  severity: QualitySeverity;
  schemaName: string;
  tableName: string;
  columnName: string | null;
  title: string;
  evidence: Record<string, unknown>;
  remediation: string;
};

export type QualityReportSummary = {
  healthScore: number;
  grade: "A" | "B" | "C" | "D" | "F";
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  piiColumnCount: number;
  isolatedTables: string[];
  findings: DeterministicFinding[];
};

const PII_KEYWORDS = [
  "email",
  "phone",
  "mobile",
  "ssn",
  "social_security",
  "password",
  "passwd",
  "secret",
  "token",
  "api_key",
  "card_number",
  "credit_card",
  "cvv",
  "iban",
  "passport",
  "dob",
  "birth_date",
  "address",
];

function isSnakeCase(name: string): boolean {
  return /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(name);
}

function isCamelCase(name: string): boolean {
  return /^[a-z][a-zA-Z0-9]*$/.test(name) && /[A-Z]/.test(name);
}

/**
 * Deterministic structural data quality analyzer grounded exclusively in
 * verified canonical metadata. Zero LLM hallucination.
 */
export function analyzeSchemaQuality(snapshot: DatabaseSnapshot): QualityReportSummary {
  const findings: DeterministicFinding[] = [];
  const connectedTables = new Set<string>();

  for (const r of snapshot.relationships) {
    connectedTables.add(tableKey(r.sourceSchema, r.sourceTable));
    connectedTables.add(tableKey(r.targetSchema, r.targetTable));
  }

  let piiColumnCount = 0;
  const isolatedTables: string[] = [];

  for (const table of snapshot.tables) {
    const tKey = tableKey(table.schema, table.name);
    const isPhysicalTable = table.type === "table";

    // 1. Missing primary key on base tables
    const pkCols = table.columns.filter((c) => c.isPrimaryKey);
    if (isPhysicalTable && pkCols.length === 0) {
      findings.push({
        ruleCode: "MISSING_PRIMARY_KEY",
        severity: "critical",
        schemaName: table.schema,
        tableName: table.name,
        columnName: null,
        title: `Table "${tKey}" has no primary key`,
        evidence: { tableType: table.type, columnCount: table.columns.length },
        remediation: `Define a PRIMARY KEY constraint on "${tKey}" to guarantee row uniqueness and safe joins/replication.`,
      });
    }

    // 2. Unindexed foreign key columns
    const leadingIndexedCols = new Set(
      table.indexes.filter((idx) => idx.columns.length > 0).map((idx) => idx.columns[0].toLowerCase())
    );
    for (const col of table.columns) {
      if (col.isForeignKey && isPhysicalTable && !leadingIndexedCols.has(col.name.toLowerCase())) {
        findings.push({
          ruleCode: "UNINDEXED_FOREIGN_KEY",
          severity: "warning",
          schemaName: table.schema,
          tableName: table.name,
          columnName: col.name,
          title: `Foreign key "${tKey}.${col.name}" is not the leading column of any index`,
          evidence: {
            references: col.references
              ? `${col.references.schema}.${col.references.table}.${col.references.column}`
              : null,
            existingIndexes: table.indexes.map((i) => i.name),
          },
          remediation: `Add an index on "${tKey}"("${col.name}") to speed up joins and parent-row deletions.`,
        });
      }
    }

    // 3. Duplicate & redundant indexes
    const idxSignatures = new Map<string, string>();
    for (const idx of table.indexes) {
      const sig = idx.columns.map((c) => c.toLowerCase()).join(",");
      if (!sig) continue;
      const existing = idxSignatures.get(sig);
      if (existing) {
        findings.push({
          ruleCode: "DUPLICATE_INDEX",
          severity: "warning",
          schemaName: table.schema,
          tableName: table.name,
          columnName: null,
          title: `Duplicate index "${idx.name}" matches "${existing}" on (${idx.columns.join(", ")})`,
          evidence: { indexA: existing, indexB: idx.name, columns: idx.columns },
          remediation: `Review and drop the redundant index to save storage and write overhead.`,
        });
      } else {
        idxSignatures.set(sig, idx.name);
      }
    }

    for (const a of table.indexes) {
      if (a.isPrimary || a.isUnique || a.columns.length === 0) continue;
      const aCols = a.columns.map((c) => c.toLowerCase());
      const covering = table.indexes.find((b) => {
        if (b.name === a.name || b.columns.length <= a.columns.length) return false;
        return aCols.every((col, i) => b.columns[i]?.toLowerCase() === col);
      });
      if (covering) {
        findings.push({
          ruleCode: "REDUNDANT_INDEX",
          severity: "info",
          schemaName: table.schema,
          tableName: table.name,
          columnName: null,
          title: `Index "${a.name}" (${a.columns.join(", ")}) is a prefix of "${covering.name}"`,
          evidence: { redundantIndex: a.name, coveringIndex: covering.name },
          remediation: `Verify query plans before dropping "${a.name}"; composite index "${covering.name}" already covers leading lookups.`,
        });
      }
    }

    // 4. Isolated tables (no FK links at all)
    if (isPhysicalTable && snapshot.tables.length > 1 && !connectedTables.has(tKey)) {
      isolatedTables.push(tKey);
      findings.push({
        ruleCode: "ISOLATED_TABLE",
        severity: "info",
        schemaName: table.schema,
        tableName: table.name,
        columnName: null,
        title: `Table "${tKey}" has no declared foreign key relationships`,
        evidence: { incomingFks: 0, outgoingFks: 0 },
        remediation: `Confirm whether "${tKey}" is intentionally standalone or add missing FOREIGN KEY constraints.`,
      });
    }

    // 5. Sensitive / PII column review
    for (const col of table.columns) {
      const lower = col.name.toLowerCase();
      const matched = PII_KEYWORDS.find((kw) => lower.includes(kw));
      if (matched) {
        piiColumnCount++;
        findings.push({
          ruleCode: "SENSITIVE_COLUMN_REVIEW",
          severity: "warning",
          schemaName: table.schema,
          tableName: table.name,
          columnName: col.name,
          title: `Potential sensitive column "${tKey}.${col.name}" (matched "${matched}")`,
          evidence: { matchedKeyword: matched, dataType: col.dataType, nullable: col.nullable },
          remediation: `Apply least-privilege access, encryption/masking policies, and avoid exposing raw values to external tools or AI.`,
        });
      }
    }

    // 6. Naming convention inconsistency within a table
    const snakeCount = table.columns.filter((c) => isSnakeCase(c.name)).length;
    const camelCount = table.columns.filter((c) => isCamelCase(c.name)).length;
    if (snakeCount > 0 && camelCount > 0) {
      findings.push({
        ruleCode: "NAMING_INCONSISTENCY",
        severity: "info",
        schemaName: table.schema,
        tableName: table.name,
        columnName: null,
        title: `Mixed column naming styles in "${tKey}" (${snakeCount} snake_case, ${camelCount} camelCase)`,
        evidence: { snakeCount, camelCount },
        remediation: `Standardize column naming across the schema to simplify SQL generation and onboarding.`,
      });
    }

    // 7. Wide table review
    if (table.columns.length > 30) {
      findings.push({
        ruleCode: "WIDE_TABLE",
        severity: "info",
        schemaName: table.schema,
        tableName: table.name,
        columnName: null,
        title: `Wide table "${tKey}" has ${table.columns.length} columns`,
        evidence: { columnCount: table.columns.length },
        remediation: `Consider normalizing repeating column groups or splitting rarely accessed fields.`,
      });
    }

    // 8. Missing documentation
    if (!table.businessDescription && !table.comment) {
      findings.push({
        ruleCode: "MISSING_DOCUMENTATION",
        severity: "info",
        schemaName: table.schema,
        tableName: table.name,
        columnName: null,
        title: `Table "${tKey}" lacks a business description or DB comment`,
        evidence: { hasComment: false, hasDescription: false },
        remediation: `Run metadata-only AI enrichment or add a User Confirmed description in the Data Dictionary.`,
      });
    }
  }

  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;

  const rawScore = 100 - criticalCount * 10 - warningCount * 3 - infoCount * 0.5;
  const healthScore = Number(Math.max(0, Math.min(100, rawScore)).toFixed(1));

  let grade: QualityReportSummary["grade"] = "F";
  if (healthScore >= 90) grade = "A";
  else if (healthScore >= 80) grade = "B";
  else if (healthScore >= 70) grade = "C";
  else if (healthScore >= 60) grade = "D";

  return {
    healthScore,
    grade,
    criticalCount,
    warningCount,
    infoCount,
    piiColumnCount,
    isolatedTables,
    findings,
  };
}
