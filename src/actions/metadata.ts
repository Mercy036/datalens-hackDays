"use server";

import { db } from "../db";
import { entities, fields, relationships } from "../db/schema";
import { revalidatePath } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import {
  DEMO_CONNECTION_ID,
  requireWorkspacePermission,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { scanDatabase, type ScanOptions } from "@/src/lib/intelligence/scanner";
import { persistCanonicalSnapshot } from "@/src/lib/intelligence/persistence";

/**
 * Canonical scan + incremental persistence workflow.
 * Verifies connection ownership server-side and preserves user-approved documentation.
 */
export async function scanAndPersistConnection(
  connectionId: string,
  options: ScanOptions = {}
) {
  try {
    const isDemo = connectionId === DEMO_CONNECTION_ID || connectionId === "demo-mode";
    const resolved = isDemo
      ? await resolveAuthorizedConnection(connectionId)
      : await requireWorkspacePermission(connectionId, "manage_connections");
    if (!resolved) {
      return { success: false as const, error: "Unauthorized or insufficient role to scan connection." };
    }
    if (resolved.needsReconnect) {
      return {
        success: false as const,
        error: "This connection was encrypted with a different key. Reconnect it in /connect to re-scan.",
      };
    }

    const scanResult = await scanDatabase(resolved.id, resolved.uri, options);
    if (!scanResult.success) {
      return { success: false as const, error: scanResult.error };
    }

    // Demo connections are read-only in Postgres unless explicitly mapped
    if (resolved.isDemo) {
      return {
        success: true as const,
        snapshot: scanResult.snapshot,
        persisted: false,
      };
    }

    const persisted = await persistCanonicalSnapshot(resolved.id, scanResult.snapshot);
    revalidatePath(`/dashboard/tables/${connectionId}`);
    return {
      success: true as const,
      snapshot: scanResult.snapshot,
      persisted: true,
      scanId: persisted.scanId,
      version: persisted.version,
      diff: persisted.diff,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[scanAndPersistConnection] Error:", error);
    return { success: false as const, error: message };
  }
}

/**
 * Backwards-compatible metadata sync scoped strictly to the authorized connection
 * (fixes the previous cross-tenant bug that queried all fields/relationships globally).
 */
export async function syncTableMetadata(connectionId: string, parsedTables: any[]) {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }
    if (resolved.isDemo) {
      return { success: true };
    }

    const entityMap = new Map<string, string>();
    const fieldMap = new Map<string, string>();

    const existingEntitiesResult = await db
      .select()
      .from(entities)
      .where(eq(entities.connectionId, connectionId));

    existingEntitiesResult.forEach((e) => {
      entityMap.set(e.name, e.id);
    });

    for (const table of parsedTables) {
      if (!table?.name) continue;
      if (!entityMap.has(table.name)) {
        const entityId = crypto.randomUUID();
        await db.insert(entities).values({
          id: entityId,
          connectionId,
          schemaName: table.schema || "public",
          name: table.name,
        });
        entityMap.set(table.name, entityId);
      }
    }

    const allEntityIds = Array.from(entityMap.values());
    const entityNameById = new Map<string, string>();
    for (const [name, id] of entityMap.entries()) {
      entityNameById.set(id, name);
    }

    const existingFieldsResult =
      allEntityIds.length > 0
        ? await db.select().from(fields).where(inArray(fields.entityId, allEntityIds))
        : [];

    existingFieldsResult.forEach((f) => {
      const parentName = entityNameById.get(f.entityId);
      if (parentName) {
        fieldMap.set(`${parentName}.${f.name}`, f.id);
      }
    });

    const allForeignKeys: Array<{
      tempSourceFieldId: string;
      sourceColumnName: string;
      sourceTableName: string;
      targetTableName: string;
      targetColumnName: string;
    }> = [];

    for (const table of parsedTables) {
      const entityId = entityMap.get(table?.name);
      if (!entityId || !Array.isArray(table.columns)) continue;

      for (const col of table.columns) {
        if (!col || typeof col !== "object") continue;

        const columnKey = `${table.name}.${col.column_name}`;
        let fieldId = fieldMap.get(columnKey);

        if (!fieldId) {
          fieldId = crypto.randomUUID();
          await db.insert(fields).values({
            id: fieldId,
            entityId,
            name: col.column_name,
            type: col.data_type,
            isNullable: col.is_nullable === "YES" || col.is_nullable === true,
            isPrimaryKey: Boolean(col.is_primary_key),
            isForeignKey: Boolean(col.is_foreign_key),
          });
          fieldMap.set(columnKey, fieldId);
        } else {
          await db
            .update(fields)
            .set({
              type: col.data_type,
              isNullable: col.is_nullable === "YES" || col.is_nullable === true,
              isPrimaryKey: Boolean(col.is_primary_key),
              isForeignKey: Boolean(col.is_foreign_key),
              updatedAt: new Date(),
            })
            .where(eq(fields.id, fieldId));
        }

        if (col.is_foreign_key && col.foreign_table_name && col.foreign_column_name) {
          allForeignKeys.push({
            tempSourceFieldId: fieldId,
            sourceColumnName: col.column_name,
            sourceTableName: table.name,
            targetTableName: col.foreign_table_name,
            targetColumnName: col.foreign_column_name,
          });
        }
      }
    }

    const allFieldIds = Array.from(fieldMap.values());
    const existingRelsResult =
      allFieldIds.length > 0
        ? await db.select().from(relationships).where(inArray(relationships.sourceFieldId, allFieldIds))
        : [];

    for (const fk of allForeignKeys) {
      const targetFieldId = fieldMap.get(`${fk.targetTableName}.${fk.targetColumnName}`);
      if (!targetFieldId) continue;

      const relExists = existingRelsResult.some(
        (r) => r.sourceFieldId === fk.tempSourceFieldId && r.targetFieldId === targetFieldId
      );

      if (!relExists) {
        await db.insert(relationships).values({
          id: crypto.randomUUID(),
          connectionId,
          sourceFieldId: fk.tempSourceFieldId,
          targetFieldId,
        });
      }
    }

    revalidatePath(`/dashboard/tables/${connectionId}`);
    return { success: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Failed to sync table metadata:", error);
    return { success: false, error: message };
  }
}
