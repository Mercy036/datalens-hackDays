import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertNoRowLevelData } from "../../intelligence/ai";
import {
  stripSqlLiteralsAndComments,
  validateReadOnlySql,
} from "../sql-safety";
import { redactSecretsFromText } from "../../intelligence/privacy-guard";

describe("Engineering Hardening Regression Suite", () => {
  it("blocks nested row-level payload keys inside assertNoRowLevelData()", () => {
    // Top-level permitted metadata must remain allowed
    assert.doesNotThrow(() =>
      assertNoRowLevelData({
        table: "orders",
        estimatedRowCount: 500,
        columns: [{ name: "id", dataType: "integer" }],
        glossary: [{ term: "Revenue", definition: "Recognized order value" }],
      })
    );

    // Nested row arrays MUST be rejected
    assert.throws(
      () =>
        assertNoRowLevelData({
          widget: {
            title: "Sales",
            rows: [{ email: "alice@example.com", total: 99 }],
          },
        }),
      /Privacy Policy Violation/
    );

    assert.throws(
      () =>
        assertNoRowLevelData({
          schema: {
            tables: [{ name: "users", sampleRows: [{ ssn: "123-45-6789" }] }],
          },
        }),
      /Privacy Policy Violation/
    );

    assert.throws(
      () =>
        assertNoRowLevelData({
          envelope: { deep: { records: [{ id: 1 }] } },
        }),
      /Privacy Policy Violation/
    );
  });

  it("strips MySQL # line comments during SQL safety validation without breaking Postgres # operators", () => {
    const mysqlCommented = "SELECT 1 # ; DROP TABLE users";
    const strippedMysql = stripSqlLiteralsAndComments(mysqlCommented, "mysql");
    assert.equal(strippedMysql.includes("DROP"), false);
    assert.equal(validateReadOnlySql(mysqlCommented, "mysql").valid, true);

    // Actual mutation outside # comment must still be blocked in MySQL
    const mysqlMutate = "SELECT 1 # harmless\n; DROP TABLE users";
    assert.equal(validateReadOnlySql(mysqlMutate, "mysql").valid, false);

    // Postgres keeps # as operator token (e.g. JSONB path #>>)
    const pgJsonb = "SELECT data #>> '{a,b}' FROM events";
    assert.equal(stripSqlLiteralsAndComments(pgJsonb, "postgres").includes("#>>"), true);
    assert.equal(validateReadOnlySql(pgJsonb, "postgres").valid, true);
  });

  it("rejects mutating CTEs and multi-statements while allowing legitimate read-only CTEs", () => {
    const goodCte = "WITH active AS (SELECT id FROM users WHERE active = true) SELECT id FROM active";
    assert.equal(validateReadOnlySql(goodCte, "postgres").valid, true);

    const writeCte = "WITH d AS (DELETE FROM users RETURNING id) SELECT id FROM d";
    assert.equal(validateReadOnlySql(writeCte, "postgres").valid, false);

    const multiStmt = "SELECT 1; DROP TABLE users;";
    assert.equal(validateReadOnlySql(multiStmt, "postgres").valid, false);
  });

  it("redacts DB credentials, bearer tokens, and API keys from error messages", () => {
    const raw =
      "connect failed for postgresql://owner:super_secret_pw@db.example.com:5432/prod Bearer eyJhbGciOiJIUzI1NiJ9.xyz";
    const scrubbed = redactSecretsFromText(raw);
    assert.equal(scrubbed.includes("super_secret_pw"), false);
    assert.equal(scrubbed.includes("eyJhbGciOiJIUzI1NiJ9.xyz"), false);
  });
});
