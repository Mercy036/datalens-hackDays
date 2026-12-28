/**
 * Zero-dependency Excel (.xlsx) & CSV/TSV parser, RFC-4180 CSV converter,
 * and SQL schema/DDL inference utility.
 * Works in both Node.js (Server Actions / MCP) and modern Browsers.
 */

export type InferredSqlType = "INTEGER" | "NUMERIC" | "BOOLEAN" | "TIMESTAMP" | "TEXT";

export interface ParsedSheet {
  sheetName: string;
  tableName: string;
  headers: string[];
  rawHeaders: string[];
  rows: string[][];
  csv: string;
  columns: Array<{
    name: string;
    originalName: string;
    sqlType: InferredSqlType;
    nullable: boolean;
  }>;
  ddlPostgres: string;
  ddlMysql: string;
}

// ---------------------------------------------------------------------------
// Identifier & CSV Helpers
// ---------------------------------------------------------------------------

export function sanitizeSqlIdentifier(raw: string, fallback = "col"): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `c_${cleaned}` : cleaned.slice(0, 60);
}

export function deduplicateIdentifiers(names: string[], fallbackPrefix = "col"): string[] {
  const seen = new Map<string, number>();
  return names.map((raw, idx) => {
    const base = sanitizeSqlIdentifier(raw, `${fallbackPrefix}_${idx + 1}`);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

export function escapeCsvCell(val: string): string {
  if (/[",\r\n]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function toCsvString(headers: string[], rows: string[][]): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    const padded = headers.map((_, i) => escapeCsvCell(row[i] ?? ""));
    lines.push(padded.join(","));
  }
  return lines.join("\n");
}

export function parseCsvText(text: string, delimiter?: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/)[0] ?? "";
  const sep =
    delimiter ??
    (firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",");

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

// ---------------------------------------------------------------------------
// Type Inference & DDL Generation
// ---------------------------------------------------------------------------

function inferColumnType(values: string[]): { sqlType: InferredSqlType; nullable: boolean } {
  let nullable = false;
  const nonEmpty: string[] = [];
  for (const v of values) {
    const trimmed = v.trim();
    if (!trimmed || /^(null|na|n\/a|none|-)$/i.test(trimmed)) {
      nullable = true;
    } else {
      nonEmpty.push(trimmed);
    }
  }

  if (nonEmpty.length === 0) {
    return { sqlType: "TEXT", nullable: true };
  }

  const allBool = nonEmpty.every((v) => /^(true|false|yes|no)$/i.test(v));
  if (allBool) return { sqlType: "BOOLEAN", nullable };

  const allInt = nonEmpty.every((v) => /^-?\d{1,15}$/.test(v));
  if (allInt) {
    const fitsInt32 = nonEmpty.every((v) => {
      const n = Number(v);
      return Number.isSafeInteger(n) && n >= -2147483648 && n <= 2147483647;
    });
    return { sqlType: fitsInt32 ? "INTEGER" : "NUMERIC", nullable };
  }

  const allNumeric = nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, "")));
  if (allNumeric) return { sqlType: "NUMERIC", nullable };

  const allDate = nonEmpty.every(
    (v) =>
      /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?$/.test(v) ||
      /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(v)
  );
  if (allDate) return { sqlType: "TIMESTAMP", nullable };

  return { sqlType: "TEXT", nullable };
}

function buildDdl(
  tableName: string,
  columns: ParsedSheet["columns"],
  dialect: "postgres" | "mysql"
): string {
  const q = (id: string) => (dialect === "mysql" ? `\`${id}\`` : `"${id}"`);
  const mapType = (t: InferredSqlType): string => {
    if (dialect === "mysql") {
      switch (t) {
        case "INTEGER": return "INT";
        case "NUMERIC": return "DECIMAL(18,4)";
        case "BOOLEAN": return "TINYINT(1)";
        case "TIMESTAMP": return "DATETIME";
        default: return "TEXT";
      }
    }
    switch (t) {
      case "INTEGER": return "INTEGER";
      case "NUMERIC": return "NUMERIC";
      case "BOOLEAN": return "BOOLEAN";
      case "TIMESTAMP": return "TIMESTAMP";
      default: return "TEXT";
    }
  };

  const colDefs = columns.map(
    (c) => `  ${q(c.name)} ${mapType(c.sqlType)}${c.nullable ? "" : " NOT NULL"}`
  );
  return `CREATE TABLE IF NOT EXISTS ${q(tableName)} (\n${colDefs.join(",\n")}\n);`;
}

export function buildParsedSheet(
  sheetName: string,
  rawTableName: string,
  grid: string[][]
): ParsedSheet | null {
  if (!grid || grid.length === 0) return null;
  const rawHeaders = grid[0].map((h, i) => (h?.trim() ? h.trim() : `column_${i + 1}`));
  const cleanHeaders = deduplicateIdentifiers(rawHeaders, "col");
  const dataRows = grid.slice(1).map((r) => cleanHeaders.map((_, idx) => (r[idx] ?? "").trim()));
  const tableName = sanitizeSqlIdentifier(rawTableName || sheetName, "imported_table");

  const columns = cleanHeaders.map((name, idx) => {
    const sampleVals = dataRows.slice(0, 500).map((r) => r[idx] ?? "");
    const { sqlType, nullable } = inferColumnType(sampleVals);
    return {
      name,
      originalName: rawHeaders[idx],
      sqlType,
      nullable,
    };
  });

  return {
    sheetName,
    tableName,
    headers: cleanHeaders,
    rawHeaders,
    rows: dataRows,
    csv: toCsvString(cleanHeaders, dataRows),
    columns,
    ddlPostgres: buildDdl(tableName, columns, "postgres"),
    ddlMysql: buildDdl(tableName, columns, "mysql"),
  };
}

// ---------------------------------------------------------------------------
// Minimal Pure-TS ZIP + OOXML (.xlsx) Reader
// ---------------------------------------------------------------------------

function readUint16LE(buf: Uint8Array, offset: number): number {
  return buf[offset] | (buf[offset + 1] << 8);
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] |
      (buf[offset + 1] << 8) |
      (buf[offset + 2] << 16) |
      (buf[offset + 3] << 24)) >>>
    0
  );
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof process !== "undefined" && process.versions?.node) {
    const zlib = await import("zlib");
    return new Uint8Array(zlib.inflateRawSync(compressed));
  }
  if (typeof DecompressionStream !== "undefined") {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error("Deflate decompression is not supported in this runtime.");
}

