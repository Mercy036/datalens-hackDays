import crypto from "crypto";

const ENCRYPTED_PREFIX = "enc:v1:";
const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

let warnedFallbackKey = false;

function getEncryptionKey(): Buffer {
  const explicitKey = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (explicitKey && explicitKey.trim().length > 0) {
    // Support either a 64-char hex key or derive a 32-byte key via SHA-256
    if (/^[0-9a-fA-F]{64}$/.test(explicitKey.trim())) {
      return Buffer.from(explicitKey.trim(), "hex");
    }
    return crypto.createHash("sha256").update(explicitKey.trim()).digest();
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "CREDENTIALS_ENCRYPTION_KEY environment variable is required in production to encrypt database credentials."
    );
  }

  const devSeed = process.env.BETTER_AUTH_SECRET || "datalens-local-dev-only-key";
  if (!warnedFallbackKey) {
    warnedFallbackKey = true;
    console.warn(
      "[Security] CREDENTIALS_ENCRYPTION_KEY is not set; deriving a local dev encryption key from BETTER_AUTH_SECRET."
    );
  }
  return crypto.createHash("sha256").update(`datalens-credentials:${devSeed}`).digest();
}

export function isEncryptedCredential(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}

/**
 * Encrypts a database URI using AES-256-GCM.
 * Already-encrypted values are returned unchanged.
 */
export function encryptCredential(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) {
    throw new Error("Cannot encrypt an empty credential.");
  }
  if (isEncryptedCredential(trimmed)) {
    return trimmed;
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString("base64url")}.${authTag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/**
 * Decrypts an AES-256-GCM encrypted credential.
 * Plaintext legacy rows (without the `enc:v1:` prefix) are returned as-is
 * to preserve backwards compatibility during gradual migration.
 */
export function decryptCredential(stored: string): string {
  if (!stored) return stored;
  if (!isEncryptedCredential(stored)) {
    return stored;
  }

  const payload = stored.slice(ENCRYPTED_PREFIX.length);
  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted credential payload.");
  }

  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const authTag = Buffer.from(tagB64, "base64url");
  const ciphertext = Buffer.from(dataB64, "base64url");

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

/**
 * Computes a deterministic HMAC-SHA256 fingerprint of a URI for duplicate detection
 * without storing or comparing plaintext credentials.
 */
export function fingerprintCredential(uri: string): string {
  const key = getEncryptionKey();
  return crypto.createHmac("sha256", key).update(uri.trim()).digest("hex");
}

/**
 * Redacts credentials (username/password) from a connection URI for safe logging or UI display.
 */
export function redactUri(uri: string): string {
  try {
    const parsed = new URL(uri);
    const hasAuth = Boolean(parsed.username || parsed.password);
    const host = parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname;
    const authPart = hasAuth ? "***:***@" : "";
    return `${parsed.protocol}//${authPart}${host}${parsed.pathname}`;
  } catch {
    return uri.replace(/:\/\/[^@]+@/, "://***:***@");
  }
}
