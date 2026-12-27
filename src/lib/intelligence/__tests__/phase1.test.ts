import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  decryptCredential,
  encryptCredential,
  fingerprintCredential,
  isEncryptedCredential,
  redactUri,
} from "../../security/credentials";
import {
  enforceRowLimit,
  extractReferencedTables,
  quoteIdentifier,
  quoteQualifiedTable,
  validateReadOnlySql,
} from "../../security/sql-safety";
import { computeSnapshotHash, computeTableHash, diffSnapshots } from "../diff";
import {
  DatabaseSnapshotSchema,
  SCHEMA_CONTRACT_VERSION,
  type DatabaseSnapshot,
  type TableNode,
} from "../types";

function makeSampleTable(overrides: Partial<TableNode> = {}): TableNode {
  return {
    schema: "public",
    name: "orders",
    type: "table",
    rowCount: 100,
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
        name: "customer_id",
        dataType: "integer",
        nullable: false,
        defaultValue: null,
        ordinalPosition: 2,
        isPrimaryKey: false,
        isForeignKey: true,
        isUnique: false,
        references: { schema: "public", table: "customers", column: "id" },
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
      {
        name: "orders_pkey",
        columns: ["id"],
        isUnique: true,
        isPrimary: true,
        method: "btree",
        definition: null,
      },
    ],
    constraints: [],
    provenance: "verified_db",
    confidence: 1,
    isApproved: false,
    ...overrides,
  };
}

function makeSnapshot(tables: TableNode[]): DatabaseSnapshot {
  return {
    contractVersion: SCHEMA_CONTRACT_VERSION,
    connectionId: "conn-1",
    dialect: "postgres",
    databaseName: "appdb",
    scannedAt: new Date().toISOString(),
    scanDurationMs: 42,
    snapshotHash: computeSnapshotHash(tables, []),
    schemas: [{ name: "public", comment: null, tableCount: tables.length }],
    tables,
    relationships: [],
    stats: {
      schemaCount: 1,
      tableCount: tables.length,
      viewCount: 0,
      columnCount: tables.reduce((acc, t) => acc + t.columns.length, 0),
      relationshipCount: 0,
      indexCount: tables.reduce((acc, t) => acc + t.indexes.length, 0),
      totalEstimatedRows: tables.reduce((acc, t) => acc + (t.rowCount ?? 0), 0),
    },
  };
}

describe("Phase 1: Credentials Security", () => {
  it("encrypts and decrypts URIs with AES-256-GCM", () => {
    const uri = "postgresql://admin:s3cr3t!@db.example.com:5432/prod";
    const encrypted = encryptCredential(uri);
    assert.ok(isEncryptedCredential(encrypted));
    assert.notEqual(encrypted, uri);
    assert.equal(encryptCredential(encrypted), encrypted);
    assert.equal(decryptCredential(encrypted), uri);
  });

  it("keeps backwards compatibility for legacy plaintext URIs", () => {
    const legacy = "postgresql://user:pass@localhost:5432/mydb";
    assert.equal(isEncryptedCredential(legacy), false);
    assert.equal(decryptCredential(legacy), legacy);
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptCredential("postgresql://u:p@host/db");
    const tampered = encrypted.slice(0, -2) + (encrypted.endsWith("AA") ? "BB" : "AA");
    assert.throws(() => decryptCredential(tampered));
  });

  it("computes deterministic fingerprints and redacts passwords", () => {
    const uri = "postgresql://alice:supersecret@db.internal:5432/analytics";
    assert.equal(fingerprintCredential(uri), fingerprintCredential(` ${uri} `));
    const redacted = redactUri(uri);
    assert.ok(!redacted.includes("supersecret"));
    assert.ok(redacted.includes("db.internal:5432/analytics"));
  });
});

