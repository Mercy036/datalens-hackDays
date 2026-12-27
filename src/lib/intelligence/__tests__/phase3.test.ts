import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildKnowledgeDocuments,
  computeBm25Scores,
  expandRelatedTables,
  findShortestJoinPath,
  reciprocalRankFusion,
} from "../retrieval-core";
import { computeSnapshotHash } from "../diff";
import { SCHEMA_CONTRACT_VERSION, type DatabaseSnapshot, type RelationshipEdge } from "../types";

const rels: RelationshipEdge[] = [
  {
    constraintName: "fk_orders_customer",
    sourceSchema: "public",
    sourceTable: "orders",
    sourceColumn: "customer_id",
    targetSchema: "public",
    targetTable: "customers",
    targetColumn: "id",
    relationType: "one_to_many",
    onDelete: "CASCADE",
    onUpdate: null,
    provenance: "verified_db",
  },
  {
    constraintName: "fk_payments_order",
    sourceSchema: "public",
    sourceTable: "payments",
    sourceColumn: "order_id",
    targetSchema: "public",
    targetTable: "orders",
    targetColumn: "id",
    relationType: "one_to_many",
    onDelete: "CASCADE",
    onUpdate: null,
    provenance: "verified_db",
  },
];

const snapshot: DatabaseSnapshot = {
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "c1",
  dialect: "postgres",
  databaseName: "shop",
  scannedAt: new Date().toISOString(),
  scanDurationMs: 10,
  snapshotHash: "abc",
  schemas: [{ name: "public", comment: null, tableCount: 3 }],
  tables: [
    {
      schema: "public",
      name: "customers",
      type: "table",
      rowCount: 100,
      comment: null,
      businessDescription: "Registered buyers",
      technicalPurpose: "Master entity",
      columns: [
        {
          name: "id",
          dataType: "integer",
          nullable: false,
          defaultValue: null,
          ordinalPosition: 1,
          isPrimaryKey: true,
          isForeignKey: false,
          isUnique: true,
          references: null,
          comment: null,
          businessDescription: "Customer identifier",
          technicalDescription: null,
          semanticType: "identifier",
          exampleUsage: null,
          provenance: "user_confirmed",
          confidence: 1,
          isApproved: true,
        },
      ],
      indexes: [],
      constraints: [],
      provenance: "user_confirmed",
      confidence: 1,
      isApproved: true,
    },
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 500,
      comment: null,
      businessDescription: "Purchase orders placed by customers",
      technicalPurpose: "Transactional table",
      columns: [
        {
          name: "customer_id",
          dataType: "integer",
          nullable: false,
          defaultValue: null,
          ordinalPosition: 1,
          isPrimaryKey: false,
          isForeignKey: true,
          isUnique: false,
          references: { schema: "public", table: "customers", column: "id" },
          comment: null,
          businessDescription: "Buyer reference",
          technicalDescription: null,
          semanticType: "foreign_key",
          exampleUsage: null,
          provenance: "ai_inferred",
          confidence: 0.9,
          isApproved: false,
        },
      ],
      indexes: [],
      constraints: [],
      provenance: "ai_inferred",
      confidence: 0.9,
      isApproved: false,
    },
    {
      schema: "public",
      name: "payments",
      type: "table",
      rowCount: 480,
      comment: null,
      businessDescription: "Payment transactions for orders",
      technicalPurpose: "Financial ledger",
      columns: [
        {
          name: "amount_cents",
          dataType: "integer",
          nullable: false,
          defaultValue: null,
          ordinalPosition: 1,
          isPrimaryKey: false,
          isForeignKey: false,
          isUnique: false,
          references: null,
          comment: null,
          businessDescription: "Transaction amount in cents",
          technicalDescription: null,
          semanticType: "currency_amount",
          exampleUsage: null,
          provenance: "ai_inferred",
          confidence: 0.9,
          isApproved: false,
        },
      ],
      indexes: [],
      constraints: [],
      provenance: "ai_inferred",
      confidence: 0.9,
      isApproved: false,
    },
  ],
  relationships: rels,
  stats: {
    schemaCount: 1,
    tableCount: 3,
    viewCount: 0,
    columnCount: 3,
    relationshipCount: 2,
    indexCount: 0,
    totalEstimatedRows: 1080,
  },
};
snapshot.snapshotHash = computeSnapshotHash(snapshot.tables, rels);

describe("Phase 3: Multi-Level Knowledge Graph & Hybrid RAG", () => {
  it("builds metadata-only documents across all 7 levels", () => {
    const docs = buildKnowledgeDocuments(
      snapshot,
      [
        {
          ruleCode: "MISSING_PK",
          severity: "high",
          schemaName: "public",
          tableName: "payments",
          title: "Table has no primary key",
          remediation: "Add a PRIMARY KEY constraint.",
        },
      ],
      [
        {
          term: "GMV",
          definition: "Gross Merchandise Value summed from payments.amount_cents",
          relatedTables: ["payments", "orders"],
        },
      ]
    );
    const levels = new Set(docs.map((d) => d.level));
    assert.deepEqual(
      Array.from(levels).sort(),
      ["column", "database", "glossary", "quality", "relationship", "schema", "table"]
    );
  });

  it("scores relevant tables higher with BM25", () => {
    const docs = buildKnowledgeDocuments(snapshot);
    const ranked = computeBm25Scores("payment transaction amount", docs);
    assert.ok(ranked.length > 0);
    assert.equal(ranked[0].doc.tableName, "payments");
  });

  it("fuses rankings properly with RRF", () => {
    const fused = reciprocalRankFusion([
      [{ id: "a" }, { id: "b" }],
      [{ id: "b" }, { id: "c" }],
    ]);
    assert.ok((fused.get("b") ?? 0) > (fused.get("a") ?? 0));
    assert.ok((fused.get("a") ?? 0) > (fused.get("c") ?? 0));
  });

  it("expands 1-hop related tables and finds shortest FK join path", () => {
    const expanded = expandRelatedTables(["customers"], rels, 1);
    assert.ok(expanded.includes("customers"));
    assert.ok(expanded.includes("orders"));
    assert.ok(!expanded.includes("payments"));

    const path = findShortestJoinPath("customers", "payments", rels);
    assert.ok(path && path.length === 2);
  });
});
