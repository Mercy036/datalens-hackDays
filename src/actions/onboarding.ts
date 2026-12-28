"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/src/db";
import { connections, entities } from "@/src/db/schema";
import {
  decryptCredential,
  encryptCredential,
  fingerprintCredential,
} from "@/src/lib/security/credentials";
import {
  assertAllowedDirectConnectionHost,
  classifyConnectionEnvironment,
  type ConnectionEnvironment,
} from "@/src/lib/security/network";
import { getCurrentSessionUserId } from "@/src/lib/security/connections";
import { ensurePersonalWorkspace } from "@/src/lib/security/workspaces";
import { detectDialect, scanDatabase } from "@/src/lib/intelligence/scanner";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import { parseSqlDdlToSnapshot } from "@/src/lib/intelligence/ddl-parser";
import { persistCanonicalSnapshot } from "@/src/lib/intelligence/persistence";
import { generateDictionaryForConnection } from "@/src/lib/intelligence/dictionary";
import { indexKnowledgeForConnection } from "@/src/lib/intelligence/retrieval";
import {
  provisionNeo4jDatabaseForConnection,
  testCustomNeo4jConnection,
} from "@/src/lib/neo4j";
import { buildGraphForInference } from "./graphBuilder";
import { getOrGenerateBusinessReport } from "./rag";
import { applyRbacSetupForConnection, type RbacSetupInput } from "./rbac";

export type OnboardingStepStatus = {
  step: "scan" | "vault" | "persist" | "graph" | "quality" | "dictionary" | "index";
  status: "ok" | "skipped" | "warning" | "error";
  detail: string;
};

export type ConnectDatabaseInput = {
  name: string;
  uri: string;
  provider?: string;
  autoEnrichAi?: boolean;
  /**
   * "refresh" = quick schema/graph/quality/index sync (keeps existing AI docs).
   * "rescan"  = full rescan including AI dictionary re-generation (preserves user-approved docs).
   */
  syncMode?: "refresh" | "rescan";
  customNeo4j?: {
    uri: string;
    user: string;
    password: string;
    database?: string;
  } | null;
  rbac?: RbacSetupInput;
};

export type ExistingConnectionSummary = {
  id: string;
  name: string;
  provider: string;
  environment: string;
  lastScannedAt: string | null;
  latestScanVersion: number;
  tableCount: number;
};

/**
 * Checks whether the given database URI is already registered & scanned in the
 * current user's account using HMAC-SHA256 URI fingerprinting (never leaks credentials).
 */
export async function checkExistingConnectionAction(uri: string): Promise<
  | { exists: false }
  | { exists: true; connection: ExistingConnectionSummary }
