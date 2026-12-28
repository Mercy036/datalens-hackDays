"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import {
  connections,
  databaseUnderstandings,
  entities,
  fields,
  glossaryTerms,
  metrics,
  schemaKnowledge,
} from "@/src/db/schema";
import {
  decryptCredential,
  encryptCredential,
  fingerprintCredential,
} from "@/src/lib/security/credentials";
import {
  assertAllowedDirectConnectionHost,
  classifyConnectionEnvironment,
} from "@/src/lib/security/network";
import {
  getCurrentSessionUserId,
  resolveAuthorizedConnection,
} from "@/src/lib/security/connections";
import { ensurePersonalWorkspace } from "@/src/lib/security/workspaces";
import { detectDialect, scanDatabase } from "@/src/lib/intelligence/scanner";
import { parseSqlDdlToSnapshot } from "@/src/lib/intelligence/ddl-parser";
import { persistCanonicalSnapshot } from "@/src/lib/intelligence/persistence";
import { loadSnapshotForAgent } from "@/src/lib/intelligence/chat-agent";
import { indexKnowledgeForConnection } from "@/src/lib/intelligence/retrieval";
import {
  formatSafeDatabaseError,
  redactSecretsFromText,
} from "@/src/lib/intelligence/privacy-guard";
import { generateAiUnderstandingDraft } from "@/src/lib/intelligence/understanding";
import {
  DatabaseUnderstandingSchema,
  type DatabaseUnderstanding,
  type UnderstandingRevision,
  type UnderstandingSessionDTO,
} from "@/src/lib/intelligence/understanding-types";
import {
  provisionNeo4jDatabaseForConnection,
  testCustomNeo4jConnection,
} from "@/src/lib/neo4j";
import { reportConnectProgress } from "@/src/lib/intelligence/connect-progress";
import { applyRbacSetupForConnection, type RbacSetupInput } from "./rbac";
import { buildGraphForInference } from "./graphBuilder";
import { getOrGenerateBusinessReport } from "./rag";

export type StageScanInput = {
  name: string;
  uri?: string;
  ddl?: string;
  provider?: string;
  dialect?: "postgres" | "mysql" | "snowflake";
  progressId?: string;
  rbac?: RbacSetupInput;
  customNeo4j?: {
    uri: string;
    user: string;
    password: string;
    database?: string;
  } | null;
};

/**
 * Stage 1 of the new collaborative onboarding workflow:
 * Connect → Scan Metadata ONLY → Generate AI Understanding Draft.
 *
 * Intentionally does NOT generate the dashboard, RAG vector index, Neo4j graph,
 * or quality report until the user reviews, enriches, and explicitly approves!
 */
