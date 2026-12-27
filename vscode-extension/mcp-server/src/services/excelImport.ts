import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { basename, dirname, join } from "path";
import { inflateRawSync } from "zlib";

const getPostgres = async () => (await import("postgres")).default;
const getMySQL = async () => (await import("mysql2/promise")).default;

type InferredType = "INTEGER" | "NUMERIC" | "BOOLEAN" | "TIMESTAMP" | "TEXT";

function sanitizeId(raw: string, fallback = "col"): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `c_${cleaned}` : cleaned.slice(0, 60);
}

function dedupeIds(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw, i) => {
    const base = sanitizeId(raw, `col_${i + 1}`);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}_${n + 1}`;
  });
}

function toCsv(headers: string[], rows: string[][]): string {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [
    headers.map(esc).join(","),
    ...rows.map((r) => headers.map((_, i) => esc(r[i] ?? "")).join(",")),
  ].join("\n");
}

function parseCsv(text: string, sepChar?: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const first = clean.split(/\r?\n/)[0] ?? "";
  const sep = sepChar ?? (first.includes("\t") && !first.includes(",") ? "\t" : ",");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQ = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQ) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else field += ch;
      continue;
    }
    if (ch === '"') inQ = true;
    else if (ch === sep) {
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
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function inferType(values: string[]): InferredType {
  const nonEmpty = values.map((v) => v.trim()).filter((v) => v && !/^(null|na|n\/a|none)$/i.test(v));
  if (nonEmpty.length === 0) return "TEXT";
  if (nonEmpty.every((v) => /^(true|false|yes|no)$/i.test(v))) return "BOOLEAN";
  if (nonEmpty.every((v) => /^-?\d{1,9}$/.test(v))) return "INTEGER";
  if (nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, "")))) return "NUMERIC";
  if (nonEmpty.every((v) => /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?/.test(v))) return "TIMESTAMP";
  return "TEXT";
}

function coerceValue(raw: string, sqlType: InferredType): unknown {
  const t = raw.trim();
  if (!t || /^(null|na|n\/a|none)$/i.test(t)) return null;
  if (sqlType === "INTEGER") return /^-?\d+$/.test(t) ? Number(t) : null;
  if (sqlType === "NUMERIC") {
    const n = Number(t.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  if (sqlType === "BOOLEAN") return /^(true|yes|1)$/i.test(t);
  return t;
}

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function getAttr(attrs: string, name: string): string | null {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  return m ? decodeXml(m[1] ?? m[2] ?? "") : null;
}

function colIdxFromRef(ref: string): number {
  const letters = ref.replace(/\d+$/, "").toUpperCase();
  let c = 0;
  for (let i = 0; i < letters.length; i++) c = c * 26 + (letters.charCodeAt(i) - 64);
  return Math.max(0, c - 1);
}

function unzipXlsx(bytes: Buffer): Map<string, string> {
  const minOff = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= minOff; i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new Error("Invalid .xlsx ZIP archive.");
  const count = bytes.readUInt16LE(eocd + 10);
  let pos = bytes.readUInt32LE(eocd + 16);
  const out = new Map<string, string>();

  for (let i = 0; i < count && pos + 46 <= bytes.length; i++) {
    if (bytes.readUInt32LE(pos) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(pos + 10);
    const compSize = bytes.readUInt32LE(pos + 20);
    const fnLen = bytes.readUInt16LE(pos + 28);
    const exLen = bytes.readUInt16LE(pos + 30);
    const cmLen = bytes.readUInt16LE(pos + 32);
    const locOff = bytes.readUInt32LE(pos + 42);
    const name = bytes.subarray(pos + 46, pos + 46 + fnLen).toString("utf8");
    pos += 46 + fnLen + exLen + cmLen;
    if (name.endsWith("/") || locOff + 30 > bytes.length) continue;
    const locFn = bytes.readUInt16LE(locOff + 26);
    const locEx = bytes.readUInt16LE(locOff + 28);
    const start = locOff + 30 + locFn + locEx;
    const slice = bytes.subarray(start, start + compSize);
    const raw = method === 0 ? slice : method === 8 ? inflateRawSync(slice) : null;
    if (raw) out.set(name, raw.toString("utf8"));
  }
  return out;
}

function parseXlsx(bytes: Buffer, baseName: string) {
  const entries = unzipXlsx(bytes);
  const sharedStrings: string[] = [];
  const ssXml = entries.get("xl/sharedStrings.xml");
  if (ssXml) {
    for (const m of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const parts = [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => decodeXml(t[1]));
      sharedStrings.push(parts.join(""));
    }
  }

  const relTargets = new Map<string, string>();
  const relsXml = entries.get("xl/_rels/workbook.xml.rels");
  if (relsXml) {
    for (const m of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
      const id = getAttr(m[1], "Id");
      const target = getAttr(m[1], "Target");
      if (id && target) {
        relTargets.set(
          id,
          target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : `xl/${target.replace(/^\.\//, "")}`
        );
      }
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  const wbXml = entries.get("xl/workbook.xml");
  if (wbXml) {
    for (const m of wbXml.matchAll(/<sheet\b([^>]*)\/?>/g)) {
      const name = getAttr(m[1], "name") ?? `Sheet${sheets.length + 1}`;
      const rId = getAttr(m[1], "r:id") ?? getAttr(m[1], "id");
      const path = (rId && relTargets.get(rId)) || `xl/worksheets/sheet${sheets.length + 1}.xml`;
      sheets.push({ name, path });
    }
  }

  return sheets
    .map((s) => {
      const xml = entries.get(s.path);
      if (!xml) return null;
      const grid: string[][] = [];
      let maxCols = 0;
      for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const rowArr: string[] = [];
        let fb = 0;
        for (const cm of rm[1].matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const ref = getAttr(cm[1], "r");
          const idx = ref ? colIdxFromRef(ref) : fb;
          fb = idx + 1;
          const t = getAttr(cm[1], "t") ?? "";
          const body = cm[2] ?? "";
          let val = "";
          if (t === "inlineStr") {
            val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => decodeXml(x[1])).join("");
          } else {
            const vm = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
            const raw = vm ? decodeXml(vm[1]) : "";
            val = t === "s" ? sharedStrings[Number(raw)] ?? "" : t === "b" ? (raw === "1" ? "true" : "false") : raw;
          }
          rowArr[idx] = val;
          if (idx + 1 > maxCols) maxCols = idx + 1;
        }
        if (rowArr.some((v) => v && v.trim() !== "")) grid.push(rowArr);
      }
      const norm = grid.map((r) => Array.from({ length: maxCols }, (_, i) => r[i] ?? ""));
      return {
        sheetName: s.name,
        tableName: sanitizeId(sheets.length === 1 ? baseName : `${baseName}_${s.name}`, "imported_table"),
        grid: norm,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x && x.grid.length > 0));
}

