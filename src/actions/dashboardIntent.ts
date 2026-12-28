"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import {
  aiDashboards,
  dashboardIntents,
  databaseUnderstandings,
} from "@/src/db/schema";
import { resolveAuthorizedConnection } from "@/src/lib/security/connections";
import { assertNoRowLevelData, generateStructuredJson } from "@/src/lib/intelligence/ai";
import { loadSnapshotForAgent } from "@/src/lib/intelligence/chat-agent";
import { generateDashboardWithAgent } from "@/src/lib/intelligence/dashboard-agent";
import {
  buildDashboardPromptFromIntent,
  DashboardIntentConfigSchema,
  deriveContextualIntentSuggestions,
  ExtractedGoalInterpretationSchema,
  type ContextualIntentSuggestions,
  type DashboardIntentConfig,
  type ExtractedGoalInterpretation,
  type SchemaExplorerSummary,
} from "@/src/lib/intelligence/dashboard-intent";
import {
  DatabaseUnderstandingSchema,
  type DatabaseUnderstanding,
} from "@/src/lib/intelligence/understanding-types";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";

export async function getDashboardIntentContextAction(connectionId: string): Promise<{
  success: boolean;
  data?: {
    connectionId: string;
    connectionName: string;
    dialect: string;
    environment: string;
    understanding: DatabaseUnderstanding | null;
    schemaContext: SchemaExplorerSummary;
    suggestions: ContextualIntentSuggestions;
    existingConfig: DashboardIntentConfig | null;
    existingVersion: number;
  };
  error?: string;
}> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) return { success: false, error: "Unauthorized or connection not found." };

    let understanding: DatabaseUnderstanding | null = null;
    if (!resolved.isDemo) {
      const [uRow] = await db
        .select()
        .from(databaseUnderstandings)
        .where(eq(databaseUnderstandings.connectionId, resolved.id))
        .limit(1);
      if (uRow) {
        try {
          understanding = DatabaseUnderstandingSchema.parse(uRow.userDraft);
        } catch {
          understanding = null;
        }
      }
    }

    const suggestions = deriveContextualIntentSuggestions(understanding);

    let schemaContext: SchemaExplorerSummary = { tables: [], relationships: [] };
    try {
      const snapshot = await loadSnapshotForAgent(resolved);
      if (snapshot && snapshot.tables.length > 0) {
        const purposeMap = new Map<string, string>();
        for (const ut of understanding?.tables ?? []) {
          purposeMap.set(ut.name, ut.purpose);
          purposeMap.set(`${ut.schema}.${ut.name}`, ut.purpose);
        }
        schemaContext = {
          tables: snapshot.tables.map((t) => ({
            schema: t.schema,
            name: t.name,
            fullName: `${t.schema}.${t.name}`,
            purpose: purposeMap.get(`${t.schema}.${t.name}`) ?? purposeMap.get(t.name) ?? undefined,
            columns: t.columns.map((c) => ({
              name: c.name,
              dataType: c.dataType,
              isPrimaryKey: c.isPrimaryKey,
              isForeignKey: c.isForeignKey,
            })),
          })),
          relationships: snapshot.relationships.map((r) => ({
            sourceTable: r.sourceTable,
            sourceColumn: r.sourceColumn,
            targetTable: r.targetTable,
            targetColumn: r.targetColumn,
          })),
        };
      }
    } catch {
      schemaContext = { tables: [], relationships: [] };
    }

    if (schemaContext.tables.length === 0 && understanding && understanding.tables.length > 0) {
      schemaContext = {
        tables: understanding.tables.map((t) => ({
          schema: t.schema,
          name: t.name,
          fullName: `${t.schema}.${t.name}`,
          purpose: t.purpose,
          columns: t.columns.map((c) => ({
            name: c.name,
            dataType: c.dataType,
            isPrimaryKey: c.isPrimaryKey,
            isForeignKey: c.isForeignKey,
          })),
        })),
        relationships: (understanding.relationships ?? []).map((r) => ({
          sourceTable: r.sourceTable,
          sourceColumn: r.sourceColumn,
          targetTable: r.targetTable,
          targetColumn: r.targetColumn,
        })),
      };
    }

    let existingConfig: DashboardIntentConfig | null = null;
    let existingVersion = 0;
    if (!resolved.isDemo) {
      const [iRow] = await db
        .select()
        .from(dashboardIntents)
        .where(eq(dashboardIntents.connectionId, resolved.id))
        .limit(1);
      if (iRow) {
        try {
          existingConfig = DashboardIntentConfigSchema.parse(iRow.config);
          existingVersion = iRow.version;
        } catch {
          existingConfig = null;
        }
      }
    }

    return {
      success: true,
      data: {
        connectionId: resolved.id,
        connectionName: resolved.name,
        dialect: resolved.dialect,
        environment: resolved.environment,
        understanding,
        schemaContext,
        suggestions,
        existingConfig,
        existingVersion,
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
 * Interprets the user's plain-English dashboard goal using Gemini 2.5 Flash
 * strictly on Stage 1 metadata & business context (ZERO raw rows).
 */
export async function interpretDashboardGoalAction(
  connectionId: string,
  plainEnglishGoal: string
): Promise<{
  success: boolean;
  interpretation?: ExtractedGoalInterpretation;
  error?: string;
}> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) return { success: false, error: "Unauthorized." };

    const goal = plainEnglishGoal.trim();
    if (!goal) return { success: false, error: "Please describe what you want to understand first." };

    const [uRow] = await db
      .select()
      .from(databaseUnderstandings)
      .where(eq(databaseUnderstandings.connectionId, resolved.id))
      .limit(1);
    const understanding = uRow ? DatabaseUnderstandingSchema.parse(uRow.userDraft) : null;

    const payload = {
      userGoal: goal,
      domain: understanding?.overview.businessDomain ?? "General",
      tables: (understanding?.tables ?? []).slice(0, 30).map((t) => ({
        name: t.name,
        purpose: t.purpose,
        columns: t.columns.slice(0, 15).map((c) => c.name),
      })),
      knownMetrics: (understanding?.metrics ?? []).slice(0, 10).map((m) => m.name),
    };
    assertNoRowLevelData(payload);

    const systemPrompt = `You are a Principal Analytics Consultant interpreting a user's plain-English dashboard request against their approved database schema metadata (zero row data).
Extract ONLY concepts grounded in the available tables/columns:
- summary: concise 1-sentence restatement of what the dashboard will answer (note honestly if anything requested isn't supported by the schema).
- suggestedKpis: 3-6 specific derivable KPI names.
- suggestedDimensions: 2-5 grouping dimensions present in the schema.
- suggestedVisualizations: chart types from [kpi, bar, line, area, pie, scatter, radar, composed, table].
- suggestedObjectives: 1-4 matching business objectives.`;

    const interpretation = await generateStructuredJson(
      systemPrompt,
      JSON.stringify(payload),
      ExtractedGoalInterpretationSchema,
      { temperature: 0.2 }
    );

    return { success: true, interpretation };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}

