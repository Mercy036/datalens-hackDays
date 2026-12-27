import type { ColumnNode, DatabaseSnapshot, Provenance, TableNode } from "./types";

export type EntityCategory =
  | "transaction"
  | "master"
  | "lookup"
  | "junction"
  | "event"
  | "audit"
  | "configuration"
  | "identity"
  | "financial"
  | "general";

export type ColumnSemanticCategory =
  | "currency"
  | "percentage"
  | "email"
  | "phone"
  | "address"
  | "identifier"
  | "timestamp"
  | "date"
  | "status"
  | "quantity"
  | "geo_coordinate"
  | "boolean"
  | "financial_metric"
  | "secret"
  | "general";

export type SensitivityLevel = "none" | "internal" | "pii" | "sensitive";

export type TableSemanticProfile = {
  schema: string;
  name: string;
  key: string;
  category: EntityCategory;
  domain: string;
  confidence: number;
  provenance: Provenance;
  evidence: string[];
  hasDescription: boolean;
  isApproved: boolean;
  rowCount: number | null;
  columnCount: number;
  pkCount: number;
  fkCount: number;
  indexCount: number;
};

export type ColumnSemanticProfile = {
  name: string;
  dataType: string;
  semanticCategory: ColumnSemanticCategory;
  sensitivity: SensitivityLevel;
  confidence: number;
  provenance: Provenance;
  evidence: string[];
};

export type DomainSummary = {
  name: string;
  tableCount: number;
  tables: string[];
  documentedCount: number;
};

export type DocumentationCoverageSummary = {
  totalTables: number;
  totalColumns: number;
  documentedTables: number;
  approvedTables: number;
  aiInferredTables: number;
  undocumentedTables: number;
  reviewQueueCount: number;
  coveragePct: number;
  domainCount: number;
  domains: DomainSummary[];
  profiles: TableSemanticProfile[];
};

export type GlossaryTermLike = {
  id: string;
  term: string;
  definition: string;
  synonyms?: string[];
  relatedTables?: string[];
  formula?: string | null;
  status?: string;
};

export type GlossaryMatch = {
  term: GlossaryTermLike;
  matchedOn: string;
  score: number;
};

function inferDomain(name: string, colNames: string[]): { domain: string; evidence: string } {
  const haystack = `${name} ${colNames.join(" ")}`.toLowerCase();

  if (/(user|account|session|auth|role|permission|identity|verification|oauth|member|login)/.test(name.toLowerCase())) {
    return { domain: "Identity & Auth", evidence: `Table name "${name}" matches identity/authentication vocabulary` };
  }
  if (/(payment|invoice|billing|ledger|transaction|payout|refund|tax|subscription|wallet|price|revenue|expense)/.test(name.toLowerCase())) {
    return { domain: "Finance & Billing", evidence: `Table name "${name}" matches financial/billing vocabulary` };
  }
  if (/(order|cart|checkout|shipment|shipping|fulfillment|delivery|purchase|sale|quote|coupon)/.test(name.toLowerCase())) {
    return { domain: "Sales & Orders", evidence: `Table name "${name}" matches commerce/order vocabulary` };
  }
  if (/(customer|client|contact|lead|crm|prospect|buyer|seller|vendor|supplier|org|company)/.test(name.toLowerCase())) {
    return { domain: "Customers & CRM", evidence: `Table name "${name}" matches customer/party vocabulary` };
  }
  if (/(product|item|sku|catalog|inventory|warehouse|stock|category|brand|variant|asset)/.test(name.toLowerCase())) {
    return { domain: "Catalog & Inventory", evidence: `Table name "${name}" matches catalog/inventory vocabulary` };
  }
  if (/(audit|log|event|metric|analytic|telemetry|trace|history|activity|notification|webhook)/.test(name.toLowerCase())) {
    return { domain: "Analytics & Events", evidence: `Table name "${name}" matches event/audit vocabulary` };
  }
  if (/(config|setting|preference|feature|flag|policy|rule|migration|schema_scan)/.test(name.toLowerCase())) {
    return { domain: "Configuration & System", evidence: `Table name "${name}" matches configuration/system vocabulary` };
  }
  if (/(doc|document|article|post|comment|review|message|chat|thread|glossary|knowledge|embedding)/.test(name.toLowerCase())) {
    return { domain: "Content & Knowledge", evidence: `Table name "${name}" matches content/knowledge vocabulary` };
  }
  if (/(amount|total|price|revenue|currency)/.test(haystack)) {
    return { domain: "Finance & Billing", evidence: `Contains financial-sounding columns` };
  }
  return { domain: "General", evidence: "No strong domain-specific naming pattern detected" };
}

