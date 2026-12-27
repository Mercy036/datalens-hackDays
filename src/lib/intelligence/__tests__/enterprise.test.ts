import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeSqlPerformance,
  parseMysqlExplainJson,
  parsePostgresExplainJson,
} from "../sql-explain-core";
import { analyzeMetricDependencies } from "../metrics-core";
import { runDeterministicEvaluationSuite } from "../eval-core";
import { hasPermission } from "../../security/rbac";
import { DatabaseSnapshotSchema, SCHEMA_CONTRACT_VERSION } from "../types";

const sampleSnapshot = DatabaseSnapshotSchema.parse({
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "ent-1",
  databaseName: "prod",
  dialect: "postgres",
  snapshotHash: "h1",
  scannedAt: "2026-12-27T00:00:00.000Z",
  schemas: [{ name: "public", comment: null, tableCount: 1 }],
  tables: [
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 12000,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "customer_id", dataType: "uuid", nullable: false, ordinalPosition: 2, isForeignKey: true },
        { name: "total_amount", dataType: "numeric", nullable: false, ordinalPosition: 3 },
      ],
      indexes: [],
    },
  ],
  relationships: [],
  stats: {
    schemaCount: 1,
    tableCount: 1,
    viewCount: 0,
    columnCount: 3,
    relationshipCount: 0,
    indexCount: 0,
    totalEstimatedRows: 12000,
  },
});

describe("SQL Explain & Performance Engine", () => {
  it("parses Postgres EXPLAIN JSON and detects seq scan + unindexed FK + SELECT *", () => {
    const plan = parsePostgresExplainJson([
      {
        Plan: {
          "Node Type": "Seq Scan",
          "Relation Name": "orders",
          "Startup Cost": 0,
          "Total Cost": 12450.5,
          "Plan Rows": 12000,
          Filter: "(total_amount > 100)",
        },
      },
    ]);
    assert.ok(plan);
    const analysis = analyzeSqlPerformance("SELECT * FROM public.orders", "postgres", plan, sampleSnapshot);
    assert.equal(analysis.isEstimatedOnly, true);
    assert.equal(analysis.estimatedTotalCost, 12450.5);
    assert.ok(analysis.bottlenecks.some((b) => b.kind === "seq_scan"));
    assert.ok(analysis.bottlenecks.some((b) => b.kind === "select_star"));
    assert.ok(analysis.bottlenecks.some((b) => b.kind === "missing_limit"));
    assert.ok(analysis.indexRecommendations.some((r) => r.columns.includes("customer_id")));
  });

  it("parses MySQL EXPLAIN FORMAT=JSON", () => {
    const plan = parseMysqlExplainJson({
      query_block: {
        cost_info: { query_cost: "42.50" },
        table: { table_name: "orders", access_type: "ALL", rows_examined_per_scan: 600 },
      },
    });
    assert.ok(plan);
    assert.equal(plan!.totalCost, 42.5);
    assert.equal(plan!.children[0].relation, "orders");
  });
});

describe("Metric Registry Dependency Engine", () => {
  it("detects circular dependencies, duplicate formulas, and column blast radius", () => {
    const report = analyzeMetricDependencies([
      {
        id: "m1",
        name: "Net Revenue",
        definition: "Gross minus refunds",
        formulaSql: "SUM(orders.total_amount)",
        sourceTables: ["orders"],
        sourceColumns: ["orders.total_amount"],
        dependsOnMetricIds: ["m2"],
        status: "approved",
      },
      {
        id: "m2",
        name: "Adjusted Sales",
        definition: "Test circular",
        formulaSql: "SUM(orders.total_amount)",
        sourceTables: ["orders"],
        sourceColumns: ["orders.total_amount"],
        dependsOnMetricIds: ["m1"],
        status: "draft",
      },
    ]);
    assert.equal(report.circularPairs.length, 1);
    assert.equal(report.duplicateFormulas.length, 1);
    assert.equal(report.affectedByColumn("orders", "total_amount").length, 2);
  });
});

describe("Deterministic AI Evaluation Suite", () => {
  it("executes all evaluation suites with 100% pass rate", () => {
    const summary = runDeterministicEvaluationSuite();
    assert.equal(summary.failedCases, 0, JSON.stringify(summary.results.filter((r) => !r.passed)));
    assert.equal(summary.overallScore, 100);
    assert.ok(summary.totalCases >= 15);
  });
});

describe("Workspace RBAC Permissions", () => {
  it("enforces least-privilege role hierarchy", () => {
    assert.equal(hasPermission("owner", "manage_team"), true);
    assert.equal(hasPermission("admin", "approve_docs"), true);
    assert.equal(hasPermission("developer", "manage_team"), false);
    assert.equal(hasPermission("analyst", "execute_sql"), true);
    assert.equal(hasPermission("viewer", "execute_sql"), false);
    assert.equal(hasPermission("viewer", "view_metadata"), true);
  });
});
