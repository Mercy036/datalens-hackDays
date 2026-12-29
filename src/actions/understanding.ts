"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import {
  connections,
  databaseUnderstandings,
} from "@/src/db/schema";
import {
  decryptCredential,
  encryptCredential,
  fingerprintCredential,
} from "@/src/lib/security/credentials";
import {
  getCurrentSessionUserId,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { ensurePersonalWorkspace } from "@/src/lib/security/workspaces";
import { loadSnapshotForAgent } from "@/src/lib/intelligence/chat-agent";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import { generateAiUnderstandingDraft } from "@/src/lib/intelligence/understanding";
import {
  DatabaseUnderstandingSchema,
  type DatabaseUnderstanding,
  type UnderstandingRevision,
  type UnderstandingSessionDTO,
} from "@/src/lib/intelligence/understanding-types";
import {
  runApproveWorkspaceWithProgress,
  runScanForReviewWithProgress,
  type StageScanInputPayload,
} from "@/src/lib/intelligence/onboarding-stream";

export type StageScanInput = StageScanInputPayload;

/**
 * Auth-checked connection persistence helper for Stage 1 onboarding scans.
 */
export async function saveScanConnectionRecordAction(input: {
  userId: string;
  name: string;
  provider: string;
  environment: string;
  tableUriPlain: string;
  fingerprintSource: string;
  description?: string;
  customNeo4j?: { uri: string; user: string; password: string; database?: string | null } | null;
}): Promise<{ connectionId: string }> {
  const sessionUserId = await getCurrentSessionUserId();
  if (!sessionUserId || sessionUserId !== input.userId) {
    throw new Error("Unauthorized.");
  }

  const fingerprint = fingerprintCredential(input.fingerprintSource);
  const { workspaceId } = await ensurePersonalWorkspace(sessionUserId);

  if (input.environment !== "schema_only") {
    const existingConns = await db
      .select({
        id: connections.id,
        workspaceId: connections.workspaceId,
        tableUri: connections.tableUri,
        uriFingerprint: connections.uriFingerprint,
      })
      .from(connections)
      .where(eq(connections.userId, sessionUserId));

    const match = existingConns.find((c) => {
      if (c.uriFingerprint && c.uriFingerprint === fingerprint) return true;
      try {
        return decryptCredential(c.tableUri) === input.tableUriPlain;
      } catch {
        return false;
      }
    });

    if (match) {
      await db
        .update(connections)
        .set({
          name: input.name,
          environment: input.environment,
          uriFingerprint: fingerprint,
          ...(match.workspaceId ? {} : { workspaceId }),
          ...(input.customNeo4j && {
            neo4jUri: encryptCredential(input.customNeo4j.uri),
            neo4jUser: encryptCredential(input.customNeo4j.user),
            neo4jPassword: encryptCredential(input.customNeo4j.password),
            neo4jDatabase: input.customNeo4j.database ?? null,
          }),
          updatedAt: new Date(),
        })
        .where(eq(connections.id, match.id));
      return { connectionId: match.id };
    }
  }

  const connectionId = crypto.randomUUID();
  await db.insert(connections).values({
    id: connectionId,
    userId: sessionUserId,
    workspaceId,
    name: input.name,
    provider: input.provider,
    environment: input.environment,
    tableUri: encryptCredential(input.tableUriPlain),
    uriFingerprint: fingerprint,
    ...(input.description ? { description: input.description } : {}),
    ...(input.customNeo4j && {
      neo4jUri: encryptCredential(input.customNeo4j.uri),
      neo4jUser: encryptCredential(input.customNeo4j.user),
      neo4jPassword: encryptCredential(input.customNeo4j.password),
      neo4jDatabase: input.customNeo4j.database ?? null,
    }),
  });
  return { connectionId };
}

/**
 * Stage 1 of the collaborative onboarding workflow:
 * Connect → Scan Metadata ONLY → Generate AI Understanding Draft.
 */
export async function connectAndScanForReviewAction(input: StageScanInput): Promise<{
  success: boolean;
  session?: UnderstandingSessionDTO;
  joinSecret?: string | null;
  error?: string;
}> {
  const userId = await getCurrentSessionUserId();
  if (!userId) return { success: false, error: "Please sign in to connect a database." };
  return runScanForReviewWithProgress(userId, input, () => {});
}

/**
 * Loads an existing Understanding review session (or builds one from the stored snapshot).
 */
export async function getUnderstandingSessionAction(
  connectionId: string
): Promise<{ success: boolean; session?: UnderstandingSessionDTO; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) return { success: false, error: "Unauthorized or connection not found." };
    if (resolved.isDemo) {
      return { success: false, error: "Demo database is read-only. Connect your own DB to review & enrich." };
    }

    const [existing] = await db
      .select()
      .from(databaseUnderstandings)
      .where(eq(databaseUnderstandings.connectionId, resolved.id))
      .limit(1);

    if (existing) {
      return {
        success: true,
        session: {
          id: existing.id,
          connectionId: resolved.id,
          connectionName: resolved.name,
          dialect: resolved.dialect,
          environment: resolved.environment,
          status: existing.status === "approved" ? "approved" : "draft",
          aiDraft: DatabaseUnderstandingSchema.parse(existing.aiDraft),
          userDraft: DatabaseUnderstandingSchema.parse(existing.userDraft),
          revisions: Array.isArray(existing.revisions) ? existing.revisions : [],
          updatedAt: existing.updatedAt.toISOString(),
          approvedAt: existing.approvedAt?.toISOString() ?? null,
        },
      };
    }

    const snapshot = await loadSnapshotForAgent(resolved);
    if (!snapshot) return { success: false, error: "Could not load metadata snapshot." };

    const aiDraft = await generateAiUnderstandingDraft(snapshot);
    const now = new Date();
    const revisions: UnderstandingRevision[] = [
      {
        at: now.toISOString(),
        section: "overview",
        note: "Draft generated from stored schema metadata.",
      },
    ];

    const [created] = await db
      .insert(databaseUnderstandings)
      .values({
        id: crypto.randomUUID(),
        connectionId: resolved.id,
        userId: resolved.userId!,
        status: "draft",
        aiDraft,
        userDraft: aiDraft,
        revisions,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return {
      success: true,
      session: {
        id: created.id,
        connectionId: resolved.id,
        connectionName: resolved.name,
        dialect: resolved.dialect,
        environment: resolved.environment,
        status: "draft",
        aiDraft,
        userDraft: aiDraft,
        revisions,
        updatedAt: created.updatedAt.toISOString(),
        approvedAt: null,
      },
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

/**
 * Autosaves user edits separately from `aiDraft` so the original AI interpretation
 * is always preserved for diffing and auditability.
 */
export async function saveUnderstandingDraftAction(
  connectionId: string,
  userDraftInput: DatabaseUnderstanding,
  revisionNote?: { section: string; note: string }
): Promise<{ success: boolean; updatedAt?: string; error?: string }> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) return { success: false, error: "Unauthorized." };

    const validated = DatabaseUnderstandingSchema.parse(userDraftInput);
    const [existing] = await db
      .select({ id: databaseUnderstandings.id, revisions: databaseUnderstandings.revisions })
      .from(databaseUnderstandings)
      .where(
        and(
          eq(databaseUnderstandings.connectionId, resolved.id),
          eq(databaseUnderstandings.userId, resolved.userId!)
        )
      )
      .limit(1);

    if (!existing) return { success: false, error: "Understanding draft not found." };

    const now = new Date();
    const nextRevisions = revisionNote
      ? [
          ...(Array.isArray(existing.revisions) ? existing.revisions : []).slice(-49),
          { at: now.toISOString(), section: revisionNote.section, note: revisionNote.note },
        ]
      : Array.isArray(existing.revisions)
        ? existing.revisions
        : [];

    await db
      .update(databaseUnderstandings)
      .set({
        userDraft: validated,
        revisions: nextRevisions,
        updatedAt: now,
      })
      .where(eq(databaseUnderstandings.id, existing.id));

    return { success: true, updatedAt: now.toISOString() };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

export type GenerationProgressStep = {
  step: string;
  status: "ok" | "warning" | "skipped";
  detail: string;
};

/**
 * Explicit Final Approval → Generates the ENTIRE DataLens AI workspace
 * strictly from the user-reviewed & enriched understanding:
 *  1. Updates `entities` & `fields` with verified user descriptions/domains
 *  2. Writes rich authoritative Markdown into `schema_knowledge`
 *  3. Persists approved Metrics into `metrics` Registry
 *  4. Persists Business Glossary terms & organization context into `glossary_terms`
 *  5. Builds Neo4j Knowledge Graph (best-effort)
 *  6. Runs deterministic Quality Audit
 *  7. Indexes validated metadata into `pgvector` Hybrid RAG
 *  8. Generates comprehensive AI Dashboard blueprint
 */
export async function approveAndGenerateWorkspaceAction(
  connectionId: string,
  finalDraftInput: DatabaseUnderstanding
): Promise<{
  success: boolean;
  steps: GenerationProgressStep[];
  error?: string;
}> {
  const res = await runApproveWorkspaceWithProgress(connectionId, finalDraftInput, () => {});
  if (res.success) {
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/tables/${connectionId}`);
    revalidatePath(`/dashboard/intelligence/${connectionId}`);
    revalidatePath(`/dashboard/glossary/${connectionId}`);
    revalidatePath(`/dashboard/metrics/${connectionId}`);
  }
  return res;
}