/**
 * Deterministic, evidence-backed table classification.
 * Never claims unverified inferences as verified DB facts.
 */
export function classifyTableSemantics(
  table: TableNode,
  snapshot?: DatabaseSnapshot
): TableSemanticProfile {
  const lower = table.name.toLowerCase();
  const colNames = table.columns.map((c) => c.name.toLowerCase());
  const pkCols = table.columns.filter((c) => c.isPrimaryKey);
  const fkCols = table.columns.filter((c) => c.isForeignKey);
  const nonKeyCols = table.columns.filter((c) => !c.isPrimaryKey && !c.isForeignKey);

  const evidence: string[] = [];
  let category: EntityCategory = "general";
  let confidence = 0.55;

  const hasMoneyCol = table.columns.some((c) =>
    /(amount|price|revenue|cost|balance|fee|tax|subtotal|total|payment)/i.test(c.name)
  );
  const hasTimestampCol = table.columns.some((c) =>
    /(created|occurred|recorded|logged|sent|timestamp|event_at|date)/i.test(c.name)
  );
  const incomingRefs = snapshot
    ? snapshot.relationships.filter(
        (r) =>
          r.targetSchema.toLowerCase() === table.schema.toLowerCase() &&
          r.targetTable.toLowerCase() === lower
      ).length
    : 0;

  if (fkCols.length >= 2 && nonKeyCols.length <= 3) {
    category = "junction";
    confidence = 0.88;
    evidence.push(`${fkCols.length} foreign keys with only ${nonKeyCols.length} non-key column(s)`);
  } else if (/(audit|history|changelog|trail|access_log)/i.test(lower)) {
    category = "audit";
    confidence = 0.86;
    evidence.push(`Table name "${table.name}" matches audit/history convention`);
  } else if (/(event|log|telemetry|metric|click|session_event|activity|webhook)/i.test(lower) && hasTimestampCol) {
    category = "event";
    confidence = 0.82;
    evidence.push(`Table name matches event stream pattern and contains timestamp column(s)`);
  } else if (/(config|setting|preference|flag|option|param|env)/i.test(lower)) {
    category = "configuration";
    confidence = 0.84;
    evidence.push(`Table name "${table.name}" matches configuration convention`);
  } else if (/(user|account|identity|auth|session|role|permission|credential|verification)/i.test(lower)) {
    category = "identity";
    confidence = 0.85;
    evidence.push(`Table name "${table.name}" matches identity/access pattern`);
  } else if (/(payment|invoice|ledger|billing|refund|payout|wallet|tax|journal)/i.test(lower) || (hasMoneyCol && /(tx|trans|pay|bill|inv)/i.test(lower))) {
    category = "financial";
    confidence = 0.83;
    evidence.push(hasMoneyCol ? "Name & monetary columns indicate financial records" : "Name matches financial vocabulary");
  } else if (/(order|purchase|booking|reservation|shipment|transfer|transaction)/i.test(lower) || (hasMoneyCol && hasTimestampCol)) {
    category = "transaction";
    confidence = 0.8;
    evidence.push(
      hasMoneyCol && hasTimestampCol
        ? "Contains both monetary and temporal columns typical of transactions"
        : `Name "${table.name}" matches transaction pattern`
    );
  } else if (
    /(status|type|category|country|currency|lookup|enum|ref_|code|tier|plan|tag)/i.test(lower) &&
    table.columns.length <= 8
  ) {
    category = "lookup";
    confidence = 0.78;
    evidence.push(`Compact table (${table.columns.length} cols) with reference/lookup naming`);
  } else if (incomingRefs >= 1 || /(customer|product|vendor|supplier|employee|company|organization|store|branch)/i.test(lower)) {
    category = "master";
    confidence = incomingRefs >= 1 ? 0.76 : 0.72;
    evidence.push(
      incomingRefs >= 1
        ? `Referenced by ${incomingRefs} foreign key relationship(s)`
        : `Name "${table.name}" matches core master-data entity`
    );
  } else {
    evidence.push("No strong structural classification heuristic matched; defaulting to general");
  }

  const domainRes = inferDomain(table.name, colNames);
  evidence.push(domainRes.evidence);

  const hasDescription = Boolean(table.businessDescription?.trim() || table.comment?.trim());
  const provenance: Provenance = table.isApproved
    ? "user_confirmed"
    : table.businessDescription
      ? table.provenance
      : "ai_inferred";

  return {
    schema: table.schema,
    name: table.name,
    key: `${table.schema}.${table.name}`,
    category,
    domain: domainRes.domain,
    confidence: table.isApproved ? 1 : confidence,
    provenance,
    evidence,
    hasDescription,
    isApproved: Boolean(table.isApproved),
    rowCount: table.rowCount ?? null,
    columnCount: table.columns.length,
    pkCount: pkCols.length,
    fkCount: fkCols.length,
    indexCount: table.indexes.length,
  };
}

