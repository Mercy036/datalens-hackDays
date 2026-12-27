import crypto from "crypto";
import {
  SCHEMA_CONTRACT_VERSION,
  type ColumnNode,
  type ConstraintNode,
  type DatabaseSnapshot,
  type DbDialect,
  type IndexNode,
  type RelationshipEdge,
  type TableNode,
} from "./types";

function stripIdentQuotes(raw: string): string {
  return raw.trim().replace(/^[`"\[]|[`"\]]$/g, "").trim();
}

function splitQualifiedName(raw: string, defaultSchema: string): { schema: string; name: string } {
  const cleaned = raw.trim();
  const dotIdx = cleaned.indexOf(".");
  if (dotIdx === -1) {
    return { schema: defaultSchema, name: stripIdentQuotes(cleaned) };
  }
  return {
    schema: stripIdentQuotes(cleaned.slice(0, dotIdx)),
    name: stripIdentQuotes(cleaned.slice(dotIdx + 1)),
  };
}

/** Splits a comma-separated SQL column/constraint list respecting nested parentheses and quotes. */
function splitTopLevelCommas(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === quote && body[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    } else if (ch === "," && depth === 0) {
      const piece = body.slice(start, i).trim();
      if (piece) parts.push(piece);
      start = i + 1;
    }
  }
  const last = body.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\r\n]*/g, " ")
    .replace(/#[^\r\n]*/g, " ");
}