async function extractZipEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid .xlsx file (missing ZIP central directory).");
  }

  const totalEntries = readUint16LE(bytes, eocdOffset + 10);
  const cdOffset = readUint32LE(bytes, eocdOffset + 16);
  const decoder = new TextDecoder("utf-8");
  const entries = new Map<string, Uint8Array>();

  let pos = cdOffset;
  for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.length; idx++) {
    if (readUint32LE(bytes, pos) !== 0x02014b50) break;
    const compressionMethod = readUint16LE(bytes, pos + 10);
    const compressedSize = readUint32LE(bytes, pos + 20);
    const fileNameLen = readUint16LE(bytes, pos + 28);
    const extraLen = readUint16LE(bytes, pos + 30);
    const commentLen = readUint16LE(bytes, pos + 32);
    const localHeaderOffset = readUint32LE(bytes, pos + 42);
    const fileName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + fileNameLen));

    pos += 46 + fileNameLen + extraLen + commentLen;

    if (fileName.endsWith("/")) continue;
    if (localHeaderOffset + 30 > bytes.length) continue;
    const localNameLen = readUint16LE(bytes, localHeaderOffset + 26);
    const localExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      entries.set(fileName, dataSlice);
    } else if (compressionMethod === 8) {
      entries.set(fileName, await inflateRawBytes(dataSlice));
    }
  }

  return entries;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function getXmlAttr(attrs: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const m = attrs.match(re);
  return m ? decodeXmlEntities(m[1] ?? m[2] ?? "") : null;
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/\d+$/, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siMatches = xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g);
  for (const m of siMatches) {
    const inner = m[1];
    const parts: string[] = [];
    for (const tm of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
      parts.push(decodeXmlEntities(tm[1]));
    }
    strings.push(parts.join(""));
  }
  return strings;
}