/**
 * Evidence-backed column semantic and sensitivity classifier.
 * Always marks heuristic matches as `ai_inferred` rather than verified DB facts.
 */
export function classifyColumnSemantics(col: ColumnNode): ColumnSemanticProfile {
  const name = col.name.toLowerCase();
  const dt = col.dataType.toLowerCase();
  const evidence: string[] = [];

  if (/(password|passwd|secret|token|api_key|private_key|salt|ssn|cvv|card_number|iban|passport)/.test(name)) {
    evidence.push(`Column name "${col.name}" matches high-sensitivity credential/identifier pattern`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "secret",
      sensitivity: "sensitive",
      confidence: 0.92,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/email/.test(name)) {
    evidence.push(`Column name "${col.name}" resembles an email address (PII review recommended)`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "email",
      sensitivity: "pii",
      confidence: 0.9,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/(phone|mobile|tel|whatsapp)/.test(name)) {
    evidence.push(`Column name "${col.name}" resembles a phone number (PII review recommended)`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "phone",
      sensitivity: "pii",
      confidence: 0.88,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/(address|street|zip|postal|city|country_code|billing_addr|shipping_addr)/.test(name)) {
    evidence.push(`Column name "${col.name}" resembles location/address data`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "address",
      sensitivity: /street|address|zip|postal/.test(name) ? "pii" : "internal",
      confidence: 0.8,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/(lat|latitude|lng|lon|longitude|coord|geom)/.test(name)) {
    evidence.push(`Column name "${col.name}" matches geographic coordinate pattern`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "geo_coordinate",
      sensitivity: "internal",
      confidence: 0.82,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (col.isPrimaryKey || col.isForeignKey || /(^id$|_id$|uuid|guid)/.test(name)) {
    evidence.push(
      col.isPrimaryKey
        ? "Verified PRIMARY KEY constraint"
        : col.isForeignKey
          ? "Verified FOREIGN KEY constraint"
          : `Column name "${col.name}" matches identifier convention`
    );
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "identifier",
      sensitivity: "internal",
      confidence: col.isPrimaryKey || col.isForeignKey ? 1 : 0.82,
      provenance: col.isPrimaryKey || col.isForeignKey ? "verified_db" : "ai_inferred",
      evidence,
    };
  }
  if (/(percent|pct|rate|ratio|margin|discount_pct)/.test(name)) {
    evidence.push(`Column name "${col.name}" indicates a percentage or ratio`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "percentage",
      sensitivity: "none",
      confidence: 0.8,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/(amount|price|cost|revenue|total|balance|fee|tax|subtotal|salary|spend|currency)/.test(name)) {
    evidence.push(`Column name "${col.name}" with type "${col.dataType}" suggests monetary value`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: /revenue|profit|margin|spend/.test(name) ? "financial_metric" : "currency",
      sensitivity: /salary|balance/.test(name) ? "sensitive" : "internal",
      confidence: 0.82,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/(qty|quantity|count|units|stock|inventory|volume)/.test(name)) {
    evidence.push(`Column name "${col.name}" indicates a numeric quantity`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "quantity",
      sensitivity: "none",
      confidence: 0.8,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (/(status|state|stage|tier|plan|priority|kind|type|category)/.test(name)) {
    evidence.push(`Column name "${col.name}" suggests categorical/status values`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "status",
      sensitivity: "none",
      confidence: 0.78,
      provenance: "ai_inferred",
      evidence,
    };
  }
  if (dt.includes("bool") || /^(is_|has_|can_|should_|allow_)/.test(name)) {
    evidence.push(`Type "${col.dataType}" / prefix indicates a boolean flag`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "boolean",
      sensitivity: "none",
      confidence: dt.includes("bool") ? 0.98 : 0.75,
      provenance: dt.includes("bool") ? "verified_db" : "ai_inferred",
      evidence,
    };
  }
  if (dt.includes("timestamp") || dt.includes("datetime") || /_at$/.test(name)) {
    evidence.push(`Temporal type "${col.dataType}" / "_at" suffix`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "timestamp",
      sensitivity: "none",
      confidence: dt.includes("time") ? 0.96 : 0.76,
      provenance: dt.includes("time") ? "verified_db" : "ai_inferred",
      evidence,
    };
  }
  if (dt === "date" || /_date$/.test(name)) {
    evidence.push(`Date column type "${col.dataType}"`);
    return {
      name: col.name,
      dataType: col.dataType,
      semanticCategory: "date",
      sensitivity: "none",
      confidence: dt === "date" ? 0.98 : 0.76,
      provenance: dt === "date" ? "verified_db" : "ai_inferred",
      evidence,
    };
  }

  evidence.push(`No specialized semantic pattern detected for "${col.name}" (${col.dataType})`);
  return {
    name: col.name,
    dataType: col.dataType,
    semanticCategory: "general",
    sensitivity: "none",
    confidence: 0.5,
    provenance: "unknown",
    evidence,
  };
}

/**
 * Computes full semantic & documentation coverage metrics from a canonical DatabaseSnapshot.
 */
export function computeDocumentationCoverage(snapshot: DatabaseSnapshot): DocumentationCoverageSummary {
  const profiles = snapshot.tables.map((t) => classifyTableSemantics(t, snapshot));
  const domainMap = new Map<string, { tables: string[]; documentedCount: number }>();

  let documentedTables = 0;
  let approvedTables = 0;
  let aiInferredTables = 0;
  let undocumentedTables = 0;
  let reviewQueueCount = 0;

  for (let i = 0; i < snapshot.tables.length; i++) {
    const t = snapshot.tables[i];
    const p = profiles[i];

    const hasDoc = Boolean(t.businessDescription?.trim() || t.comment?.trim());
    if (hasDoc) documentedTables++;
    else undocumentedTables++;

    if (t.isApproved || t.provenance === "user_confirmed") {
      approvedTables++;
    } else if (t.businessDescription?.trim()) {
      aiInferredTables++;
      reviewQueueCount++;
    }

    const existing = domainMap.get(p.domain) ?? { tables: [], documentedCount: 0 };
    existing.tables.push(p.key);
    if (hasDoc) existing.documentedCount++;
    domainMap.set(p.domain, existing);
  }

  const domains: DomainSummary[] = Array.from(domainMap.entries())
    .map(([name, info]) => ({
      name,
      tableCount: info.tables.length,
      tables: info.tables,
      documentedCount: info.documentedCount,
    }))
    .sort((a, b) => b.tableCount - a.tableCount);

  const totalTables = snapshot.tables.length;
  const coveragePct = totalTables > 0 ? Math.round((documentedTables / totalTables) * 100) : 0;

  return {
    totalTables,
    totalColumns: snapshot.stats.columnCount,
    documentedTables,
    approvedTables,
    aiInferredTables,
    undocumentedTables,
    reviewQueueCount,
    coveragePct,
    domainCount: domains.length,
    domains,
    profiles,
  };
}

/**
 * Resolves Business Glossary terms & synonyms mentioned in a natural-language query.
 * Preserves explicit definitions so "Revenue" vs "Net Sales" are never silently conflated.
 */
export function matchGlossaryTerms(query: string, terms: GlossaryTermLike[]): GlossaryMatch[] {
  const q = query.toLowerCase();
  const matches: GlossaryMatch[] = [];

  for (const term of terms) {
    const primary = term.term.trim().toLowerCase();
    if (!primary) continue;

    if (q.includes(primary)) {
      matches.push({ term, matchedOn: term.term, score: 1 });
      continue;
    }

    const syns = term.synonyms ?? [];
    const matchedSyn = syns.find((s) => s.trim() && q.includes(s.trim().toLowerCase()));
    if (matchedSyn) {
      matches.push({ term, matchedOn: matchedSyn, score: 0.85 });
      continue;
    }

    // Token overlap fallback for multi-word terms
    const tokens = primary.split(/\s+/).filter((w) => w.length >= 3);
    if (tokens.length >= 2) {
      const hits = tokens.filter((w) => q.includes(w));
      if (hits.length === tokens.length) {
        matches.push({ term, matchedOn: hits.join(" "), score: 0.72 });
      }
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}
