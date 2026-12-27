import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { analyzeSchemaQuality } from "../quality-core";
import { validateSqlAgainstSnapshot } from "../sql-validator";
import { computeSnapshotHash } from "../diff";
import { SCHEMA_CONTRACT_VERSION, type DatabaseSnapshot } from "../types";

const testSnapshot: DatabaseSnapshot = {
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "c1",
  dialect: "postgres",
  databaseName: "testdb",
  scannedAt: new Date().toISOString(),
  scanDurationMs: 5,
  snapshotHash: "hash",
  schemas: [{ name: "public", comment: null, tableCount: 2 }],
  tables: [
    {
      schema: "public",
      name: "users",
      type: "table",
      rowCount: 10,
      comment: null,
      businessDescription: null,
      technicalPurpose: null,
      columns: [
        {
          name: "id",
          dataType: "integer",
          nullable: false,
          defaultValue: null,
          ordinalPosition: 1,
          isPrimaryKey: false, // trigger MISSING_PRIMARY_KEY
          isForeignKey: false,
          isUnique: false,
          references: null,
          comment: null,
          businessDescription: null,
          technicalDescription: null,
          semanticType: null,
          exampleUsage: null,
          provenance: "verified_db",
          confidence: 1,
          isApproved: false,
        },
        {
          name: "user_email",
          dataType: "text",
          nullable: true,
          defaultValue: null,
          ordinalPosition: 2,
          isPrimaryKey: false,
          isForeignKey: false,
          isUnique: false,
          references: null,
          comment: null,
          businessDescription: null,
          technicalDescription: null,
          semanticType: null,
          exampleUsage: null,
          provenance: "verified_db",
          confidence: 1,
          isApproved: false,
        },
        {
          name: "firstName", // triggers NAMING_INCONSISTENCY with user_email
          dataType: "text",
          nullable: true,
          defaultValue: null,
          ordinalPosition: 3,
          isPrimaryKey: false,
          isForeignKey: false,
          isUnique: false,
          references: null,
          comment: null,
          businessDescription: null,
          technicalDescription: null,
          semanticType: null,
          exampleUsage: null,
          provenance: "verified_db",
          confidence: 1,
          isApproved: false,
        },
      ],
      indexes: [
        { name: "idx_a", columns: ["user_email"], isUnique: false, isPrimary: false, method: "btree", definition: null },
        { name: "idx_b", columns: ["user_email"], isUnique: false, isPrimary: false, method: "btree", definition: null },
      ],
      constraints: [],
      provenance: "verified_db",
      confidence: 1,
      isApproved: false,
    },
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 50,
      comment: "Orders",
      businessDescription: "Customer orders",
      technicalPurpose: null,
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
          businessDescription: null,
          technicalDescription: null,
          semanticType: null,
          exampleUsage: null,
          provenance: "verified_db",
          confidence: 1,
          isApproved: false,
        },
        {
          name: "user_id",
          dataType: "integer",
          nullable: false,
          defaultValue: null,
          ordinalPosition: 2,
          isPrimaryKey: false,
          isForeignKey: true,
          isUnique: false,
          references: { schema: "public", table: "users", column: "id" },
          comment: null,
          businessDescription: null,
          technicalDescription: null,
          semanticType: null,
          exampleUsage: null,
          provenance: "verified_db",
          confidence: 1,
          isApproved: false,
        },
      ],
      indexes: [
        { name: "orders_pkey", columns: ["id"], isUnique: true, isPrimary: true, method: "btree", definition: null },
      ],
      constraints: [],
      provenance: "verified_db",
      confidence: 1,
      isApproved: false,
    },
  ],
  relationships: [
    {
      constraintName: "fk_orders_user",
      sourceSchema: "public",
      sourceTable: "orders",
      sourceColumn: "user_id",
      targetSchema: "public",
      targetTable: "users",
      targetColumn: "id",
      relationType: "one_to_many",
      onDelete: null,
      onUpdate: null,
      provenance: "verified_db",
    },
  ],
  stats: {
    schemaCount: 1,
    tableCount: 2,
    viewCount: 0,
    columnCount: 5,
    relationshipCount: 1,
    indexCount: 3,
    totalEstimatedRows: 60,
  },
};
testSnapshot.snapshotHash = computeSnapshotHash(testSnapshot.tables, testSnapshot.relationships);

describe("Phase 4 & 5: SQL Validator & Deterministic Quality Engine", () => {
  it("detects missing PK, unindexed FK, duplicate index, PII, and mixed naming deterministically", () => {
    const report = analyzeSchemaQuality(testSnapshot);
    const rules = new Set(report.findings.map((f) => f.ruleCode));
    assert.ok(rules.has("MISSING_PRIMARY_KEY"));
    assert.ok(rules.has("UNINDEXED_FOREIGN_KEY"));
    assert.ok(rules.has("DUPLICATE_INDEX"));
    assert.ok(rules.has("SENSITIVE_COLUMN_REVIEW"));
    assert.ok(rules.has("NAMING_INCONSISTENCY"));
    assert.ok(rules.has("MISSING_DOCUMENTATION"));
    assert.equal(report.piiColumnCount, 1);
    assert.ok(report.healthScore < 100 && report.healthScore >= 0);
  });

  it("validates SQL against real schema tables and catches hallucinated tables", () => {
    const ok = validateSqlAgainstSnapshot("SELECT id FROM orders JOIN users ON orders.user_id = users.id", testSnapshot);
    assert.equal(ok.valid, true);
    assert.ok(ok.safeSql.includes("LIMIT 100"));

    const bad = validateSqlAgainstSnapshot("SELECT * FROM nonexistent_table", testSnapshot);
    assert.equal(bad.valid, false);
    assert.deepEqual(bad.unknownTables, ["nonexistent_table"]);

    const unsafe = validateSqlAgainstSnapshot("DELETE FROM orders", testSnapshot);
    assert.equal(unsafe.valid, false);
  });
});
