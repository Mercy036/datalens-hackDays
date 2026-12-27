import { z } from "zod";
import { assertNoRowLevelData } from "./ai";
import type { Provenance, RelationshipEdge, TableNode } from "./types";

export const ColumnDocAiSchema = z.object({
  name: z.string(),
  businessDescription: z.string().nullable().default(null),
  technicalDescription: z.string().nullable().default(null),
  semanticType: z.string().nullable().default(null),
  confidence: z.number().min(0).max(1).default(0.75),
  provenance: z.enum(["ai_inferred", "unknown"]).default("ai_inferred"),
});

export const TableDocAiSchema = z.object({
  businessDescription: z.string(),
  technicalPurpose: z.string(),
  relationshipSummary: z.string().optional(),
  usagePatterns: z.array(z.string()).optional(),
  dataGovernanceNotes: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.75),
  provenance: z.enum(["ai_inferred", "unknown"]).default("ai_inferred"),
  columns: z.array(ColumnDocAiSchema).default([]),
});

export type TableDocAiOutput = z.infer<typeof TableDocAiSchema>;

export const DICTIONARY_SYSTEM_PROMPT = `You are a principal enterprise data architect generating a comprehensive, thorough, publication-grade SQL Data Dictionary.

PRIVACY & GROUNDING RULES:
1. You receive ONLY structural schema metadata (table/column names, types, constraints, indexes, DB comments, estimated row counts, relationships, and connected neighbor table metadata). You never receive row-level values.
2. NEVER invent columns, tables, or relationships that are not in the input.
3. Clearly reflect uncertainty: if a column or table name is cryptic/ambiguous and has no DB comment, set "confidence" <= 0.45 and "provenance": "unknown" and explicitly note the ambiguity.
4. For semanticType, pick a concise label when evident (e.g. "identifier", "foreign_key", "timestamp", "currency_amount", "email", "phone", "address", "status_enum", "count", "percentage", "boolean_flag", "free_text", "name", "url", "json_payload", or null).
5. Write thorough, detailed, well-structured documentation — NOT one-liners:
   - "businessDescription": Write 3 to 5 informative sentences explaining what business entity, event, or workflow this table models, what lifecycle states or decisions it supports, which teams/processes consume it, and how it fits into the overall domain.
   - "technicalPurpose": Write 2 to 3 clear sentences describing the exact table grain (what one row represents), primary/unique key design, indexing/query performance role, and referential integrity structure.
   - "relationshipSummary": Write 2 to 4 detailed sentences explaining EVERY outgoing and incoming foreign-key relationship (or noting if the table is standalone), including join keys, cardinality (1:N / 1:1), cascade/delete implications, and how parent/child records relate.
   - "usagePatterns": Provide 2 to 4 practical analytical or operational query/join patterns using exact schema.table.column names from the metadata.
   - "dataGovernanceNotes": Provide 1 to 2 sentences on sensitivity/PII exposure, nullability constraints, or auditability considerations grounded in the metadata.
   - For each column: write a full, clear 1–2 sentence "businessDescription" explaining what the attribute means in practice and how it is interpreted, plus a specific "technicalDescription" noting SQL type, nullability, default behavior, and PK/FK/index role.
6. Output STRICT JSON matching this exact structure (no markdown fences, no extra commentary):
{
  "businessDescription": "3-5 detailed sentences describing business purpose, lifecycle, and consumers.",
  "technicalPurpose": "2-3 sentences covering table grain, keys, indexing, and structural role.",
  "relationshipSummary": "2-4 sentences detailing outgoing/incoming FK connections, cardinality, and join paths.",
  "usagePatterns": [
    "Concrete analytical/operational join or aggregation pattern using exact column names."
  ],
  "dataGovernanceNotes": "1-2 sentences on PII/sensitivity, constraints, or data integrity notes.",
  "confidence": 0.0 to 1.0,
  "provenance": "ai_inferred" | "unknown",
  "columns": [
    {
      "name": "exact_column_name",
      "businessDescription": "Detailed 1-2 sentence business meaning and domain usage",
      "technicalDescription": "SQL type, nullability, default, PK/FK/UQ/index role",
      "semanticType": "optional concise semantic label or null",
      "confidence": 0.0 to 1.0,
      "provenance": "ai_inferred" | "unknown"
    }
  ]
}`;

