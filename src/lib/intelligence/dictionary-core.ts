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
  confidence: z.number().min(0).max(1).default(0.75),
  provenance: z.enum(["ai_inferred", "unknown"]).default("ai_inferred"),
  columns: z.array(ColumnDocAiSchema).default([]),
});

export type TableDocAiOutput = z.infer<typeof TableDocAiSchema>;

export const DICTIONARY_SYSTEM_PROMPT = `You are an enterprise data architect generating a trustworthy SQL Data Dictionary.

PRIVACY & GROUNDING RULES:
1. You receive ONLY structural schema metadata (table/column names, types, constraints, indexes, DB comments, estimated row counts, relationships). You never receive row-level values.
2. NEVER invent columns, tables, or relationships that are not in the input.
3. Clearly reflect uncertainty: if a column or table name is cryptic/ambiguous and has no DB comment, set "confidence" <= 0.45 and "provenance": "unknown" or briefly note the ambiguity.
4. For semanticType, pick a concise label when evident (e.g. "identifier", "foreign_key", "timestamp", "currency_amount", "email", "phone", "address", "status_enum", "count", "percentage", "boolean_flag", "free_text", "name", "url", "json_payload", or null).
5. Keep descriptions crisp, accurate, and business-friendly.
6. Output STRICT JSON matching this exact structure (no markdown fences, no extra commentary):
{
  "businessDescription": "1-2 sentences describing what this table represents for the business.",
  "technicalPurpose": "1 sentence describing its structural role (keys, relations, grain).",
  "confidence": 0.0 to 1.0,
  "provenance": "ai_inferred" | "unknown",
  "columns": [
    {
      "name": "exact_column_name",
      "businessDescription": "Concise business meaning",
      "technicalDescription": "Technical role/format/constraint note",
      "semanticType": "optional concise semantic label or null",
      "confidence": 0.0 to 1.0,
      "provenance": "ai_inferred" | "unknown"
    }
  ]
}`;

export function buildTableDictionaryPayload(
  table: TableNode,
  allRelationships: RelationshipEdge[]
): Record<string, unknown> {
  const outgoing = allRelationships
    .filter((r) => r.sourceSchema === table.schema && r.sourceTable === table.name)
    .map((r) => ({
      column: r.sourceColumn,
      references: `${r.targetSchema}.${r.targetTable}.${r.targetColumn}`,
      relationType: r.relationType,
      onDelete: r.onDelete,
    }));

  const incoming = allRelationships
    .filter((r) => r.targetSchema === table.schema && r.targetTable === table.name)
    .map((r) => ({
      from: `${r.sourceSchema}.${r.sourceTable}.${r.sourceColumn}`,
      column: r.targetColumn,
      relationType: r.relationType,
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
  allRelationships: RelationshipEdge[]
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
    lines.push(`**Technical Purpose:** ${table.technicalPurpose}`);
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
  lines.push(`| Column | Type | Nullable | Key | Description | Provenance |`);
  lines.push(`| --- | --- | --- | --- | --- | --- |`);

  for (const col of table.columns) {
    const keys: string[] = [];
    if (col.isPrimaryKey) keys.push("PK");
    if (col.isForeignKey) keys.push("FK");
    if (col.isUnique && !col.isPrimaryKey) keys.push("UQ");
    const desc = (col.businessDescription || col.comment || col.technicalDescription || "—")
      .replace(/\|/g, "\\|")
      .replace(/\r?\n/g, " ");
    const prov = col.businessDescription || col.comment ? provenanceLabel(col.provenance) : "Unknown";
    lines.push(
      `| \`${col.name}\` | \`${col.dataType}\` | ${col.nullable ? "YES" : "NO"} | ${keys.join(", ") || "—"} | ${desc} | ${prov} |`
    );
  }

  lines.push("");
  lines.push(`## Relationships`);
  if (outgoing.length === 0 && incoming.length === 0) {
    lines.push(`No foreign key relationships detected.`);
  } else {
    if (outgoing.length > 0) {
      lines.push(`### Outgoing`);
      for (const r of outgoing) {
        lines.push(
          `- \`${r.sourceColumn}\` → \`${r.targetSchema}.${r.targetTable}.${r.targetColumn}\` (${r.relationType})`
        );
      }
    }
    if (incoming.length > 0) {
      lines.push(`### Incoming`);
      for (const r of incoming) {
        lines.push(
          `- \`${r.sourceSchema}.${r.sourceTable}.${r.sourceColumn}\` → \`${r.targetColumn}\` (${r.relationType})`
        );
      }
    }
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

  return {
    updateTable: !preserveTable,
    businessDescription: preserveTable ? table.businessDescription : aiOutput.businessDescription,
    technicalPurpose: preserveTable ? table.technicalPurpose : aiOutput.technicalPurpose,
    provenance: preserveTable ? table.provenance : aiOutput.provenance,
    confidence: preserveTable ? table.confidence : aiOutput.confidence,
    columnUpdates,
  };
}
