import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyWidgetFilters,
  buildDeterministicStarterDashboard,
  buildScopedSnapshotForTables,
  computeChartStats,
} from "../dashboard-stats";
import { DashboardSpecSchema, type DashboardWidgetSpec } from "../dashboard-types";
import { DASHBOARD_CHART_TOOL_NAMES } from "../dashboard-agent";
import { DatabaseSnapshotSchema, SCHEMA_CONTRACT_VERSION } from "../types";

const sampleSnapshot = DatabaseSnapshotSchema.parse({
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "conn-1",
  databaseName: "shop_db",
  dialect: "postgres",
  snapshotHash: "abc123",
  scannedAt: "2026-12-27T00:00:00.000Z",
  schemas: [{ name: "public", comment: null, tableCount: 2 }],
  tables: [
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 1200,
      comment: "Customer orders",
      businessDescription: "Tracks all customer purchase orders",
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
        {
          name: "total_amount",
          dataType: "numeric",
          nullable: false,
          ordinalPosition: 3,
          semanticType: "currency",
          provenance: "ai_inferred",
          confidence: 0.9,
        },
        {
          name: "discount_amount",
          dataType: "double precision",
          nullable: false,
          ordinalPosition: 4,
          semanticType: "currency",
        },
        { name: "status", dataType: "varchar", nullable: false, ordinalPosition: 5, semanticType: "status" },
        { name: "created_at", dataType: "timestamp", nullable: false, ordinalPosition: 6, semanticType: "timestamp" },
        { name: "email", dataType: "varchar", nullable: true, ordinalPosition: 7, semanticType: "email" },
      ],
    },
    {
      schema: "public",
      name: "customers",
      type: "table",
      rowCount: 400,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "name", dataType: "varchar", nullable: false, ordinalPosition: 2 },
        { name: "tier", dataType: "varchar", nullable: true, ordinalPosition: 3, semanticType: "category" },
        { name: "password_hash", dataType: "text", nullable: false, ordinalPosition: 4, semanticType: "secret" },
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
    tableCount: 2,
    viewCount: 0,
    columnCount: 11,
    relationshipCount: 1,
    indexCount: 0,
    totalEstimatedRows: 1600,
  },
});

describe("computeChartStats", () => {
  it("computes min, max, sum, avg, and upward trend accurately", () => {
    const stats = computeChartStats(
      [
        { month: "2026-01", revenue: 100 },
        { month: "2026-02", revenue: 200 },
        { month: "2026-03", revenue: 150 },
      ],
      "month",
      "revenue"
    );
    assert.equal(stats.pointCount, 3);
    assert.equal(stats.min, 100);
    assert.equal(stats.max, 200);
    assert.equal(stats.sum, 450);
    assert.equal(stats.avg, 150);
    assert.equal(stats.trendDirection, "up");
    assert.equal(stats.trendPct, 50);
    assert.equal(stats.topLabel, "2026-02");
    assert.equal(stats.bottomLabel, "2026-01");
  });

  it("handles empty rows gracefully", () => {
    const stats = computeChartStats([]);
    assert.equal(stats.pointCount, 0);
    assert.equal(stats.trendDirection, "unknown");
    assert.equal(stats.min, null);
  });

  it("detects downward trend", () => {
    const stats = computeChartStats(
      [
        { label: "A", val: 200 },
        { label: "B", val: 100 },
      ],
      "label",
      "val"
    );
    assert.equal(stats.trendDirection, "down");
    assert.equal(stats.trendPct, -50);
  });
});

describe("applyWidgetFilters", () => {
  const widget: DashboardWidgetSpec = {
    id: "w1",
    type: "area",
    title: "Orders Over Time",
    subtitle: "",
    span: 2,
    sql: `SELECT TO_CHAR(DATE_TRUNC('month', "created_at"), 'YYYY-MM') AS period, COUNT(*) AS count FROM "public"."orders" GROUP BY 1 ORDER BY 1`,
    xKey: "period",
    yKey: "count",
    format: "number",
    reasoning: "",
    sourceTables: ["public.orders"],
    filterColumns: [{ filterId: "date_orders", columnRef: "created_at" }],
  };

  it("injects parameterized Postgres placeholders ($1, $2)", () => {
    const res = applyWidgetFilters(
      widget.sql,
      widget,
      { date_orders: { from: "2026-01-01", to: "2026-06-30" } },
      "postgres"
    );
    assert.ok(res.sql.includes(`WHERE "created_at" >= $1 AND "created_at" <= $2`));
    assert.deepEqual(res.params, ["2026-01-01", "2026-06-30"]);
  });

  it("injects parameterized MySQL placeholders (?)", () => {
    const res = applyWidgetFilters(
      `SELECT COUNT(*) AS count FROM orders GROUP BY status`,
      widget,
      { date_orders: { from: "2026-01-01" } },
      "mysql"
    );
    assert.ok(res.sql.includes("WHERE `created_at` >= ?"));
    assert.deepEqual(res.params, ["2026-01-01"]);
  });

  it("rejects SQL injection attempts in columnRef", () => {
    const evil: DashboardWidgetSpec = {
      ...widget,
      filterColumns: [{ filterId: "date_orders", columnRef: "created_at; DROP TABLE orders--" }],
    };
    const res = applyWidgetFilters(
      widget.sql,
      evil,
      { date_orders: { from: "2026-01-01" } },
      "postgres"
    );
    assert.equal(res.params.length, 0);
    assert.ok(!res.sql.includes("DROP TABLE"));
  });
});

