import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatSafeDatabaseError } from "../privacy-guard";
import {
  buildKnowledgeDocuments,
  chunkArray,
  deduplicateKnowledgeDocuments,
} from "../retrieval-core";
import type { DatabaseSnapshot } from "../types";

function makeMinimalSnapshot(): DatabaseSnapshot {
  return {
    contractVersion: "1.0.0",
    connectionId: "conn-test-1",
    dialect: "postgres",
    databaseName: "employees",
    snapshotHash: "hash-123",
    scannedAt: new Date().toISOString(),
    scanDurationMs: 12,
    schemas: [{ name: "employees", comment: null, tableCount: 1 }],
    tables: [
      {
        schema: "employees",
        name: "department",
        type: "table",
        comment: null,
        rowCount: 9,
        indexes: [],
        constraints: [],
        columns: [
          {
            name: "id",
            dataType: "character(4)",
            nullable: false,
            defaultValue: null,
            comment: null,
            isPrimaryKey: true,
            isForeignKey: false,
            isUnique: true,
            references: null,
            ordinalPosition: 1,
            technicalDescription: null,
            businessDescription: null,
            semanticType: "identifier",
            exampleUsage: null,
            confidence: 0.95,
            provenance: "verified_db",
            isApproved: false,
          },
        ],
        technicalPurpose: null,
        businessDescription: null,
        confidence: 0.9,
        provenance: "verified_db",
        isApproved: false,
      },
    ],
    relationships: [],
    stats: {
      schemaCount: 1,
      tableCount: 1,
      viewCount: 0,
      columnCount: 1,
      relationshipCount: 0,
      indexCount: 0,
      totalEstimatedRows: 9,
    },
  };
}

describe("RAG knowledge document deduplication & chunking", () => {
  it("deduplicates exact duplicate glossary terms and prefers user_confirmed", () => {
    const docs = buildKnowledgeDocuments(makeMinimalSnapshot(), [], [
      {
        term: "Business Rule: Historical validity range on salary",
        definition: "Inferred rule",
        relatedTables: ["salary"],
        provenance: "ai_inferred",
      },
      {
        term: "Business Rule: Historical validity range on salary",
        definition: "User-verified rule covering active rows where to_date = 9999-01-01",
        relatedTables: ["salary"],
        provenance: "user_confirmed",
      },
    ]);

    const ids = docs.map((d) => d.id);
    assert.equal(new Set(ids).size, ids.length, "All doc IDs must be unique");

    const ruleDocs = docs.filter((d) =>
      d.id.startsWith("glossary:business_rule_historical_validity_range_on_salary")
    );
    assert.equal(ruleDocs.length, 1);
    assert.equal(ruleDocs[0].provenance, "user_confirmed");
    assert.match(ruleDocs[0].content, /9999-01-01/);
  });

  it("disambiguates distinct glossary terms whose slugs collide", () => {
    const docs = buildKnowledgeDocuments(makeMinimalSnapshot(), [], [
      { term: "Sales %", definition: "Percentage growth", relatedTables: [] },
      { term: "Sales $", definition: "Dollar revenue", relatedTables: [] },
    ]);

    const glossaryDocs = docs.filter((d) => d.level === "glossary");
    assert.equal(glossaryDocs.length, 2);
    assert.notEqual(glossaryDocs[0].id, glossaryDocs[1].id);
  });

  it("deduplicateKnowledgeDocuments keeps highest provenance when IDs collide directly", () => {
    const deduped = deduplicateKnowledgeDocuments([
      {
        id: "dup:1",
        connectionId: "c1",
        level: "glossary",
        provenance: "ai_inferred",
        content: "short",
        metadata: {},
      },
      {
        id: "dup:1",
        connectionId: "c1",
        level: "glossary",
        provenance: "user_confirmed",
        content: "verified",
        metadata: {},
      },
    ]);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0].provenance, "user_confirmed");
  });

  it("chunkArray splits 47 documents into compact batches of 10", () => {
    const items = Array.from({ length: 47 }, (_, i) => i);
    const chunks = chunkArray(items, 10);
    assert.deepEqual(
      chunks.map((c) => c.length),
      [10, 10, 10, 10, 7]
    );
  });
});

describe("formatSafeDatabaseError", () => {
  it("extracts Postgres cause message and strips massive Drizzle params arrays", () => {
    const hugeVector = Array.from({ length: 1024 }, (_, i) => (i * 0.001).toFixed(6)).join(",");
    const err = Object.assign(
      new Error(
        `Failed query: insert into "knowledge_embeddings" ("id", "embedding") values ($1, $2) params: abc,[${hugeVector}]`
      ),
      {
        cause: {
          code: "23505",
          message:
            'duplicate key value violates unique constraint "unique_knowledge_conn_doc"',
        },
      }
    );

    const formatted = formatSafeDatabaseError(err);
    assert.match(formatted, /unique_knowledge_conn_doc/);
    assert.match(formatted, /23505/);
    assert.doesNotMatch(formatted, /params:/i);
    assert.doesNotMatch(formatted, /0\.001000/);
    assert.ok(formatted.length <= 240);
  });

  it("strips params tail even when no cause object is present", () => {
    const longSql =
      `Failed query: insert into "knowledge_embeddings" ("id","content") values ${Array.from(
        { length: 40 },
        (_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`
      ).join(", ")} params: secret_vec,0.1234,0.5678`;
    const formatted = formatSafeDatabaseError(new Error(longSql));
    assert.doesNotMatch(formatted, /params:/i);
    assert.doesNotMatch(formatted, /secret_vec/);
    assert.match(formatted, /knowledge_embeddings/);
  });

  it("redacts connection credentials inside error messages", () => {
    const err = new Error("connect failed postgresql://admin:supersecret@db.example.com:5432/app");
    const formatted = formatSafeDatabaseError(err);
    assert.doesNotMatch(formatted, /supersecret/);
    assert.match(formatted, /\*\*\*:\*\*\*@/);
  });
});
