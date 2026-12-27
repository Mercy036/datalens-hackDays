"use server";

import { getSessionForConnection } from "../lib/neo4j";
import { loadStoredSnapshot } from "@/src/lib/intelligence/persistence";
import { resolveAuthorizedConnection } from "@/src/lib/security/connections";
import { tableKey } from "@/src/lib/intelligence/types";

/**
 * Rebuilds the Neo4j Knowledge Graph directly from the canonical metadata store
 * (never re-queries raw DB rows and never bypasses authorization).
 */
export async function buildGraphForInference(connectionId: string) {
  if (!connectionId) return { success: false, error: "Connection ID required." };

  let session;
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const snapshot = await loadStoredSnapshot(resolved.id);
    if (!snapshot || snapshot.tables.length === 0) {
      return {
        success: false,
        error: "Please scan/sync tables first to populate the canonical metadata store.",
      };
    }

    const { session: neoSession } = await getSessionForConnection(resolved.id);
    session = neoSession;

    await session.executeWrite(async (tx: any) => {
      // Remove previous graph nodes for this connection cleanly
      await tx.run(
        `MATCH (n {connectionId: $connectionId}) DETACH DELETE n`,
        { connectionId: resolved.id }
      );

      // 1. Database node
      const dbNodeId = `db:${resolved.id}`;
      await tx.run(
        `MERGE (d:Database {id: $id})
         SET d.connectionId = $connectionId, d.dialect = $dialect, d.name = $name`,
        {
          id: dbNodeId,
          connectionId: resolved.id,
          dialect: snapshot.dialect,
          name: snapshot.databaseName ?? resolved.name,
        }
      );

      // 2. Schema nodes
      for (const schema of snapshot.schemas) {
        const schemaNodeId = `schema:${resolved.id}:${schema.name}`;
        await tx.run(
          `MERGE (s:Schema {id: $id})
           SET s.connectionId = $connectionId, s.name = $name, s.comment = $comment
           WITH s
           MATCH (d:Database {id: $dbNodeId})
           MERGE (d)-[:HAS_SCHEMA]->(s)`,
          {
            id: schemaNodeId,
            connectionId: resolved.id,
            name: schema.name,
            comment: schema.comment,
            dbNodeId,
          }
        );
      }

      // 3. Entity (Table/View), Field (Column), and Index nodes
      for (const table of snapshot.tables) {
        const tKey = tableKey(table.schema, table.name);
        const entityNodeId = `entity:${resolved.id}:${tKey}`;
        const schemaNodeId = `schema:${resolved.id}:${table.schema}`;

        await tx.run(
          `MERGE (e:Entity {id: $id})
           SET e.name = $name,
               e.schema = $schema,
               e.fullName = $fullName,
               e.type = $type,
               e.rowCount = $rowCount,
               e.description = $description,
               e.provenance = $provenance,
               e.connectionId = $connectionId
           WITH e
           MATCH (s:Schema {id: $schemaNodeId})
           MERGE (s)-[:HAS_ENTITY]->(e)`,
          {
            id: entityNodeId,
            name: table.name,
            schema: table.schema,
            fullName: tKey,
            type: table.type,
            rowCount: table.rowCount,
            description: table.businessDescription ?? table.comment ?? null,
            provenance: table.provenance,
            connectionId: resolved.id,
            schemaNodeId,
          }
        );

        for (const col of table.columns) {
          const fieldNodeId = `field:${resolved.id}:${tKey}.${col.name}`;
          await tx.run(
            `MERGE (f:Field {id: $id})
             SET f.name = $name,
                 f.type = $type,
                 f.isNullable = $isNullable,
                 f.isPrimaryKey = $isPrimaryKey,
                 f.isForeignKey = $isForeignKey,
                 f.isUnique = $isUnique,
                 f.semanticType = $semanticType,
                 f.description = $description,
                 f.provenance = $provenance,
                 f.connectionId = $connectionId
             WITH f
             MATCH (e:Entity {id: $entityNodeId})
             MERGE (e)-[:HAS_FIELD]->(f)`,
            {
              id: fieldNodeId,
              name: col.name,
              type: col.dataType,
              isNullable: col.nullable,
              isPrimaryKey: col.isPrimaryKey,
              isForeignKey: col.isForeignKey,
              isUnique: col.isUnique,
              semanticType: col.semanticType,
              description: col.businessDescription ?? col.comment ?? null,
              provenance: col.provenance,
              connectionId: resolved.id,
              entityNodeId,
            }
          );
        }

        for (const idx of table.indexes) {
          const idxNodeId = `index:${resolved.id}:${tKey}.${idx.name}`;
          await tx.run(
            `MERGE (i:Index {id: $id})
             SET i.name = $name,
                 i.columns = $columns,
                 i.isUnique = $isUnique,
                 i.isPrimary = $isPrimary,
                 i.method = $method,
                 i.connectionId = $connectionId
             WITH i
             MATCH (e:Entity {id: $entityNodeId})
             MERGE (e)-[:HAS_INDEX]->(i)`,
            {
              id: idxNodeId,
              name: idx.name,
              columns: idx.columns,
              isUnique: idx.isUnique,
              isPrimary: idx.isPrimary,
              method: idx.method,
              connectionId: resolved.id,
              entityNodeId,
            }
          );
        }
      }

      // 4. Verified FK relationships (field-level + table-level)
      for (const rel of snapshot.relationships) {
        const srcKey = tableKey(rel.sourceSchema, rel.sourceTable);
        const tgtKey = tableKey(rel.targetSchema, rel.targetTable);
        const srcFieldId = `field:${resolved.id}:${srcKey}.${rel.sourceColumn}`;
        const tgtFieldId = `field:${resolved.id}:${tgtKey}.${rel.targetColumn}`;
        const srcEntityId = `entity:${resolved.id}:${srcKey}`;
        const tgtEntityId = `entity:${resolved.id}:${tgtKey}`;

        await tx.run(
          `MATCH (sf:Field {id: $srcFieldId}), (tf:Field {id: $tgtFieldId})
           MERGE (sf)-[r:REFERENCES_FIELD]->(tf)
           SET r.type = $type, r.provenance = $provenance, r.constraintName = $constraintName`,
          {
            srcFieldId,
            tgtFieldId,
            type: rel.relationType,
            provenance: rel.provenance,
            constraintName: rel.constraintName,
          }
        );

        await tx.run(
          `MATCH (se:Entity {id: $srcEntityId}), (te:Entity {id: $tgtEntityId})
           MERGE (se)-[r:REFERENCES]->(te)
           SET r.type = $type, r.provenance = $provenance`,
          {
            srcEntityId,
            tgtEntityId,
            type: rel.relationType,
            provenance: rel.provenance,
          }
        );
      }
    });

    return {
      success: true,
      message: `Knowledge Graph synced: ${snapshot.schemas.length} schema(s), ${snapshot.tables.length} entities, ${snapshot.relationships.length} relationships.`,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Graph build failed:", error);
    return { success: false, error: message };
  } finally {
    if (session) {
      await session.close();
    }
  }
}
