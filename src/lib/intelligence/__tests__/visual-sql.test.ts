import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  areTypesCompatible,
  compileVisualQueryToSql,
  findSchemaForeignKey,
  formatSqlBasic,
  tryParseSqlToVisual,
  type VisualQueryState,
} from "../visual-sql-core";
import type { DatabaseSnapshot } from "../types";

const mockSnapshot: DatabaseSnapshot = {
  contractVersion: "1.0.0",
  connectionId: "conn-test",
  databaseName: "shop",
  dialect: "postgres",
  scannedAt: new Date().toISOString(),
  scanDurationMs: 12,
  snapshotHash: "abc",
  schemas: [{ name: "public", comment: null, tableCount: 2 }],
  stats: {
    schemaCount: 1,
    tableCount: 2,
    viewCount: 0,
    columnCount: 5,
    relationshipCount: 1,
    indexCount: 0,
    totalEstimatedRows: 600,
  },
  tables: [
    {
      schema: "public",
      name: "customers",
      type: "table",
      rowCount: 100,
      comment: null,
      businessDescription: null,
      technicalPurpose: null,
      indexes: [],
      constraints: [],
      provenance: "verified_db",
      confidence: 1,
      isApproved: false,
      columns: [
        { name: "id", dataType: "integer", nullable: false, defaultValue: null, ordinalPosition: 1, isPrimaryKey: true, isForeignKey: false, isUnique: true, references: null, comment: null, businessDescription: null, technicalDescription: null, semanticType: null, exampleUsage: null, provenance: "verified_db", confidence: 1, isApproved: false },
        { name: "email", dataType: "varchar", nullable: false, defaultValue: null, ordinalPosition: 2, isPrimaryKey: false, isForeignKey: false, isUnique: true, references: null, comment: null, businessDescription: null, technicalDescription: null, semanticType: null, exampleUsage: null, provenance: "verified_db", confidence: 1, isApproved: false },
      ],
    },
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 500,
      comment: null,
      businessDescription: null,
      technicalPurpose: null,
      indexes: [],
      constraints: [],
      provenance: "verified_db",
      confidence: 1,
      isApproved: false,
      columns: [
        { name: "id", dataType: "integer", nullable: false, defaultValue: null, ordinalPosition: 1, isPrimaryKey: true, isForeignKey: false, isUnique: true, references: null, comment: null, businessDescription: null, technicalDescription: null, semanticType: null, exampleUsage: null, provenance: "verified_db", confidence: 1, isApproved: false },
        { name: "customer_id", dataType: "integer", nullable: false, defaultValue: null, ordinalPosition: 2, isPrimaryKey: false, isForeignKey: true, isUnique: false, references: { schema: "public", table: "customers", column: "id" }, comment: null, businessDescription: null, technicalDescription: null, semanticType: null, exampleUsage: null, provenance: "verified_db", confidence: 1, isApproved: false },
        { name: "total", dataType: "numeric", nullable: false, defaultValue: null, ordinalPosition: 3, isPrimaryKey: false, isForeignKey: false, isUnique: false, references: null, comment: null, businessDescription: null, technicalDescription: null, semanticType: null, exampleUsage: null, provenance: "verified_db", confidence: 1, isApproved: false },
      ],
    },
  ],
  relationships: [
    {
      constraintName: "fk_orders_customer",
      sourceSchema: "public",
      sourceTable: "orders",
      sourceColumn: "customer_id",
      targetSchema: "public",
      targetTable: "customers",
      targetColumn: "id",
      relationType: "many_to_one",
      onDelete: "CASCADE",
      onUpdate: null,
      provenance: "verified_db",
    },
  ],
};

