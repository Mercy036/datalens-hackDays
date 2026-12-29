import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import {
  buildParsedSheet,
  buildQualifiedCreateTableDdl,
  inferSpreadsheetSchema,
  parseCsvText,
  parseSpreadsheetFile,
  toCsvString,
} from "../excel-csv";
import { validateHostedSchemaSql } from "../../security/sql-safety";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  DEFAULT_RBAC_DEPARTMENTS,
  DEFAULT_RBAC_STAGES,
  getFirstAllowedRoute,
  mapStageNameToLegacyRole,
} from "../../security/rbac";

function buildTestZip(files: Record<string, string>): Uint8Array {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.from(content, "utf8");
    const compBuf = deflateRawSync(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, compBuf);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    cdParts.push(cd);
    offset += local.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]));
}

describe("Excel-to-CSV Connector", () => {
  it("parses CSV with quoted commas and infers SQL DDL", async () => {
    const csv = `Employee Name,Salary,Joined Date,Active\n"Doe, Jane",95000.50,2026-01-15,true\n"Smith, Bob",110000,2025-11-01,false\n`;
    const sheets = await parseSpreadsheetFile("payroll.csv", new TextEncoder().encode(csv));
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].tableName, "payroll");
    assert.deepEqual(sheets[0].headers, ["employee_name", "salary", "joined_date", "active"]);
    assert.deepEqual(
      sheets[0].columns.map((c) => c.sqlType),
      ["TEXT", "NUMERIC", "TIMESTAMP", "BOOLEAN"]
    );
    assert.ok(sheets[0].ddlPostgres.includes(`CREATE TABLE IF NOT EXISTS "payroll"`));
    assert.ok(sheets[0].csv.includes(`"Doe, Jane",95000.50`));
  });

  it("parses .xlsx workbook with sharedStrings and converts sheets to CSV", async () => {
    const zipBytes = buildTestZip({
      "xl/workbook.xml": `<workbook><sheets><sheet name="Expenses" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst><si><t>Category</t></si><si><t>Amount</t></si><si><t>Cloud Hosting</t></si></sst>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>4250</v></c></row></sheetData></worksheet>`,
    });

    const sheets = await parseSpreadsheetFile("budget.xlsx", zipBytes);
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].sheetName, "Expenses");
    assert.equal(sheets[0].tableName, "budget");
    assert.equal(sheets[0].rows.length, 1);
    assert.deepEqual(sheets[0].rows[0], ["Cloud Hosting", "4250"]);
    assert.equal(sheets[0].columns[1].sqlType, "INTEGER");
    assert.equal(sheets[0].csv, "category,amount\nCloud Hosting,4250");
  });

  it("round-trips CSV serialization and parsing", () => {
    const raw = toCsvString(["a", "b"], [["hello, world", 'x"y']]);
    const parsed = parseCsvText(raw);
    const sheet = buildParsedSheet("s1", "s1", parsed);
    assert.ok(sheet);
    assert.deepEqual(sheet.rows[0], ["hello, world", 'x"y']);
  });
});