describe("Phase 1: SQL Safety", () => {
  it("allows valid read-only queries", () => {
    assert.equal(validateReadOnlySql("SELECT id, name FROM users;").valid, true);
    assert.equal(
      validateReadOnlySql("WITH recent AS (SELECT * FROM orders) SELECT * FROM recent").valid,
      true
    );
    assert.equal(validateReadOnlySql("EXPLAIN SELECT * FROM orders").valid, true);
    // Forbidden words inside string literals should NOT trigger false positives
    assert.equal(
      validateReadOnlySql("SELECT * FROM logs WHERE message = 'DROP TABLE users'").valid,
      true
    );
  });

  it("blocks destructive statements, multi-statement injection, and dangerous functions", () => {
    assert.equal(validateReadOnlySql("DROP TABLE users").valid, false);
    assert.equal(validateReadOnlySql("DELETE FROM orders WHERE id = 1").valid, false);
    assert.equal(validateReadOnlySql("INSERT INTO users VALUES (1)").valid, false);
    assert.equal(validateReadOnlySql("SELECT 1; DROP TABLE users;").valid, false);
    assert.equal(validateReadOnlySql("SELECT pg_sleep(60)").valid, false);
    assert.equal(validateReadOnlySql("/* comment */ UPDATE users SET role='admin'").valid, false);
    assert.equal(validateReadOnlySql("SELECT * INTO backup_users FROM users").valid, false);
  });

  it("quotes identifiers safely per dialect", () => {
    assert.equal(quoteIdentifier('weird"name', "postgres"), '"weird""name"');
    assert.equal(quoteIdentifier("weird`name", "mysql"), "`weird``name`");
    assert.equal(quoteQualifiedTable("public", "orders", "postgres"), '"public"."orders"');
    assert.throws(() => quoteIdentifier("bad\0name", "postgres"));
  });

  it("enforces and clamps row limits", () => {
    assert.equal(enforceRowLimit("SELECT * FROM orders", 100, "postgres"), "SELECT * FROM orders LIMIT 100");
    assert.equal(enforceRowLimit("SELECT * FROM orders LIMIT 25", 100, "postgres"), "SELECT * FROM orders LIMIT 25");
    assert.equal(enforceRowLimit("SELECT * FROM orders LIMIT 5000", 100, "postgres"), "SELECT * FROM orders LIMIT 100");
    assert.equal(enforceRowLimit("EXPLAIN SELECT * FROM orders", 100, "postgres"), "EXPLAIN SELECT * FROM orders");
  });

  it("extracts referenced tables while excluding CTE aliases", () => {
    const refs = extractReferencedTables(
      "WITH active AS (SELECT * FROM customers) SELECT * FROM active JOIN orders ON orders.customer_id = active.id"
    );
    assert.deepEqual(refs.sort(), ["customers", "orders"]);
  });
});

describe("Phase 1: Canonical Contract & Diff Engine", () => {
  it("validates a canonical DatabaseSnapshot with Zod", () => {
    const snap = makeSnapshot([makeSampleTable()]);
    const parsed = DatabaseSnapshotSchema.parse(snap);
    assert.equal(parsed.contractVersion, "1.0.0");
    assert.equal(parsed.stats.tableCount, 1);
  });

  it("ignores volatile row counts when hashing table structure", () => {
    const t1 = makeSampleTable({ rowCount: 100 });
    const t2 = makeSampleTable({ rowCount: 999999 });
    assert.equal(computeTableHash(t1), computeTableHash(t2));
  });

  it("detects added tables, removed tables, and modified columns", () => {
    const prev = makeSnapshot([makeSampleTable()]);
    const modified = makeSampleTable({
      columns: [
        ...makeSampleTable().columns,
        {
          name: "status",
          dataType: "text",
          nullable: true,
          defaultValue: "'pending'",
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
    });
    const added = makeSampleTable({ name: "payments", columns: [makeSampleTable().columns[0]] });
    const next = makeSnapshot([modified, added]);

    const diff = diffSnapshots(prev, next);
    assert.equal(diff.hasChanges, true);
    assert.deepEqual(diff.addedTables, ["public.payments"]);
    assert.deepEqual(diff.removedTables, []);
    assert.equal(diff.modifiedTables.length, 1);
    assert.deepEqual(diff.modifiedTables[0].addedColumns, ["status"]);
  });
});
