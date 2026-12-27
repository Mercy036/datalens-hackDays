"use server";

import { and, desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import { auditLogs, entities, fields, schemaKnowledge, schemaScans } from "@/src/db/schema";
import { resolveAuthorizedConnection } from "@/src/lib/security/connections";
import { loadStoredSnapshot } from "@/src/lib/intelligence/persistence";
import {
  generateDictionaryForConnection,
  syncTableMarkdownEntry,
  type GenerateDictionaryOptions,
} from "@/src/lib/intelligence/dictionary";
import { reindexTableKnowledge } from "@/src/lib/intelligence/retrieval";
import { generateDocumentationImages, saveImageMetadata } from "./puppeteerGenerator";

export async function getStructuredDictionaryAction(connectionId: string) {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) {
      return { success: false as const, error: "Unauthorized or connection not found." };
    }

    const snapshot = await loadStoredSnapshot(resolved.id);
    const scans = await db
      .select({
        version: schemaScans.version,
        tableCount: schemaScans.tableCount,
        columnCount: schemaScans.columnCount,
        relationshipCount: schemaScans.relationshipCount,
        diffSummary: schemaScans.diffSummary,
        scannedAt: schemaScans.scannedAt,
      })
      .from(schemaScans)
      .where(eq(schemaScans.connectionId, resolved.id))
      .orderBy(desc(schemaScans.version))
      .limit(5);

    return {
      success: true as const,
      snapshot,
      recentScans: scans.map((s) => ({
        ...s,
        scannedAt: s.scannedAt.toISOString(),
      })),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false as const, error: message };
  }
}

export async function generateDataDictionaryAction(
  connectionId: string,
  options: GenerateDictionaryOptions = {}
) {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) {
      return { success: false as const, error: "Unauthorized or connection not found." };
    }
    if (resolved.isDemo) {
      return { success: false as const, error: "AI dictionary generation requires a saved connection." };
    }

    const startedAt = Date.now();
    const summary = await generateDictionaryForConnection(resolved.id, options);

    await db
      .insert(auditLogs)
      .values({
        userId: resolved.userId,
        connectionId: resolved.id,
        action: "dictionary.generate",
        status: summary.success ? "success" : "error",
        details: {
          generatedCount: summary.generatedCount,
          skippedCount: summary.skippedCount,
          preservedApprovedCount: summary.preservedApprovedCount,
          force: Boolean(options.force),
          metadataOnly: true,
        },
        durationMs: Date.now() - startedAt,
      })
      .catch(() => {});

    revalidatePath(`/dashboard/tables/${connectionId}`);
    return summary;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: message,
      generatedCount: 0,
      skippedCount: 0,
      preservedApprovedCount: 0,
      totalTables: 0,
    };
  }
}

export async function updateTableDocumentationAction(
  connectionId: string,
  schemaName: string,
  tableName: string,
  updates: {
    businessDescription?: string;
    technicalPurpose?: string;
    approve?: boolean;
  }
) {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || resolved.isDemo) {
      return { success: false, error: "Unauthorized or read-only demo connection." };
    }

    const [entity] = await db
      .select()
      .from(entities)
      .where(
        and(
          eq(entities.connectionId, resolved.id),
          eq(entities.schemaName, schemaName),
          eq(entities.name, tableName)
        )
      )
      .limit(1);

    if (!entity) {
      return { success: false, error: `Table ${schemaName}.${tableName} not found.` };
    }

    await db
      .update(entities)
      .set({
        ...(updates.businessDescription !== undefined && {
          businessDescription: updates.businessDescription.trim() || null,
        }),
        ...(updates.technicalPurpose !== undefined && {
          technicalPurpose: updates.technicalPurpose.trim() || null,
        }),
        provenance: "user_confirmed",
        confidence: 1,
        isApproved: updates.approve ?? true,
        updatedAt: new Date(),
      })
      .where(eq(entities.id, entity.id));

    await syncTableMarkdownEntry(resolved.id, schemaName, tableName);
    // Propagate user-confirmed description to the semantic vector index (non-blocking)
    reindexTableKnowledge(resolved.id, schemaName, tableName).catch(() => {});

    await db
      .insert(auditLogs)
      .values({
        userId: resolved.userId,
        connectionId: resolved.id,
        action: "dictionary.table.update",
        status: "success",
        details: { schemaName, tableName, approved: updates.approve ?? true },
      })
      .catch(() => {});

    revalidatePath(`/dashboard/tables/${connectionId}`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}

export async function updateColumnDocumentationAction(
  connectionId: string,
  schemaName: string,
  tableName: string,
  columnName: string,
  updates: {
    businessDescription?: string;
    technicalDescription?: string;
    semanticType?: string | null;
    approve?: boolean;
  }
) {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || resolved.isDemo) {
      return { success: false, error: "Unauthorized or read-only demo connection." };
    }

    const [entity] = await db
      .select({ id: entities.id })
      .from(entities)
      .where(
        and(
          eq(entities.connectionId, resolved.id),
          eq(entities.schemaName, schemaName),
          eq(entities.name, tableName)
        )
      )
      .limit(1);

    if (!entity) {
      return { success: false, error: `Table ${schemaName}.${tableName} not found.` };
    }

    const [field] = await db
      .select({ id: fields.id })
      .from(fields)
      .where(and(eq(fields.entityId, entity.id), eq(fields.name, columnName)))
      .limit(1);

    if (!field) {
      return { success: false, error: `Column ${tableName}.${columnName} not found.` };
    }

    await db
      .update(fields)
      .set({
        ...(updates.businessDescription !== undefined && {
          businessDescription: updates.businessDescription.trim() || null,
        }),
        ...(updates.technicalDescription !== undefined && {
          technicalDescription: updates.technicalDescription.trim() || null,
        }),
        ...(updates.semanticType !== undefined && {
          semanticType: updates.semanticType ? updates.semanticType.trim() : null,
        }),
        provenance: "user_confirmed",
        confidence: 1,
        isApproved: updates.approve ?? true,
        updatedAt: new Date(),
      })
      .where(eq(fields.id, field.id));

    await syncTableMarkdownEntry(resolved.id, schemaName, tableName);
    // Propagate user-confirmed description to the semantic vector index (non-blocking)
    reindexTableKnowledge(resolved.id, schemaName, tableName).catch(() => {});

    await db
      .insert(auditLogs)
      .values({
        userId: resolved.userId,
        connectionId: resolved.id,
        action: "dictionary.column.update",
        status: "success",
        details: { schemaName, tableName, columnName, approved: updates.approve ?? true },
      })
      .catch(() => {});

    revalidatePath(`/dashboard/tables/${connectionId}`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}

/**
 * Optional on-demand Puppeteer + Cloudinary image export (moved out of the blocking sync path).
 */
export async function exportTableDocImagesAction(connectionId: string, entityName: string) {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const [doc] = await db
      .select({ markdownContent: schemaKnowledge.markdownContent })
      .from(schemaKnowledge)
      .where(
        and(
          eq(schemaKnowledge.connectionId, resolved.id),
          eq(schemaKnowledge.entityName, entityName)
        )
      )
      .limit(1);

    if (!doc) {
      return { success: false, error: "Documentation not found for this table." };
    }

    const imageResult = await generateDocumentationImages(
      resolved.id,
      entityName,
      doc.markdownContent
    );
    if (imageResult.success && imageResult.images) {
      await saveImageMetadata(resolved.id, entityName, imageResult.images);
      return { success: true, images: imageResult.images };
    }
    return { success: false, error: imageResult.error || "Image export failed." };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  }
}
