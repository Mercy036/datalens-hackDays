import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/src/db";
import {
  connections,
  entities,
  fields,
  relationships,
  schemaScans,
  tableIndexes,
} from "@/src/db/schema";
import {
  type ColumnNode,
  type DatabaseSnapshot,
  type IndexNode,
  type Provenance,
  type RelationshipEdge,
  type SchemaDiff,
  type SchemaNode,
  type TableNode,
  type TableType,
  SCHEMA_CONTRACT_VERSION,
  tableKey,
} from "./types";
import { computeSnapshotHash, computeTableHash, diffSnapshots } from "./diff";

export type PersistResult = {
  success: true;
  scanId: string;
  version: number;
  diff: SchemaDiff;
};

/**
 * Reconstructs a canonical DatabaseSnapshot from the relational Drizzle store
 * for a given connection. Returns null if the connection has never been synced.
 */
export async function loadStoredSnapshot(connectionId: string): Promise<DatabaseSnapshot | null> {
  const [conn] = await db
    .select({
      id: connections.id,
      provider: connections.provider,
      lastScannedAt: connections.lastScannedAt,
      lastSchemaHash: connections.lastSchemaHash,
    })
    .from(connections)
    .where(eq(connections.id, connectionId))
    .limit(1);

  const dbEntities = await db
    .select()
    .from(entities)
    .where(eq(entities.connectionId, connectionId));

  if (dbEntities.length === 0) return null;

  const entityIds = dbEntities.map((e) => e.id);
  const dbFields = await db
    .select()
    .from(fields)
    .where(inArray(fields.entityId, entityIds));

  const dbIndexes = await db
    .select()
    .from(tableIndexes)
    .where(inArray(tableIndexes.entityId, entityIds));

  const fieldIds = dbFields.map((f) => f.id);
  const dbRels =
    fieldIds.length > 0
      ? await db
          .select()
          .from(relationships)
          .where(inArray(relationships.sourceFieldId, fieldIds))
      : [];

  const entityById = new Map(dbEntities.map((e) => [e.id, e]));
  const fieldById = new Map(dbFields.map((f) => [f.id, f]));

  const relEdges: RelationshipEdge[] = [];
  const fkTargetBySourceFieldId = new Map<string, { schema: string; table: string; column: string }>();

  for (const r of dbRels) {
    const srcField = fieldById.get(r.sourceFieldId);
    const tgtField = fieldById.get(r.targetFieldId);
    if (!srcField || !tgtField) continue;
    const srcEntity = entityById.get(srcField.entityId);
    const tgtEntity = entityById.get(tgtField.entityId);
    if (!srcEntity || !tgtEntity) continue;

    fkTargetBySourceFieldId.set(srcField.id, {
      schema: tgtEntity.schemaName,
      table: tgtEntity.name,
      column: tgtField.name,
    });

    relEdges.push({
      constraintName: r.constraintName ?? null,
      sourceSchema: srcEntity.schemaName,
      sourceTable: srcEntity.name,
      sourceColumn: srcField.name,
      targetSchema: tgtEntity.schemaName,
      targetTable: tgtEntity.name,
      targetColumn: tgtField.name,
      relationType: (r.relationType as RelationshipEdge["relationType"]) ?? "one_to_many",
      onDelete: r.onDelete ?? null,
      onUpdate: r.onUpdate ?? null,
      provenance: (r.provenance as Provenance) ?? "verified_db",
    });
  }

  const indexesByEntity = new Map<string, IndexNode[]>();
  for (const idx of dbIndexes) {
    const list = indexesByEntity.get(idx.entityId) ?? [];
    list.push({
      name: idx.name,
      columns: Array.isArray(idx.columns) ? idx.columns : [],
      isUnique: idx.isUnique,
      isPrimary: idx.isPrimary,
      method: idx.method ?? null,
      definition: idx.definition ?? null,
    });
    indexesByEntity.set(idx.entityId, list);
  }

  const fieldsByEntity = new Map<string, ColumnNode[]>();
  for (const f of dbFields) {
    const list = fieldsByEntity.get(f.entityId) ?? [];
    list.push({
      name: f.name,
      dataType: f.type,
      nullable: f.isNullable,
      defaultValue: f.defaultValue ?? null,
      ordinalPosition: f.ordinalPosition,
      isPrimaryKey: f.isPrimaryKey,
      isForeignKey: f.isForeignKey || fkTargetBySourceFieldId.has(f.id),
      isUnique: f.isUnique,
      references: fkTargetBySourceFieldId.get(f.id) ?? null,
      comment: f.comment ?? null,
      businessDescription: f.businessDescription ?? null,
      technicalDescription: f.technicalDescription ?? null,
      semanticType: f.semanticType ?? null,
      exampleUsage: f.exampleUsage ?? null,
      provenance: (f.provenance as Provenance) ?? "verified_db",
      confidence: f.confidence ?? 1,
      isApproved: f.isApproved ?? false,
    });
    fieldsByEntity.set(f.entityId, list);
  }

  const schemaCounts = new Map<string, number>();
  let tableCount = 0;
  let viewCount = 0;
  let totalEstimatedRows = 0;

  const tables: TableNode[] = dbEntities.map((e) => {
    const cols = (fieldsByEntity.get(e.id) ?? []).sort((a, b) => a.ordinalPosition - b.ordinalPosition);
    const idxs = indexesByEntity.get(e.id) ?? [];
    const tType = (e.tableType as TableType) ?? "table";
    schemaCounts.set(e.schemaName, (schemaCounts.get(e.schemaName) ?? 0) + 1);
    if (tType === "view" || tType === "materialized_view") viewCount++;
    else tableCount++;
    if (e.rowCount && e.rowCount > 0) totalEstimatedRows += e.rowCount;

    const table: TableNode = {
      schema: e.schemaName,
      name: e.name,
      type: tType,
      rowCount: e.rowCount ?? null,
      comment: e.comment ?? null,
      businessDescription: e.businessDescription ?? null,
      technicalPurpose: e.technicalPurpose ?? null,
      columns: cols,
      indexes: idxs,
      constraints: [],
      provenance: (e.provenance as Provenance) ?? "verified_db",
      confidence: e.confidence ?? 1,
      isApproved: e.isApproved ?? false,
      schemaHash: e.schemaHash ?? undefined,
    };
    if (!table.schemaHash) {
      table.schemaHash = computeTableHash(table);
    }
    return table;
  });

  const schemas: SchemaNode[] = Array.from(schemaCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) => ({ name, comment: null, tableCount: count }));

  const provider = conn?.provider?.toLowerCase() ?? "postgres";
  const dialect = provider.includes("mysql")
    ? "mysql"
    : provider.includes("snowflake")
      ? "snowflake"
      : "postgres";

  return {
    contractVersion: SCHEMA_CONTRACT_VERSION,
    connectionId,
    dialect,
    databaseName: null,
    scannedAt: conn?.lastScannedAt?.toISOString() ?? new Date().toISOString(),
    scanDurationMs: 0,
    snapshotHash: conn?.lastSchemaHash ?? computeSnapshotHash(tables, relEdges),
    schemas,
    tables,
    relationships: relEdges,
    stats: {
      schemaCount: schemas.length,
      tableCount,
      viewCount,
      columnCount: dbFields.length,
      relationshipCount: relEdges.length,
      indexCount: dbIndexes.length,
      totalEstimatedRows,
    },
  };
}

