import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyConnectionEnvironment,
  getMySQLDriverOptions,
  getPostgresDriverOptions,
} from "../network";

describe("Hybrid Connection Network Detection", () => {
  it("classifies local, Docker, and private LAN URIs as local", () => {
    assert.equal(classifyConnectionEnvironment("postgresql://u:p@localhost:5432/db"), "local");
    assert.equal(classifyConnectionEnvironment("postgresql://u:p@127.0.0.1:5432/db"), "local");
    assert.equal(classifyConnectionEnvironment("postgresql://u:p@host.docker.internal:5432/db"), "local");
    assert.equal(classifyConnectionEnvironment("postgresql://u:p@192.168.1.50:5432/db"), "local");
    assert.equal(classifyConnectionEnvironment("mysql://u:p@10.0.0.8:3306/db"), "local");
  });

  it("classifies Neon, RDS, Supabase, and Snowflake URIs as cloud", () => {
    assert.equal(
      classifyConnectionEnvironment("postgresql://u:p@ep-cool-sky.aws.neon.tech/neondb?sslmode=require"),
      "cloud"
    );
    assert.equal(
      classifyConnectionEnvironment("postgresql://u:p@db.abcdef.supabase.co:5432/postgres"),
      "cloud"
    );
    assert.equal(
      classifyConnectionEnvironment("snowflake://u:p@org-acc.snowflakecomputing.com/DB/PUBLIC"),
      "cloud"
    );
  });

  it("sets SSL automatically for local vs cloud Postgres while respecting explicit sslmode", () => {
    assert.equal(getPostgresDriverOptions("postgresql://u:p@localhost:5432/db").ssl, false);
    assert.equal(getPostgresDriverOptions("postgresql://u:p@localhost:5432/db?sslmode=require").ssl, "require");
    assert.equal(getPostgresDriverOptions("postgresql://u:p@ep-test.neon.tech/db").ssl, "require");
    assert.equal(getPostgresDriverOptions("postgresql://u:p@ep-test.neon.tech/db?sslmode=disable").ssl, false);
  });

  it("sets SSL automatically for local vs cloud MySQL", () => {
    const localOpts = getMySQLDriverOptions("mysql://u:p@localhost:3306/db");
    assert.equal("ssl" in localOpts, false);
    const cloudOpts = getMySQLDriverOptions("mysql://u:p@db.planetscale.example:3306/db");
    assert.equal("ssl" in cloudOpts, true);
  });
});
