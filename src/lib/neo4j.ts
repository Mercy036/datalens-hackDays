import neo4j, { type Driver, type Session } from "neo4j-driver";
import { eq } from "drizzle-orm";
import { db } from "@/src/db";
import { connections } from "@/src/db/schema";
import { decryptCredential } from "./security/credentials";

const NEO4J_URI = process.env.NEO4J_URI || "neo4j://localhost:7687";
const NEO4J_USER = process.env.NEO4J_USER || "neo4j";
const NEO4J_PASSWORD = process.env.NEO4J_PASSWORD || "password";

const globalForNeo4j = globalThis as unknown as {
  neo4jDriver: Driver | undefined;
  neo4jConnectionDrivers: Map<string, Driver> | undefined;
};

export const driver =
  globalForNeo4j.neo4jDriver ??
  neo4j.driver(NEO4J_URI, neo4j.auth.basic(NEO4J_USER, NEO4J_PASSWORD), {
    maxConnectionPoolSize: 50,
    connectionTimeout: 10000,
  });

const connectionDrivers =
  globalForNeo4j.neo4jConnectionDrivers ?? new Map<string, Driver>();

if (process.env.NODE_ENV !== "production") {
  globalForNeo4j.neo4jDriver = driver;
  globalForNeo4j.neo4jConnectionDrivers = connectionDrivers;
}

/**
 * Shared platform Neo4j session (multi-tenant isolation via connectionId).
 */
export const getSession = (database?: string): Session => {
  return database ? driver.session({ database }) : driver.session();
};

export type CustomNeo4jConfig = {
  uri: string;
  user: string;
  password: string;
  database?: string | null;
};

/**
 * Returns a Neo4j session for a specific connection:
 * - If the connection has a custom encrypted Neo4j URI attached, uses (and caches) a dedicated driver.
 * - Otherwise seamlessly uses the platform's shared multi-tenant Neo4j graph isolated by `connectionId`.
 */
export async function getSessionForConnection(
  connectionId: string,
  explicitConfig?: CustomNeo4jConfig | null
): Promise<{ session: Session; isCustomGraph: boolean }> {
  let config: CustomNeo4jConfig | null = explicitConfig ?? null;

  if (!config && connectionId && connectionId !== "demo-neon-db" && connectionId !== "demo-mode") {
    try {
      const [conn] = await db
        .select({
          neo4jUri: connections.neo4jUri,
          neo4jUser: connections.neo4jUser,
          neo4jPassword: connections.neo4jPassword,
          neo4jDatabase: connections.neo4jDatabase,
        })
        .from(connections)
        .where(eq(connections.id, connectionId))
        .limit(1);

      if (conn?.neo4jUri && conn?.neo4jUser && conn?.neo4jPassword) {
        config = {
          uri: decryptCredential(conn.neo4jUri),
          user: decryptCredential(conn.neo4jUser),
          password: decryptCredential(conn.neo4jPassword),
          database: conn.neo4jDatabase,
        };
      } else if (conn?.neo4jDatabase) {
        // Dedicated logical Neo4j database on the shared platform server (Enterprise multi-db)
        return { session: getSession(conn.neo4jDatabase), isCustomGraph: true };
      }
    } catch {
      // Fall back to shared platform Neo4j
    }
  }

  if (config) {
    const cacheKey = `${connectionId}:${config.uri}`;
    let customDriver = connectionDrivers.get(cacheKey);
    if (!customDriver) {
      customDriver = neo4j.driver(
        config.uri,
        neo4j.auth.basic(config.user, config.password),
        { maxConnectionPoolSize: 20, connectionTimeout: 10000 }
      );
      connectionDrivers.set(cacheKey, customDriver);
    }
    const session = config.database
      ? customDriver.session({ database: config.database })
      : customDriver.session();
    return { session, isCustomGraph: true };
  }

  return { session: getSession(), isCustomGraph: false };
}

/**
 * Automatically provisions an isolated Neo4j graph for a connection when the user
 * does NOT attach a custom Neo4j URI:
 * - On Neo4j Enterprise (multi-database enabled): creates a dedicated database `dl<shortId>`.
 * - On Neo4j Community / Aura Free (single-database): uses a strictly isolated `connectionId`
 *   namespace on the platform Neo4j instance (zero cross-connection overlap).
 */
export async function provisionNeo4jDatabaseForConnection(
  connectionId: string
): Promise<{ mode: "dedicated_database" | "isolated_namespace"; databaseName: string | null }> {
  const shortId = connectionId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 12);
  const dbName = `dl${shortId}`;
  const systemSession = driver.session({ database: "system" });
  try {
    await systemSession.run(`CREATE DATABASE \`${dbName}\` IF NOT EXISTS`);
    return { mode: "dedicated_database", databaseName: dbName };
  } catch {
    // Expected on Neo4j Community / Aura Free — safely fall back to isolated connectionId namespace
    return { mode: "isolated_namespace", databaseName: null };
  } finally {
    await systemSession.close();
  }
}

/**
 * Verifies connectivity to an optional custom Neo4j URI before saving it.
 */
export async function testCustomNeo4jConnection(
  config: CustomNeo4jConfig
): Promise<{ success: boolean; error?: string }> {
  const testDriver = neo4j.driver(
    config.uri,
    neo4j.auth.basic(config.user, config.password),
    { connectionTimeout: 8000 }
  );
  try {
    await testDriver.verifyConnectivity();
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, error: message };
  } finally {
    await testDriver.close();
  }
}