export function buildTableDictionaryPayload(
  table: TableNode,
  allRelationships: RelationshipEdge[],
  allTables?: TableNode[]
): Record<string, unknown> {
  const outgoing = allRelationships
    .filter((r) => r.sourceSchema === table.schema && r.sourceTable === table.name)
    .map((r) => ({
      column: r.sourceColumn,
      references: `${r.targetSchema}.${r.targetTable}.${r.targetColumn}`,
      relationType: r.relationType,
      onDelete: r.onDelete,
      onUpdate: r.onUpdate,
    }));

  const incoming = allRelationships
    .filter((r) => r.targetSchema === table.schema && r.targetTable === table.name)
    .map((r) => ({
      from: `${r.sourceSchema}.${r.sourceTable}.${r.sourceColumn}`,
      column: r.targetColumn,
      relationType: r.relationType,
      onDelete: r.onDelete,
      onUpdate: r.onUpdate,
    }));

  const relatedNames = new Set<string>();
  for (const r of outgoing) {
    relatedNames.add(r.references.split(".").slice(0, 2).join("."));
  }
  for (const r of incoming) {
    relatedNames.add(r.from.split(".").slice(0, 2).join("."));
  }

  const neighborTables = (allTables ?? [])
    .filter((t) => relatedNames.has(`${t.schema}.${t.name}`))
    .slice(0, 12)
    .map((t) => ({
      table: `${t.schema}.${t.name}`,
      estimatedRowCount: t.rowCount,
      columns: t.columns.slice(0, 12).map((c) => `${c.name} (${c.dataType})`),
    }));

  const payload: Record<string, unknown> = {
    schema: table.schema,
    table: table.name,
    tableType: table.type,
    estimatedRowCount: table.rowCount,
    dbComment: table.comment,
    columns: table.columns.map((c) => ({
      name: c.name,
      dataType: c.dataType,
      nullable: c.nullable,
      defaultValue: c.defaultValue,
      isPrimaryKey: c.isPrimaryKey,
      isForeignKey: c.isForeignKey,
      isUnique: c.isUnique,
      references: c.references
        ? `${c.references.schema}.${c.references.table}.${c.references.column}`
        : null,
      dbComment: c.comment,
    })),
    indexes: table.indexes.map((idx) => ({
      name: idx.name,
      columns: idx.columns,
      isUnique: idx.isUnique,
      isPrimary: idx.isPrimary,
    })),
    outgoingRelationships: outgoing,
    incomingRelationships: incoming,
    connectedTablesContext: neighborTables,
  };

  assertNoRowLevelData(payload);
  return payload;
}

function provenanceLabel(p: Provenance): string {
  switch (p) {
    case "user_confirmed":
      return "User Confirmed";
    case "ai_inferred":
      return "AI Inferred";
    case "verified_db":
      return "Verified DB";
    default:
      return "Unknown";
  }
}

export function renderTableMarkdown(
  table: TableNode,
  allRelationships: RelationshipEdge[],
  extras?: {
    relationshipSummary?: string;
    usagePatterns?: string[];
    dataGovernanceNotes?: string | null;
  }
): string {
  const pkCols = table.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
  const fkCols = table.columns.filter((c) => c.isForeignKey);
  const outgoing = allRelationships.filter(
    (r) => r.sourceSchema === table.schema && r.sourceTable === table.name
  );
  const incoming = allRelationships.filter(
    (r) => r.targetSchema === table.schema && r.targetTable === table.name
  );

  const lines: string[] = [];
  lines.push(`# ${table.schema}.${table.name}`);
  lines.push("");
  lines.push(`## Overview`);
  if (table.businessDescription) {
    lines.push(table.businessDescription);
    lines.push("");
    lines.push(
      `*Provenance:* **${provenanceLabel(table.provenance)}** (${Math.round(table.confidence * 100)}% confidence)`
    );
  } else if (table.comment) {
    lines.push(table.comment);
    lines.push("");
    lines.push(`*Provenance:* **Verified DB**`);
  } else {
    lines.push(`No business description generated yet.`);
  }

  if (table.technicalPurpose) {
    lines.push("");
    lines.push(`## Technical Architecture & Grain`);
    lines.push(table.technicalPurpose);
  }

  lines.push("");
  lines.push(`## Schema Summary`);
  lines.push(`- **Type:** ${table.type}`);
  lines.push(`- **Total Columns:** ${table.columns.length}`);
  lines.push(
    `- **Estimated Rows:** ${table.rowCount != null ? table.rowCount.toLocaleString() : "N/A"}`
  );
  lines.push(
    `- **Primary Key:** ${pkCols.length > 0 ? pkCols.map((c) => `\`${c}\``).join(", ") : "None detected"}`
  );
  lines.push(`- **Foreign Keys:** ${fkCols.length}`);
  lines.push(`- **Incoming References:** ${incoming.length}`);
  lines.push(`- **Indexes:** ${table.indexes.length}`);

  if (pkCols.length > 1) {
    lines.push("");
    lines.push(
      `> This table uses a composite primary key consisting of (${pkCols.map((c) => `\`${c}\``).join(", ")}).`
    );
  }

  lines.push("");
  lines.push(`## Fields`);
  lines.push("");
  lines.push(`| Column | Type | Nullable | Key | Description | Technical Notes | Provenance |`);
  lines.push(`| --- | --- | --- | --- | --- | --- | --- |`);

  for (const col of table.columns) {
    const keys: string[] = [];
    if (col.isPrimaryKey) keys.push("PK");
    if (col.isForeignKey) keys.push("FK");
    if (col.isUnique && !col.isPrimaryKey) keys.push("UQ");
    const desc = (col.businessDescription || col.comment || col.technicalDescription || "—")
      .replace(/\|/g, "\\|")
      .replace(/\r?\n/g, " ");
    const tech = (col.technicalDescription || (col.references ? `References ${col.references.schema}.${col.references.table}.${col.references.column}` : "—"))
      .replace(/\|/g, "\\|")
      .replace(/\r?\n/g, " ");
    const prov = col.businessDescription || col.comment ? provenanceLabel(col.provenance) : "Unknown";
    lines.push(
      `| \`${col.name}\` | \`${col.dataType}\` | ${col.nullable ? "YES" : "NO"} | ${keys.join(", ") || "—"} | ${desc} | ${tech} | ${prov} |`
    );
  }

  lines.push("");
  lines.push(`## Relationships`);
  if (extras?.relationshipSummary) {
    lines.push("");
    lines.push(extras.relationshipSummary);
  }
  if (outgoing.length === 0 && incoming.length === 0) {
    lines.push("");
    lines.push(`No foreign key relationships detected.`);
  } else {
    if (outgoing.length > 0) {
      lines.push("");
      lines.push(`### Outgoing`);
      for (const r of outgoing) {
        const actions = [
          r.onDelete ? `ON DELETE ${r.onDelete}` : "",
          r.onUpdate ? `ON UPDATE ${r.onUpdate}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        lines.push(
          `- \`${r.sourceColumn}\` → \`${r.targetSchema}.${r.targetTable}.${r.targetColumn}\` (${r.relationType}${actions ? ` · ${actions}` : ""})`
        );
      }
    }
    if (incoming.length > 0) {
      lines.push("");
      lines.push(`### Incoming`);
      for (const r of incoming) {
        const actions = [
          r.onDelete ? `ON DELETE ${r.onDelete}` : "",
          r.onUpdate ? `ON UPDATE ${r.onUpdate}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        lines.push(
          `- \`${r.sourceSchema}.${r.sourceTable}.${r.sourceColumn}\` → \`${r.targetColumn}\` (${r.relationType}${actions ? ` · ${actions}` : ""})`
        );
      }
    }
  }

  if (extras?.usagePatterns && extras.usagePatterns.length > 0) {
    lines.push("");
    lines.push(`## Common Analytical & Join Patterns`);
    for (const pattern of extras.usagePatterns) {
      lines.push(`- ${pattern}`);
    }
  }

  if (extras?.dataGovernanceNotes) {
    lines.push("");
    lines.push(`## Data Governance & Integrity Notes`);
    lines.push(extras.dataGovernanceNotes);
  }

  if (table.indexes.length > 0) {
    lines.push("");
    lines.push(`## Indexes`);
    for (const idx of table.indexes) {
      const flags = [idx.isPrimary ? "PRIMARY" : "", idx.isUnique ? "UNIQUE" : "", idx.method || ""]
        .filter(Boolean)
        .join(", ");
      lines.push(`- \`${idx.name}\` (${idx.columns.join(", ")})${flags ? ` — ${flags}` : ""}`);
    }
  }

  return lines.join("\n");
}

