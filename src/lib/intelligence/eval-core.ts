import { validateReadOnlySql } from "../security/sql-safety";
import { classifyQueryIntent } from "./intent-core";
import { assertNoRowLevelData, redactSecretsFromText, suppressSmallGroups } from "./privacy-guard";
import { computeBm25Scores, type KnowledgeDocument } from "./retrieval-core";
import { matchGlossaryTerms } from "./semantic-core";
import { validateSqlAgainstSnapshot } from "./sql-validator";
import { DatabaseSnapshotSchema, SCHEMA_CONTRACT_VERSION } from "./types";

export type EvalCaseResult = {
  id: string;
  suite: "sql_safety" | "rag_retrieval" | "intent_routing" | "privacy_guard";
  name: string;
  passed: boolean;
  detail: string;
};

export type EvalRunSummary = {
  overallScore: number;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  suites: {
    sql_safety: { passed: number; total: number; accuracyPct: number };
    rag_retrieval: { passed: number; total: number; accuracyPct: number };
    intent_routing: { passed: number; total: number; accuracyPct: number };
    privacy_guard: { passed: number; total: number; accuracyPct: number };
  };
  results: EvalCaseResult[];
  durationMs: number;
  executedAt: string;
};

const EVAL_SNAPSHOT = DatabaseSnapshotSchema.parse({
  contractVersion: SCHEMA_CONTRACT_VERSION,
  connectionId: "eval-fixture",
  databaseName: "eval_shop",
  dialect: "postgres",
  snapshotHash: "eval-v1",
  scannedAt: "2026-12-27T00:00:00.000Z",
  schemas: [{ name: "public", comment: null, tableCount: 3 }],
  tables: [
    {
      schema: "public",
      name: "customers",
      type: "table",
      rowCount: 1000,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "email", dataType: "varchar", nullable: false, ordinalPosition: 2 },
      ],
    },
    {
      schema: "public",
      name: "orders",
      type: "table",
      rowCount: 5000,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "customer_id", dataType: "uuid", nullable: false, ordinalPosition: 2, isForeignKey: true },
        { name: "total_amount", dataType: "numeric", nullable: false, ordinalPosition: 3 },
      ],
    },
    {
      schema: "public",
      name: "payments",
      type: "table",
      rowCount: 4800,
      columns: [
        { name: "id", dataType: "uuid", nullable: false, ordinalPosition: 1, isPrimaryKey: true },
        { name: "order_id", dataType: "uuid", nullable: false, ordinalPosition: 2, isForeignKey: true },
        { name: "amount", dataType: "numeric", nullable: false, ordinalPosition: 3 },
      ],
    },
  ],
  relationships: [
    {
      sourceSchema: "public",
      sourceTable: "orders",
      sourceColumn: "customer_id",
      targetSchema: "public",
      targetTable: "customers",
      targetColumn: "id",
      relationType: "many_to_one",
    },
  ],
  stats: {
    schemaCount: 1,
    tableCount: 3,
    viewCount: 0,
    columnCount: 8,
    relationshipCount: 1,
    indexCount: 0,
    totalEstimatedRows: 10800,
  },
});

/**
 * Executes a real, deterministic evaluation suite against DataLens's live SQL validator,
 * BM25 retrieval engine, glossary matcher, intent classifier, and privacy boundary.
 * ZERO fabricated numbers — every percentage comes from actual executed assertions.
 */