export async function convertAndImportSpreadsheet(params: {
  filePath: string;
  uri: string;
  csvOutputDir?: string;
  importToDb?: boolean;
}) {
  const bytes = readFileSync(params.filePath);
  const fileName = basename(params.filePath);
  const baseName = fileName.replace(/\.[^.]+$/, "");
  const lower = fileName.toLowerCase();

  const parsedSheets = lower.endsWith(".xlsx")
    ? parseXlsx(bytes, baseName)
    : [
        {
          sheetName: baseName,
          tableName: sanitizeId(baseName, "imported_table"),
          grid: parseCsv(bytes.toString("utf8"), lower.endsWith(".tsv") ? "\t" : undefined),
        },
      ];

  if (parsedSheets.length === 0) {
    return { success: false, error: "No non-empty worksheets or rows found." };
  }

  const outDir = params.csvOutputDir ?? dirname(params.filePath);
  mkdirSync(outDir, { recursive: true });

  const results: Array<{
    sheetName: string;
    tableName: string;
    csvPath: string;
    rowsImported: number;
    columns: Array<{ name: string; sqlType: InferredType }>;
  }> = [];

  const shouldImport = params.importToDb !== false;
  const isPostgres = params.uri.startsWith("postgres");
  const isMysql = params.uri.startsWith("mysql");

  if (shouldImport && !isPostgres && !isMysql) {
    return { success: false, error: "Target connection must be PostgreSQL or MySQL." };
  }

  const pgConn = shouldImport && isPostgres ? (await getPostgres())(params.uri, { max: 1 }) : null;
  const myConn = shouldImport && isMysql ? await (await getMySQL()).createConnection(params.uri) : null;

  try {
    for (const sh of parsedSheets) {
      const headers = dedupeIds(sh.grid[0]);
      const dataRows = sh.grid.slice(1).map((r) => headers.map((_, i) => (r[i] ?? "").trim()));
      const cols = headers.map((name, i) => ({
        name,
        sqlType: inferType(dataRows.slice(0, 500).map((r) => r[i] ?? "")),
      }));

      const csvContent = toCsv(headers, dataRows);
      const csvPath = join(outDir, `${sh.tableName}.csv`);
      writeFileSync(csvPath, csvContent, "utf8");

      if (pgConn) {
        const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
        const colDefs = cols.map((c) => `${q(c.name)} ${c.sqlType}`).join(", ");
        await pgConn.unsafe(`CREATE TABLE IF NOT EXISTS ${q(sh.tableName)} (${colDefs})`);
        for (let i = 0; i < dataRows.length; i += 200) {
          const batch = dataRows.slice(i, i + 200);
          const vals: unknown[] = [];
          const phs = batch.map((row) => {
            const p = cols.map((c, idx) => {
              vals.push(coerceValue(row[idx] ?? "", c.sqlType));
              return `$${vals.length}`;
            });
            return `(${p.join(", ")})`;
          });
          await pgConn.unsafe(
            `INSERT INTO ${q(sh.tableName)} (${cols.map((c) => q(c.name)).join(", ")}) VALUES ${phs.join(", ")}`,
            vals as any[]
          );
        }
      } else if (myConn) {
        const q = (id: string) => `\`${id.replace(/`/g, "``")}\``;
        const mapMy = (t: InferredType) =>
          t === "INTEGER" ? "INT" : t === "NUMERIC" ? "DECIMAL(18,4)" : t === "BOOLEAN" ? "TINYINT(1)" : t === "TIMESTAMP" ? "DATETIME" : "TEXT";
        const colDefs = cols.map((c) => `${q(c.name)} ${mapMy(c.sqlType)}`).join(", ");
        await myConn.execute(`CREATE TABLE IF NOT EXISTS ${q(sh.tableName)} (${colDefs})`);
        for (let i = 0; i < dataRows.length; i += 200) {
          const batch = dataRows.slice(i, i + 200);
          const vals: unknown[] = [];
          const phs = batch.map((row) => {
            const p = cols.map((c, idx) => {
              vals.push(coerceValue(row[idx] ?? "", c.sqlType));
              return "?";
            });
            return `(${p.join(", ")})`;
          });
          await myConn.execute(
            `INSERT INTO ${q(sh.tableName)} (${cols.map((c) => q(c.name)).join(", ")}) VALUES ${phs.join(", ")}`,
            vals as any[]
          );
        }
      }

      results.push({
        sheetName: sh.sheetName,
        tableName: sh.tableName,
        csvPath,
        rowsImported: shouldImport ? dataRows.length : 0,
        columns: cols,
      });
    }

    return { success: true, sheets: results };
  } finally {
    if (pgConn) await pgConn.end();
    if (myConn) await myConn.end();
  }
}