> {
  const userId = await getCurrentSessionUserId();
  if (!userId) return { exists: false };

  const trimmedUri = uri?.trim();
  if (!trimmedUri || !detectDialect(trimmedUri)) return { exists: false };

  const fingerprint = fingerprintCredential(trimmedUri);
  const existingConns = await db
    .select({
      id: connections.id,
      name: connections.name,
      provider: connections.provider,
      environment: connections.environment,
      tableUri: connections.tableUri,
      uriFingerprint: connections.uriFingerprint,
      lastScannedAt: connections.lastScannedAt,
      latestScanVersion: connections.latestScanVersion,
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

  if (!match) return { exists: false };

  let tableCount = 0;
  try {
    const [row] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(entities)
      .where(eq(entities.connectionId, match.id));
    tableCount = Number(row?.total ?? 0);
  } catch {
    tableCount = 0;
  }

  return {
    exists: true,
    connection: {
      id: match.id,
      name: match.name,
      provider: match.provider,
      environment: match.environment,
      lastScannedAt: match.lastScannedAt ? match.lastScannedAt.toISOString() : null,
      latestScanVersion: match.latestScanVersion ?? 1,
      tableCount,
    },
  };
}

export type ConnectDatabaseResult =
  | {
      success: true;
      connectionId: string;
      environment: ConnectionEnvironment;
      dialect: string;
      alreadyExists: boolean;
      usingCustomNeo4j: boolean;
      joinSecret?: string | null;
      steps: OnboardingStepStatus[];
    }
  | {
      success: false;
      error: string;
      steps: OnboardingStepStatus[];
    };

/**
 * Full SaaS hybrid onboarding workflow for ANY local or cloud SQL database:
 * 1. Auto-detects dialect (postgres/mysql/snowflake) & environment (local/cloud)
 * 2. Scans structural metadata only (zero row reads)
 * 3. Optional custom Neo4j URI check & encrypted storage (defaults to shared multi-tenant graph)
 * 4. Persists canonical snapshot into Postgres
 * 5. Builds Knowledge Graph in Neo4j (best-effort)
 * 6. Runs deterministic data quality analysis (zero hallucinations)
 * 7. Optionally runs metadata-only AI Data Dictionary + Unified pgvector Knowledge Index
 */
export async function connectAndInitializeDatabase(
  input: ConnectDatabaseInput
): Promise<ConnectDatabaseResult> {
  const steps: OnboardingStepStatus[] = [];
  try {
    return await connectAndInitializeDatabaseInner(input, steps);
  } catch (err: unknown) {
    const message = redactSecretsFromText(
      err instanceof Error ? err.message : String(err)
    );
    steps.push({ step: "vault", status: "error", detail: message });
    return { success: false, error: message, steps };
  }
}

async function connectAndInitializeDatabaseInner(
  input: ConnectDatabaseInput,
  steps: OnboardingStepStatus[]
): Promise<ConnectDatabaseResult> {
  const userId = await getCurrentSessionUserId();
  if (!userId) {
    return { success: false, error: "Please sign in to connect a database.", steps };
  }

  const trimmedUri = input.uri?.trim();
  if (!trimmedUri) {
    return { success: false, error: "Connection URI is required.", steps };
  }

  const dialect = detectDialect(trimmedUri);
  if (!dialect) {
    return {
      success: false,
      error: "Unsupported database URI. Use postgresql://, mysql://, or snowflake://.",
      steps,
    };
  }

  const hostCheck = assertAllowedDirectConnectionHost(trimmedUri, "Database");
  if (!hostCheck.allowed) {
    return { success: false, error: hostCheck.error, steps };
  }

  const environment = classifyConnectionEnvironment(trimmedUri);
  const provider =
    input.provider || (dialect === "postgres" ? "postgresql" : dialect);

  // Validate optional custom Neo4j credentials first if provided
  let customNeo4j = null;
  if (input.customNeo4j?.uri?.trim()) {
    const neoUri = input.customNeo4j.uri.trim();
    const neoHostCheck = assertAllowedDirectConnectionHost(neoUri, "Neo4j");
    if (!neoHostCheck.allowed) {
      return { success: false, error: neoHostCheck.error, steps };
    }
    const neoUser = input.customNeo4j.user?.trim() || "neo4j";
    const neoPassword = input.customNeo4j.password || "";
    const neoDatabase = input.customNeo4j.database?.trim() || null;

    const testRes = await testCustomNeo4jConnection({
      uri: neoUri,
      user: neoUser,
      password: neoPassword,
      database: neoDatabase,
    });
    if (!testRes.success) {
      return {
        success: false,
        error: `Custom Neo4j connection failed: ${testRes.error}`,
        steps,
      };
    }
    customNeo4j = { uri: neoUri, user: neoUser, password: neoPassword, database: neoDatabase };
  }

  // 1. Metadata-only canonical scan
  const scanRes = await scanDatabase("pending", trimmedUri, {
    includePolymorphic: false,
  });
  if (!scanRes.success) {
    const friendlyError =
      environment === "local" && /ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(scanRes.error)
        ? `${scanRes.error} — Cloud deployments cannot reach your laptop's localhost/127.0.0.1 directly. Switch to "Upload .sql Schema" (zero tunnels, zero passwords), run DataLens locally, or use a cloud/tunneled database URL.`
        : scanRes.error;
    steps.push({ step: "scan", status: "error", detail: friendlyError });
    return { success: false, error: friendlyError, steps };
  }
  const snapshot = scanRes.snapshot;
  steps.push({
    step: "scan",
    status: "ok",
    detail: `Scanned ${snapshot.stats.schemaCount} schema(s), ${snapshot.stats.tableCount + snapshot.stats.viewCount} tables/views, ${snapshot.stats.columnCount} columns, ${snapshot.stats.relationshipCount} FK links (${environment.toUpperCase()}).`,
  });

  // 2. Save / update encrypted connection in vault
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

  let match = existingConns.find((c) => {
    if (c.uriFingerprint && c.uriFingerprint === fingerprint) return true;
    try {
      return decryptCredential(c.tableUri) === trimmedUri;
    } catch {
      return false;
    }
  });

  const { workspaceId } = await ensurePersonalWorkspace(userId);
  let connectionId: string;
  let alreadyExists = false;

  if (match) {
    connectionId = match.id;
    alreadyExists = true;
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
    connectionId = crypto.randomUUID();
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
  steps.push({
    step: "vault",
    status: "ok",
    detail: alreadyExists
      ? "Updated existing encrypted connection."
      : "Saved encrypted credentials to vault.",
  });

  let joinSecret: string | null = null;
  if (input.rbac?.enabled) {
    const rbacRes = await applyRbacSetupForConnection(connectionId, userId, input.rbac);
    if (rbacRes.success) joinSecret = rbacRes.joinSecret ?? null;
  }

  // 3. Persist canonical snapshot
  const persistedSnapshot = { ...snapshot, connectionId };
  const persistRes = await persistCanonicalSnapshot(connectionId, persistedSnapshot);
  steps.push({
    step: "persist",
    status: "ok",
    detail: `Saved canonical snapshot v${persistRes.version}.`,
  });

  // 4. Provision isolated Neo4j graph automatically when no custom Neo4j URI is supplied
  let graphProvisionNote = "";
  if (!customNeo4j) {
    try {
      const prov = await provisionNeo4jDatabaseForConnection(connectionId);
      if (prov.mode === "dedicated_database" && prov.databaseName) {
        await db
          .update(connections)
          .set({ neo4jDatabase: prov.databaseName, updatedAt: new Date() })
          .where(eq(connections.id, connectionId));
        graphProvisionNote = `Dedicated Neo4j database "${prov.databaseName}" created. `;
      } else {
        graphProvisionNote = `Isolated Neo4j graph namespace provisioned for this database. `;
      }
    } catch {
      graphProvisionNote = "";
    }
  } else {
    graphProvisionNote = `Using custom Neo4j instance. `;
  }

  // Build Knowledge Graph
  try {
    const graphRes = await buildGraphForInference(connectionId);
    steps.push({
      step: "graph",
      status: graphRes.success ? "ok" : "warning",
      detail: graphRes.success
        ? `${graphProvisionNote}${graphRes.message ?? "Lineage & Knowledge Graph synced."}`
        : `${graphProvisionNote}Graph sync skipped: ${graphRes.error}`,
    });
  } catch (err: unknown) {
    steps.push({
      step: "graph",
      status: "warning",
      detail: `${graphProvisionNote}Graph sync skipped: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  // 5. Automatic AI Data Dictionary + Quality + Unified Vector Index
  //    - syncMode === "refresh": skips expensive AI dictionary re-generation (keeps existing docs),
  //      while still refreshing quality audit and pgvector index.
  //    - syncMode === "rescan" or new DB: runs full pipeline per autoEnrichAi preference.
  const isQuickRefresh = input.syncMode === "refresh";

  if (isQuickRefresh) {
    steps.push({
      step: "dictionary",
      status: "skipped",
      detail: "Kept existing AI Data Dictionary (quick refresh).",
    });

    try {
      const repRes = await getOrGenerateBusinessReport(connectionId, userId);
      steps.push({
        step: "quality",
        status: repRes.success ? "ok" : "warning",
        detail: repRes.success
          ? `Health Score: ${repRes.data?.healthScore ?? "—"}% (Grade ${repRes.data?.grade ?? "—"}).`
          : `Quality check skipped: ${repRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "quality",
        status: "warning",
        detail: `Quality check skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    try {
      const idxRes = await indexKnowledgeForConnection(connectionId);
      steps.push({
        step: "index",
        status: idxRes.success ? "ok" : "warning",
        detail: idxRes.success
          ? `Refreshed ${idxRes.indexedCount} metadata documents for Hybrid RAG Chat.`
          : `Vector indexing skipped: ${idxRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "index",
        status: "warning",
        detail: `Vector indexing skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else if (input.autoEnrichAi !== false) {
    try {
      const dictRes = await generateDictionaryForConnection(connectionId);
      steps.push({
        step: "dictionary",
        status: dictRes.success ? "ok" : "warning",
        detail: dictRes.success
          ? `Documented ${dictRes.generatedCount} table(s) (zero row data sent to AI).`
          : `Dictionary skipped: ${dictRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "dictionary",
        status: "warning",
        detail: `Dictionary skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    try {
      const repRes = await getOrGenerateBusinessReport(connectionId, userId);
      steps.push({
        step: "quality",
        status: repRes.success ? "ok" : "warning",
        detail: repRes.success
          ? `Health Score: ${repRes.data?.healthScore ?? "—"}% (Grade ${repRes.data?.grade ?? "—"}).`
          : `Quality check skipped: ${repRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "quality",
        status: "warning",
        detail: `Quality check skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    try {
      const idxRes = await indexKnowledgeForConnection(connectionId);
      steps.push({
        step: "index",
        status: idxRes.success ? "ok" : "warning",
        detail: idxRes.success
          ? `Indexed ${idxRes.indexedCount} metadata documents for Hybrid RAG Chat.`
          : `Vector indexing skipped: ${idxRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "index",
        status: "warning",
        detail: `Vector indexing skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else {
    // Still run fast deterministic quality audit with zero AI calls!
    try {
      const repRes = await getOrGenerateBusinessReport(connectionId, userId);
      steps.push({
        step: "quality",
        status: repRes.success ? "ok" : "warning",
        detail: repRes.success
          ? `Health Score: ${repRes.data?.healthScore ?? "—"}% (Grade ${repRes.data?.grade ?? "—"}).`
          : `Quality check skipped: ${repRes.error}`,
      });
    } catch {
      steps.push({ step: "quality", status: "warning", detail: "Quality audit skipped." });
    }
    steps.push({ step: "dictionary", status: "skipped", detail: "Skipped by user preference." });
    steps.push({ step: "index", status: "skipped", detail: "Skipped by user preference." });
  }

  revalidatePath("/dashboard");
  revalidatePath(`/dashboard/tables/${connectionId}`);

  return {
    success: true,
    connectionId,
    environment,
    dialect,
    alreadyExists,
    usingCustomNeo4j: Boolean(customNeo4j),
    joinSecret,
    steps,
  };
}

/**
 * Zero-tunnel, zero-credential onboarding from an uploaded SQL schema dump
 * (`mysqldump --no-data`, `pg_dump --schema-only`, or CREATE TABLE script).
 * Works seamlessly on Vercel/cloud deployments for ANY local database!
 */
export async function connectFromSqlSchemaAction(input: {
  name: string;
  ddl: string;
  dialect?: "postgres" | "mysql" | "snowflake";
  autoEnrichAi?: boolean;
  rbac?: RbacSetupInput;
}): Promise<ConnectDatabaseResult> {
  const steps: OnboardingStepStatus[] = [];
  try {
    return await connectFromSqlSchemaActionInner(input, steps);
  } catch (err: unknown) {
    const message = redactSecretsFromText(
      err instanceof Error ? err.message : String(err)
    );
    steps.push({ step: "vault", status: "error", detail: message });
    return { success: false, error: message, steps };
  }
}

async function connectFromSqlSchemaActionInner(
  input: {
    name: string;
    ddl: string;
    dialect?: "postgres" | "mysql" | "snowflake";
    autoEnrichAi?: boolean;
    rbac?: RbacSetupInput;
  },
  steps: OnboardingStepStatus[]
): Promise<ConnectDatabaseResult> {
  const userId = await getCurrentSessionUserId();
  if (!userId) {
    return { success: false, error: "Please sign in to upload a schema.", steps };
  }

  const trimmedDdl = input.ddl?.trim();
  if (!trimmedDdl) {
    return { success: false, error: "SQL schema content is empty.", steps };
  }

  const connectionId = crypto.randomUUID();
  const dbName = input.name.trim() || "Uploaded Schema";
  const snapshot = parseSqlDdlToSnapshot(trimmedDdl, {
    connectionId,
    databaseName: dbName,
    dialect: input.dialect,
  });

  if (snapshot.tables.length === 0) {
    const msg = "No CREATE TABLE statements were found in the uploaded SQL. Use `mysqldump --no-data` or `pg_dump --schema-only`.";
    steps.push({ step: "scan", status: "error", detail: msg });
    return { success: false, error: msg, steps };
  }

  steps.push({
    step: "scan",
    status: "ok",
    detail: `Parsed ${snapshot.stats.tableCount} table(s), ${snapshot.stats.columnCount} column(s), ${snapshot.stats.relationshipCount} FK link(s) from SQL DDL (no credentials, zero rows).`,
  });

  const provider = snapshot.dialect === "postgres" ? "postgresql" : snapshot.dialect;
  const placeholderUri = `schema-upload://${provider}/${encodeURIComponent(dbName.toLowerCase().replace(/\s+/g, "_"))}`;

  const { workspaceId } = await ensurePersonalWorkspace(userId);
  await db.insert(connections).values({
    id: connectionId,
    userId,
    workspaceId,
    name: dbName,
    provider,
    environment: "schema_only",
    tableUri: encryptCredential(placeholderUri),
    uriFingerprint: fingerprintCredential(snapshot.snapshotHash),
    description: "Offline schema snapshot uploaded directly (no live DB credentials stored).",
  });
  steps.push({
    step: "vault",
    status: "ok",
    detail: "Registered schema-only workspace (zero database credentials stored).",
  });

  let joinSecret: string | null = null;
  if (input.rbac?.enabled) {
    const rbacRes = await applyRbacSetupForConnection(connectionId, userId, input.rbac);
    if (rbacRes.success) joinSecret = rbacRes.joinSecret ?? null;
  }

  const persistRes = await persistCanonicalSnapshot(connectionId, snapshot);
  steps.push({
    step: "persist",
    status: "ok",
    detail: `Saved canonical snapshot v${persistRes.version}.`,
  });

  if (input.autoEnrichAi !== false) {
    try {
      const dictRes = await generateDictionaryForConnection(connectionId);
      steps.push({
        step: "dictionary",
        status: dictRes.success ? "ok" : "warning",
        detail: dictRes.success
          ? `Documented ${dictRes.generatedCount} table(s) (zero row data sent to AI).`
          : `Dictionary skipped: ${dictRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "dictionary",
        status: "warning",
        detail: `Dictionary skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    try {
      const idxRes = await indexKnowledgeForConnection(connectionId);
      steps.push({
        step: "index",
        status: idxRes.success ? "ok" : "warning",
        detail: idxRes.success
          ? `Indexed ${idxRes.indexedCount} metadata documents for Hybrid RAG Chat.`
          : `Vector indexing skipped: ${idxRes.error}`,
      });
    } catch (err: unknown) {
      steps.push({
        step: "index",
        status: "warning",
        detail: `Vector indexing skipped: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else {
    steps.push({ step: "dictionary", status: "skipped", detail: "Skipped by user preference." });
    steps.push({ step: "index", status: "skipped", detail: "Skipped by user preference." });
  }

  revalidatePath("/dashboard");
  revalidatePath(`/dashboard/tables/${connectionId}`);

  return {
    success: true,
    connectionId,
    environment: "local",
    dialect: snapshot.dialect,
    alreadyExists: false,
    usingCustomNeo4j: false,
    joinSecret,
    steps,
  };
}