export function filterAndMergeAiDocs(
  table: TableNode,
  aiOutput: TableDocAiOutput
): {
  updateTable: boolean;
  businessDescription: string | null;
  technicalPurpose: string | null;
  provenance: Provenance;
  confidence: number;
  columnUpdates: Array<{
    name: string;
    businessDescription: string | null;
    technicalDescription: string | null;
    semanticType: string | null;
    provenance: Provenance;
    confidence: number;
  }>;
} {
  const realColumns = new Map(table.columns.map((c) => [c.name, c]));
  const preserveTable = table.isApproved || table.provenance === "user_confirmed";

  const columnUpdates: Array<{
    name: string;
    businessDescription: string | null;
    technicalDescription: string | null;
    semanticType: string | null;
    provenance: Provenance;
    confidence: number;
  }> = [];

  for (const aiCol of aiOutput.columns) {
    const existing = realColumns.get(aiCol.name);
    if (!existing) continue;
    if (existing.isApproved || existing.provenance === "user_confirmed") continue;

    columnUpdates.push({
      name: aiCol.name,
      businessDescription: aiCol.businessDescription,
      technicalDescription: aiCol.technicalDescription,
      semanticType: aiCol.semanticType,
      provenance: aiCol.provenance,
      confidence: aiCol.confidence,
    });
  }

  const enrichedTechnicalPurpose = [
    aiOutput.technicalPurpose,
    aiOutput.relationshipSummary ? `Relationships: ${aiOutput.relationshipSummary}` : "",
    aiOutput.usagePatterns && aiOutput.usagePatterns.length > 0
      ? `Usage patterns: ${aiOutput.usagePatterns.join(" | ")}`
      : "",
    aiOutput.dataGovernanceNotes ? `Governance: ${aiOutput.dataGovernanceNotes}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    updateTable: !preserveTable,
    businessDescription: preserveTable ? table.businessDescription : aiOutput.businessDescription,
    technicalPurpose: preserveTable ? table.technicalPurpose : enrichedTechnicalPurpose,
    provenance: preserveTable ? table.provenance : aiOutput.provenance,
    confidence: preserveTable ? table.confidence : aiOutput.confidence,
    columnUpdates,
  };
}
