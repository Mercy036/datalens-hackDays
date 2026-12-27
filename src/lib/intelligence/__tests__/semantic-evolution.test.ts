import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyColumnSemantics,
  classifyTableSemantics,
  computeDocumentationCoverage,
  matchGlossaryTerms,
} from "../semantic-core";
import { classifyQueryIntent } from "../intent-core";
import {
  assertNoRowLevelData,
  redactSecretsFromText,
  suppressSmallGroups,
} from "../privacy-guard";
import { DatabaseSnapshotSchema, SCHEMA_CONTRACT_VERSION } from "../types";

const testSnapshot = DatabaseSnapshotSchema.parse({
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "conn-sem",
  databaseName: "commerce",
  dialect: "postgres",
  snapshotHash: "hash1",
  scannedAt: "2026-12-27T00:00:00.000Z",
  schemas: [{ name: "public", comment: null, tableCount: 4 }],
  tables: [
    {
      schema: "public",
      name: "customers",
      type: "table",
      rowCount: 1000,
      businessDescription: "Core customer master records",
      provenance: "user_confirmed",
      isApproved: true,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "email", dataType: "varchar", nullable: false, ordinalPosition: 2 },
        { name: "phone", dataType: "varchar", nullable: true, ordinalPosition: 3 },
      ],
    },
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 5000,
      businessDescription: "AI generated description pending review",
      provenance: "ai_inferred",
      isApproved: false,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        {
          name: "customer_id",
          dataType: "uuid",
          nullable: false,
          ordinalPosition: 2,
          isForeignKey: true,
          references: { schema: "public", table: "customers", column: "id" },
        },
        { name: "total_amount", dataType: "numeric", nullable: false, ordinalPosition: 3 },
        { name: "created_at", dataType: "timestamp", nullable: false, ordinalPosition: 4 },
        { name: "status", dataType: "varchar", nullable: false, ordinalPosition: 5 },
      ],
    },
    {
      schema: "public",
      name: "order_tags",
      type: "table",
      rowCount: 8000,
      columns: [
        { name: "order_id", dataType: "uuid", nullable: false, ordinalPosition: 1, isForeignKey: true },
        { name: "tag_id", dataType: "uuid", nullable: false, ordinalPosition: 2, isForeignKey: true },
      ],
    },
    {
      schema: "public",
      name: "audit_logs",
      type: "table",
      rowCount: 25000,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "password_hash", dataType: "text", nullable: true, ordinalPosition: 2 },
        { name: "created_at", dataType: "timestamp", nullable: false, ordinalPosition: 3 },
      ],
    },
  ],
  relationships: [
    {
      sourceSchema: "public",
      sourceTable: "orders",
      sourceColumn: "customer_id",
      targetSchema: "public",
      targetTable: "customers",
      targetColumn: "id",
      relationType: "many_to_one",
    },
  ],
  stats: {
    schemaCount: 1,
    tableCount: 4,
    viewCount: 0,
    columnCount: 13,
    relationshipCount: 1,
    indexCount: 0,
    totalEstimatedRows: 39000,
  },
});

