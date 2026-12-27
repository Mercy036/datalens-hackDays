import { eq, inArray } from "drizzle-orm";
import { db } from "@/src/db";
import { entities, fields, schemaKnowledge } from "@/src/db/schema";
import { generateStructuredJson } from "./ai";
import { loadStoredSnapshot } from "./persistence";
import { type TableNode, tableKey } from "./types";
import {
  DICTIONARY_SYSTEM_PROMPT,
  TableDocAiSchema,
  buildTableDictionaryPayload,
  filterAndMergeAiDocs,
  renderTableMarkdown,
} from "./dictionary-core";

export {
  ColumnDocAiSchema,
  DICTIONARY_SYSTEM_PROMPT,
  TableDocAiSchema,
  buildTableDictionaryPayload,
  filterAndMergeAiDocs,
  renderTableMarkdown,
  type TableDocAiOutput,
} from "./dictionary-core";

export type GenerateDictionaryOptions = {
  force?: boolean;
  tableKeys?: string[];
};

export type GenerateDictionarySummary = {
  success: boolean;
  error?: string;
  generatedCount: number;
  skippedCount: number;
  preservedApprovedCount: number;
  totalTables: number;
};

/**
 * Generates grounded, metadata-only AI documentation for a connection's stored canonical snapshot.
 * - Zero row-level data is ever sent to AI.
 * - Skips tables that already have descriptions unless `force: true`.
 * - Strictly preserves user-confirmed / approved descriptions.
 * - Writes structured metadata to `entities` & `fields` AND renders clean Markdown into `schema_knowledge`.
 */
export async function generateDictionaryForConnection(
  connectionId: string,
  options: GenerateDictionaryOptions = {}
): Promise<GenerateDictionarySummary> {
  const snapshot = await loadStoredSnapshot(connectionId);
  if (!snapshot || snapshot.tables.length === 0) {
    return {
      success: false,
      error: "No canonical schema metadata found. Please scan/sync tables first.",
      generatedCount: 0,
      skippedCount: 0,
      preservedApprovedCount: 0,
      totalTables: 0,
    };
  }

  const dbEntities = await db
    .select()
    .from(entities)
    .where(eq(entities.connectionId, connectionId));

  const entityIdByKey = new Map<string, string>();
  for (const e of dbEntities) {
    entityIdByKey.set(tableKey(e.schemaName, e.name), e.id);
  }

  const entityIds = dbEntities.map((e) => e.id);
  const dbFields =
    entityIds.length > 0
      ? await db.select().from(fields).where(inArray(fields.entityId, entityIds))
      : [];

  const filterSet =
    options.tableKeys && options.tableKeys.length > 0 ? new Set(options.tableKeys) : null;

  let generatedCount = 0;
  let skippedCount = 0;
  let preservedApprovedCount = 0;
  const now = new Date();

  for (const table of snapshot.tables) {
    const key = tableKey(table.schema, table.name);
    if (filterSet && !filterSet.has(key) && !filterSet.has(table.name)) continue;

    const entityId = entityIdByKey.get(key);
    if (!entityId) continue;

    const tableAlreadyApproved = table.isApproved || table.provenance === "user_confirmed";
    const allColsHaveDocs = table.columns.every(
      (c) => Boolean(c.businessDescription || c.comment || c.isApproved)
    );

    if (tableAlreadyApproved) {
      preservedApprovedCount++;
    }

    if (!options.force && table.businessDescription && allColsHaveDocs) {
      skippedCount++;
      const md = renderTableMarkdown(table, snapshot.relationships);
      await db
        .insert(schemaKnowledge)
        .values({
          connectionId,
          entityName: table.name,
          markdownContent: md,
          summary: table.businessDescription,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [schemaKnowledge.connectionId, schemaKnowledge.entityName],
          set: { markdownContent: md, summary: table.businessDescription, updatedAt: now },
        });
      continue;
    }

    const payload = buildTableDictionaryPayload(table, snapshot.relationships, snapshot.tables);
    const prompt = `Generate thorough, detailed data dictionary documentation for this SQL table and ALL its relationships (no row data provided):\n\n${JSON.stringify(payload, null, 2)}`;

    const aiOutput = await generateStructuredJson(
      DICTIONARY_SYSTEM_PROMPT,
      prompt,
      TableDocAiSchema,
      { temperature: 0.2 }
    );

    const merged = filterAndMergeAiDocs(table, aiOutput);

    if (merged.updateTable) {
      await db
        .update(entities)
        .set({
          businessDescription: merged.businessDescription,
          technicalPurpose: merged.technicalPurpose,
          provenance: merged.provenance,
          confidence: merged.confidence,
          updatedAt: now,
        })
        .where(eq(entities.id, entityId));
    }

    const entityFields = dbFields.filter((f) => f.entityId === entityId);
    const fieldIdByName = new Map(entityFields.map((f) => [f.name, f.id]));

    for (const colUpdate of merged.columnUpdates) {
      const fId = fieldIdByName.get(colUpdate.name);
      if (!fId) continue;
      await db
        .update(fields)
        .set({
          businessDescription: colUpdate.businessDescription,
          technicalDescription: colUpdate.technicalDescription,
          semanticType: colUpdate.semanticType,
          provenance: colUpdate.provenance,
          confidence: colUpdate.confidence,
          updatedAt: now,
        })
        .where(eq(fields.id, fId));
    }

    const updatedTable: TableNode = {
      ...table,
      businessDescription: merged.businessDescription ?? table.businessDescription,
      technicalPurpose: merged.technicalPurpose ?? table.technicalPurpose,
      provenance: merged.updateTable ? merged.provenance : table.provenance,
      confidence: merged.updateTable ? merged.confidence : table.confidence,
      columns: table.columns.map((c) => {
        const u = merged.columnUpdates.find((cu) => cu.name === c.name);
        if (!u) return c;
        return {
          ...c,
          businessDescription: u.businessDescription,
          technicalDescription: u.technicalDescription,
          semanticType: u.semanticType,
          provenance: u.provenance,
          confidence: u.confidence,
        };
      }),
    };

    const markdown = renderTableMarkdown(updatedTable, snapshot.relationships, {
      relationshipSummary: aiOutput.relationshipSummary,
      usagePatterns: aiOutput.usagePatterns,
      dataGovernanceNotes: aiOutput.dataGovernanceNotes,
    });
    await db
      .insert(schemaKnowledge)
      .values({
        connectionId,
        entityName: table.name,
        markdownContent: markdown,
        summary: updatedTable.businessDescription,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [schemaKnowledge.connectionId, schemaKnowledge.entityName],
        set: {
          markdownContent: markdown,
          summary: updatedTable.businessDescription,
          updatedAt: now,
        },
      });

    generatedCount++;
  }

  return {
    success: true,
    generatedCount,
    skippedCount,
    preservedApprovedCount,
    totalTables: snapshot.tables.length,
  };
}

export async function syncTableMarkdownEntry(
  connectionId: string,
  schemaName: string,
  tableName: string
): Promise<void> {
  const snapshot = await loadStoredSnapshot(connectionId);
  if (!snapshot) return;
  const table = snapshot.tables.find((t) => t.schema === schemaName && t.name === tableName);
  if (!table) return;

  const md = renderTableMarkdown(table, snapshot.relationships);
  await db
    .insert(schemaKnowledge)
    .values({
      connectionId,
      entityName: table.name,
      markdownContent: md,
      summary: table.businessDescription,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [schemaKnowledge.connectionId, schemaKnowledge.entityName],
      set: {
        markdownContent: md,
        summary: table.businessDescription,
        updatedAt: new Date(),
      },
    });
}