/**
 * Persists a canonical DatabaseSnapshot incrementally into Postgres.
 * - Strictly scoped to `connectionId` (no cross-tenant queries).
 * - Preserves `user_confirmed` / `isApproved` descriptions during rescans.
 * - Records a versioned `schema_scans` entry with the structural diff.
 */
export async function persistCanonicalSnapshot(
  connectionId: string,
  snapshot: DatabaseSnapshot
): Promise<PersistResult> {
  const previous = await loadStoredSnapshot(connectionId);
  const diff = diffSnapshots(previous, snapshot);

  const [conn] = await db
    .select({ latestScanVersion: connections.latestScanVersion })
    .from(connections)
    .where(eq(connections.id, connectionId))
    .limit(1);

  const nextVersion = (conn?.latestScanVersion ?? 0) + 1;
  const now = new Date();

  const existingEntities = await db
    .select()
    .from(entities)
    .where(eq(entities.connectionId, connectionId));

  const entityMap = new Map<string, typeof entities.$inferSelect>();
  for (const e of existingEntities) {
    entityMap.set(tableKey(e.schemaName, e.name), e);
  }

  const incomingTableKeys = new Set<string>();
  const entityIdByKey = new Map<string, string>();

  // 1. Upsert entities (preserve approved/user_confirmed docs)
  for (const table of snapshot.tables) {
    const key = tableKey(table.schema, table.name);
    incomingTableKeys.add(key);
    const existing = entityMap.get(key);
    const hash = table.schemaHash ?? computeTableHash(table);

    if (!existing) {
      const entityId = crypto.randomUUID();
      await db.insert(entities).values({
        id: entityId,
        connectionId,
        schemaName: table.schema,
        name: table.name,
        tableType: table.type,
        rowCount: table.rowCount ?? null,
        comment: table.comment ?? null,
        provenance: "verified_db",
        confidence: 1,
        isApproved: false,
        schemaHash: hash,
        scanVersion: nextVersion,
        lastScannedAt: now,
        updatedAt: now,
      });
      entityIdByKey.set(key, entityId);
    } else {
      await db
        .update(entities)
        .set({
          tableType: table.type,
          rowCount: table.rowCount ?? null,
          comment: table.comment ?? existing.comment,
          schemaHash: hash,
          scanVersion: nextVersion,
          lastScannedAt: now,
          updatedAt: now,
        })
        .where(eq(entities.id, existing.id));
      entityIdByKey.set(key, existing.id);
    }
  }

  // Remove entities that no longer exist in the source DB
  const removedEntityIds = existingEntities
    .filter((e) => !incomingTableKeys.has(tableKey(e.schemaName, e.name)))
    .map((e) => e.id);

  if (removedEntityIds.length > 0) {
    await db.delete(entities).where(inArray(entities.id, removedEntityIds));
  }

  // 2. Sync fields & indexes scoped strictly to this connection's entities
  const activeEntityIds = Array.from(entityIdByKey.values());
  const existingFields =
    activeEntityIds.length > 0
      ? await db.select().from(fields).where(inArray(fields.entityId, activeEntityIds))
      : [];

  const fieldIdByKey = new Map<string, string>(); // `${schema}.${table}.${col}` -> field.id
  const existingFieldByEntityAndName = new Map<string, typeof fields.$inferSelect>();
  const entityKeyById = new Map<string, string>();
  for (const [k, id] of entityIdByKey.entries()) {
    entityKeyById.set(id, k);
  }
  for (const f of existingFields) {
    const tKey = entityKeyById.get(f.entityId);
    if (!tKey) continue;
    existingFieldByEntityAndName.set(`${tKey}.${f.name}`, f);
    fieldIdByKey.set(`${tKey}.${f.name}`, f.id);
  }

  for (const table of snapshot.tables) {
    const tKey = tableKey(table.schema, table.name);
    const entityId = entityIdByKey.get(tKey);
    if (!entityId) continue;

    const incomingColNames = new Set<string>();
    for (const col of table.columns) {
      incomingColNames.add(col.name);
      const colKey = `${tKey}.${col.name}`;
      const existing = existingFieldByEntityAndName.get(colKey);

      if (!existing) {
        const fieldId = crypto.randomUUID();
        await db.insert(fields).values({
          id: fieldId,
          entityId,
          name: col.name,
          type: col.dataType,
          isNullable: col.nullable,
          isPrimaryKey: col.isPrimaryKey,
          isForeignKey: col.isForeignKey,
          isUnique: col.isUnique,
          defaultValue: col.defaultValue ?? null,
          ordinalPosition: col.ordinalPosition,
          comment: col.comment ?? null,
          provenance: "verified_db",
          confidence: 1,
          isApproved: false,
          updatedAt: now,
        });
        fieldIdByKey.set(colKey, fieldId);
      } else {
        // Update structural metadata while preserving user-confirmed/approved descriptions
        await db
          .update(fields)
          .set({
            type: col.dataType,
            isNullable: col.nullable,
            isPrimaryKey: col.isPrimaryKey,
            isForeignKey: col.isForeignKey,
            isUnique: col.isUnique,
            defaultValue: col.defaultValue ?? null,
            ordinalPosition: col.ordinalPosition,
            comment: col.comment ?? existing.comment,
            updatedAt: now,
          })
          .where(eq(fields.id, existing.id));
        fieldIdByKey.set(colKey, existing.id);
      }
    }

    // Remove dropped columns for this entity
    const droppedFieldIds = existingFields
      .filter((f) => f.entityId === entityId && !incomingColNames.has(f.name))
      .map((f) => f.id);
    if (droppedFieldIds.length > 0) {
      await db.delete(fields).where(inArray(fields.id, droppedFieldIds));
    }

    // Replace indexes for this entity
    await db.delete(tableIndexes).where(eq(tableIndexes.entityId, entityId));
    if (table.indexes.length > 0) {
      await db.insert(tableIndexes).values(
        table.indexes.map((idx) => ({
          entityId,
          name: idx.name,
          columns: idx.columns,
          isUnique: idx.isUnique,
          isPrimary: idx.isPrimary,
          method: idx.method ?? null,
          definition: idx.definition ?? null,
          updatedAt: now,
        }))
      );
    }
  }

  // 3. Rebuild relationships scoped strictly to this connection
  const allConnectionFieldIds = Array.from(fieldIdByKey.values());
  if (allConnectionFieldIds.length > 0) {
    await db
      .delete(relationships)
      .where(inArray(relationships.sourceFieldId, allConnectionFieldIds));
  }
  await db.delete(relationships).where(eq(relationships.connectionId, connectionId));

  const relValues: Array<typeof relationships.$inferInsert> = [];
  for (const rel of snapshot.relationships) {
    const srcId = fieldIdByKey.get(`${tableKey(rel.sourceSchema, rel.sourceTable)}.${rel.sourceColumn}`);
    const tgtId = fieldIdByKey.get(`${tableKey(rel.targetSchema, rel.targetTable)}.${rel.targetColumn}`);
    if (!srcId || !tgtId) continue;

    relValues.push({
      id: crypto.randomUUID(),
      connectionId,
      sourceFieldId: srcId,
      targetFieldId: tgtId,
      constraintName: rel.constraintName ?? null,
      relationType: rel.relationType,
      onDelete: rel.onDelete ?? null,
      onUpdate: rel.onUpdate ?? null,
      provenance: rel.provenance,
      updatedAt: now,
    });
  }

  if (relValues.length > 0) {
    await db.insert(relationships).values(relValues);
  }

  // 4. Record versioned scan history and update connection metadata
  const scanId = crypto.randomUUID();
  await db.insert(schemaScans).values({
    id: scanId,
    connectionId,
    version: nextVersion,
    contractVersion: snapshot.contractVersion,
    status: "completed",
    snapshotHash: snapshot.snapshotHash,
    tableCount: snapshot.stats.tableCount + snapshot.stats.viewCount,
    columnCount: snapshot.stats.columnCount,
    relationshipCount: snapshot.stats.relationshipCount,
    diffSummary: {
      hasChanges: diff.hasChanges,
      addedTables: diff.addedTables,
      removedTables: diff.removedTables,
      modifiedTables: diff.modifiedTables.map((m) => ({
        key: m.key,
        addedColumns: m.addedColumns,
        removedColumns: m.removedColumns,
        modifiedColumns: m.modifiedColumns.map((c) => c.name),
      })),
    },
    durationMs: snapshot.scanDurationMs,
    scannedAt: now,
  });

  if (conn) {
    await db
      .update(connections)
      .set({
        lastScannedAt: now,
        lastSchemaHash: snapshot.snapshotHash,
        latestScanVersion: nextVersion,
        updatedAt: now,
      })
      .where(and(eq(connections.id, connectionId)));
  }

  return {
    success: true,
    scanId,
    version: nextVersion,
    diff,
  };
}
