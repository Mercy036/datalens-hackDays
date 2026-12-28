import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { stripSqlLiteralsAndComments } from "../sql-safety";
import { redactSecretsFromText } from "../../intelligence/privacy-guard";

// Ensure server action modules can load cleanly without contacting any live DB
process.env.DATABASE_URL ||= "postgresql://unused:unused@127.0.0.1:1/unused";
process.env.BETTER_AUTH_SECRET ||= "test-only-secret-not-for-prod";
process.env.GEMINI_API_KEY ||= "test-only-unused";
process.env.GROQ_API_KEY ||= "test-only-unused";

describe("Phase 1 Auth, Privacy & Hygiene Verification", () => {
  it("removed legacy src/lib/actions.ts and all NEXT_PUBLIC_FALLBACK_URI usages", () => {
    const legacyPath = path.join(process.cwd(), "src/lib/actions.ts");
    assert.equal(fs.existsSync(legacyPath), false, "src/lib/actions.ts must be deleted");

    const connSec = fs.readFileSync(
      path.join(process.cwd(), "src/lib/security/connections.ts"),
      "utf8"
    );
    const impact = fs.readFileSync(
      path.join(process.cwd(), "src/actions/impactSimulator.ts"),
      "utf8"
    );
    assert.equal(connSec.includes("NEXT_PUBLIC_FALLBACK_URI"), false);
    assert.equal(impact.includes("NEXT_PUBLIC_FALLBACK_URI"), false);
  });

  it("requires auth and workspace manage_team permission to add team members", async () => {
    const { addWorkspaceMemberAction } = await import("../../../actions/enterprise");
    const res = await addWorkspaceMemberAction("conn-1", "x@example.com", "admin");
    assert.equal(res.success, false);
    assert.match(res.error ?? "", /unauthorized/i);
  });

  it("rejects unauthenticated and wrong-user calls across hardened db.ts actions", async () => {
    const {
      getDashboardStats,
      getDbInventory,
      getUserConnections,
      getConnectionStringById,
      deleteConnection,
      updateConnectionName,
      analyzeImpactAction,
      getSampleRowsAction,
      runCustomQuery,
    } = await import("../../../actions/db");

    await assert.rejects(() => getDbInventory(), /Unauthorized/i);
    assert.equal(await getConnectionStringById("conn-1", "victim-user"), null);
    assert.equal((await getUserConnections("victim-user")).success, false);
    assert.equal((await getDashboardStats("victim-user")).success, false);
    assert.equal((await deleteConnection("conn-1", "victim-user")).success, false);
    assert.equal((await updateConnectionName("conn-1", "victim-user", "hijack")).success, false);
    assert.equal((await runCustomQuery("conn-1", "victim-user", "SELECT 1")).success, false);
    assert.equal((await getSampleRowsAction("conn-1", "users", "victim-user")).success, false);
    assert.equal((await analyzeImpactAction("SELECT * FROM users")).success, false);
  });

  it("rejects unauthenticated and wrong-user calls across savedQueries.ts", async () => {
    const {
      listSavedQueries,
      saveQuery,
      updateSavedQuery,
      deleteSavedQuery,
    } = await import("../../../actions/savedQueries");

    assert.equal((await listSavedQueries("victim-user", "conn-1")).success, false);
    assert.equal(
      (await saveQuery("victim-user", { connectionId: "conn-1", title: "x", sql: "SELECT 1" })).success,
      false
    );
    assert.equal((await updateSavedQuery("victim-user", "q1", { title: "y" })).success, false);
    assert.equal((await deleteSavedQuery("victim-user", "q1")).success, false);
  });

  it("rejects unauthenticated calls across quality, graph, impact, docs, RAG, and comments", async () => {
    const { getDataQualityMetrics, getStructuralAnalysis } = await import("../../../actions/dataQuality");
    const {
      findShortestPathBetweenEntities,
      getRelatedTables,
      getEntitySchemaContext,
      getColumnLineage,
      getColumnLevelEdges,
    } = await import("../../../actions/graphQueries");
    const { getConnectionTablesAction, simulateSchemaChangeAction } = await import(
      "../../../actions/impactSimulator"
    );
    const {
      getRelevantTables,
      getOrGenerateBusinessReport,
      analyzeQueryResultsAction,
      askAiAction,
    } = await import("../../../actions/rag");
    const { generateDocumentationImages, saveImageMetadata } = await import(
      "../../../actions/puppeteerGenerator"
    );
    const { addDocCommentAction } = await import("../../../actions/enterprise");
    const { checkEmbeddingStatus } = await import("../../../actions/chat");

    assert.equal((await getDataQualityMetrics("users", "conn-1", "victim-user")).success, false);
    assert.equal((await getStructuralAnalysis("conn-1")).success, false);
    assert.deepEqual(await checkEmbeddingStatus("conn-1"), {
      embedded: false,
      total: 0,
      embeddedCount: 0,
    });

    assert.equal(await findShortestPathBetweenEntities("a", "b", "conn-1"), null);
    assert.deepEqual(await getRelatedTables("a", "conn-1"), []);
    assert.deepEqual((await getEntitySchemaContext("a", "conn-1")).columns, []);
    assert.equal((await getColumnLineage("a", "id", "conn-1")).affectedCount, 0);
    assert.deepEqual(await getColumnLevelEdges("conn-1"), []);

    assert.equal((await getConnectionTablesAction("conn-1", "victim-user")).success, false);
    assert.equal(
      (await simulateSchemaChangeAction("conn-1", "victim-user", "drop_table", "users")).success,
      false
    );

    assert.equal((await getRelevantTables("orders", "conn-1")).success, false);
    assert.equal((await getOrGenerateBusinessReport("conn-1", "victim-user")).success, false);
    assert.equal((await askAiAction("hi", "conn-1", "victim-user")).success, false);
    assert.equal(
      (await analyzeQueryResultsAction("q", "SELECT 1", [{ email: "a@b.com" }])).success,
      false
    );

    assert.equal((await generateDocumentationImages("conn-1", "t", "# doc")).success, false);
    assert.equal((await saveImageMetadata("conn-1", "t", [])).success, false);
    assert.equal(
      (await addDocCommentAction({ connectionId: "conn-1", targetTable: "users", body: "hi" })).success,
      false
    );
  });

  it("strips SQL literal values and redacts secrets before external AI calls", () => {
    const query =
      "SELECT id FROM users WHERE email = 'alice@private.com' AND token = 'sk-1234567890abcdef1234'";
    const scrubbed = redactSecretsFromText(stripSqlLiteralsAndComments(query));
    assert.equal(scrubbed.includes("alice@private.com"), false);
    assert.equal(scrubbed.includes("sk-1234567890abcdef1234"), false);
  });

  it("removes the 6 raw-URI exports from db.ts and moves them to non-use-server helper", async () => {
    const dbActions = (await import("../../../actions/db")) as Record<string, unknown>;
    const removed = [
      "getDatabaseMetadata",
      "getDatabaseRelations",
      "getTableDetails",
      "getSingleTableDetails",
      "getTableRows",
      "getTableQuality",
    ];
    for (const name of removed) {
      assert.equal(name in dbActions, false, `${name} must not be exported from src/actions/db.ts`);
    }

    const helperSrc = fs.readFileSync(
      path.join(process.cwd(), "src/lib/db/raw-introspection.ts"),
      "utf8"
    );
    assert.equal(/^\s*["']use server["'];?\s*$/m.test(helperSrc), false);
  });

  it("blocks metadata hosts always and blocks private/internal hosts in production", async () => {
    const { assertAllowedDirectConnectionHost } = await import("../network");
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercel = process.env.VERCEL;
    const prevAllow = process.env.ALLOW_PRIVATE_DB_HOSTS;

    try {
      // Metadata & link-local always blocked, even in development
      (process.env as Record<string, string | undefined>).NODE_ENV = "development";
      delete process.env.VERCEL;
      process.env.ALLOW_PRIVATE_DB_HOSTS = "true";
      assert.equal(
        assertAllowedDirectConnectionHost("postgresql://u:p@169.254.169.254:5432/db").allowed,
        false
      );
      assert.equal(
        assertAllowedDirectConnectionHost("postgresql://u:p@[::ffff:169.254.169.254]:5432/db").allowed,
        false
      );
      assert.equal(
        assertAllowedDirectConnectionHost("neo4j://metadata.google.internal:7687", "Neo4j").allowed,
        false
      );
      assert.equal(
        assertAllowedDirectConnectionHost("postgresql://u:p@0.0.0.0:5432/db").allowed,
        false
      );

      // Private hosts allowed in local dev
      delete process.env.ALLOW_PRIVATE_DB_HOSTS;
      assert.equal(
        assertAllowedDirectConnectionHost("mysql://root:root@127.0.0.1:3306/app").allowed,
        true
      );

      // Private/internal hosts blocked in production / Vercel unless opted in
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      for (const uri of [
        "postgresql://u:p@localhost:5432/db",
        "mysql://root:root@127.0.0.1:3306/db",
        "postgresql://u:p@[::1]:5432/db",
        "postgresql://u:p@[::ffff:127.0.0.1]:5432/db",
        "postgresql://u:p@10.0.0.5:5432/db",
        "postgresql://u:p@172.16.0.10:5432/db",
        "postgresql://u:p@192.168.1.20:5432/db",
        "neo4j://host.docker.internal:7687",
        "neo4j://internal-db.internal:7687",
      ]) {
        assert.equal(assertAllowedDirectConnectionHost(uri).allowed, false, `Expected blocked: ${uri}`);
      }

      // Public cloud hosts remain allowed in production
      assert.equal(
        assertAllowedDirectConnectionHost("postgresql://u:p@ep-cool.aws.neon.tech/neondb").allowed,
        true
      );
      assert.equal(
        assertAllowedDirectConnectionHost("neo4j+s://abcd1234.databases.neo4j.io", "Neo4j").allowed,
        true
      );

      // Explicit opt-in allows self-hosted private DBs (still blocks metadata above)
      process.env.ALLOW_PRIVATE_DB_HOSTS = "true";
      assert.equal(
        assertAllowedDirectConnectionHost("postgresql://u:p@10.0.0.5:5432/db").allowed,
        true
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      if (prevAllow === undefined) delete process.env.ALLOW_PRIVATE_DB_HOSTS;
      else process.env.ALLOW_PRIVATE_DB_HOSTS = prevAllow;
    }
  });

  it("requires sessions on URI actions and blocks member role/removal on demo or unauth", async () => {
    const { saveConnection } = await import("../../../actions/db");
    const { checkExistingConnectionAction, connectAndInitializeDatabase } = await import(
      "../../../actions/onboarding"
    );
    const { connectAndScanForReviewAction } = await import("../../../actions/understanding");
    const { updateWorkspaceMemberRoleAction, removeWorkspaceMemberAction } = await import(
      "../../../actions/enterprise"
    );

    assert.equal(
      (await saveConnection({ userId: "victim", name: "x", provider: "postgresql", uri: "postgresql://u:p@db.example.com/db" })).success,
      false
    );
    assert.deepEqual(await checkExistingConnectionAction("postgresql://u:p@db.example.com/db"), {
      exists: false,
    });
    assert.equal(
      (await connectAndInitializeDatabase({ name: "x", uri: "postgresql://u:p@db.example.com/db" })).success,
      false
    );
    assert.equal(
      (await connectAndScanForReviewAction({ name: "x", uri: "postgresql://u:p@db.example.com/db" })).success,
      false
    );

    assert.equal((await updateWorkspaceMemberRoleAction("conn-1", "m1", "admin")).success, false);
    assert.equal((await removeWorkspaceMemberAction("conn-1", "m1")).success, false);
    assert.equal((await updateWorkspaceMemberRoleAction("demo-neon-db", "m1", "admin")).success, false);
    assert.equal((await removeWorkspaceMemberAction("demo-neon-db", "m1")).success, false);
  });
});
