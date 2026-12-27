import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import {
  buildParsedSheet,
  parseCsvText,
  parseSpreadsheetFile,
  toCsvString,
} from "../excel-csv";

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
