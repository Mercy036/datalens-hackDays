export type SqlFormProvider = "postgresql" | "mysql" | "snowflake";
export type SslModeOption = "auto" | "disable" | "require" | "verify-full";

export type StructuredConnectionFields = {
  provider: SqlFormProvider;
  host: string;
  port?: string | number;
  database: string;
  username: string;
  password: string;
  sslMode?: SslModeOption;
  warehouse?: string;
  schema?: string;
  role?: string;
  socketPath?: string;
  charset?: string;
  connectTimeoutSec?: string | number;
  allowPublicKeyRetrieval?: boolean;
  extraParams?: string;
};

export function getDefaultPort(provider: SqlFormProvider): string {
  switch (provider) {
    case "mysql":
      return "3306";
    case "postgresql":
      return "5432";
    default:
      return "";
  }
}

/**
 * Safely builds a SQL connection URI from structured host/port/db/user/password fields.
 * Properly URL-encodes usernames & passwords so special characters (@, #, :, /, %, spaces) never break parsing.
 */
export function buildDatabaseUri(fields: StructuredConnectionFields): string {
  const host = fields.host.trim();
  const database = fields.database.trim();
  const username = fields.username.trim();
  const password = fields.password ?? "";
  const sslMode = fields.sslMode ?? "auto";

  if (!host) throw new Error("Host is required.");
  if (!database) throw new Error("Database name is required.");
  if (!username) throw new Error("Username is required.");

  const encodedUser = encodeURIComponent(username);
  const encodedPass = encodeURIComponent(password);
  const auth = password ? `${encodedUser}:${encodedPass}@` : `${encodedUser}@`;

  if (fields.provider === "snowflake") {
    const schema = (fields.schema ?? "PUBLIC").trim() || "PUBLIC";
    const params = new URLSearchParams();
    if (fields.warehouse?.trim()) {
      params.set("warehouse", fields.warehouse.trim());
    }
    if (fields.role?.trim()) {
      params.set("role", fields.role.trim());
    }
    appendExtraParams(params, fields.extraParams);
    const query = params.toString();
    return `snowflake://${auth}${host}/${encodeURIComponent(database)}/${encodeURIComponent(schema)}${query ? `?${query}` : ""}`;
  }

  const defaultPort = getDefaultPort(fields.provider);
  const portVal = String(fields.port ?? "").trim() || defaultPort;
  const hostWithPort = portVal ? `${host}:${portVal}` : host;

  const params = new URLSearchParams();
  if (fields.provider === "postgresql") {
    if (sslMode === "disable") params.set("sslmode", "disable");
    else if (sslMode === "require") params.set("sslmode", "require");
    else if (sslMode === "verify-full") params.set("sslmode", "verify-full");
    if (fields.schema?.trim()) params.set("options", `-c search_path=${fields.schema.trim()}`);
    if (fields.socketPath?.trim()) params.set("host", fields.socketPath.trim());
    if (fields.connectTimeoutSec) params.set("connect_timeout", String(fields.connectTimeoutSec).trim());
    if (fields.charset?.trim()) params.set("client_encoding", fields.charset.trim());
  } else if (fields.provider === "mysql") {
    if (sslMode === "disable") params.set("ssl-mode", "DISABLED");
    else if (sslMode === "require" || sslMode === "verify-full") params.set("ssl-mode", "REQUIRED");
    if (fields.socketPath?.trim()) params.set("socketPath", fields.socketPath.trim());
    if (fields.connectTimeoutSec) params.set("connectTimeout", String(Number(fields.connectTimeoutSec) * 1000));
    if (fields.charset?.trim()) params.set("charset", fields.charset.trim());
    if (fields.allowPublicKeyRetrieval) params.set("allowPublicKeyRetrieval", "true");
  }

  appendExtraParams(params, fields.extraParams);
  const query = params.toString();
  const scheme = fields.provider === "mysql" ? "mysql" : "postgresql";
  return `${scheme}://${auth}${hostWithPort}/${encodeURIComponent(database)}${query ? `?${query}` : ""}`;
}

function appendExtraParams(params: URLSearchParams, raw?: string) {
  if (!raw?.trim()) return;
  const extra = new URLSearchParams(raw.trim().replace(/^\?/, ""));
  extra.forEach((value, key) => {
    if (key.trim()) params.set(key.trim(), value);
  });
}

/**
 * Parses a pasted URI back into structured form fields (best-effort) so users can switch
 * between Paste URI and Credentials Form seamlessly.
 */
export function parseDatabaseUri(uri: string): Partial<StructuredConnectionFields> | null {
  try {
    const parsed = new URL(uri.trim());
    const protocol = parsed.protocol.toLowerCase();
    let provider: SqlFormProvider = "postgresql";
    if (protocol.startsWith("mysql")) provider = "mysql";
    else if (protocol.startsWith("snowflake")) provider = "snowflake";

    const pathParts = parsed.pathname.split("/").filter(Boolean);
    const database = pathParts[0] ? decodeURIComponent(pathParts[0]) : "";
    const schema = provider === "snowflake" && pathParts[1] ? decodeURIComponent(pathParts[1]) : undefined;

    const rawSsl = (
      parsed.searchParams.get("sslmode") ??
      parsed.searchParams.get("ssl-mode") ??
      ""
    ).toLowerCase();
    let sslMode: SslModeOption = "auto";
    if (rawSsl === "disable" || rawSsl === "disabled") sslMode = "disable";
    else if (rawSsl === "require" || rawSsl === "required") sslMode = "require";
    else if (rawSsl === "verify-full") sslMode = "verify-full";

    return {
      provider,
      host: parsed.hostname,
      port: parsed.port || getDefaultPort(provider),
      database,
      username: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      sslMode,
      warehouse: parsed.searchParams.get("warehouse") ?? undefined,
      schema,
    };
  } catch {
    return null;
  }
}

/**
 * Builds a safe display preview showing the structure of the URI with the password masked.
 */
export function buildRedactedPreview(fields: StructuredConnectionFields): string {
  try {
    const host = fields.host.trim() || "localhost";
    const db = fields.database.trim() || "mydb";
    const user = fields.username.trim() || "postgres";
    const pass = fields.password ? "••••••••" : "";
    const auth = pass ? `${user}:${pass}@` : `${user}@`;

    if (fields.provider === "snowflake") {
      const schema = fields.schema?.trim() || "PUBLIC";
      const wh = fields.warehouse?.trim();
      return `snowflake://${auth}${host}/${db}/${schema}${wh ? `?warehouse=${wh}` : ""}`;
    }

    const scheme = fields.provider === "mysql" ? "mysql" : "postgresql";
    const port = String(fields.port ?? "").trim() || getDefaultPort(fields.provider);
    const params = new URLSearchParams();
    if (fields.sslMode && fields.sslMode !== "auto") {
      params.set(fields.provider === "mysql" ? "ssl-mode" : "sslmode", fields.sslMode);
    }
    if (fields.socketPath?.trim()) params.set(fields.provider === "mysql" ? "socketPath" : "host", fields.socketPath.trim());
    if (fields.allowPublicKeyRetrieval && fields.provider === "mysql") params.set("allowPublicKeyRetrieval", "true");
    if (fields.charset?.trim()) params.set(fields.provider === "mysql" ? "charset" : "client_encoding", fields.charset.trim());
    appendExtraParams(params, fields.extraParams);
    const query = params.toString();
    return `${scheme}://${auth}${host}:${port}/${db}${query ? `?${query}` : ""}`;
  } catch {
    return "";
  }
}