describe("Semantic Intelligence Core", () => {
  it("classifies table entity categories and domains with evidence", () => {
    const customers = classifyTableSemantics(testSnapshot.tables[0], testSnapshot);
    assert.equal(customers.category, "master");
    assert.equal(customers.domain, "Customers & CRM");
    assert.equal(customers.provenance, "user_confirmed");
    assert.ok(customers.evidence.length > 0);

    const orders = classifyTableSemantics(testSnapshot.tables[1], testSnapshot);
    assert.equal(orders.category, "transaction");
    assert.equal(orders.domain, "Sales & Orders");

    const junction = classifyTableSemantics(testSnapshot.tables[2], testSnapshot);
    assert.equal(junction.category, "junction");

    const audit = classifyTableSemantics(testSnapshot.tables[3], testSnapshot);
    assert.equal(audit.category, "audit");
    assert.equal(audit.domain, "Analytics & Events");
  });

  it("classifies column semantic types and sensitivity flags honestly", () => {
    const email = classifyColumnSemantics(testSnapshot.tables[0].columns[1]);
    assert.equal(email.semanticCategory, "email");
    assert.equal(email.sensitivity, "pii");
    assert.equal(email.provenance, "ai_inferred");

    const secret = classifyColumnSemantics(testSnapshot.tables[3].columns[1]);
    assert.equal(secret.semanticCategory, "secret");
    assert.equal(secret.sensitivity, "sensitive");

    const pk = classifyColumnSemantics(testSnapshot.tables[0].columns[0]);
    assert.equal(pk.semanticCategory, "identifier");
    assert.equal(pk.provenance, "verified_db");

    const amount = classifyColumnSemantics(testSnapshot.tables[1].columns[2]);
    assert.equal(amount.semanticCategory, "currency");
  });

  it("computes accurate documentation coverage and review queue", () => {
    const cov = computeDocumentationCoverage(testSnapshot);
    assert.equal(cov.totalTables, 4);
    assert.equal(cov.documentedTables, 2);
    assert.equal(cov.approvedTables, 1);
    assert.equal(cov.aiInferredTables, 1);
    assert.equal(cov.reviewQueueCount, 1);
    assert.equal(cov.undocumentedTables, 2);
    assert.equal(cov.coveragePct, 50);
    assert.ok(cov.domainCount >= 3);
  });

  it("matches glossary terms and synonyms cleanly", () => {
    const terms = [
      { id: "1", term: "Monthly Revenue", definition: "Sum of paid orders", synonyms: ["MRR", "Turnover"] },
      { id: "2", term: "Active User", definition: "Logged in within 30 days", synonyms: ["MAU"] },
    ];
    const m1 = matchGlossaryTerms("What is our MRR this month?", terms);
    assert.equal(m1.length, 1);
    assert.equal(m1[0].term.id, "1");
    assert.equal(m1[0].matchedOn, "MRR");

    const m2 = matchGlossaryTerms("Define active user retention", terms);
    assert.equal(m2[0].term.id, "2");
  });
});

describe("Intent Classification", () => {
  it("routes questions to the appropriate intent and tools", () => {
    assert.equal(classifyQueryIntent("What breaks if we drop customers.email?").intent, "impact_analysis");
    assert.equal(classifyQueryIntent("Which tables have missing primary keys or PII?").intent, "data_quality");
    assert.equal(classifyQueryIntent("Show the join path between orders and customers").intent, "relationship_discovery");
    assert.equal(classifyQueryIntent("Generate a SQL query showing monthly order count").intent, "sql_generation");
    assert.equal(classifyQueryIntent("How is Net Sales defined in the glossary?").intent, "business_metric");
    assert.equal(classifyQueryIntent("Explain the entire database architecture").intent, "schema_exploration");
  });
});

describe("Privacy Guard & Aggregate Disclosure", () => {
  it("blocks raw row payload keys from AI requests", () => {
    assert.throws(() => assertNoRowLevelData({ rows: [{ email: "a@b.com" }] }));
    assert.doesNotThrow(() => assertNoRowLevelData({ table: "orders", columnCount: 5 }));
  });

  it("redacts URI passwords and API keys from logs", () => {
    const dirty = "Failed postgresql://admin:s3cr3tPass@db.host:5432/prod with key sk-abcdef1234567890abcd and Bearer eyJhbGciOiJIUzI1NiJ9.abc";
    const clean = redactSecretsFromText(dirty);
    assert.ok(!clean.includes("s3cr3tPass"));
    assert.ok(!clean.includes("sk-abcdef1234567890abcd"));
    assert.ok(!clean.includes("eyJhbGciOiJIUzI1NiJ9"));
    assert.ok(clean.includes("***:***@"));
  });

  it("suppresses small groups below threshold", () => {
    const { rows, suppressedCount } = suppressSmallGroups(
      [
        { group: "A", count: 120 },
        { group: "B", count: 2 },
        { group: "C", count: 4 },
      ],
      "count",
      5
    );
    assert.equal(suppressedCount, 2);
    assert.equal(rows[0].count, 120);
    assert.equal(rows[1].count, null);
    assert.equal(rows[2].count, null);
  });
});
