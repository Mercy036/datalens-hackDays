import { assertNoRowLevelData } from "./ai";
import {
  type DatabaseSnapshot,
  type Provenance,
  type RelationshipEdge,
  tableKey,
} from "./types";

export type KnowledgeLevel =
  | "database"
  | "schema"
  | "table"
  | "column"
  | "relationship"
  | "quality"
  | "glossary";

export type KnowledgeDocument = {
  id: string; // deterministic logical key within connection
  connectionId: string;
  level: KnowledgeLevel;
  schemaName?: string;
  tableName?: string;
  columnName?: string;
  provenance: Provenance;
  content: string;
  metadata: Record<string, string | number | boolean | null>;
};

export type QualityFindingInput = {
  ruleCode: string;
  severity: string;
  schemaName: string;
  tableName?: string | null;
  columnName?: string | null;
  title: string;
  remediation: string;
};

export type GlossaryTermInput = {
  term: string;
  definition: string;
  relatedTables: string[];
  provenance?: Provenance;
};

/**
 * Generates multi-level, STRICTLY metadata-only knowledge documents from a canonical snapshot.
 * Zero row-level values are ever included.
 */
export function buildKnowledgeDocuments(
  snapshot: DatabaseSnapshot,
  qualityFindings: QualityFindingInput[] = [],
  glossaryTerms: GlossaryTermInput[] = []
): KnowledgeDocument[] {
  const docs: KnowledgeDocument[] = [];
  const connId = snapshot.connectionId;

  // 1. Database-level summary
  const tableNamesList = snapshot.tables
    .map((t) => tableKey(t.schema, t.name))
    .slice(0, 60)
    .join(", ");
  docs.push({
    id: `db:${connId}`,
    connectionId: connId,
    level: "database",
    provenance: "verified_db",
    content: [
      `Database Summary (${snapshot.dialect}${snapshot.databaseName ? ` — ${snapshot.databaseName}` : ""})`,
      `Schemas: ${snapshot.stats.schemaCount} (${snapshot.schemas.map((s) => s.name).join(", ")})`,
      `Tables: ${snapshot.stats.tableCount}, Views: ${snapshot.stats.viewCount}, Columns: ${snapshot.stats.columnCount}, Relationships: ${snapshot.stats.relationshipCount}, Indexes: ${snapshot.stats.indexCount}`,
      `Estimated total rows: ${snapshot.stats.totalEstimatedRows.toLocaleString()}`,
      `Entities: ${tableNamesList}`,
    ].join("\n"),
    metadata: {
      dialect: snapshot.dialect,
      tableCount: snapshot.stats.tableCount,
      columnCount: snapshot.stats.columnCount,
      relationshipCount: snapshot.stats.relationshipCount,
    },
  });

  // 2. Schema-level summaries
  for (const s of snapshot.schemas) {
    const schemaTables = snapshot.tables.filter((t) => t.schema === s.name);
    docs.push({
      id: `schema:${s.name}`,
      connectionId: connId,
      level: "schema",
      schemaName: s.name,
      provenance: "verified_db",
      content: [
        `Schema: ${s.name}`,
        s.comment ? `DB Comment: ${s.comment}` : "",
        `Contains ${schemaTables.length} table(s)/view(s): ${schemaTables.map((t) => t.name).join(", ")}`,
      ]
        .filter(Boolean)
        .join("\n"),
      metadata: {
        schemaName: s.name,
        tableCount: schemaTables.length,
      },
    });
  }

  // 3. Table-level & 4. Column-level documentation
  for (const t of snapshot.tables) {
    const tKey = tableKey(t.schema, t.name);
    const pkCols = t.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
    const fkCols = t.columns
      .filter((c) => c.isForeignKey && c.references)
      .map((c) => `${c.name} -> ${c.references!.schema}.${c.references!.table}.${c.references!.column}`);

    const colSummary = t.columns
      .map((c) => {
        const flags = [
          c.isPrimaryKey ? "PK" : "",
          c.isForeignKey ? "FK" : "",
          !c.nullable ? "NOT NULL" : "",
        ]
          .filter(Boolean)
          .join(",");
        const desc = c.businessDescription || c.comment || "";
        return `${c.name} (${c.dataType}${flags ? ` [${flags}]` : ""})${desc ? `: ${desc}` : ""}`;
      })
      .join("; ");

    docs.push({
      id: `table:${tKey}`,
      connectionId: connId,
      level: "table",
      schemaName: t.schema,
      tableName: t.name,
      provenance: t.businessDescription ? t.provenance : t.comment ? "verified_db" : "unknown",
      content: [
        `Table: ${tKey} (${t.type}${t.rowCount != null ? `, ~${t.rowCount.toLocaleString()} rows` : ""})`,
        t.businessDescription
          ? `Description [${t.provenance}]: ${t.businessDescription}`
          : t.comment
            ? `DB Comment [verified_db]: ${t.comment}`
            : "",
        t.technicalPurpose ? `Technical Purpose: ${t.technicalPurpose}` : "",
        `Primary Key: ${pkCols.join(", ") || "None"}`,
        fkCols.length > 0 ? `Foreign Keys: ${fkCols.join("; ")}` : "",
        t.indexes.length > 0
          ? `Indexes: ${t.indexes.map((i) => `${i.name}(${i.columns.join(",")})`).join(", ")}`
          : "",
        `Columns: ${colSummary}`,
      ]
        .filter(Boolean)
        .join("\n"),
      metadata: {
        schemaName: t.schema,
        tableName: t.name,
        tableType: t.type,
        columnCount: t.columns.length,
        hasPrimaryKey: pkCols.length > 0,
        isApproved: t.isApproved,
      },
    });

    for (const c of t.columns) {
      const desc = c.businessDescription || c.comment || c.technicalDescription;
      const flags = [
        c.isPrimaryKey ? "PRIMARY KEY" : "",
        c.isForeignKey ? "FOREIGN KEY" : "",
        c.isUnique && !c.isPrimaryKey ? "UNIQUE" : "",
        c.nullable ? "NULLABLE" : "NOT NULL",
      ]
        .filter(Boolean)
        .join(", ");

      docs.push({
        id: `column:${tKey}.${c.name}`,
        connectionId: connId,
        level: "column",
        schemaName: t.schema,
        tableName: t.name,
        columnName: c.name,
        provenance: c.businessDescription ? c.provenance : c.comment ? "verified_db" : "unknown",
        content: [
          `Column: ${tKey}.${c.name} (${c.dataType}, ${flags})`,
          c.semanticType ? `Semantic Type: ${c.semanticType}` : "",
          c.references
            ? `References: ${c.references.schema}.${c.references.table}.${c.references.column}`
            : "",
          desc ? `Description [${c.businessDescription ? c.provenance : "verified_db"}]: ${desc}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
        metadata: {
          schemaName: t.schema,
          tableName: t.name,
          columnName: c.name,
          dataType: c.dataType,
          isPrimaryKey: c.isPrimaryKey,
          isForeignKey: c.isForeignKey,
          semanticType: c.semanticType,
          isApproved: c.isApproved,
        },
      });
    }
  }

  // 5. Relationship-level descriptions
  for (const r of snapshot.relationships) {
    const id = `rel:${r.sourceSchema}.${r.sourceTable}.${r.sourceColumn}->${r.targetSchema}.${r.targetTable}.${r.targetColumn}`;
    docs.push({
      id,
      connectionId: connId,
      level: "relationship",
      schemaName: r.sourceSchema,
      tableName: r.sourceTable,
      columnName: r.sourceColumn,
      provenance: r.provenance,
      content: `Relationship [${r.provenance}]: ${r.sourceSchema}.${r.sourceTable}.${r.sourceColumn} references ${r.targetSchema}.${r.targetTable}.${r.targetColumn} (${r.relationType}${r.onDelete ? `, ON DELETE ${r.onDelete}` : ""}).`,
      metadata: {
        sourceTable: r.sourceTable,
        targetTable: r.targetTable,
        relationType: r.relationType,
      },
    });
  }

  // 6. Deterministic quality findings
  for (const q of qualityFindings) {
    const target = q.tableName
      ? q.columnName
        ? `${q.schemaName}.${q.tableName}.${q.columnName}`
        : `${q.schemaName}.${q.tableName}`
      : q.schemaName;
    docs.push({
      id: `quality:${q.ruleCode}:${target}`,
      connectionId: connId,
      level: "quality",
      schemaName: q.schemaName,
      tableName: q.tableName ?? undefined,
      columnName: q.columnName ?? undefined,
      provenance: "verified_db",
      content: `Quality Finding [${q.severity.toUpperCase()} / ${q.ruleCode}] on ${target}: ${q.title}. Remediation: ${q.remediation}`,
      metadata: {
        ruleCode: q.ruleCode,
        severity: q.severity,
        tableName: q.tableName ?? null,
      },
    });
  }

  // 7. Approved business glossary terms (disambiguate distinct terms sharing a slug,
  //    collapse exact duplicate terms via deduplicateKnowledgeDocuments below)
  const slugToTerm = new Map<string, string>();
  for (const g of glossaryTerms) {
    const normalizedTerm = g.term.trim().toLowerCase();
    const baseSlug = normalizedTerm.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "term";
    let slug = baseSlug;
    let suffix = 2;
    while (slugToTerm.has(slug) && slugToTerm.get(slug) !== normalizedTerm) {
      slug = `${baseSlug}_${suffix++}`;
    }
    slugToTerm.set(slug, normalizedTerm);

    docs.push({
      id: `glossary:${slug}`,
      connectionId: connId,
      level: "glossary",
      provenance: g.provenance ?? "user_confirmed",
      content: `Business Term "${g.term}": ${g.definition}${g.relatedTables.length > 0 ? ` (Related tables: ${g.relatedTables.join(", ")})` : ""}`,
      metadata: {
        term: g.term,
      },
    });
  }

  const uniqueDocs = deduplicateKnowledgeDocuments(docs);

  // Safety check: ensure no document metadata accidentally carries row payloads
  for (const d of uniqueDocs) {
    assertNoRowLevelData(d.metadata);
  }

  return uniqueDocs;
}

const PROVENANCE_RANK: Record<Provenance, number> = {
  user_confirmed: 4,
  verified_db: 3,
  ai_inferred: 2,
  unknown: 1,
};

/**
 * Guarantees unique `doc.id` values per batch so Postgres `unique_knowledge_conn_doc`
 * never fails when duplicate glossary terms, relationships, or findings are present.
 * Keeps the highest-provenance (and richest) entry on collision.
 */
export function deduplicateKnowledgeDocuments(docs: KnowledgeDocument[]): KnowledgeDocument[] {
  const byId = new Map<string, KnowledgeDocument>();
  for (const doc of docs) {
    const existing = byId.get(doc.id);
    if (!existing) {
      byId.set(doc.id, doc);
      continue;
    }
    const existingRank = PROVENANCE_RANK[existing.provenance] ?? 0;
    const nextRank = PROVENANCE_RANK[doc.provenance] ?? 0;
    if (
      nextRank > existingRank ||
      (nextRank === existingRank && doc.content.length >= existing.content.length)
    ) {
      byId.set(doc.id, doc);
    }
  }
  return Array.from(byId.values());
}

/**
 * Splits an array into bounded chunks so batched inserts stay well within HTTP payload limits.
 */
export function chunkArray<T>(items: T[], size: number): T[][] {
  const safeSize = Math.max(1, Math.floor(size));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// BM25 Keyword Scoring & Reciprocal Rank Fusion (RRF)
// ---------------------------------------------------------------------------
const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "in", "on", "at", "to", "for",
  "of", "with", "by", "from", "and", "or", "not", "what", "which", "who", "how",
  "show", "me", "find", "list", "get", "give", "tell", "about", "explain", "all",
  "can", "do", "does", "my", "our", "this", "that", "it", "be", "have", "has",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .flatMap((tok) => (tok.includes("_") ? [tok, ...tok.split("_")] : [tok]))
    .filter((tok) => tok.length > 1 && !STOPWORDS.has(tok));
}

export function computeBm25Scores(
  query: string,
  docs: KnowledgeDocument[],
  k1 = 1.5,
  b = 0.75
): Array<{ doc: KnowledgeDocument; score: number }> {
  const queryTerms = Array.from(new Set(tokenize(query)));
  if (queryTerms.length === 0 || docs.length === 0) return [];

  const docTokens = docs.map((d) => tokenize(d.content));
  const avgDocLen =
    docTokens.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, docs.length);

  // Document frequency per query term
  const df = new Map<string, number>();
  for (const term of queryTerms) {
    let count = 0;
    for (const toks of docTokens) {
      if (toks.includes(term)) count++;
    }
    df.set(term, count);
  }

  const N = docs.length;
  const results: Array<{ doc: KnowledgeDocument; score: number }> = [];

  for (let i = 0; i < docs.length; i++) {
    const toks = docTokens[i];
    const docLen = toks.length;
    if (docLen === 0) continue;

    const tfMap = new Map<string, number>();
    for (const tok of toks) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }

    let score = 0;
    for (const term of queryTerms) {
      const tf = tfMap.get(term) ?? 0;
      if (tf === 0) continue;
      const nq = df.get(term) ?? 0;
      const idf = Math.log((N - nq + 0.5) / (nq + 0.5) + 1);
      const denom = tf + k1 * (1 - b + b * (docLen / Math.max(1, avgDocLen)));
      score += idf * ((tf * (k1 + 1)) / denom);
    }

    if (score > 0) {
      // Slight preference for table-level docs when tying with individual columns
      const boost = docs[i].level === "table" ? 1.15 : docs[i].level === "glossary" ? 1.2 : 1.0;
      results.push({ doc: docs[i], score: score * boost });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

/**
 * Reciprocal Rank Fusion merges ranked lists from vector search, BM25, and graph expansion.
 */
export function reciprocalRankFusion(
  rankings: Array<{ id: string; weight?: number }[]>,
  k = 60
): Map<string, number> {
  const fused = new Map<string, number>();
  for (const list of rankings) {
    for (let rank = 0; rank < list.length; rank++) {
      const item = list[rank];
      const weight = item.weight ?? 1;
      const prev = fused.get(item.id) ?? 0;
      fused.set(item.id, prev + weight / (k + rank + 1));
    }
  }
  return fused;
}

/**
 * Pure FK relationship expansion (used directly or as fallback when Neo4j is unreachable).
 */
export function expandRelatedTables(
  seedTables: string[],
  relationships: RelationshipEdge[],
  maxHops = 1
): string[] {
  const visited = new Set(seedTables.map((t) => t.toLowerCase()));
  const result = new Set<string>(seedTables);
  let frontier = [...seedTables];

  for (let hop = 0; hop < maxHops; hop++) {
    const nextFrontier: string[] = [];
    for (const table of frontier) {
      const lower = table.toLowerCase();
      for (const rel of relationships) {
        const srcFull = `${rel.sourceSchema}.${rel.sourceTable}`;
        const tgtFull = `${rel.targetSchema}.${rel.targetTable}`;
        const srcMatch = rel.sourceTable.toLowerCase() === lower || srcFull.toLowerCase() === lower;
        const tgtMatch = rel.targetTable.toLowerCase() === lower || tgtFull.toLowerCase() === lower;

        if (srcMatch && !visited.has(rel.targetTable.toLowerCase())) {
          visited.add(rel.targetTable.toLowerCase());
          result.add(rel.targetTable);
          nextFrontier.push(rel.targetTable);
        }
        if (tgtMatch && !visited.has(rel.sourceTable.toLowerCase())) {
          visited.add(rel.sourceTable.toLowerCase());
          result.add(rel.sourceTable);
          nextFrontier.push(rel.sourceTable);
        }
      }
    }
    frontier = nextFrontier;
  }

  return Array.from(result);
}

/**
 * Finds the shortest FK join path between two tables using BFS over canonical relationships.
 */
export function findShortestJoinPath(
  sourceTable: string,
  targetTable: string,
  relationships: RelationshipEdge[]
): RelationshipEdge[] | null {
  const srcLower = sourceTable.toLowerCase();
  const tgtLower = targetTable.toLowerCase();
  if (srcLower === tgtLower) return [];

  const visited = new Set<string>([srcLower]);
  const queue: Array<{ table: string; path: RelationshipEdge[] }> = [
    { table: srcLower, path: [] },
  ];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const rel of relationships) {
      const rSrc = rel.sourceTable.toLowerCase();
      const rTgt = rel.targetTable.toLowerCase();
      let neighbor: string | null = null;
      if (rSrc === current.table) neighbor = rTgt;
      else if (rTgt === current.table) neighbor = rSrc;
      if (!neighbor || visited.has(neighbor)) continue;

      const nextPath = [...current.path, rel];
      if (neighbor === tgtLower) return nextPath;
      visited.add(neighbor);
      queue.push({ table: neighbor, path: nextPath });
    }
  }

  return null;
}
