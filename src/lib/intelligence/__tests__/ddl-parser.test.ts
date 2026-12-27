import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseSqlDdlToSnapshot } from "../ddl-parser";
import { DatabaseSnapshotSchema } from "../types";

describe("SQL DDL Schema Parser (Zero-Tunnel Upload)", () => {
  it("parses MySQL CREATE TABLE dumps with PKs, FKs, indexes, and defaults", () => {
    const ddl = `
      -- mysqldump --no-data output
      CREATE TABLE \`customers\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(120) NOT NULL,
        \`email\` varchar(255) DEFAULT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`uq_email\` (\`email\`)
      ) ENGINE=InnoDB;

      CREATE TABLE \`orders\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`customer_id\` int NOT NULL,
        \`total_amount\` decimal(10,2) NOT NULL DEFAULT 0,
        PRIMARY KEY (\`id\`),
        KEY \`idx_customer\` (\`customer_id\`),
        CONSTRAINT \`fk_orders_customer\` FOREIGN KEY (\`customer_id\`) REFERENCES \`customers\` (\`id\`) ON DELETE CASCADE
      ) ENGINE=InnoDB;
    `;

    const snap = DatabaseSnapshotSchema.parse(
      parseSqlDdlToSnapshot(ddl, { databaseName: "dmrc_test" })
    );
    assert.equal(snap.dialect, "mysql");
    assert.equal(snap.stats.tableCount, 2);
    assert.equal(snap.stats.relationshipCount, 1);

    const orders = snap.tables.find((t) => t.name === "orders")!;
    const fkCol = orders.columns.find((c) => c.name === "customer_id")!;
    assert.equal(fkCol.isForeignKey, true);
    assert.equal(fkCol.references?.table, "customers");
    assert.equal(orders.indexes.length, 1);
  });

  it("parses PostgreSQL CREATE TABLE + ALTER TABLE FK statements", () => {
    const ddl = `
      CREATE TABLE public.users (
        id uuid PRIMARY KEY,
        email text NOT NULL UNIQUE,
        created_at timestamptz DEFAULT now()
      );
      CREATE TABLE public.invoices (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL,
        amount numeric(12,2) NOT NULL
      );
      ALTER TABLE ONLY public.invoices
        ADD CONSTRAINT fk_inv_user FOREIGN KEY (user_id) REFERENCES public.users (id);
    `;

    const snap = DatabaseSnapshotSchema.parse(
      parseSqlDdlToSnapshot(ddl, { databaseName: "pg_app" })
    );
    assert.equal(snap.dialect, "postgres");
    assert.equal(snap.stats.tableCount, 2);
    assert.equal(snap.stats.relationshipCount, 1);
    const inv = snap.tables.find((t) => t.name === "invoices")!;
    assert.equal(inv.columns.find((c) => c.name === "user_id")?.isForeignKey, true);
  });
});
