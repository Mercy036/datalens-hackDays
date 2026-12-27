export type ConnectionEnvironment = "local" | "cloud";

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const [, aStr, bStr] = match;
  const a = Number(aStr);
  const b = Number(bStr);
  if (a === 127) return true; // loopback
  if (a === 10) return true; // RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  return false;
}

/**
 * Classifies a database connection URI as "local" (localhost, Docker, LAN, private IP)
 * or "cloud" (Neon, Supabase, RDS, Snowflake, public hosts).
 */
export function classifyConnectionEnvironment(uri: string): ConnectionEnvironment {
  try {
    const parsed = new URL(uri.trim());
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host === "host.docker.internal" ||
      host.endsWith(".local") ||
      host.endsWith(".localhost") ||
      host.endsWith(".internal") ||
      isPrivateIpv4(host)
    ) {
      return "local";
    }
    return "cloud";
  } catch {
    return /localhost|127\.0\.0\.1|host\.docker\.internal/i.test(uri) ? "local" : "cloud";
  }
}

/**
 * Builds optimal `postgres` driver options for BOTH local and cloud PostgreSQL URIs:
 * - Local DBs: SSL disabled by default unless `?sslmode=require` is explicitly set.
 * - Cloud DBs: SSL enabled (`require`) by default unless `?sslmode=disable` is explicitly set.
 */
export function getPostgresDriverOptions(
  uri: string,
  connectTimeoutSec = 12
): { max: number; connect_timeout: number; idle_timeout: number; ssl?: "require" | "prefer" | false } {
  const env = classifyConnectionEnvironment(uri);
  let sslMode: string | null = null;
  try {
    sslMode = new URL(uri.trim()).searchParams.get("sslmode")?.toLowerCase() ?? null;
  } catch {
    sslMode = null;
  }

  let ssl: "require" | "prefer" | false | undefined;
  if (sslMode === "disable" || sslMode === "false") {
    ssl = false;
  } else if (sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca") {
    ssl = "require";
  } else if (sslMode === "prefer") {
    ssl = "prefer";
  } else {
    ssl = env === "local" ? false : "require";
  }

  return {
    max: 1,
    connect_timeout: connectTimeoutSec,
    idle_timeout: 10,
    ssl,
  };
}

/**
 * Builds optimal `mysql2` connection options for local and cloud MySQL URIs.
 */
export function getMySQLDriverOptions(uri: string, connectTimeoutMs = 12_000) {
  const env = classifyConnectionEnvironment(uri);
  let sslParam: string | null = null;
  try {
    const u = new URL(uri.trim());
    sslParam = (u.searchParams.get("ssl-mode") ?? u.searchParams.get("ssl"))?.toLowerCase() ?? null;
  } catch {
    sslParam = null;
  }

  const requireSsl =
    sslParam === "required" ||
    sslParam === "verify_ca" ||
    sslParam === "verify_identity" ||
    sslParam === "true" ||
    (sslParam !== "disabled" && sslParam !== "false" && env === "cloud");

  return {
    uri: uri.trim(),
    connectTimeout: connectTimeoutMs,
    ...(requireSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}