describe("Visual SQL Query Studio Core", () => {
  it("compiles multi-table Postgres & MySQL SQL with joins, aggregations, nested filters, and params", () => {
    const state: VisualQueryState = {
      tables: [
        { id: "t1", schema: "public", name: "customers", alias: "c", position: { x: 0, y: 0 }, collapsed: false },
        { id: "t2", schema: "public", name: "orders", alias: "o", position: { x: 320, y: 0 }, collapsed: false },
      ],
      joins: [
        { id: "j1", sourceTableId: "t1", sourceColumn: "id", targetTableId: "t2", targetColumn: "customer_id", joinType: "LEFT", operator: "=", isVerifiedFk: true, constraintName: "fk_orders_customer" },
      ],
      selects: [
        { id: "s1", tableId: "t1", column: "email", alias: "", aggregation: "NONE" },
        { id: "s2", tableId: "t2", column: "total", alias: "total_spend", aggregation: "SUM" },
      ],
      distinct: true,
      filters: [
        { id: "f1", logic: "AND", tableId: "t2", column: "total", operator: ">", value: "50", groupId: "g1" },
        { id: "f2", logic: "OR", tableId: "t1", column: "email", operator: "LIKE", value: "%@acme.com", groupId: "g1" },
      ],
      filterGroups: [{ id: "g1", logic: "AND", innerLogic: "OR" }],
      groupBy: [{ tableId: "t1", column: "email" }],
      having: [{ id: "h1", logic: "AND", aggregation: "SUM", tableId: "t2", column: "total", operator: ">", value: "100" }],
      orderBy: [{ id: "o1", tableId: "t2", column: "total", aggregation: "SUM", direction: "DESC" }],
      limit: 10,
      offset: 0,
    };

    const pg = compileVisualQueryToSql(state, "postgres");
    assert.match(pg.sql, /SELECT DISTINCT/);
    assert.match(pg.sql, /LEFT JOIN "public"\."orders" AS "o" ON "c"\."id" = "o"\."customer_id"/);
    assert.match(pg.sql, /\$1/);
    assert.match(pg.sql, /HAVING SUM\("o"\."total"\) > \$3/);
    assert.deepEqual(pg.params, [50, "%@acme.com", 100]);
    assert.match(pg.previewSql, /'%@acme\.com'/);

    const my = compileVisualQueryToSql(state, "mysql");
    assert.match(my.sql, /`public`\.`orders` AS `o`/);
    assert.match(my.sql, /\?/);
    assert.equal(my.params.length, 3);
  });

  it("checks type compatibility and detects verified foreign keys", () => {
    assert.equal(areTypesCompatible("integer", "bigint").compatible, true);
    assert.equal(areTypesCompatible("integer", "varchar").compatible, false);
    const fk = findSchemaForeignKey(mockSnapshot, "public", "customers", "id", "public", "orders", "customer_id");
    assert.equal(fk.isVerifiedFk, true);
    assert.equal(fk.constraintName, "fk_orders_customer");
    const nonFk = findSchemaForeignKey(mockSnapshot, "public", "customers", "email", "public", "orders", "customer_id");
    assert.equal(nonFk.isVerifiedFk, false);
  });

  it("round-trips standard SELECT back into VisualQueryState and detects SQL-Only Mode", () => {
    const parsed = tryParseSqlToVisual(
      'SELECT "c"."email", COUNT("o"."id") AS "order_count" FROM "public"."customers" AS "c" LEFT JOIN "public"."orders" AS "o" ON "c"."id" = "o"."customer_id" WHERE "o"."total" > 25 GROUP BY "c"."email" ORDER BY COUNT("o"."id") DESC LIMIT 10;',
      mockSnapshot
    );
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.state.tables.length, 2);
      assert.equal(parsed.state.joins.length, 1);
      assert.equal(parsed.state.joins[0].isVerifiedFk, true);
      assert.equal(parsed.state.selects[1].aggregation, "COUNT");
      assert.equal(parsed.state.limit, 10);
    }

    const cte = tryParseSqlToVisual("WITH x AS (SELECT id FROM customers) SELECT * FROM x", mockSnapshot);
    assert.equal(cte.ok, false);
    const sub = tryParseSqlToVisual("SELECT * FROM customers WHERE id IN (SELECT customer_id FROM orders)", mockSnapshot);
    assert.equal(sub.ok, false);
  });

  it("formats basic SQL cleanly", () => {
    const formatted = formatSqlBasic("select a, b from t where a = 1 limit 5");
    assert.match(formatted, /\nFROM t\nWHERE a = 1\nLIMIT 5/i);
  });
});