function parseDateStyleIndices(stylesXml: string | undefined): Set<number> {
  const dateStyleIds = new Set<number>();
  if (!stylesXml) return dateStyleIds;

  const customDateFmtIds = new Set<number>();
  const numFmtsBlock = stylesXml.match(/<numFmts\b[^>]*>([\s\S]*?)<\/numFmts>/)?.[1] ?? "";
  for (const m of numFmtsBlock.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const id = Number(getXmlAttr(m[1], "numFmtId"));
    const code = (getXmlAttr(m[1], "formatCode") ?? "").toLowerCase();
    if (
      Number.isFinite(id) &&
      /[ymdhs]/.test(code.replace(/"[^"]*"/g, "")) &&
      !/^general$/i.test(code)
    ) {
      customDateFmtIds.add(id);
    }
  }

  const builtInDateIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  const cellXfsBlock = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? "";
  let idx = 0;
  for (const m of cellXfsBlock.matchAll(/<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g)) {
    const fmtId = Number(getXmlAttr(m[1], "numFmtId"));
    if (builtInDateIds.has(fmtId) || customDateFmtIds.has(fmtId)) {
      dateStyleIds.add(idx);
    }
    idx++;
  }
  return dateStyleIds;
}

function excelSerialToIsoDate(serial: number): string {
  // Excel epoch: 1899-12-30 (accounts for 1900 leap year bug)
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace("T", " ");
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: string[],
  dateStyleIds: Set<number>
): string[][] {
  const grid: string[][] = [];
  let maxCols = 0;

  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowContent = rowMatch[1];
    const rowArr: string[] = [];
    let fallbackCol = 0;

    for (const cellMatch of rowContent.matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const ref = getXmlAttr(attrs, "r");
      const colIdx = ref ? colRefToIndex(ref) : fallbackCol;
      fallbackCol = colIdx + 1;

      const cellType = getXmlAttr(attrs, "t") ?? "";
      const styleIdx = Number(getXmlAttr(attrs, "s"));
      let value = "";

      if (cellType === "inlineStr") {
        const parts: string[] = [];
        for (const tm of body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
          parts.push(decodeXmlEntities(tm[1]));
        }
        value = parts.join("");
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : "";
        if (cellType === "s") {
          const sIdx = Number(rawVal);
          value = Number.isFinite(sIdx) ? sharedStrings[sIdx] ?? "" : "";
        } else if (cellType === "b") {
          value = rawVal === "1" ? "true" : "false";
        } else if (
          cellType === "" &&
          rawVal !== "" &&
          Number.isFinite(styleIdx) &&
          dateStyleIds.has(styleIdx)
        ) {
          const serial = Number(rawVal);
          value = Number.isFinite(serial) && serial > 1 ? excelSerialToIsoDate(serial) : rawVal;
        } else {
          value = rawVal;
        }
      }

      rowArr[colIdx] = value;
      if (colIdx + 1 > maxCols) maxCols = colIdx + 1;
    }

    if (rowArr.some((v) => v !== undefined && v.trim() !== "")) {
      grid.push(rowArr);
    }
  }

  return grid.map((r) => Array.from({ length: maxCols }, (_, i) => r[i] ?? ""));
}

/**
 * Parses an uploaded .xlsx, .csv, or .tsv file buffer into structured sheets,
 * automatically converting every Excel sheet into clean CSV + inferred SQL DDL.
 */
