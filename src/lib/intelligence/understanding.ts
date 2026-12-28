import { z } from "zod";
import { assertNoRowLevelData, generateStructuredJson } from "./ai";
import { buildDeterministicUnderstanding } from "./understanding-core";
import type { DatabaseUnderstanding } from "./understanding-types";
import type { DatabaseSnapshot } from "./types";

const AiEnrichmentSchema = z.object({
  overview: z
    .object({
      summary: z.string(),
      businessDomain: z.string(),
      likelyUseCase: z.string(),
      confidence: z.number().min(0).max(1),
    })
    .optional(),
  tables: z
    .array(
      z.object({
        name: z.string(),
        purpose: z.string(),
        domain: z.string().optional(),
        category: z.string().optional(),
        confidence: z.number().min(0).max(1).optional(),
        columnMeanings: z
          .array(z.object({ name: z.string(), businessMeaning: z.string() }))
          .optional(),
      })
    )
    .optional(),
  metrics: z
    .array(
      z.object({
        name: z.string(),
        definition: z.string(),
        formulaSql: z.string(),
        sourceTables: z.array(z.string()).default([]),
        unit: z.string().optional(),
      })
    )
    .optional(),
  rules: z
    .array(
      z.object({
        title: z.string(),
        description: z.string(),
        relatedTables: z.array(z.string()).default([]),
      })
    )
    .optional(),
  ambiguities: z
    .array(
      z.object({
        target: z.string(),
        question: z.string(),
        reason: z.string().optional(),
      })
    )
    .optional(),
});

/**
 * Generates an enriched AI Understanding draft strictly from canonical schema metadata
 * (ZERO raw rows sent to Gemini). Always merges on top of the deterministic baseline so
 * every real table/column/FK is guaranteed present even on very large schemas or LLM errors.
 */
export async function generateAiUnderstandingDraft(
  snapshot: DatabaseSnapshot
): Promise<DatabaseUnderstanding> {
  const baseline = buildDeterministicUnderstanding(snapshot);

  if (!process.env.GEMINI_API_KEY && !process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    return baseline;
  }

  // Send compact metadata summary only (caps huge 300+ table schemas cleanly)
  const metadataPayload = {
    dialect: snapshot.dialect,
    databaseName: snapshot.databaseName,
    stats: snapshot.stats,
    tables: snapshot.tables.slice(0, 45).map((t) => ({
      schema: t.schema,
      name: t.name,
      type: t.type,
      estimatedRowCount: t.rowCount,
      comment: t.comment,
      columns: t.columns.slice(0, 30).map((c) => ({
        name: c.name,
        dataType: c.dataType,
        nullable: c.nullable,
        isPK: c.isPrimaryKey,
        isFK: c.isForeignKey,
        references: c.references ? `${c.references.table}.${c.references.column}` : null,
      })),
    })),
    relationships: snapshot.relationships.slice(0, 60).map((r) => ({
      from: `${r.sourceTable}.${r.sourceColumn}`,
      to: `${r.targetTable}.${r.targetColumn}`,
    })),
  };

  assertNoRowLevelData(metadataPayload);

  const systemPrompt = `You are a Principal Database Analyst collaborating with a user BEFORE generating any documentation, dashboards, or RAG index.
You operate in STRICT ZERO-ROW PRIVACY MODE: you see ONLY schema metadata (tables, columns, types, PK/FK, comments, estimated row counts).

Analyze the schema metadata and return a structured JSON interpretation:
- overview: clear summary of what the database represents, likely business domain, and primary use case (confidence 0..1).
- tables: for each table, concise human-friendly business purpose, domain, category, and key column business meanings. NEVER invent tables or columns.
- metrics: 4-8 practical KPIs derivable from exact existing columns with valid read-only SQL formulas (${snapshot.dialect}).
- rules: 3-6 inferred business rules or operational workflows (e.g. effective-date ranges, status lifecycles, soft deletes).
- ambiguities: 3-6 sharp clarification questions about unclear columns, status codes, historical flags, or metric definitions that you genuinely cannot confirm from metadata alone.

Keep everything concise, grounded, and honest about uncertainty.`;

  const userPrompt = `SCHEMA METADATA (zero rows):\n${JSON.stringify(metadataPayload)}`;

  let enriched: z.infer<typeof AiEnrichmentSchema>;
  try {
    enriched = await generateStructuredJson(systemPrompt, userPrompt, AiEnrichmentSchema, {
      temperature: 0.2,
    });
  } catch (err) {
    console.warn("[Understanding] AI enrichment failed, falling back to deterministic draft:", err);
    return baseline;
  }

  // Merge AI insights safely onto the deterministic baseline (never drop or invent tables!)
  if (enriched.overview) {
    baseline.overview = {
      summary: enriched.overview.summary || baseline.overview.summary,
      businessDomain: enriched.overview.businessDomain || baseline.overview.businessDomain,
      likelyUseCase: enriched.overview.likelyUseCase || baseline.overview.likelyUseCase,
      confidence: enriched.overview.confidence ?? baseline.overview.confidence,
      verified: false,
    };
  }

  if (enriched.tables?.length) {
    const byName = new Map(enriched.tables.map((t) => [t.name.toLowerCase(), t]));
    baseline.tables = baseline.tables.map((tbl) => {
      const hit = byName.get(tbl.name.toLowerCase());
      if (!hit) return tbl;
      const colMeaningMap = new Map(
        (hit.columnMeanings ?? []).map((c) => [c.name.toLowerCase(), c.businessMeaning])
      );
      return {
        ...tbl,
        purpose: hit.purpose || tbl.purpose,
        domain: hit.domain || tbl.domain,
        category: hit.category || tbl.category,
        confidence: hit.confidence ?? tbl.confidence,
        columns: tbl.columns.map((c) => ({
          ...c,
          businessMeaning: colMeaningMap.get(c.name.toLowerCase()) || c.businessMeaning,
        })),
      };
    });
  }

  if (enriched.metrics?.length) {
    baseline.metrics = enriched.metrics.map((m, idx) => ({
      id: `ai-metric-${idx + 1}`,
      name: m.name,
      definition: m.definition,
      formulaSql: m.formulaSql,
      sourceTables: m.sourceTables,
      unit: m.unit ?? "",
      confidence: 0.72,
      verified: false,
      included: true,
    }));
  }

  if (enriched.rules?.length) {
    baseline.rules = enriched.rules.map((r, idx) => ({
      id: `ai-rule-${idx + 1}`,
      title: r.title,
      description: r.description,
      relatedTables: r.relatedTables,
      confidence: 0.65,
      verified: false,
    }));
  }

  if (enriched.ambiguities?.length) {
    const seenTargets = new Set(baseline.ambiguities.map((a) => a.target.toLowerCase()));
    const aiAmbs = enriched.ambiguities
      .filter((a) => !seenTargets.has(a.target.toLowerCase()))
      .map((a, idx) => ({
        id: `ai-amb-${idx + 1}`,
        target: a.target,
        question: a.question,
        reason: a.reason ?? "Requires business context confirmation.",
        answer: "",
        status: "open" as const,
      }));
    baseline.ambiguities = [...aiAmbs, ...baseline.ambiguities].slice(0, 12);
  }

  return baseline;
}
