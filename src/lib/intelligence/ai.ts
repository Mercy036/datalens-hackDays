import { GoogleGenerativeAI } from "@google/generative-ai";
import type { z } from "zod";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;

export function getPrimaryGeminiModel(): string {
  return (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
}

function getGeminiClient(): GoogleGenerativeAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenerativeAI(apiKey);
}

/**
 * Strips markdown code fences around JSON output and extracts the JSON object/array.
 */
export function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

const FORBIDDEN_ROW_KEYS = new Set([
  "rows",
  "sample",
  "sampleRows",
  "sample_rows",
  "dataSample",
  "data_sample",
  "records",
  "rawRows",
  "raw_rows",
]);

/**
 * Guardrail enforcing DataLens AI's core privacy invariant:
 * AI documentation/reasoning payloads MUST contain structural metadata only — never raw row arrays.
 * Recursively checks nested objects and arrays (cycle-safe, bounded depth).
 */
export function assertNoRowLevelData(payload: Record<string, unknown>): void {
  const seen = new WeakSet<object>();

  const inspect = (node: unknown, path: string, depth: number): void => {
    if (!node || typeof node !== "object" || depth > 6) return;
    if (seen.has(node as object)) return;
    seen.add(node as object);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        inspect(node[i], `${path}[${i}]`, depth + 1);
      }
      return;
    }

    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_ROW_KEYS.has(key)) {
        const fullPath = path ? `${path}.${key}` : key;
        throw new Error(
          `Privacy Policy Violation: Attempted to send row-level key "${fullPath}" to AI provider.`
        );
      }
      if (value && typeof value === "object") {
        inspect(value, path ? `${path}.${key}` : key, depth + 1);
      }
    }
  };

  inspect(payload, "", 0);
}

function isRetryableAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("504") ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed") ||
    msg.includes("rate limit") ||
    msg.includes("overloaded")
  );
}

export type GenerateJsonOptions = {
  model?: string;
  temperature?: number;
  maxRetries?: number;
  timeoutMs?: number;
};

/**
 * Generates text using Gemini with retry, backoff, and timeout handling.
 */
export async function generateGeminiText(
  systemInstruction: string,
  prompt: string,
  options: GenerateJsonOptions = {}
): Promise<string> {
  const client = getGeminiClient();
  const modelName = options.model ?? getPrimaryGeminiModel();
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const model = client.getGenerativeModel({
    model: modelName,
    systemInstruction,
    generationConfig: {
      temperature: options.temperature ?? 0.2,
    },
  });

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const result = await model.generateContent(prompt, { signal: controller.signal });
        return result.response.text();
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastError = err;
      if (attempt > maxRetries || !isRetryableAiError(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** (attempt - 1)));
    }
  }
  throw lastError;
}

/**
 * Generates and Zod-validates structured JSON from Gemini.
 */
export async function generateStructuredJson<T>(
  systemInstruction: string,
  prompt: string,
  schema: z.ZodType<T>,
  options: GenerateJsonOptions = {}
): Promise<T> {
  const raw = await generateGeminiText(systemInstruction, prompt, options);
  const jsonText = extractJsonString(raw);
  const parsed = JSON.parse(jsonText);
  return schema.parse(parsed);
}