describe("buildDeterministicStarterDashboard", () => {
  it("produces a focused v4 DashboardSpec across all 5 sections with high-signal KPIs, FK JOINs, correlations, and zero PII", () => {
    const spec = buildDeterministicStarterDashboard(sampleSnapshot);
    const parsed = DashboardSpecSchema.parse(spec);

    assert.equal(parsed.generatedBy, "deterministic");
    assert.equal(parsed.generatorVersion, 4);
    assert.ok(parsed.widgets.length >= 10, `Expected >=10 insights, got ${parsed.widgets.length}`);

    const kpis = parsed.widgets.filter((w) => w.type === "kpi");
    assert.ok(kpis.length >= 2 && kpis.length <= 8, `Expected 2..8 relevant KPIs, got ${kpis.length}`);
    assert.ok(kpis.some((k) => /Total Amount/i.test(k.title)));
    assert.ok(!kpis.some((k) => /Unique /i.test(k.title)));

    // All 5 logical sections populated
    for (const sec of ["kpis", "trends", "breakdowns", "relationships", "snapshots"]) {
      assert.ok(
        parsed.widgets.some((w) => w.section === sec),
        `Missing section: ${sec}`
      );
    }

    // All chart types exercised when schema supports them
    for (const type of ["kpi", "area", "composed", "line", "pie", "bar", "scatter", "radar", "table"]) {
      assert.ok(
        parsed.widgets.some((w) => w.type === type),
        `Missing chart type: ${type}`
      );
    }

    // Cross-table FK JOIN widget generated
    assert.ok(parsed.widgets.some((w) => w.sql.includes("INNER JOIN")));

    // Postgres AVG casts safely to NUMERIC
    const radar = parsed.widgets.find((w) => w.type === "radar")!;
    assert.ok(radar.sql.includes("AS NUMERIC"));

    // Global filters generated
    assert.ok(parsed.filters.some((f) => f.type === "date_range"));

    // Zero PII in all table preview widgets
    for (const tableWidget of parsed.widgets.filter((w) => w.type === "table")) {
      assert.ok(!tableWidget.sql.includes("email"));
      assert.ok(!tableWidget.sql.includes("password"));
    }
  });
});

describe("DASHBOARD_CHART_TOOL_NAMES", () => {
  it("includes tools for all 9 chart types plus dictionary, validation, and filter tools", () => {
    const expected = [
      "get_data_dictionary",
      "validate_widget_sql",
      "add_dashboard_filter",
      "create_kpi_card",
      "create_bar_chart",
      "create_line_chart",
      "create_area_chart",
      "create_pie_chart",
      "create_scatter_chart",
      "create_radar_chart",
      "create_composed_chart",
      "create_table_widget",
    ];
    for (const name of expected) {
      assert.ok(
        (DASHBOARD_CHART_TOOL_NAMES as readonly string[]).includes(name),
        `Missing chart tool: ${name}`
      );
    }
  });
});

describe("buildScopedSnapshotForTables (Custom Dashboard Groups)", () => {
  it("filters tables and relationships strictly to the selected group tables and generates scoped charts", () => {
    const scoped = buildScopedSnapshotForTables(sampleSnapshot, ["public.customers"]);
    assert.equal(scoped.tables.length, 1);
    assert.equal(scoped.tables[0].name, "customers");
    // Cross-table FK relationship to orders must be excluded when orders is not in the group
    assert.equal(scoped.relationships.length, 0);

    const spec = buildDeterministicStarterDashboard(scoped, {
      includeAllSelectedTables: true,
      customTitle: "Customers Group",
      customDescription: "Scoped to customers table only",
    });
    assert.equal(spec.title, "Customers Group");
    assert.ok(spec.widgets.length >= 1);
    for (const w of spec.widgets) {
      assert.ok(
        w.sourceTables.every((t) => t.toLowerCase().includes("customers")),
        `Unexpected table in scoped widget: ${w.sourceTables.join(", ")}`
      );
      assert.ok(!w.sql.toLowerCase().includes("orders"));
    }
  });
});