function extractBalancedBlock(sql: string, openParenIdx: number): { body: string; endIdx: number } | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openParenIdx; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      if (ch === quote && sql[i - 1] !== "\\") quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) {
        return { body: sql.slice(openParenIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function detectDialectFromDdl(ddl: string, fallback: DbDialect = "postgres"): DbDialect {
  if (/AUTO_INCREMENT|ENGINE\s*=|`/i.test(ddl)) return "mysql";
  if (/SERIAL|BIGSERIAL|TIMESTAMPTZ|DOUBLE\s+PRECISION|::/i.test(ddl)) return "postgres";
  return fallback;
}

/**
 * Deterministic SQL DDL schema parser for PostgreSQL, MySQL, and Snowflake dumps
 * (`mysqldump --no-data`, `pg_dump --schema-only`, or hand-written CREATE TABLE scripts).
 * Zero network calls, zero database credentials, ZERO raw row values.
 */
export function parseSqlDdlToSnapshot(
  ddlText: string,
  options: { connectionId?: string; databaseName?: string; dialect?: DbDialect } = {}
): DatabaseSnapshot {
  const cleaned = stripSqlComments(ddlText);
  const dialect = options.dialect ?? detectDialectFromDdl(cleaned);
  const defaultSchema = dialect === "mysql" ? options.databaseName || "default" : "public";
  const tablesMap = new Map<string, TableNode>();
  const relationships: RelationshipEdge[] = [];

  const getTableKey = (schema: string, name: string) => `${schema}.${name}`.toLowerCase();

  const createTableRe = /CREATE\s+(?:TEMPORARY\s+|TEMP\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)\s*\(/gi;
  let match: RegExpExecArray | null;

  while ((match = createTableRe.exec(cleaned)) !== null) {
    const rawName = match[1];
    const openIdx = match.index + match[0].length - 1;
    const block = extractBalancedBlock(cleaned, openIdx);
    if (!block) continue;

    const { schema, name } = splitQualifiedName(rawName, defaultSchema);
    const items = splitTopLevelCommas(block.body);
    const columns: ColumnNode[] = [];
    const constraints: ConstraintNode[] = [];
    const indexes: IndexNode[] = [];
    const pkSet = new Set<string>();
    const uniqueSet = new Set<string>();

    let ordinal = 1;
    for (const item of items) {
      const upper = item.toUpperCase().trim();

      // Table-level PRIMARY KEY
      const pkMatch = item.match(/^(?:CONSTRAINT\s+([^\s]+)\s+)?PRIMARY\s+KEY\s*\(([^)]+)\)/i);
      if (pkMatch) {
        const cols = pkMatch[2].split(",").map(stripIdentQuotes).filter(Boolean);
        cols.forEach((c) => pkSet.add(c.toLowerCase()));
        constraints.push({
          name: pkMatch[1] ? stripIdentQuotes(pkMatch[1]) : `pk_${name}`,
          type: "PRIMARY KEY",
          columns: cols,
          referencedSchema: null,
          referencedTable: null,
          referencedColumns: [],
          onDelete: null,
          onUpdate: null,
          expression: null,
        });
        continue;
      }

      // Table-level FOREIGN KEY
      const fkMatch = item.match(
        /^(?:CONSTRAINT\s+([^\s]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION))?(?:\s+ON\s+UPDATE\s+(CASCADE|SET\s+NULL|SET\s+DEFAULT|RESTRICT|NO\s+ACTION))?/i
      );
      if (fkMatch) {
        const srcCols = fkMatch[2].split(",").map(stripIdentQuotes).filter(Boolean);
        const refTable = splitQualifiedName(fkMatch[3], defaultSchema);
        const refCols = fkMatch[4].split(",").map(stripIdentQuotes).filter(Boolean);
        const cName = fkMatch[1] ? stripIdentQuotes(fkMatch[1]) : `fk_${name}_${srcCols[0] ?? "ref"}`;

        constraints.push({
          name: cName,
          type: "FOREIGN KEY",
          columns: srcCols,
          referencedSchema: refTable.schema,
          referencedTable: refTable.name,
          referencedColumns: refCols,
          onDelete: fkMatch[5] ?? null,
          onUpdate: fkMatch[6] ?? null,
          expression: null,
        });

        srcCols.forEach((sc, idx) => {
          const tc = refCols[idx] ?? refCols[0];
          if (!tc) return;
          relationships.push({
            constraintName: cName,
            sourceSchema: schema,
            sourceTable: name,
            sourceColumn: sc,
            targetSchema: refTable.schema,
            targetTable: refTable.name,
            targetColumn: tc,
            relationType: "many_to_one",
            onDelete: fkMatch[5] ?? null,
            onUpdate: fkMatch[6] ?? null,
            provenance: "verified_db",
          });
        });
        continue;
      }

      // Table-level UNIQUE
      const uqMatch = item.match(/^(?:CONSTRAINT\s+([^\s]+)\s+)?UNIQUE(?:\s+KEY|\s+INDEX)?(?:\s+([^\s(]+))?\s*\(([^)]+)\)/i);
      if (uqMatch) {
        const cols = uqMatch[3].split(",").map(stripIdentQuotes).filter(Boolean);
        cols.forEach((c) => uniqueSet.add(c.toLowerCase()));
        indexes.push({
          name: uqMatch[2] ? stripIdentQuotes(uqMatch[2]) : uqMatch[1] ? stripIdentQuotes(uqMatch[1]) : `uq_${name}_${cols[0] ?? "col"}`,
          columns: cols,
          isUnique: true,
          isPrimary: false,
          method: null,
          definition: item,
        });
        continue;
      }

      // MySQL KEY / INDEX line inside CREATE TABLE
      const idxMatch = item.match(/^(?:KEY|INDEX)\s+(?:([^\s(]+)\s*)?\(([^)]+)\)/i);
      if (idxMatch) {
        const cols = idxMatch[2].split(",").map((c) => stripIdentQuotes(c.replace(/\s+(ASC|DESC)$/i, "").replace(/\(\d+\)/, ""))).filter(Boolean);
        indexes.push({
          name: idxMatch[1] ? stripIdentQuotes(idxMatch[1]) : `idx_${name}_${cols[0] ?? "col"}`,
          columns: cols,
          isUnique: false,
          isPrimary: false,
          method: null,
          definition: item,
        });
        continue;
      }

      // Skip CHECK or other table-level constraints
      if (/^(CONSTRAINT|CHECK|FULLTEXT|SPATIAL)\b/i.test(upper)) continue;

      // Column definition: <name> <type...> [constraints...]
      const colMatch = item.match(/^([`"\[]?[^`"\[\s]+[`"\]]?)\s+([a-zA-Z_][a-zA-Z0-9_]*(?:\s*\([^)]*\))?(?:\s+precision|\s+varying|\s+without\s+time\s+zone|\s+with\s+time\s+zone|\[\])?)([\s\S]*)$/i);
      if (!colMatch) continue;

      const colName = stripIdentQuotes(colMatch[1]);
      const dataType = colMatch[2].trim().replace(/\s+/g, " ");
      const rest = colMatch[3] || "";

      const isPk = /\bPRIMARY\s+KEY\b/i.test(rest);
      const isUnique = /\bUNIQUE\b/i.test(rest);
      const notNull = /\bNOT\s+NULL\b/i.test(rest) || isPk;
      const defaultMatch = rest.match(/\bDEFAULT\s+('[^']*'|[^\s,]+)/i);
      const inlineRefMatch = rest.match(/\bREFERENCES\s+([^\s(]+)\s*\(([^)]+)\)/i);

      let references: ColumnNode["references"] = null;
      if (inlineRefMatch) {
        const refT = splitQualifiedName(inlineRefMatch[1], defaultSchema);
        const refC = stripIdentQuotes(inlineRefMatch[2].split(",")[0]);
        references = { schema: refT.schema, table: refT.name, column: refC };
        relationships.push({
          constraintName: `fk_${name}_${colName}`,
          sourceSchema: schema,
          sourceTable: name,
          sourceColumn: colName,
          targetSchema: refT.schema,
          targetTable: refT.name,
          targetColumn: refC,
          relationType: "many_to_one",
          onDelete: null,
          onUpdate: null,
          provenance: "verified_db",
        });
      }

      if (isPk) pkSet.add(colName.toLowerCase());
      if (isUnique) uniqueSet.add(colName.toLowerCase());

      columns.push({
        name: colName,
        dataType,
        nullable: !notNull,
        defaultValue: defaultMatch ? defaultMatch[1] : null,
        ordinalPosition: ordinal++,
        isPrimaryKey: isPk,
        isForeignKey: Boolean(inlineRefMatch),
        isUnique,
        references,
        comment: null,
        businessDescription: null,
        technicalDescription: null,
        semanticType: null,
        exampleUsage: null,
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
      });
    }

    // Apply table-level PK / UNIQUE flags back to columns
    for (const c of columns) {
      if (pkSet.has(c.name.toLowerCase())) {
        c.isPrimaryKey = true;
        c.nullable = false;
      }
      if (uniqueSet.has(c.name.toLowerCase())) c.isUnique = true;
    }

    const tbl: TableNode = {
      schema,
      name,
      type: "table",
      rowCount: null,
      comment: null,
      businessDescription: null,
      technicalPurpose: null,
      columns,
      indexes,
      constraints,
      provenance: "verified_db",
      confidence: 1,
      isApproved: false,
    };

    tablesMap.set(getTableKey(schema, name), tbl);
    createTableRe.lastIndex = block.endIdx + 1;
  }

  // Parse standalone ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY
  const alterFkRe = /ALTER\s+TABLE\s+(?:ONLY\s+)?([^\s;]+)\s+ADD\s+(?:CONSTRAINT\s+([^\s]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]+)\)/gi;
  let alterMatch: RegExpExecArray | null;
  while ((alterMatch = alterFkRe.exec(cleaned)) !== null) {
    const srcT = splitQualifiedName(alterMatch[1], defaultSchema);
    const cName = alterMatch[2] ? stripIdentQuotes(alterMatch[2]) : null;
    const srcCols = alterMatch[3].split(",").map(stripIdentQuotes).filter(Boolean);
    const refT = splitQualifiedName(alterMatch[4], defaultSchema);
    const refCols = alterMatch[5].split(",").map(stripIdentQuotes).filter(Boolean);

    srcCols.forEach((sc, idx) => {
      const tc = refCols[idx] ?? refCols[0];
      if (!tc) return;
      relationships.push({
        constraintName: cName ?? `fk_${srcT.name}_${sc}`,
        sourceSchema: srcT.schema,
        sourceTable: srcT.name,
        sourceColumn: sc,
        targetSchema: refT.schema,
        targetTable: refT.name,
        targetColumn: tc,
        relationType: "many_to_one",
        onDelete: null,
        onUpdate: null,
        provenance: "verified_db",
      });
    });
  }

  // Backfill FK flags & references onto columns from collected relationships
  for (const rel of relationships) {
    const t = tablesMap.get(getTableKey(rel.sourceSchema, rel.sourceTable));
    if (!t) continue;
    const col = t.columns.find((c) => c.name.toLowerCase() === rel.sourceColumn.toLowerCase());
    if (col) {
      col.isForeignKey = true;
      col.references = {
        schema: rel.targetSchema,
        table: rel.targetTable,
        column: rel.targetColumn,
      };
    }
  }

  const tables = Array.from(tablesMap.values());
  const schemaCounts = new Map<string, number>();
  let totalCols = 0;
  let totalIndexes = 0;
  for (const t of tables) {
    schemaCounts.set(t.schema, (schemaCounts.get(t.schema) ?? 0) + 1);
    totalCols += t.columns.length;
    totalIndexes += t.indexes.length;
  }

  const snapshotHash = crypto
    .createHash("sha256")
    .update(JSON.stringify(tables.map((t) => ({ s: t.schema, n: t.name, c: t.columns.map((c) => [c.name, c.dataType]) }))))
    .digest("hex");

  return {
    contractVersion: SCHEMA_CONTRACT_VERSION,
    connectionId: options.connectionId || "schema-upload",
    dialect,
    databaseName: options.databaseName || "uploaded_schema",
    scannedAt: new Date().toISOString(),
    scanDurationMs: 0,
    snapshotHash,
    schemas: Array.from(schemaCounts.entries()).map(([name, tableCount]) => ({
      name,
      comment: null,
      tableCount,
    })),
    tables,
    relationships,
    stats: {
      schemaCount: schemaCounts.size,
      tableCount: tables.length,
      viewCount: 0,
      columnCount: totalCols,
      relationshipCount: relationships.length,
      indexCount: totalIndexes,
      totalEstimatedRows: 0,
    },
  };
}