/**
 * Persists Stage 2 Dashboard Intent configuration (versioned separately from schema
 * and Stage 1 understanding) AND generates the tailored dashboard using BOTH stages!
 */
export async function saveAndGenerateTailoredDashboardAction(
  connectionId: string,
  configInput: DashboardIntentConfig
): Promise<{
  success: boolean;
  dashboardId?: string;
  widgetCount?: number;
  offlineOnly?: boolean;
  error?: string;
}> {
  try {
    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved || !resolved.userId) {
      return { success: false, error: "Unauthorized or connection not found." };
    }

    const config = DashboardIntentConfigSchema.parse(configInput);
    const now = new Date();

    // 1. Save / bump versioned dashboard_intents row
    const [existingIntent] = await db
      .select()
      .from(dashboardIntents)
      .where(eq(dashboardIntents.connectionId, resolved.id))
      .limit(1);

    if (existingIntent) {
      await db
        .update(dashboardIntents)
        .set({
          config,
          version: (existingIntent.version ?? 1) + 1,
          updatedAt: now,
        })
        .where(eq(dashboardIntents.id, existingIntent.id));
    } else {
      await db.insert(dashboardIntents).values({
        id: crypto.randomUUID(),
        connectionId: resolved.id,
        userId: resolved.userId,
        version: 1,
        config,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Schema-only / bridge connections save preferences cleanly without running live SQL
    if (
      resolved.uri.startsWith("schema-upload://") ||
      resolved.uri.startsWith("local-bridge://")
    ) {
      return { success: true, offlineOnly: true };
    }

    // 2. Load Stage 1 approved understanding + canonical snapshot
    const [uRow] = await db
      .select()
      .from(databaseUnderstandings)
      .where(eq(databaseUnderstandings.connectionId, resolved.id))
      .limit(1);
    const understanding = uRow ? DatabaseUnderstandingSchema.parse(uRow.userDraft) : null;
    const snapshot = await loadSnapshotForAgent(resolved);
    if (!snapshot || snapshot.tables.length === 0) {
      return { success: false, error: "No database metadata available to build dashboard." };
    }

    // 3. Build combined Stage 1 + Stage 2 prompt and run the 12-tool Dashboard Architect!
    const combinedPrompt = buildDashboardPromptFromIntent(understanding, config);
    const spec = await generateDashboardWithAgent(snapshot, combinedPrompt);

    // Replace previous default dashboard so the tailored dashboard becomes the first view
    await db
      .delete(aiDashboards)
      .where(and(eq(aiDashboards.connectionId, resolved.id), eq(aiDashboards.isDefault, true)));

    const dashboardId = crypto.randomUUID();
    await db.insert(aiDashboards).values({
      id: dashboardId,
      connectionId: resolved.id,
      userId: resolved.userId,
      title: spec.title,
      description: spec.description,
      prompt: config.plainEnglishGoal.trim() || "Stage 2 Tailored Dashboard",
      spec,
      isDefault: true,
      createdAt: now,
      updatedAt: now,
    });

    revalidatePath("/dashboard");
    return { success: true, dashboardId, widgetCount: spec.widgets.length };
  } catch (err: unknown) {
    return {
      success: false,
      error: redactSecretsFromText(err instanceof Error ? err.message : String(err)),
    };
  }
}
