import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDatabaseUri,
  buildRedactedPreview,
  parseDatabaseUri,
} from "../uri-builder";

describe("Structured SQL URI Builder", () => {
  it("encodes special characters in passwords safely", () => {
    const uri = buildDatabaseUri({
      provider: "postgresql",
      host: "localhost",
      port: "5432",
      database: "analytics",
      username: "admin@org",
      password: "p@ss:w#rd/100%!",
      sslMode: "disable",
    });
    assert.ok(uri.startsWith("postgresql://admin%40org:p%40ss%3Aw%23rd%2F100%25!@localhost:5432/analytics"));
    assert.ok(uri.includes("sslmode=disable"));

    const parsed = parseDatabaseUri(uri);
    assert.equal(parsed?.username, "admin@org");
    assert.equal(parsed?.password, "p@ss:w#rd/100%!");
    assert.equal(parsed?.database, "analytics");
    assert.equal(parsed?.sslMode, "disable");
  });

  it("builds MySQL URIs with default port 3306", () => {
    const uri = buildDatabaseUri({
      provider: "mysql",
      host: "127.0.0.1",
      database: "shop",
      username: "root",
      password: "secret",
      sslMode: "auto",
    });
    assert.equal(uri, "mysql://root:secret@127.0.0.1:3306/shop");
  });

  it("builds Snowflake URIs with warehouse and schema", () => {
    const uri = buildDatabaseUri({
      provider: "snowflake",
      host: "org-acct.snowflakecomputing.com",
      database: "PROD_DW",
      schema: "SALES",
      warehouse: "COMPUTE_WH",
      username: "analyst",
      password: "pw",
    });
    assert.equal(
      uri,
      "snowflake://analyst:pw@org-acct.snowflakecomputing.com/PROD_DW/SALES?warehouse=COMPUTE_WH"
    );
  });

  it("masks passwords in redacted previews", () => {
    const preview = buildRedactedPreview({
      provider: "postgresql",
      host: "localhost",
      port: "5432",
      database: "appdb",
      username: "postgres",
      password: "super-secret-password",
      sslMode: "disable",
    });
    assert.ok(!preview.includes("super-secret-password"));
    assert.ok(preview.includes("••••••••"));
    assert.ok(preview.includes("localhost:5432/appdb"));
  });

  it("includes local MySQL advanced auth params (allowPublicKeyRetrieval, socketPath, charset, timeout)", () => {
    const uri = buildDatabaseUri({
      provider: "mysql",
      host: "127.0.0.1",
      port: "3306",
      database: "dmrc_test",
      username: "root",
      password: "",
      socketPath: "/var/run/mysqld/mysqld.sock",
      charset: "utf8mb4",
      connectTimeoutSec: 15,
      allowPublicKeyRetrieval: true,
      extraParams: "timezone=Z",
    });
    assert.ok(uri.startsWith("mysql://root@127.0.0.1:3306/dmrc_test?"));
    assert.ok(uri.includes("allowPublicKeyRetrieval=true"));
    assert.ok(uri.includes("socketPath="));
    assert.ok(uri.includes("charset=utf8mb4"));
    assert.ok(uri.includes("connectTimeout=15000"));
    assert.ok(uri.includes("timezone=Z"));
  });
});
