import crypto from "crypto";
import {
  type ColumnDiff,
  type DatabaseSnapshot,
  type RelationshipEdge,
  type SchemaDiff,
  type TableDiff,
  type TableNode,
  relationshipKey,
  tableKey,
} from "./types";

function stableHash(value: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/**
 * Computes a deterministic SHA-256 fingerprint for a single table's structural metadata.
 * Excludes volatile statistics (rowCount) and AI/user descriptions so unchanged schemas
 * never trigger redundant AI documentation or re-indexing work.
 */
export function computeTableHash(table: TableNode): string {
  const normalized = {
    schema: table.schema,
    name: table.name,
    type: table.type,
    comment: table.comment ?? null,
    columns: [...table.columns]
      .sort((a, b) => a.ordinalPosition - b.ordinalPosition || a.name.localeCompare(b.name))
      .map((c) => ({
        name: c.name,
        dataType: c.dataType,
        nullable: c.nullable,
        defaultValue: c.defaultValue ?? null,
        isPrimaryKey: c.isPrimaryKey,
        isForeignKey: c.isForeignKey,
        isUnique: c.isUnique,
        references: c.references ?? null,
        comment: c.comment ?? null,
      })),
    indexes: [...table.indexes]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((idx) => ({
        name: idx.name,
        columns: idx.columns,
        isUnique: idx.isUnique,
        isPrimary: idx.isPrimary,
        method: idx.method ?? null,
      })),
    constraints: [...table.constraints]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((con) => ({
        name: con.name,
        type: con.type,
        columns: con.columns,
        referencedSchema: con.referencedSchema ?? null,
        referencedTable: con.referencedTable ?? null,
        referencedColumns: con.referencedColumns,
        onDelete: con.onDelete ?? null,
        onUpdate: con.onUpdate ?? null,
      })),
  };
  return stableHash(normalized);
}

/**
 * Computes a deterministic SHA-256 fingerprint for an entire database snapshot.
 */
export function computeSnapshotHash(
  tables: TableNode[],
  relationships: RelationshipEdge[]
): string {
  const tableHashes = [...tables]
    .sort((a, b) => tableKey(a.schema, a.name).localeCompare(tableKey(b.schema, b.name)))
    .map((t) => ({
      key: tableKey(t.schema, t.name),
      hash: t.schemaHash ?? computeTableHash(t),
    }));

  const relKeys = [...relationships]
    .map((r) => `${relationshipKey(r)}:${r.relationType}`)
    .sort();

  return stableHash({ tableHashes, relKeys });
}

/**
 * Compares two DatabaseSnapshots and produces a precise incremental diff
 * across tables, columns, indexes, constraints, comments, and relationships.
 */
export function diffSnapshots(
  previous: DatabaseSnapshot | null,
  next: DatabaseSnapshot
): SchemaDiff {
  if (!previous) {
    return {
      hasChanges: true,
      previousHash: null,
      nextHash: next.snapshotHash,
      addedTables: next.tables.map((t) => tableKey(t.schema, t.name)).sort(),
      removedTables: [],
      modifiedTables: [],
      addedRelationships: [...next.relationships],
      removedRelationships: [],
    };
  }

  const prevTables = new Map(previous.tables.map((t) => [tableKey(t.schema, t.name), t]));
  const nextTables = new Map(next.tables.map((t) => [tableKey(t.schema, t.name), t]));

  const addedTables: string[] = [];
  const removedTables: string[] = [];
  const modifiedTables: TableDiff[] = [];

  for (const key of nextTables.keys()) {
    if (!prevTables.has(key)) addedTables.push(key);
  }
  for (const key of prevTables.keys()) {
    if (!nextTables.has(key)) removedTables.push(key);
  }

  for (const [key, nextTable] of nextTables.entries()) {
    const prevTable = prevTables.get(key);
    if (!prevTable) continue;

    const prevHash = prevTable.schemaHash ?? computeTableHash(prevTable);
    const nextHash = nextTable.schemaHash ?? computeTableHash(nextTable);
    if (prevHash === nextHash) continue;

    const prevCols = new Map(prevTable.columns.map((c) => [c.name, c]));
    const nextCols = new Map(nextTable.columns.map((c) => [c.name, c]));

    const addedColumns: string[] = [];
    const removedColumns: string[] = [];
    const modifiedColumns: ColumnDiff[] = [];

    for (const colName of nextCols.keys()) {
      if (!prevCols.has(colName)) addedColumns.push(colName);
    }
    for (const colName of prevCols.keys()) {
      if (!nextCols.has(colName)) removedColumns.push(colName);
    }

    for (const [colName, nextCol] of nextCols.entries()) {
      const prevCol = prevCols.get(colName);
      if (!prevCol) continue;

      const changes: ColumnDiff["changes"] = [];
      const fieldsToCompare: Array<ColumnDiff["changes"][number]["field"]> = [
        "dataType",
        "nullable",
        "defaultValue",
        "isPrimaryKey",
        "isForeignKey",
        "isUnique",
        "comment",
      ];

      for (const field of fieldsToCompare) {
        const before = prevCol[field] ?? null;
        const after = nextCol[field] ?? null;
        if (before !== after) {
          changes.push({ field, before, after });
        }
      }

      if (changes.length > 0) {
        modifiedColumns.push({ name: colName, changes });
      }
    }

    const indexesChanged =
      stableHash([...prevTable.indexes].sort((a, b) => a.name.localeCompare(b.name))) !==
      stableHash([...nextTable.indexes].sort((a, b) => a.name.localeCompare(b.name)));

    const constraintsChanged =
      stableHash([...prevTable.constraints].sort((a, b) => a.name.localeCompare(b.name))) !==
      stableHash([...nextTable.constraints].sort((a, b) => a.name.localeCompare(b.name)));

    const commentChanged = (prevTable.comment ?? null) !== (nextTable.comment ?? null);

    if (
      addedColumns.length > 0 ||
      removedColumns.length > 0 ||
      modifiedColumns.length > 0 ||
      indexesChanged ||
      constraintsChanged ||
      commentChanged
    ) {
      modifiedTables.push({
        key,
        schema: nextTable.schema,
        name: nextTable.name,
        addedColumns: addedColumns.sort(),
        removedColumns: removedColumns.sort(),
        modifiedColumns,
        indexesChanged,
        constraintsChanged,
        commentChanged,
      });
    }
  }

  const prevRels = new Map(previous.relationships.map((r) => [relationshipKey(r), r]));
  const nextRels = new Map(next.relationships.map((r) => [relationshipKey(r), r]));

  const addedRelationships: RelationshipEdge[] = [];
  const removedRelationships: RelationshipEdge[] = [];

  for (const [k, rel] of nextRels.entries()) {
    if (!prevRels.has(k)) addedRelationships.push(rel);
  }
  for (const [k, rel] of prevRels.entries()) {
    if (!nextRels.has(k)) removedRelationships.push(rel);
  }

  addedTables.sort();
  removedTables.sort();
  modifiedTables.sort((a, b) => a.key.localeCompare(b.key));

  const hasChanges =
    addedTables.length > 0 ||
    removedTables.length > 0 ||
    modifiedTables.length > 0 ||
    addedRelationships.length > 0 ||
    removedRelationships.length > 0;

  return {
    hasChanges,
    previousHash: previous.snapshotHash,
    nextHash: next.snapshotHash,
    addedTables,
    removedTables,
    modifiedTables,
    addedRelationships,
    removedRelationships,
  };
}