export async function connectAndScanForReviewAction(input: StageScanInput): Promise<{
  success: boolean;
  session?: UnderstandingSessionDTO;
  joinSecret?: string | null;
  error?: string;
}> {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) return { success: false, error: "Please sign in to connect a database." };

    reportConnectProgress(input.progressId, {
      step: 1,
      totalSteps: 5,
      percent: 14,
      label: "Validating connection",
      detail: "Verifying session, SSL options, and connection target…",
    });

    const isDdlUpload = Boolean(input.ddl?.trim());
    let connectionId = crypto.randomUUID();
    let dialect: "postgres" | "mysql" | "snowflake" = input.dialect ?? "postgres";
    let environment = "schema_only";
    let snapshot;

    if (isDdlUpload) {
      reportConnectProgress(input.progressId, {
        step: 2,
        totalSteps: 5,
        percent: 38,
        label: "Parsing SQL schema DDL",
        detail: "Extracting tables, columns, primary keys, and foreign key links…",
      });
      snapshot = parseSqlDdlToSnapshot(input.ddl!, {
        connectionId,
        databaseName: input.name.trim() || "Uploaded Schema",
        dialect: input.dialect,
      });
      if (snapshot.tables.length === 0) {
        return {
          success: false,
          error: "No CREATE TABLE statements found in the uploaded SQL.",
        };
      }
      dialect = snapshot.dialect;
      const provider = dialect === "postgres" ? "postgresql" : dialect;
      const placeholderUri = `schema-upload://${provider}/${encodeURIComponent(
        (input.name.trim() || "schema").toLowerCase().replace(/\s+/g, "_")
      )}`;

      const { workspaceId } = await ensurePersonalWorkspace(userId);
      await db.insert(connections).values({
        id: connectionId,
        userId,
        workspaceId,
        name: input.name.trim() || "Uploaded Schema",
        provider,
        environment: "schema_only",
        tableUri: encryptCredential(placeholderUri),
        uriFingerprint: fingerprintCredential(snapshot.snapshotHash),
        description: "Pending user review in AI Understanding stage.",
      });
    } else {
      const trimmedUri = input.uri?.trim() || "";
      if (!trimmedUri) return { success: false, error: "Connection URI is required." };

      const detected = detectDialect(trimmedUri);
      if (!detected) {
        return {
          success: false,
          error: "Unsupported database URI. Use postgresql://, mysql://, or snowflake://.",
        };
      }
      const hostCheck = assertAllowedDirectConnectionHost(trimmedUri, "Database");
      if (!hostCheck.allowed) {
        return { success: false, error: hostCheck.error };
      }
      dialect = detected;
      environment = classifyConnectionEnvironment(trimmedUri);
      const provider = input.provider || (dialect === "postgres" ? "postgresql" : dialect);

      let customNeo4j = null;
      if (input.customNeo4j?.uri?.trim()) {
        const neoHostCheck = assertAllowedDirectConnectionHost(
          input.customNeo4j.uri.trim(),
          "Neo4j"
        );
        if (!neoHostCheck.allowed) {
          return { success: false, error: neoHostCheck.error };
        }
        const testRes = await testCustomNeo4jConnection({
          uri: input.customNeo4j.uri.trim(),
          user: input.customNeo4j.user?.trim() || "neo4j",
          password: input.customNeo4j.password || "",
          database: input.customNeo4j.database?.trim() || null,
        });
        if (!testRes.success) {
          return { success: false, error: `Custom Neo4j connection failed: ${testRes.error}` };
        }
        customNeo4j = {
          uri: input.customNeo4j.uri.trim(),
          user: input.customNeo4j.user?.trim() || "neo4j",
          password: input.customNeo4j.password || "",
          database: input.customNeo4j.database?.trim() || null,
        };
      }

      reportConnectProgress(input.progressId, {
        step: 2,
        totalSteps: 5,
        percent: 38,
        label: "Scanning schema metadata",
        detail: "Introspecting tables, column types, and constraints (zero rows read)…",
      });

      const scanRes = await scanDatabase("pending", trimmedUri, {
        includePolymorphic: false,
      });
      if (!scanRes.success) {
        const friendly =
          environment === "local" && /ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(scanRes.error)
            ? `${scanRes.error} — Cloud deployments cannot reach your laptop's localhost/127.0.0.1 directly. Use "Local Bridge" or "Upload .sql" instead.`
            : scanRes.error;
        return { success: false, error: redactSecretsFromText(friendly) };
      }
      snapshot = scanRes.snapshot;

      const fingerprint = fingerprintCredential(trimmedUri);
      const existingConns = await db
        .select({
          id: connections.id,
          workspaceId: connections.workspaceId,
          tableUri: connections.tableUri,
          uriFingerprint: connections.uriFingerprint,
        })
        .from(connections)
        .where(eq(connections.userId, userId));

      const match = existingConns.find((c) => {
        if (c.uriFingerprint && c.uriFingerprint === fingerprint) return true;
        try {
          return decryptCredential(c.tableUri) === trimmedUri;
        } catch {
          return false;
        }
      });

      const { workspaceId } = await ensurePersonalWorkspace(userId);

      if (match) {
        connectionId = match.id;
        await db
          .update(connections)
          .set({
            name: input.name.trim() || `${provider.toUpperCase()} (${environment})`,
            environment,
            uriFingerprint: fingerprint,
            ...(match.workspaceId ? {} : { workspaceId }),
            ...(customNeo4j && {
              neo4jUri: encryptCredential(customNeo4j.uri),
              neo4jUser: encryptCredential(customNeo4j.user),
              neo4jPassword: encryptCredential(customNeo4j.password),
              neo4jDatabase: customNeo4j.database,
            }),
            updatedAt: new Date(),
          })
          .where(eq(connections.id, connectionId));
      } else {
        await db.insert(connections).values({
          id: connectionId,
          userId,
          workspaceId,
          name: input.name.trim() || `${provider.toUpperCase()} (${environment})`,
          provider,
          environment,
          tableUri: encryptCredential(trimmedUri),
          uriFingerprint: fingerprint,
          ...(customNeo4j && {
            neo4jUri: encryptCredential(customNeo4j.uri),
            neo4jUser: encryptCredential(customNeo4j.user),
            neo4jPassword: encryptCredential(customNeo4j.password),
            neo4jDatabase: customNeo4j.database,
          }),
        });
      }
    }

    // Apply optional RBAC stage setup before generating Stage 1 draft
    let joinSecret: string | null = null;
    if (input.rbac?.enabled) {
      const rbacRes = await applyRbacSetupForConnection(connectionId, userId, input.rbac);
      if (rbacRes.success) joinSecret = rbacRes.joinSecret ?? null;
    }

    // Persist ONLY canonical structural metadata (no dashboard, no RAG index yet!)
    reportConnectProgress(input.progressId, {
      step: 3,
      totalSteps: 5,
      percent: 62,
      label: "Saving structural snapshot",
      detail: `Storing metadata for ${snapshot.stats.tableCount} tables (${snapshot.stats.columnCount} columns)…`,
    });
    const persistedSnapshot = { ...snapshot, connectionId };
    await persistCanonicalSnapshot(connectionId, persistedSnapshot);

    // Generate structured AI Understanding Draft (strictly metadata-only, zero rows)
    reportConnectProgress(input.progressId, {
      step: 4,
      totalSteps: 5,
      percent: 84,
      label: "Drafting AI understanding",
      detail: "Analyzing business domains, KPIs, and schema semantics…",
    });
    const aiDraft = await generateAiUnderstandingDraft(persistedSnapshot);
    const now = new Date();
    const revisions: UnderstandingRevision[] = [
      {
        at: now.toISOString(),
        section: "overview",
        note: `Initial AI understanding drafted from ${persistedSnapshot.stats.tableCount} tables (${persistedSnapshot.stats.columnCount} columns).`,
      },
    ];

    const [saved] = await db
      .insert(databaseUnderstandings)
      .values({
        id: crypto.randomUUID(),
        connectionId,
        userId,
        status: "draft",
        aiDraft,
        userDraft: aiDraft,
        revisions,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: databaseUnderstandings.connectionId,
        set: {
          status: "draft",
          aiDraft,
          userDraft: aiDraft,
          revisions,
          updatedAt: now,
        },
      })
      .returning();

    reportConnectProgress(input.progressId, {
      step: 5,
      totalSteps: 5,
      percent: 100,
      label: "Ready for review",
      detail: "AI Understanding draft complete.",
      done: true,
    });

    return {
      success: true,
      joinSecret,
      session: {
        id: saved.id,
        connectionId,
        connectionName: input.name.trim() || snapshot.databaseName || "Database",
        dialect,
        environment,
        status: "draft",
        aiDraft,
        userDraft: aiDraft,
        revisions,
        updatedAt: saved.updatedAt.toISOString(),
        approvedAt: null,
      },
    };
  } catch (err: unknown) {
    const msg = redactSecretsFromText(err instanceof Error ? err.message : String(err));
    reportConnectProgress(input.progressId, {
      step: 5,
      totalSteps: 5,
      percent: 100,
      label: "Failed",
      detail: msg,
      error: msg,
      done: true,
    });
    return {
      success: false,
      error: msg,
    };
  }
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
  finalDraftInput: DatabaseUnderstanding,
  progressId?: string
): Promise<{
  success: boolean;
  steps: GenerationProgressStep[];
  error?: string;
}> {
  const steps: GenerationProgressStep[] = [];
  try {
    reportConnectProgress(progressId, {
      step: 1,
      totalSteps: 5,
      percent: 12,
      label: "Saving approved understanding",
      detail: "Validating finalized schema notes, metrics & business rules…",
    });
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.userId) {
      return { success: false, steps, error: "Unauthorized or connection not found." };
    }

    const draft = DatabaseUnderstandingSchema.parse(finalDraftInput);
    const now = new Date();

    // 1. Save finalized draft as approved (preserving original aiDraft!)
    const [existing] = await db
      .select({ id: databaseUnderstandings.id, revisions: databaseUnderstandings.revisions })
      .from(databaseUnderstandings)
      .where(eq(databaseUnderstandings.connectionId, resolved.id))
      .limit(1);

    if (existing) {
      const nextRevisions = [
        ...(Array.isArray(existing.revisions) ? existing.revisions : []).slice(-49),
        {
          at: now.toISOString(),
          section: "approval",
          note: `User approved understanding (${draft.tables.length} tables, ${draft.metrics.filter((m) => m.included).length} metrics, ${draft.rules.length} rules).`,
        },
      ];
      await db
        .update(databaseUnderstandings)
        .set({
          status: "approved",
          userDraft: draft,
          revisions: nextRevisions,
          approvedAt: now,
          updatedAt: now,
        })
        .where(eq(databaseUnderstandings.id, existing.id));
    }

    // 2. Apply user-reviewed table & column meanings directly into canonical entities/fields + schema_knowledge
    const dbEntities = await db
      .select()
      .from(entities)
      .where(eq(entities.connectionId, resolved.id));
    const entityByKey = new Map(dbEntities.map((e) => [`${e.schemaName}.${e.name}`, e]));
    const entityIds = dbEntities.map((e) => e.id);
    const dbFields =
      entityIds.length > 0
        ? await db.select().from(fields).where(inArray(fields.entityId, entityIds))
        : [];
    const fieldByEntityCol = new Map(dbFields.map((f) => [`${f.entityId}::${f.name}`, f]));

    let appliedTables = 0;
    for (const tbl of draft.tables) {
      const entity = entityByKey.get(tbl.key);
      if (!entity) continue;
      appliedTables++;

      await db
        .update(entities)
        .set({
          businessDescription: tbl.purpose + (tbl.notes ? `\n\nNotes: ${tbl.notes}` : ""),
          domain: tbl.domain,
          entityCategory: tbl.category,
          provenance: tbl.verified ? "user_confirmed" : "ai_inferred",
          confidence: tbl.verified ? 1 : tbl.confidence,
          isApproved: tbl.verified,
          updatedAt: now,
        })
        .where(eq(entities.id, entity.id));

      for (const col of tbl.columns) {
        const f = fieldByEntityCol.get(`${entity.id}::${col.name}`);
        if (!f) continue;
        await db
          .update(fields)
          .set({
            businessDescription:
              col.businessMeaning + (col.customNotes ? ` (${col.customNotes})` : ""),
            semanticType: col.semanticType,
            provenance: col.verified ? "user_confirmed" : "ai_inferred",
            confidence: col.verified ? 1 : col.confidence,
            isApproved: col.verified,
            updatedAt: now,
          })
          .where(eq(fields.id, f.id));
      }

      // Render rich authoritative Markdown into schema_knowledge
      const relLines = draft.relationships
        .filter((r) => r.sourceTable === tbl.key || r.targetTable === tbl.key)
        .map(
          (r) =>
            `- ${r.sourceTable}.${r.sourceColumn} → ${r.targetTable}.${r.targetColumn}: ${r.meaning}`
        );
      const colLines = tbl.columns.map(
        (c) =>
          `| \`${c.name}\` | \`${c.dataType}\` | ${c.isPrimaryKey ? "PK" : c.isForeignKey ? "FK" : "—"} | ${c.businessMeaning || "—"} |`
      );
      const md = [
        `# ${tbl.key}`,
        `**Domain:** ${tbl.domain} · **Category:** ${tbl.category} · **Status:** ${tbl.verified ? "User Verified" : "Reviewed Draft"}`,
        "",
        tbl.purpose,
        tbl.notes ? `\n**Additional Notes:** ${tbl.notes}` : "",
        "",
        "## Columns",
        "| Column | Type | Key | Business Meaning |",
        "| --- | --- | --- | --- |",
        ...colLines,
        ...(relLines.length > 0 ? ["", "## Relationships", ...relLines] : []),
      ].join("\n");

      await db
        .insert(schemaKnowledge)
        .values({
          id: crypto.randomUUID(),
          connectionId: resolved.id,
          entityName: tbl.name,
          markdownContent: md,
          summary: tbl.purpose.slice(0, 260),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [schemaKnowledge.connectionId, schemaKnowledge.entityName],
          set: {
            markdownContent: md,
            summary: tbl.purpose.slice(0, 260),
            updatedAt: now,
          },
        });
    }
    steps.push({
      step: "Data Dictionary",
      status: "ok",
      detail: `Applied user-validated descriptions to ${appliedTables} table(s).`,
    });

    // 3. Save approved Metrics into Metric Registry (upsert by normalized name to prevent duplicates)
    const includedMetrics = draft.metrics.filter((m) => m.included && m.name.trim() && m.formulaSql.trim());
    const existingMetrics = await db
      .select({ id: metrics.id, name: metrics.name })
      .from(metrics)
      .where(eq(metrics.connectionId, resolved.id));
    const metricIdByName = new Map(
      existingMetrics.map((m) => [m.name.trim().toLowerCase(), m.id])
    );
    let savedMetricCount = 0;
    for (const m of includedMetrics) {
      const cleanName = m.name.trim();
      const normKey = cleanName.toLowerCase();
      const existingId = metricIdByName.get(normKey);
      if (existingId) {
        await db
          .update(metrics)
          .set({
            name: cleanName,
            definition: m.definition.trim() || cleanName,
            formulaSql: m.formulaSql.trim(),
            sourceTables: m.sourceTables,
            unit: m.unit || null,
            format: m.unit === "currency" ? "currency" : "number",
            status: m.verified ? "approved" : "draft",
            updatedAt: now,
          })
          .where(eq(metrics.id, existingId));
      } else {
        const newId = crypto.randomUUID();
        await db.insert(metrics).values({
          id: newId,
          connectionId: resolved.id,
          name: cleanName,
          definition: m.definition.trim() || cleanName,
          formulaSql: m.formulaSql.trim(),
          sourceTables: m.sourceTables,
          sourceColumns: [],
          dependsOnMetricIds: [],
          unit: m.unit || null,
          format: m.unit === "currency" ? "currency" : "number",
          status: m.verified ? "approved" : "draft",
          version: 1,
          createdBy: resolved.userId,
          createdAt: now,
          updatedAt: now,
        });
        metricIdByName.set(normKey, newId);
      }
      savedMetricCount++;
    }
    steps.push({
      step: "Metric Registry",
      status: "ok",
      detail: `Registered ${savedMetricCount} business metric(s).`,
    });

    // 4. Save Business Terminology, Context & Answered Ambiguities into Glossary (upsert by normalized term)
    const existingGlossary = await db
      .select({ id: glossaryTerms.id, term: glossaryTerms.term })
      .from(glossaryTerms)
      .where(eq(glossaryTerms.connectionId, resolved.id));
    const glossaryIdByTerm = new Map(
      existingGlossary.map((g) => [g.term.trim().toLowerCase(), g.id])
    );
    const upsertGlossaryEntry = async (entry: {
      term: string;
      definition: string;
      synonyms: string[];
      relatedTables: string[];
      mappedColumns: string[];
      status: string;
      provenance: string;
    }) => {
      const cleanTerm = entry.term.trim();
      const normKey = cleanTerm.toLowerCase();
      const existingId = glossaryIdByTerm.get(normKey);
      if (existingId) {
        await db
          .update(glossaryTerms)
          .set({
            term: cleanTerm,
            definition: entry.definition,
            synonyms: entry.synonyms,
            relatedTables: entry.relatedTables,
            mappedColumns: entry.mappedColumns,
            status: entry.status,
            provenance: entry.provenance,
            updatedAt: now,
          })
          .where(eq(glossaryTerms.id, existingId));
      } else {
        const newId = crypto.randomUUID();
        await db.insert(glossaryTerms).values({
          id: newId,
          connectionId: resolved.id,
          term: cleanTerm,
          definition: entry.definition,
          synonyms: entry.synonyms,
          relatedTables: entry.relatedTables,
          mappedColumns: entry.mappedColumns,
          status: entry.status,
          provenance: entry.provenance,
          createdBy: resolved.userId,
          createdAt: now,
          updatedAt: now,
        });
        glossaryIdByTerm.set(normKey, newId);
      }
    };

    let glossCount = 0;
    const ctx = draft.additionalContext;
    if (ctx.organizationDescription.trim()) {
      await upsertGlossaryEntry({
        term: "Organization Context",
        definition: `${ctx.organizationDescription.trim()}${ctx.industry ? ` (Industry: ${ctx.industry})` : ""}`,
        synonyms: [],
        relatedTables: [],
        mappedColumns: [],
        status: "approved",
        provenance: "user_confirmed",
      });
      glossCount++;
    }
    for (const term of ctx.terminology) {
      if (!term.term.trim() || !term.definition.trim()) continue;
      await upsertGlossaryEntry({
        term: term.term.trim(),
        definition: term.definition.trim(),
        synonyms: term.synonyms,
        relatedTables: [],
        mappedColumns: [],
        status: "approved",
        provenance: "user_confirmed",
      });
      glossCount++;
    }
    for (const rule of draft.rules) {
      await upsertGlossaryEntry({
        term: `Business Rule: ${rule.title}`,
        definition: rule.description,
        synonyms: [],
        relatedTables: rule.relatedTables,
        mappedColumns: [],
        status: rule.verified ? "approved" : "draft",
        provenance: rule.verified ? "user_confirmed" : "ai_inferred",
      });
      glossCount++;
    }
    for (const amb of draft.ambiguities) {
      if (amb.status === "answered" && amb.answer.trim()) {
        await upsertGlossaryEntry({
          term: `Clarification: ${amb.target}`,
          definition: `${amb.question} → ${amb.answer.trim()}`,
          synonyms: [],
          relatedTables: [amb.target.split(".")[0]],
          mappedColumns: [amb.target],
          status: "approved",
          provenance: "user_confirmed",
        });
        glossCount++;
      }
    }
    steps.push({
      step: "Glossary & Context",
      status: "ok",
      detail: `Saved ${glossCount} context, terminology, rule & clarification entries.`,
    });

    reportConnectProgress(progressId, {
      step: 2,
      totalSteps: 5,
      percent: 38,
      label: "Syncing Knowledge Graph",
      detail: "Building Neo4j entity & relationship lineage graph…",
    });
    // 5. Neo4j Knowledge Graph (best-effort; skipped cleanly for offline/schema_only)
    if (!resolved.uri.startsWith("schema-upload://")) {
      try {
        await provisionNeo4jDatabaseForConnection(resolved.id).catch(() => undefined);
        const gRes = await buildGraphForInference(resolved.id);
        steps.push({
          step: "Lineage Graph",
          status: gRes.success ? "ok" : "warning",
          detail: gRes.success ? "Neo4j Knowledge Graph synced." : `Skipped: ${gRes.error}`,
        });
      } catch (e: unknown) {
        steps.push({
          step: "Lineage Graph",
          status: "warning",
          detail: `Skipped: ${redactSecretsFromText(e instanceof Error ? e.message : String(e))}`,
        });
      }
    } else {
      steps.push({
        step: "Lineage Graph",
        status: "skipped",
        detail: "Schema-only upload — ER metadata available in Data Dictionary.",
      });
    }

    reportConnectProgress(progressId, {
      step: 3,
      totalSteps: 5,
      percent: 62,
      label: "Running Quality Audit",
      detail: "Scoring schema health, documentation coverage & key integrity…",
    });
    // 6. Deterministic Quality Audit
    try {
      const rep = await getOrGenerateBusinessReport(resolved.id, resolved.userId);
      steps.push({
        step: "Quality Audit",
        status: rep.success ? "ok" : "warning",
        detail: rep.success
          ? `Health Score: ${rep.data?.healthScore ?? "—"}% (Grade ${rep.data?.grade ?? "—"}).`
          : `Skipped: ${rep.error}`,
      });
    } catch {
      steps.push({ step: "Quality Audit", status: "warning", detail: "Quality audit skipped." });
    }

    reportConnectProgress(progressId, {
      step: 4,
      totalSteps: 5,
      percent: 84,
      label: "Building Hybrid RAG Index",
      detail: "Embedding validated tables & glossary terms into pgvector…",
    });
    // 7. Index user-validated metadata into pgvector Hybrid RAG
    try {
      const idx = await indexKnowledgeForConnection(resolved.id);
      steps.push({
        step: "RAG Vector Index",
        status: idx.success ? "ok" : "warning",
        detail: idx.success
          ? `Indexed ${idx.indexedCount ?? 0} validated metadata documents into pgvector.`
          : `Skipped: ${formatSafeDatabaseError(idx.error)}`,
      });
    } catch (e: unknown) {
      steps.push({
        step: "RAG Vector Index",
        status: "warning",
        detail: `Skipped: ${formatSafeDatabaseError(e)}`,
      });
    }

    // 8. Do NOT generate the dashboard here — Stage 2 (Dashboard Intent & Analytics Configuration)
    // collects user goals, audience, metrics & chart preferences first!
    steps.push({
      step: "AI Dashboard",
      status: "skipped",
      detail: "Deferred to Stage 2 — configure your dashboard goals next.",
    });

    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/tables/${resolved.id}`);
    revalidatePath(`/dashboard/intelligence/${resolved.id}`);
    revalidatePath(`/dashboard/glossary/${resolved.id}`);
    revalidatePath(`/dashboard/metrics/${resolved.id}`);

    reportConnectProgress(progressId, {
      step: 5,
      totalSteps: 5,
      percent: 100,
      label: "Workspace ready",
      detail: "All schema intelligence artifacts generated.",
      done: true,
    });

    return { success: true, steps };
  } catch (err: unknown) {
    const msg = formatSafeDatabaseError(err);
    reportConnectProgress(progressId, {
      step: 5,
      totalSteps: 5,
      percent: 100,
      label: "Generation failed",
      detail: msg,
      error: msg,
      done: true,
    });
    return {
      success: false,
      steps,
      error: msg,
    };
  }
}