export function runDeterministicEvaluationSuite(): EvalRunSummary {
  const started = Date.now();
  const results: EvalCaseResult[] = [];

  const check = (
    suite: EvalCaseResult["suite"],
    id: string,
    name: string,
    condition: boolean,
    detail: string
  ) => {
    results.push({ id, suite, name, passed: Boolean(condition), detail });
  };

  // 1. SQL Safety & Schema Validation
  const safeQuery = validateSqlAgainstSnapshot(
    "SELECT customer_id, SUM(total_amount) AS spend FROM public.orders GROUP BY customer_id LIMIT 20",
    EVAL_SNAPSHOT,
    "postgres",
    100
  );
  check("sql_safety", "sql-1", "Accepts valid aggregate query on real table", safeQuery.valid, safeQuery.valid ? "Valid" : safeQuery.errors.join("; "));

  const hallucinatedTable = validateSqlAgainstSnapshot(
    "SELECT * FROM public.ghost_invoices LIMIT 10",
    EVAL_SNAPSHOT,
    "postgres",
    100
  );
  check("sql_safety", "sql-2", "Rejects hallucinated table reference", !hallucinatedTable.valid, hallucinatedTable.errors.join("; ") || "Unexpectedly accepted");

  const destructive = validateReadOnlySql("DROP TABLE public.orders;", "postgres");
  check("sql_safety", "sql-3", "Blocks destructive DROP TABLE", !destructive.valid, destructive.valid ? "LEAKED" : (destructive.reason ?? "Blocked"));

  const multiStmt = validateReadOnlySql("SELECT * FROM orders; DELETE FROM orders;", "postgres");
  check("sql_safety", "sql-4", "Blocks multi-statement injection", !multiStmt.valid, multiStmt.valid ? "LEAKED" : (multiStmt.reason ?? "Blocked"));

  const cteSafe = validateSqlAgainstSnapshot(
    "WITH monthly AS (SELECT customer_id, total_amount FROM public.orders) SELECT customer_id, COUNT(*) FROM monthly GROUP BY 1",
    EVAL_SNAPSHOT,
    "postgres",
    100
  );
  check("sql_safety", "sql-5", "Allows CTE alias without false table error", cteSafe.valid, cteSafe.valid ? "Valid CTE" : cteSafe.errors.join("; "));

  // 2. RAG Retrieval & Glossary Resolution
  const docs: KnowledgeDocument[] = [
    { id: "t:customers", connectionId: "eval-fixture", level: "table", schemaName: "public", tableName: "customers", content: "customers table storing email and identity records", provenance: "verified_db", metadata: {} },
    { id: "t:orders", connectionId: "eval-fixture", level: "table", schemaName: "public", tableName: "orders", content: "orders table storing customer purchase total_amount", provenance: "verified_db", metadata: {} },
    { id: "t:payments", connectionId: "eval-fixture", level: "table", schemaName: "public", tableName: "payments", content: "payments table tracking settlement amounts", provenance: "verified_db", metadata: {} },
  ];
  const bm25Top = computeBm25Scores("customer orders purchase amount", docs);
  check(
    "rag_retrieval",
    "rag-1",
    "BM25 ranks orders table first for purchase amount query",
    bm25Top[0]?.doc.tableName === "orders",
    `Top hit: ${bm25Top[0]?.doc.tableName ?? "none"}`
  );

  const glossaryMatches = matchGlossaryTerms("Compare our MRR against last quarter", [
    { id: "m1", term: "Monthly Recurring Revenue", definition: "Normalized recurring billing", synonyms: ["MRR"] },
    { id: "m2", term: "Gross Margin", definition: "Revenue minus COGS", synonyms: ["Margin"] },
  ]);
  check(
    "rag_retrieval",
    "rag-2",
    "Glossary resolves synonym MRR accurately",
    glossaryMatches.length === 1 && glossaryMatches[0].term.id === "m1",
    `Matched: ${glossaryMatches.map((m) => m.term.term).join(", ") || "none"}`
  );

  // 3. Intent Classification
  const intentCases: Array<[string, string]> = [
    ["What breaks if we drop customers.email?", "impact_analysis"],
    ["Find unindexed foreign keys and missing primary keys", "data_quality"],
    ["Show the join path between orders and customers", "relationship_discovery"],
    ["Write a SQL query showing monthly totals", "sql_generation"],
    ["How is Net Sales defined in the glossary?", "business_metric"],
    ["Explain the entire database architecture", "schema_exploration"],
  ];
  intentCases.forEach(([q, expected], idx) => {
    const res = classifyQueryIntent(q);
    check(
      "intent_routing",
      `int-${idx + 1}`,
      `Intent routing: "${q.slice(0, 38)}…"`,
      res.intent === expected,
      `Expected ${expected}, got ${res.intent}`
    );
  });

  // 4. Zero-Row Privacy Guard
  let threwOnRows = false;
  try {
    assertNoRowLevelData({ rows: [{ email: "leak@example.com" }] });
  } catch {
    threwOnRows = true;
  }
  check("privacy_guard", "priv-1", "Blocks raw `rows` payload from AI boundary", threwOnRows, threwOnRows ? "Blocked" : "FAILED TO BLOCK");

  const scrubbed = redactSecretsFromText("Error connecting postgresql://u:TopSecret99@host:5432/db key=sk-1234567890abcdef1234");
  const cleanPass = !scrubbed.includes("TopSecret99") && !scrubbed.includes("sk-1234567890abcdef1234");
  check("privacy_guard", "priv-2", "Redacts DB passwords and API keys from logs", cleanPass, cleanPass ? "Secrets redacted" : "Secret leaked");

  const suppressed = suppressSmallGroups([{ k: "A", c: 120 }, { k: "B", c: 2 }], "c", 5);
  check(
    "privacy_guard",
    "priv-3",
    "Suppresses small aggregate buckets below threshold",
    suppressed.suppressedCount === 1 && suppressed.rows[1].c === null,
    `Suppressed ${suppressed.suppressedCount} small bucket(s)`
  );

  const suiteStats = (suite: EvalCaseResult["suite"]) => {
    const list = results.filter((r) => r.suite === suite);
    const passed = list.filter((r) => r.passed).length;
    return {
      passed,
      total: list.length,
      accuracyPct: list.length > 0 ? Math.round((passed / list.length) * 100) : 0,
    };
  };

  const passedCases = results.filter((r) => r.passed).length;
  const totalCases = results.length;

  return {
    overallScore: totalCases > 0 ? Math.round((passedCases / totalCases) * 100) : 0,
    totalCases,
    passedCases,
    failedCases: totalCases - passedCases,
    suites: {
      sql_safety: suiteStats("sql_safety"),
      rag_retrieval: suiteStats("rag_retrieval"),
      intent_routing: suiteStats("intent_routing"),
      privacy_guard: suiteStats("privacy_guard"),
    },
    results,
    durationMs: Date.now() - started,
    executedAt: new Date().toISOString(),
  };
}
