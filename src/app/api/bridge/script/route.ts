import { NextResponse } from "next/server";

/**
 * Serves the self-contained DataLens Local Bridge CLI (`datalens-bridge.mjs`).
 * Users run it in ONE command on their laptop — it scans ONLY structural metadata
 * from localhost (MySQL or PostgreSQL) and pushes it over outbound HTTPS to DataLens.
 * Zero DB passwords leave the user's machine. Zero raw rows are ever read.
 */
const BRIDGE_SCRIPT = `#!/usr/bin/env node
// DataLens AI — Zero-Tunnel Local Bridge Agent
// Usage:
//   node datalens-bridge.mjs --url https://your-datalens-site --token dlb_xxx --db mysql://root:root@127.0.0.1:3306/dmrc_test
//   node datalens-bridge.mjs --url https://your-datalens-site --token dlb_xxx --db postgresql://postgres:pass@127.0.0.1:5432/mydb
//
// Security guarantee:
//   - Your database password stays 100% on your laptop (never sent to the cloud).
//   - Reads ONLY information_schema metadata (ZERO raw rows read or uploaded).

import crypto from "node:crypto";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true";
      args[k] = v;
    }
  }
  return args;
}

function loadDriver(requirePath, npmPkg = requirePath) {
  const require = createRequire(import.meta.url);
  try {
    return require(requirePath);
  } catch {
    // Install base npm package once into an isolated temp cache (never modifies user's project)
    const dir = path.join(os.tmpdir(), "datalens-bridge-deps");
    fs.mkdirSync(dir, { recursive: true });
    const pkgJsonPath = path.join(dir, "package.json");
    if (!fs.existsSync(pkgJsonPath)) {
      fs.writeFileSync(pkgJsonPath, JSON.stringify({ name: "datalens-bridge-deps", private: true }));
    }
    const cacheRequire = createRequire(pkgJsonPath);
    try {
      return cacheRequire(requirePath);
    } catch {
      console.log(\`[DataLens Bridge] Installing local driver "\${npmPkg}" once in temp cache...\`);
      execSync(\`npm install --no-save --prefix "\${dir}" \${npmPkg}\`, { stdio: "inherit" });
      return cacheRequire(requirePath);
    }
  }
}

async function scanMySQL(dbUri) {
  const mysql = loadDriver("mysql2/promise", "mysql2");
  const parsed = new URL(dbUri);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\\//, ""));
  if (!dbName) throw new Error("Database name missing from MySQL URI.");

  const conn = await mysql.createConnection({ uri: dbUri, connectTimeout: 10000 });
  try {
    const [tablesRows] = await conn.execute(
      "SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE, TABLE_ROWS, TABLE_COMMENT FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
      [dbName]
    );
    const [colsRows] = await conn.execute(
      "SELECT TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, ORDINAL_POSITION, COLUMN_KEY, COLUMN_COMMENT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION",
      [dbName]
    );
    const [fkRows] = await conn.execute(
      "SELECT CONSTRAINT_NAME, TABLE_SCHEMA, TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_SCHEMA, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL",
      [dbName]
    );
    const [idxRows] = await conn.execute(
      "SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, COLUMN_NAME, NON_UNIQUE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX",
      [dbName]
    );

    const rels = fkRows.map((r) => ({
      constraintName: r.CONSTRAINT_NAME || null,
      sourceSchema: r.TABLE_SCHEMA,
      sourceTable: r.TABLE_NAME,
      sourceColumn: r.COLUMN_NAME,
      targetSchema: r.REFERENCED_TABLE_SCHEMA,
      targetTable: r.REFERENCED_TABLE_NAME,
      targetColumn: r.REFERENCED_COLUMN_NAME,
      relationType: "many_to_one",
      onDelete: null,
      onUpdate: null,
      provenance: "verified_db",
    }));

    const fkLookup = new Map();
    for (const r of rels) fkLookup.set(\`\${r.sourceTable}.\${r.sourceColumn}\`, r);

    const idxMap = new Map();
    for (const r of idxRows) {
      const k = \`\${r.TABLE_NAME}::\${r.INDEX_NAME}\`;
      const cur = idxMap.get(k) || { table: r.TABLE_NAME, name: r.INDEX_NAME, columns: [], isUnique: Number(r.NON_UNIQUE) === 0, isPrimary: r.INDEX_NAME === "PRIMARY", method: null, definition: null };
      cur.columns.push(r.COLUMN_NAME);
      idxMap.set(k, cur);
    }

    const tables = tablesRows.map((t) => {
      const tCols = colsRows
        .filter((c) => c.TABLE_NAME === t.TABLE_NAME)
        .map((c) => {
          const fk = fkLookup.get(\`\${c.TABLE_NAME}.\${c.COLUMN_NAME}\`);
          return {
            name: c.COLUMN_NAME,
            dataType: c.DATA_TYPE,
            nullable: c.IS_NULLABLE === "YES",
            defaultValue: c.COLUMN_DEFAULT !== null ? String(c.COLUMN_DEFAULT) : null,
            ordinalPosition: Number(c.ORDINAL_POSITION || 0),
            isPrimaryKey: c.COLUMN_KEY === "PRI",
            isForeignKey: Boolean(fk),
            isUnique: c.COLUMN_KEY === "UNI",
            references: fk ? { schema: fk.targetSchema, table: fk.targetTable, column: fk.targetColumn } : null,
            comment: c.COLUMN_COMMENT || null,
            businessDescription: null,
            technicalDescription: null,
            semanticType: null,
            exampleUsage: null,
            provenance: "verified_db",
            confidence: 1,
            isApproved: false,
          };
        });
      const tIdxs = Array.from(idxMap.values()).filter((x) => x.table === t.TABLE_NAME).map(({ table, ...rest }) => rest);
      return {
        schema: t.TABLE_SCHEMA,
        name: t.TABLE_NAME,
        type: String(t.TABLE_TYPE || "").includes("VIEW") ? "view" : "table",
        rowCount: t.TABLE_ROWS !== null ? Number(t.TABLE_ROWS) : null,
        comment: t.TABLE_COMMENT || null,
        businessDescription: null,
        technicalPurpose: null,
        columns: tCols,
        indexes: tIdxs,
        constraints: [],
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      };
    });

    return buildSnapshot("mysql", dbName, tables, rels);
  } finally {
    await conn.end();
  }
}

async function scanPostgres(dbUri) {
  const postgres = loadDriver("postgres", "postgres");
  const parsed = new URL(dbUri);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\\//, "")) || "postgres";
  const sql = postgres(dbUri, { ssl: false, max: 1, connect_timeout: 10 });
  try {
    const tablesRows = await sql\`
      SELECT table_schema, table_name, table_type
      FROM information_schema.tables
      WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY table_schema, table_name
    \`;
    const colsRows = await sql\`
      SELECT table_schema, table_name, column_name, data_type, is_nullable, column_default, ordinal_position
      FROM information_schema.columns
      WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY table_schema, table_name, ordinal_position
    \`;
    const pkRows = await sql\`
      SELECT tc.table_schema, tc.table_name, kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
    \`;
    const fkRows = await sql\`
      SELECT tc.constraint_name, tc.table_schema, tc.table_name, kcu.column_name,
             ccu.table_schema AS target_schema, ccu.table_name AS target_table, ccu.column_name AS target_column
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage ccu
        ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema NOT IN ('pg_catalog', 'information_schema')
    \`;

    const pkSet = new Set(pkRows.map((r) => \`\${r.table_schema}.\${r.table_name}.\${r.column_name}\`));
    const rels = fkRows.map((r) => ({
      constraintName: r.constraint_name || null,
      sourceSchema: r.table_schema,
      sourceTable: r.table_name,
      sourceColumn: r.column_name,
      targetSchema: r.target_schema,
      targetTable: r.target_table,
      targetColumn: r.target_column,
      relationType: "many_to_one",
      onDelete: null,
      onUpdate: null,
      provenance: "verified_db",
    }));
    const fkLookup = new Map();
    for (const r of rels) fkLookup.set(\`\${r.sourceSchema}.\${r.sourceTable}.\${r.sourceColumn}\`, r);

    const tables = tablesRows.map((t) => {
      const tCols = colsRows
        .filter((c) => c.table_schema === t.table_schema && c.table_name === t.table_name)
        .map((c) => {
          const full = \`\${c.table_schema}.\${c.table_name}.\${c.column_name}\`;
          const fk = fkLookup.get(full);
          return {
            name: c.column_name,
            dataType: c.data_type,
            nullable: c.is_nullable === "YES",
            defaultValue: c.column_default !== null ? String(c.column_default) : null,
            ordinalPosition: Number(c.ordinal_position || 0),
            isPrimaryKey: pkSet.has(full),
            isForeignKey: Boolean(fk),
            isUnique: false,
            references: fk ? { schema: fk.targetSchema, table: fk.targetTable, column: fk.targetColumn } : null,
            comment: null,
            businessDescription: null,
            technicalDescription: null,
            semanticType: null,
            exampleUsage: null,
            provenance: "verified_db",
            confidence: 1,
            isApproved: false,
          };
        });
      return {
        schema: t.table_schema,
        name: t.table_name,
        type: String(t.table_type || "").includes("VIEW") ? "view" : "table",
        rowCount: null,
        comment: null,
        businessDescription: null,
        technicalPurpose: null,
        columns: tCols,
        indexes: [],
        constraints: [],
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      };
    });

    return buildSnapshot("postgres", dbName, tables, rels);
  } finally {
    await sql.end();
  }
}

function buildSnapshot(dialect, databaseName, tables, relationships) {
  const schemaCounts = new Map();
  let colCount = 0;
  let idxCount = 0;
  for (const t of tables) {
    schemaCounts.set(t.schema, (schemaCounts.get(t.schema) || 0) + 1);
    colCount += t.columns.length;
    idxCount += t.indexes.length;
  }
  const snapshotHash = crypto.createHash("sha256").update(JSON.stringify(tables.map((t) => [t.schema, t.name, t.columns.map((c) => [c.name, c.dataType])]))).digest("hex");
  return {
    contractVersion: "1.0.0",
    connectionId: "local-bridge",
    dialect,
    databaseName,
    scannedAt: new Date().toISOString(),
    scanDurationMs: 0,
    snapshotHash,
    schemas: Array.from(schemaCounts.entries()).map(([name, tableCount]) => ({ name, comment: null, tableCount })),
    tables,
    relationships,
    stats: {
      schemaCount: schemaCounts.size,
      tableCount: tables.filter((t) => t.type === "table").length,
      viewCount: tables.filter((t) => t.type === "view").length,
      columnCount: colCount,
      relationshipCount: relationships.length,
      indexCount: idxCount,
      totalEstimatedRows: 0,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetUrl = (args.url || "").replace(/\\/+$/, "");
  const token = args.token || "";
  const dbUri = args.db || "";

  if (!targetUrl || !token || !dbUri) {
    console.error("Usage: node datalens-bridge.mjs --url <DATALENS_URL> --token <PAIRING_TOKEN> --db <LOCAL_DB_URI>");
    process.exit(1);
  }

  console.log("[DataLens Bridge] Scanning local metadata ONLY (zero rows, password stays local)...");
  const isMysql = dbUri.toLowerCase().startsWith("mysql");
  const snapshot = isMysql ? await scanMySQL(dbUri) : await scanPostgres(dbUri);
  console.log(\`[DataLens Bridge] Found \${snapshot.stats.tableCount} tables, \${snapshot.stats.columnCount} columns, \${snapshot.stats.relationshipCount} FK links.\`);

  console.log(\`[DataLens Bridge] Syncing metadata over HTTPS to \${targetUrl}/api/bridge/sync ...\`);
  const res = await fetch(\`\${targetUrl}/api/bridge/sync\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: \`Bearer \${token}\`,
    },
    body: JSON.stringify({ snapshot }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(\`[DataLens Bridge] Sync failed (\${res.status}):\`, data.error || data);
    process.exit(1);
  }

  console.log(\`[DataLens Bridge] SUCCESS! Workspace ready (connectionId: \${data.connectionId})\`);
  console.log("[DataLens Bridge] Return to your browser — it will open automatically.");
}

main().catch((err) => {
  console.error("[DataLens Bridge] Error:", err.message || err);
  process.exit(1);
});
`;

export async function GET() {
  return new NextResponse(BRIDGE_SCRIPT, {
    status: 200,
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
