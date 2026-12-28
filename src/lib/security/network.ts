export type ConnectionEnvironment = "local" | "cloud";

function isPrivateIpv4(host: string): boolean {
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const [, aStr, bStr] = match;
  const a = Number(aStr);
  const b = Number(bStr);
  if (a === 0) return true; // unspecified 0.0.0.0/8
  if (a === 127) return true; // loopback
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  return false;
}

function normalizeHostname(rawHost: string): string {
  const cleaned = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  // Unwrap IPv4-mapped IPv6 literals such as ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (cleaned.startsWith("::ffff:")) {
    const tail = cleaned.slice(7);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) return tail;
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }
  return cleaned;
}

function isAlwaysBlockedMetadataHost(host: string): boolean {
  if (
    host === "metadata.google.internal" ||
    host === "metadata.goog" ||
    host === "0.0.0.0" ||
    host === "::" ||
    host.startsWith("fe80:")
  ) {
    return true;
  }
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  return a === 0 || (a === 169 && b === 254);
}

function isPrivateOrInternalHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "host.docker.internal" ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    isPrivateIpv4(host)
  );
}

/**
 * Guards server-side direct connection attempts against SSRF to metadata or internal/private hosts.
 * - Cloud metadata / link-local / unspecified hosts are ALWAYS blocked.
 * - Loopback & RFC1918 private hosts are blocked in production/hosted environments
 *   unless ALLOW_PRIVATE_DB_HOSTS="true" is explicitly configured.
 */
export function assertAllowedDirectConnectionHost(
  uri: string,
  label = "Database"
): { allowed: true } | { allowed: false; error: string } {
  let host = "";
  try {
    const parsed = new URL(uri.trim());
    host = normalizeHostname(parsed.hostname);
  } catch {
    return { allowed: false, error: `Invalid ${label} connection URI.` };
  }

  if (!host) {
    return { allowed: false, error: `${label} connection URI is missing a host.` };
  }

  if (isAlwaysBlockedMetadataHost(host)) {
    return {
      allowed: false,
      error: `${label} host "${host}" is blocked for security (link-local / metadata endpoint).`,
    };
  }

  const blockPrivate =
    (process.env.VERCEL === "1" || process.env.NODE_ENV === "production") &&
    process.env.ALLOW_PRIVATE_DB_HOSTS !== "true";

  if (blockPrivate && isPrivateOrInternalHost(host)) {
    return {
      allowed: false,
      error: `Direct connections to private/internal ${label} host "${host}" are blocked in production. Use the Local Bridge or Upload .sql Schema instead.`,
    };
  }

  return { allowed: true };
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
