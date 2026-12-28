import {
  classifyColumnSemantics,
  classifyTableSemantics,
  computeDocumentationCoverage,
} from "./semantic-core";
import type {
  DatabaseUnderstanding,
  UnderstandingAmbiguity,
  UnderstandingMetric,
  UnderstandingRelationship,
  UnderstandingRule,
  UnderstandingTable,
} from "./understanding-types";
import type { DatabaseSnapshot } from "./types";

function titleize(raw: string): string {
  return raw
    .replace(/_id$/i, "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Pure, deterministic baseline understanding extracted directly from the canonical
 * DatabaseSnapshot (zero row reads, zero hallucinations). Always runs before AI enrichment
 * so large schemas (100s of tables) stay instant, structured, and reviewable.
 */
export function buildDeterministicUnderstanding(
  snapshot: DatabaseSnapshot
): DatabaseUnderstanding {
  const coverage = computeDocumentationCoverage(snapshot);
  const topDomain = coverage.domains[0]?.name ?? "General";

  const tables: UnderstandingTable[] = snapshot.tables.map((t, idx) => {
    const profile = coverage.profiles[idx];
    const columns = t.columns.map((c) => {
      const colSem = classifyColumnSemantics(c);
      return {
        name: c.name,
        dataType: c.dataType,
        nullable: c.nullable,
        isPrimaryKey: c.isPrimaryKey,
        isForeignKey: c.isForeignKey,
        businessMeaning:
          c.businessDescription?.trim() ||
          c.comment?.trim() ||
          (c.isPrimaryKey
            ? `Unique primary identifier for ${t.name}`
            : c.isForeignKey && c.references
              ? `References ${c.references.table}.${c.references.column}`
              : colSem.semanticCategory !== "general"
                ? `Inferred ${colSem.semanticCategory.replace(/_/g, " ")} field (${c.dataType})`
                : ""),
        semanticType: colSem.semanticCategory,
        sensitivity: colSem.sensitivity,
        customNotes: "",
        confidence: c.isApproved ? 1 : colSem.confidence,
        verified: Boolean(c.isApproved),
      };
    });

    return {
      key: `${t.schema}.${t.name}`,
      schema: t.schema,
      name: t.name,
      domain: profile.domain,
      category: profile.category,
      purpose:
        t.businessDescription?.trim() ||
        t.comment?.trim() ||
        `Stores ${profile.category} records related to ${profile.domain.toLowerCase()}.`,
      notes: "",
      rowCount: t.rowCount ?? null,
      confidence: t.isApproved ? 1 : profile.confidence,
      verified: Boolean(t.isApproved),
      evidence: profile.evidence,
      columns,
    };
  });

  // Relationships from verified DB foreign keys
  const relationships: UnderstandingRelationship[] = snapshot.relationships.map((r, i) => ({
    id: `rel-${i + 1}`,
    sourceTable: `${r.sourceSchema}.${r.sourceTable}`,
    sourceColumn: r.sourceColumn,
    targetTable: `${r.targetSchema}.${r.targetTable}`,
    targetColumn: r.targetColumn,
    relationType: r.relationType,
    meaning: `Each ${r.sourceTable} record links to a ${r.targetTable} record via ${r.sourceColumn} → ${r.targetColumn}.`,
    source: "verified_db",
    confidence: 1,
    verified: false,
  }));

  // Potential business metrics grounded in real numeric/temporal columns
  const metrics: UnderstandingMetric[] = [];
  for (const t of snapshot.tables.slice(0, 12)) {
    const moneyCol = t.columns.find((c) =>
      /(amount|price|revenue|total|salary|cost|balance|fee|subtotal)/i.test(c.name) &&
      !c.isPrimaryKey &&
      !c.isForeignKey
    );
    if (moneyCol) {
      metrics.push({
        id: `metric-sum-${t.name}-${moneyCol.name}`,
        name: `Total ${titleize(moneyCol.name)} (${titleize(t.name)})`,
        definition: `Aggregate sum of ${t.name}.${moneyCol.name}. Confirm whether cancelled, refunded, or historical rows should be excluded.`,
        formulaSql: `SELECT COALESCE(SUM(${moneyCol.name}), 0) AS value FROM ${t.schema}.${t.name}`,
        sourceTables: [`${t.schema}.${t.name}`],
        unit: /(salary|amount|price|revenue|total|cost|balance|fee)/i.test(moneyCol.name) ? "currency" : "number",
        confidence: 0.72,
        verified: false,
        included: true,
      });
    }
    if (metrics.length >= 8) break;
  }

  // Always offer total record counts for top business tables if few monetary columns exist
  if (metrics.length < 3) {
    for (const t of snapshot.tables.slice(0, 3)) {
      metrics.push({
        id: `metric-count-${t.name}`,
        name: `Total ${titleize(t.name)}`,
        definition: `Count of records in ${t.schema}.${t.name}.`,
        formulaSql: `SELECT COUNT(*) AS value FROM ${t.schema}.${t.name}`,
        sourceTables: [`${t.schema}.${t.name}`],
        unit: "count",
        confidence: 0.9,
        verified: false,
        included: true,
      });
    }
  }

  // Deterministic inferred business rules
  const rules: UnderstandingRule[] = [];
  for (const t of snapshot.tables) {
    const hasFromTo =
      t.columns.some((c) => /(from_date|start_date|valid_from|effective_from)/i.test(c.name)) &&
      t.columns.some((c) => /(to_date|end_date|valid_to|effective_to)/i.test(c.name));
    if (hasFromTo) {
      rules.push({
        id: `rule-temporal-${t.name}`,
        title: `Historical validity range on ${t.name}`,
        description: `${t.name} has start/end date columns, suggesting historical versioning or effective-date records. Specify how "current/active" rows are identified (e.g., to_date IS NULL or to_date = '9999-01-01').`,
        relatedTables: [`${t.schema}.${t.name}`],
        confidence: 0.76,
        verified: false,
      });
    }
    const statusCol = t.columns.find((c) => /^(status|state|stage)$/i.test(c.name));
    if (statusCol) {
      rules.push({
        id: `rule-status-${t.name}`,
        title: `Lifecycle statuses on ${t.name}.${statusCol.name}`,
        description: `Define which values of ${t.name}.${statusCol.name} represent active, completed, pending, or excluded records for KPI calculations.`,
        relatedTables: [`${t.schema}.${t.name}`],
        confidence: 0.68,
        verified: false,
      });
    }
    if (rules.length >= 6) break;
  }

  // Proactive ambiguity detection (ask the user instead of guessing!)
  const ambiguities: UnderstandingAmbiguity[] = [];
  for (const t of snapshot.tables) {
    for (const c of t.columns) {
      if (/^(status|state|type|kind|flag|code|tier|mode|to_date|end_date)$/i.test(c.name)) {
        ambiguities.push({
          id: `amb-${t.name}-${c.name}`,
          target: `${t.name}.${c.name}`,
          question: `What do the values of "${t.name}.${c.name}" mean in your business, and which values represent active/valid records?`,
          reason: `Categorical/lifecycle column whose valid codes cannot be inferred from schema metadata alone.`,
          answer: "",
          status: "open",
        });
      }
      if (ambiguities.length >= 8) break;
    }
    if (ambiguities.length >= 8) break;
  }

  // Also flag tables with no foreign keys & no PK
  for (const t of snapshot.tables) {
    const hasPk = t.columns.some((c) => c.isPrimaryKey);
    if (!hasPk && ambiguities.length < 10) {
      ambiguities.push({
        id: `amb-pk-${t.name}`,
        target: `${t.schema}.${t.name}`,
        question: `Table "${t.name}" has no explicit primary key. Which column(s) uniquely identify a record?`,
        reason: `No PRIMARY KEY constraint found in database metadata.`,
        answer: "",
        status: "open",
      });
    }
  }

  const profileMap = new Map(tables.map((t) => [t.key, t]));
  const likelyUseCase =
    topDomain === "Identity & Auth"
      ? "User management, authentication, and access control"
      : topDomain === "Sales & Orders" || topDomain === "Customers & CRM"
        ? "Commerce, customer orders, and transaction analytics"
        : topDomain === "Finance & Billing"
          ? "Financial ledger, billing, or compensation tracking"
          : `Structured ${topDomain.toLowerCase()} data management and reporting`;

  return {
    overview: {
      summary: `${snapshot.databaseName || "This database"} contains ${snapshot.stats.tableCount} table(s), ${snapshot.stats.columnCount} column(s), and ${snapshot.stats.relationshipCount} verified foreign-key relationship(s), primarily spanning ${coverage.domains.slice(0, 3).map((d) => d.name).join(", ") || "general business data"}.`,
      businessDomain: topDomain,
      likelyUseCase,
      confidence: profileMap.size > 0 ? 0.72 : 0.5,
      verified: false,
    },
    tables,
    relationships,
    metrics,
    rules,
    ambiguities,
    additionalContext: {
      organizationDescription: "",
      industry: "",
      terminology: [],
      abbreviations: "",
      calculationRules: "",
      operationalWorkflows: "",
      referenceMaterial: "",
    },
    approvedSections: [],
  };
}

/**
 * Computes a concise count of unresolved / low-confidence items for the review progress bar.
 */
export function countUnderstandingReviewStats(u: DatabaseUnderstanding) {
  const openAmbiguities = u.ambiguities.filter((a) => a.status === "open").length;
  const lowConfidenceTables = u.tables.filter((t) => !t.verified && t.confidence < 0.75).length;
  const verifiedTables = u.tables.filter((t) => t.verified).length;
  const totalSections = 7;
  const approvedCount = u.approvedSections.length;
  return {
    openAmbiguities,
    lowConfidenceTables,
    verifiedTables,
    totalTables: u.tables.length,
    approvedCount,
    totalSections,
    progressPct: Math.round((approvedCount / totalSections) * 100),
  };
}

/**
 * Produces deterministic, human-readable reasons explaining WHY a table has
 * lower confidence during Stage 1 onboarding (zero hallucinations).
 */
export function explainTableConfidence(
  table: Pick<
    DatabaseUnderstanding["tables"][number],
    "name" | "key" | "domain" | "category" | "purpose" | "confidence" | "verified" | "evidence" | "columns"
  >,
  relationships: Array<Pick<UnderstandingRelationship, "sourceTable" | "targetTable">> = []
): string[] {
  if (table.verified) return [];

  const reasons: string[] = [];
  const hasPk = table.columns.some((c) => c.isPrimaryKey);
  const hasFkCol = table.columns.some((c) => c.isForeignKey);
  const linkedByRel = relationships.some(
    (r) =>
      r.sourceTable === table.key ||
      r.targetTable === table.key ||
      r.sourceTable.endsWith(`.${table.name}`) ||
      r.targetTable.endsWith(`.${table.name}`)
  );

  if (!hasPk) {
    reasons.push("No PRIMARY KEY constraint detected in schema metadata.");
  }
  if (!hasFkCol && !linkedByRel) {
    reasons.push("Isolated table — no verified foreign-key relationships link it to other tables.");
  }
  if (table.domain === "General" || table.category === "general") {
    reasons.push("Generic domain/category — table name alone didn't clearly indicate a business area.");
  }
  if (/^stores\s+\w+\s+records\s+related\s+to/i.test(table.purpose.trim()) || !table.purpose.trim()) {
    reasons.push("No pre-existing database comment found; description was heuristically inferred.");
  }
  if (table.name.length <= 4 || /^(tbl|tmp|bak|old|data|misc|log)\b/i.test(table.name)) {
    reasons.push(`Abbreviated or vague table name ("${table.name}") reduces semantic certainty.`);
  }
  const lowCols = table.columns.filter((c) => !c.verified && c.confidence < 0.75).length;
  if (lowCols > 0) {
    reasons.push(
      `${lowCols} of ${table.columns.length} column${table.columns.length === 1 ? "" : "s"} lack clear naming patterns or descriptions.`
    );
  }
  if (reasons.length === 0 && table.confidence < 0.75) {
    reasons.push("AI-inferred interpretation has not been verified by a human yet.");
  }
  return reasons;
}

/**
 * Produces deterministic, human-readable reasons explaining WHY a column has
 * lower confidence during Stage 1 onboarding.
 */
export function explainColumnConfidence(
  col: Pick<
    DatabaseUnderstanding["tables"][number]["columns"][number],
    "name" | "dataType" | "nullable" | "isPrimaryKey" | "isForeignKey" | "businessMeaning" | "semanticType" | "confidence" | "verified"
  >
): string[] {
  if (col.verified) return [];

  const reasons: string[] = [];
  if (!col.businessMeaning.trim()) {
    reasons.push("No comment or recognizable meaning found for this field.");
  } else if (/^inferred\s+/i.test(col.businessMeaning.trim())) {
    reasons.push("Meaning was inferred from column naming pattern only (unverified).");
  }
  if (col.semanticType === "general" && !col.isPrimaryKey && !col.isForeignKey) {
    reasons.push("No standard semantic pattern (e.g. currency, date, email, status) matched.");
  }
  if (col.name.length <= 3 && !col.isPrimaryKey) {
    reasons.push(`Short/abbreviated name ("${col.name}") is ambiguous.`);
  }
  if (/^(flag|code|val|value|data|meta|info|misc|attr|ext|type|kind|mode|status|state)$/i.test(col.name)) {
    reasons.push(`Generic column name ("${col.name}") — valid values/codes require human context.`);
  }
  if (reasons.length === 0 && col.confidence < 0.75) {
    reasons.push("Unverified heuristic guess — confirm business meaning.");
  }
  return reasons;
}