describe("Excel/CSV schema & PK/FK inference", () => {
  it("infers PKs and cross-file FKs cleanly", async () => {
    const customersCsv = new TextEncoder().encode(
      [
        "customer_id,full_name,email,active",
        "101,Ada Lovelace,ada@example.com,true",
        "102,Grace Hopper,grace@example.com,true",
      ].join("\n")
    );
    const ordersCsv = new TextEncoder().encode(
      [
        "order_id,customer_id,total_amount,created_at",
        "5001,101,149.99,2026-01-05",
        "5002,102,299.50,2026-01-06",
      ].join("\n")
    );

    const [customersSheet] = await parseSpreadsheetFile("customers.csv", customersCsv);
    const [ordersSheet] = await parseSpreadsheetFile("orders.csv", ordersCsv);

    const schema = inferSpreadsheetSchema([customersSheet, ordersSheet]);
    assert.equal(schema.primaryKeys.customers, "customer_id");
    assert.equal(schema.primaryKeys.orders, "order_id");

    assert.equal(schema.relationships.length, 1);
    assert.deepEqual(schema.relationships[0], {
      sourceTable: "orders",
      sourceColumn: "customer_id",
      targetTable: "customers",
      targetColumn: "customer_id",
      relationType: "one_to_one",
    });

    const ddl = buildQualifiedCreateTableDdl(
      ordersSheet,
      "ds_abc123",
      "postgres",
      schema.primaryKeys.orders
    );
    assert.match(ddl, /CREATE TABLE IF NOT EXISTS "ds_abc123"\."orders"/);
    assert.match(ddl, /"order_id" INTEGER PRIMARY KEY/);
  });

  it("detects one_to_many when multiple child rows reference one parent PK", async () => {
    const deptCsv = new TextEncoder().encode(
      "dept_id,dept_name\n1,Engineering\n2,Finance\n"
    );
    const empCsv = new TextEncoder().encode(
      "emp_id,dept_id,salary\n1,1,120000\n2,1,115000\n3,2,98000\n"
    );

    const [dept] = await parseSpreadsheetFile("departments.csv", deptCsv);
    const [emp] = await parseSpreadsheetFile("employees.csv", empCsv);
    const schema = inferSpreadsheetSchema([dept, emp]);

    assert.equal(schema.primaryKeys.departments, "dept_id");
    assert.equal(schema.primaryKeys.employees, "emp_id");
    assert.equal(schema.relationships.length, 1);
    assert.equal(schema.relationships[0].relationType, "one_to_many");
  });
});

describe("Hosted CSV schema SQL isolation", () => {
  it("allows unqualified and own-schema queries", () => {
    assert.equal(
      validateHostedSchemaSql("SELECT * FROM orders LIMIT 10", "ds_abc123").valid,
      true
    );
    assert.equal(
      validateHostedSchemaSql('SELECT * FROM "ds_abc123"."orders"', "ds_abc123").valid,
      true
    );
  });

  it("blocks cross-schema access to public, system catalogs, and other ds_* schemas", () => {
    assert.equal(
      validateHostedSchemaSql("SELECT * FROM public.connections", "ds_abc123").valid,
      false
    );
    assert.equal(
      validateHostedSchemaSql("SELECT * FROM information_schema.tables", "ds_abc123").valid,
      false
    );
    assert.equal(
      validateHostedSchemaSql("SELECT * FROM ds_other999.orders", "ds_abc123").valid,
      false
    );
  });
});

describe("Custom stage-based RBAC helpers", () => {
  it("provides Member, Manager, and Admin defaults with sidebar feature keys", () => {
    const names = DEFAULT_RBAC_STAGES.map((s) => s.name);
    assert.deepEqual(names, ["Member", "Manager", "Admin"]);
    assert.equal(mapStageNameToLegacyRole("Admin"), "admin");
    assert.equal(mapStageNameToLegacyRole("Manager"), "developer");
    assert.equal(mapStageNameToLegacyRole("Member"), "analyst");
    assert.equal(mapStageNameToLegacyRole("Guest Observer"), "viewer");
  });

  it("picks the first permitted route for a joined user stage", () => {
    assert.equal(
      getFirstAllowedRoute("conn-1", ["tables", "chat"]),
      "/dashboard/tables/conn-1"
    );
    assert.equal(getFirstAllowedRoute("conn-1", ["dashboard", "tables"]), "/dashboard");
    assert.equal(
      getFirstAllowedRoute("conn-1", ["lineage"]),
      "/dashboard/lineage/conn-1"
    );
  });

  it("provides Accounting, Finance, Legal, and core departments with valid suggested features", () => {
    const names = DEFAULT_RBAC_DEPARTMENTS.map((d) => d.name);
    for (const expected of ["Accounting", "Finance", "Legal", "Operations", "Engineering"]) {
      assert.ok(names.includes(expected), `Expected department "${expected}" to exist`);
    }
    const valid = new Set<string>(ALL_SIDEBAR_FEATURE_KEYS);
    for (const dept of DEFAULT_RBAC_DEPARTMENTS) {
      assert.ok(dept.description.trim().length > 0);
      assert.ok(dept.suggestedFeatures.length > 0);
      for (const feat of dept.suggestedFeatures) {
        assert.ok(valid.has(feat), `Invalid feature "${feat}" in ${dept.name}`);
      }
    }
  });
});
