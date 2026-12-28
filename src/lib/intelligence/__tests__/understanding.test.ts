import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDeterministicUnderstanding,
  countUnderstandingReviewStats,
} from "../understanding-core";
import { DatabaseUnderstandingSchema } from "../understanding-types";
import { DatabaseSnapshotSchema, SCHEMA_CONTRACT_VERSION } from "../types";

const sampleSnapshot = DatabaseSnapshotSchema.parse({
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "u-1",
  databaseName: "hr_db",
  dialect: "postgres",
  snapshotHash: "uh1",
  scannedAt: "2026-12-28T00:00:00.000Z",
  schemas: [{ name: "employees", comment: null, tableCount: 2 }],
  tables: [
    {
      schema: "employees",
      name: "employee",
      type: "table",
      rowCount: 1000,
      columns: [
        { name: "id", dataType: "integer", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "first_name", dataType: "varchar", nullable: false, ordinalPosition: 2 },
      ],
    },
    {
      schema: "employees",
      name: "salary",
      type: "table",
      rowCount: 5000,
      columns: [
        { name: "employee_id", dataType: "integer", nullable: false, ordinalPosition: 1, isForeignKey: true },
        { name: "amount", dataType: "numeric", nullable: false, ordinalPosition: 2 },
        { name: "from_date", dataType: "date", nullable: false, ordinalPosition: 3 },
        { name: "to_date", dataType: "date", nullable: false, ordinalPosition: 4 },
      ],
    },
  ],
  relationships: [
    {
      sourceSchema: "employees",
      sourceTable: "salary",
      sourceColumn: "employee_id",
      targetSchema: "employees",
      targetTable: "employee",
      targetColumn: "id",
      relationType: "many_to_one",
    },
  ],
  stats: {
    schemaCount: 1,
    tableCount: 2,
    viewCount: 0,
    columnCount: 6,
    relationshipCount: 1,
    indexCount: 0,
    totalEstimatedRows: 6000,
  },
});

describe("Database Understanding & Enrichment Core", () => {
  it("builds a valid understanding draft with metrics, rules, and ambiguities", () => {
    const draft = DatabaseUnderstandingSchema.parse(
      buildDeterministicUnderstanding(sampleSnapshot)
    );
    assert.equal(draft.tables.length, 2);
    assert.equal(draft.relationships.length, 1);
    assert.ok(draft.metrics.some((m) => m.name.toLowerCase().includes("amount")));
    assert.ok(draft.rules.some((r) => r.title.toLowerCase().includes("validity")));
    assert.ok(draft.ambiguities.some((a) => a.target.includes("to_date") || a.target.includes("salary")));
  });

  it("tracks review stats accurately", () => {
    const draft = buildDeterministicUnderstanding(sampleSnapshot);
    draft.approvedSections = ["overview", "tables"];
    draft.tables[0].verified = true;
    const stats = countUnderstandingReviewStats(draft);
    assert.equal(stats.approvedCount, 2);
    assert.equal(stats.verifiedTables, 1);
    assert.equal(stats.totalSections, 7);
    assert.ok(stats.openAmbiguities >= 1);
  });
});