export async function parseSpreadsheetFile(
  fileName: string,
  bytes: Uint8Array
): Promise<ParsedSheet[]> {
  const lower = fileName.toLowerCase();
  const baseName = fileName.replace(/\.[^.]+$/, "");

  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt")) {
    const text = new TextDecoder("utf-8").decode(bytes);
    const grid = parseCsvText(text, lower.endsWith(".tsv") ? "\t" : undefined);
    const sheet = buildParsedSheet(baseName, baseName, grid);
    return sheet ? [sheet] : [];
  }

  if (lower.endsWith(".xlsx")) {
    const entries = await extractZipEntries(bytes);
    const decoder = new TextDecoder("utf-8");

    const sharedStringsXml = entries.get("xl/sharedStrings.xml");
    const sharedStrings = sharedStringsXml
      ? parseSharedStrings(decoder.decode(sharedStringsXml))
      : [];

    const stylesXml = entries.get("xl/styles.xml");
    const dateStyleIds = parseDateStyleIndices(
      stylesXml ? decoder.decode(stylesXml) : undefined
    );

    const workbookXml = entries.get("xl/workbook.xml");
    const relsXml = entries.get("xl/_rels/workbook.xml.rels");

    const relTargets = new Map<string, string>();
    if (relsXml) {
      const relStr = decoder.decode(relsXml);
      for (const m of relStr.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
        const id = getXmlAttr(m[1], "Id");
        const target = getXmlAttr(m[1], "Target");
        if (id && target) {
          const normalized = target.startsWith("/")
            ? target.slice(1)
            : target.startsWith("xl/")
              ? target
              : `xl/${target.replace(/^\.\//, "")}`;
          relTargets.set(id, normalized);
        }
      }
    }

    const sheetSpecs: Array<{ name: string; path: string }> = [];
    if (workbookXml) {
      const wbStr = decoder.decode(workbookXml);
      for (const m of wbStr.matchAll(/<sheet\b([^>]*)\/?>/g)) {
        const name = getXmlAttr(m[1], "name") ?? `Sheet${sheetSpecs.length + 1}`;
        const rId = getXmlAttr(m[1], "r:id") ?? getXmlAttr(m[1], "id");
        const path = (rId && relTargets.get(rId)) || `xl/worksheets/sheet${sheetSpecs.length + 1}.xml`;
        sheetSpecs.push({ name, path });
      }
    }

    if (sheetSpecs.length === 0) {
      for (const path of Array.from(entries.keys()).sort()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(path)) {
          sheetSpecs.push({ name: `Sheet${sheetSpecs.length + 1}`, path });
        }
      }
    }

    const results: ParsedSheet[] = [];
    const usedTableNames = new Set<string>();

    for (const spec of sheetSpecs) {
      const sheetBytes = entries.get(spec.path);
      if (!sheetBytes) continue;
      const xml = decoder.decode(sheetBytes);
      const grid = parseWorksheetXml(xml, sharedStrings, dateStyleIds);
      const rawTable =
        sheetSpecs.length === 1
          ? baseName
          : `${baseName}_${spec.name}`;
      let candidate = sanitizeSqlIdentifier(rawTable, "imported_sheet");
      if (usedTableNames.has(candidate)) {
        let n = 2;
        while (usedTableNames.has(`${candidate}_${n}`)) n++;
        candidate = `${candidate}_${n}`;
      }
      usedTableNames.add(candidate);

      const parsed = buildParsedSheet(spec.name, candidate, grid);
      if (parsed) results.push(parsed);
    }

    return results;
  }

  throw new Error("Unsupported spreadsheet format. Please upload an .xlsx, .csv, or .tsv file.");
}

// ---------------------------------------------------------------------------
// Primary Key & Cross-Sheet Foreign Key Inference for CSV / Excel Workbooks
// ---------------------------------------------------------------------------

export interface InferredSheetRelation {
  sourceTable: string;
  sourceColumn: string;
  targetTable: string;
  targetColumn: string;
  relationType: "one_to_one" | "one_to_many";
}

export interface InferredSpreadsheetSchema {
  primaryKeys: Record<string, string | null>;
  relationships: InferredSheetRelation[];
}

function singularizeTableName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith("ies") && lower.length > 4) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("ses") && lower.length > 4) return lower.slice(0, -2);
  if (lower.endsWith("s") && !lower.endsWith("ss") && lower.length > 2) return lower.slice(0, -1);
  return lower;
}

function isColumnUniqueNonEmpty(rows: string[][], colIdx: number): boolean {
  if (rows.length === 0) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    const val = (row[colIdx] ?? "").trim();
    if (!val || /^(null|na|n\/a|none)$/i.test(val)) return false;
    if (seen.has(val)) return false;
    seen.add(val);
  }
  return true;
}

/**
 * Infers Primary Keys and Foreign Key relationships across one or more
 * parsed CSV / Excel sheets so Lineage, Playground, AI Docs, Quality, and
 * Dashboard JOINs work out-of-the-box for spreadsheets.
 */
export function inferSpreadsheetSchema(sheets: ParsedSheet[]): InferredSpreadsheetSchema {
  const primaryKeys: Record<string, string | null> = {};

  for (const sheet of sheets) {
    const sing = singularizeTableName(sheet.tableName);
    const full = sheet.tableName.toLowerCase();
    const candidates = sheet.columns
      .map((col, idx) => ({ col, idx }))
      .filter(({ col }) => {
        const n = col.name.toLowerCase();
        return (
          n === "id" ||
          n === `${sing}_id` ||
          n === `${full}_id` ||
          n === `${sing}_no` ||
          n === `${full}_no` ||
          n === `${sing}_code` ||
          n === `${full}_code` ||
          n === `${sing}_key` ||
          n.endsWith("_id")
        );
      });

    // Prefer exact id / <table>_id first, fall back to unique *_id / *_no
    candidates.sort((a, b) => {
      const rank = (name: string) => {
        const n = name.toLowerCase();
        if (n === "id") return 0;
        if (n === `${sing}_id` || n === `${full}_id`) return 1;
        if (n === `${sing}_no` || n === `${full}_no`) return 2;
        if (n === `${sing}_code` || n === `${full}_code`) return 3;
        return 4;
      };
      return rank(a.col.name) - rank(b.col.name);
    });

    let chosenPk: string | null = null;
    for (const c of candidates) {
      if (sheet.rows.length === 0 || isColumnUniqueNonEmpty(sheet.rows, c.idx)) {
        chosenPk = c.col.name;
        break;
      }
    }
    primaryKeys[sheet.tableName] = chosenPk;
  }

  const relationships: InferredSheetRelation[] = [];
  const seenRels = new Set<string>();

  for (const src of sheets) {
    const srcPk = primaryKeys[src.tableName];
    for (let colIdx = 0; colIdx < src.columns.length; colIdx++) {
      const col = src.columns[colIdx];
      const colLower = col.name.toLowerCase();
      if (col.name === srcPk) continue;
      if (!/(_id|_no|_code|_key)$/i.test(colLower)) continue;

      for (const tgt of sheets) {
        if (tgt.tableName === src.tableName) continue;
        const tgtPk = primaryKeys[tgt.tableName];
        if (!tgtPk) continue;

        const tgtSing = singularizeTableName(tgt.tableName);
        const tgtFull = tgt.tableName.toLowerCase();
        const tgtPkLower = tgtPk.toLowerCase();

        const matchesExactPk = tgtPkLower !== "id" && colLower === tgtPkLower;
        const matchesNamedId =
          colLower === `${tgtSing}_id` ||
          colLower === `${tgtFull}_id` ||
          colLower === `${tgtSing}_no` ||
          colLower === `${tgtFull}_no` ||
          colLower === `${tgtSing}_code` ||
          colLower === `${tgtFull}_code`;

        if (!matchesExactPk && !matchesNamedId) continue;

        const key = `${src.tableName}.${col.name}->${tgt.tableName}.${tgtPk}`;
        if (seenRels.has(key)) continue;
        seenRels.add(key);

        const isUniqueInSrc = isColumnUniqueNonEmpty(src.rows, colIdx);
        relationships.push({
          sourceTable: src.tableName,
          sourceColumn: col.name,
          targetTable: tgt.tableName,
          targetColumn: tgtPk,
          relationType: isUniqueInSrc ? "one_to_one" : "one_to_many",
        });
      }
    }
  }

  return { primaryKeys, relationships };
}

export function buildQualifiedCreateTableDdl(
  sheet: ParsedSheet,
  schemaName: string | null,
  dialect: "postgres" | "mysql",
  primaryKeyCol?: string | null
): string {
  const q = (id: string) =>
    dialect === "mysql" ? `\`${id.replace(/`/g, "``")}\`` : `"${id.replace(/"/g, '""')}"`;
  const target = schemaName ? `${q(schemaName)}.${q(sheet.tableName)}` : q(sheet.tableName);
  const mapType = (t: InferredSqlType): string => {
    if (dialect === "mysql") {
      switch (t) {
        case "INTEGER": return "INT";
        case "NUMERIC": return "DECIMAL(18,4)";
        case "BOOLEAN": return "TINYINT(1)";
        case "TIMESTAMP": return "DATETIME";
        default: return "TEXT";
      }
    }
    switch (t) {
      case "INTEGER": return "INTEGER";
      case "NUMERIC": return "NUMERIC";
      case "BOOLEAN": return "BOOLEAN";
      case "TIMESTAMP": return "TIMESTAMP";
      default: return "TEXT";
    }
  };

  const colDefs = sheet.columns.map((c) => {
    const isPk = Boolean(primaryKeyCol && c.name === primaryKeyCol);
    const nullClause = isPk ? " PRIMARY KEY" : c.nullable ? "" : " NOT NULL";
    return `  ${q(c.name)} ${mapType(c.sqlType)}${nullClause}`;
  });

  return `CREATE TABLE IF NOT EXISTS ${target} (\n${colDefs.join(",\n")}\n);`;
}
