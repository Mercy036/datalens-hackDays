import { google } from "@ai-sdk/google";
import { convertToModelMessages, stepCountIs, streamText } from "ai";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/src/db";
import { glossaryTerms } from "@/src/db/schema";
import { getPrimaryGeminiModel } from "@/src/lib/intelligence/ai";
import {
  buildChatAgentSystemPrompt,
  createChatAgentTools,
} from "@/src/lib/intelligence/chat-agent";
import { classifyQueryIntent } from "@/src/lib/intelligence/intent-core";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import { matchGlossaryTerms } from "@/src/lib/intelligence/semantic-core";
import { resolveAuthorizedConnection } from "@/src/lib/security/connections";

function extractLatestUserText(messages: unknown[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as Record<string, unknown> | null;
    if (!m || m.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    if (Array.isArray(m.parts)) {
      const textPart = m.parts.find(
        (p) => p && typeof p === "object" && (p as { type?: string }).type === "text"
      ) as { text?: string } | undefined;
      if (textPart?.text) return textPart.text;
    }
  }
  return "";
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { messages, connectionId } = body ?? {};

    if (!connectionId || typeof connectionId !== "string") {
      return NextResponse.json({ error: "connectionId is required." }, { status: 400 });
    }

    if (!Array.isArray(messages)) {
      return NextResponse.json({ error: "messages array is required." }, { status: 400 });
    }

    const resolved = await resolveAuthorizedConnection(connectionId);
    if (!resolved) {
      return NextResponse.json(
        { error: "Unauthorized or database connection not found." },
        { status: 403 }
      );
    }

    // Reuse existing GEMINI_API_KEY env var seamlessly with @ai-sdk/google
    if (process.env.GEMINI_API_KEY && !process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
      process.env.GOOGLE_GENERATIVE_AI_API_KEY = process.env.GEMINI_API_KEY;
    }

    const latestQuery = extractLatestUserText(messages);
    const intent = classifyQueryIntent(latestQuery);

    // Resolve matching Business Glossary terms & approved formulas (metadata-only!)
    let glossaryContext = "";
    if (!resolved.isDemo && latestQuery) {
      try {
        const dbTerms = await db
          .select()
          .from(glossaryTerms)
          .where(eq(glossaryTerms.connectionId, resolved.id));
        const matched = matchGlossaryTerms(
          latestQuery,
          dbTerms.map((t) => ({
            id: t.id,
            term: t.term,
            definition: t.definition,
            synonyms: Array.isArray(t.synonyms) ? t.synonyms : [],
            relatedTables: Array.isArray(t.relatedTables) ? t.relatedTables : [],
            formula: t.formula ?? null,
            status: t.status,
          }))
        );
        if (matched.length > 0) {
          glossaryContext = `\n\nMATCHED BUSINESS GLOSSARY DEFINITIONS (authoritative — do not silently conflate distinct terms):\n${matched
            .slice(0, 6)
            .map(
              (m) =>
                `- **${m.term.term}** (matched "${m.matchedOn}"): ${m.term.definition}${
                  m.term.formula ? ` | Formula: \`${m.term.formula}\`` : ""
                }${
                  m.term.relatedTables?.length
                    ? ` | Tables: ${m.term.relatedTables.join(", ")}`
                    : ""
                }`
            )
            .join("\n")}`;
        }
      } catch {
        // Non-fatal; proceed without glossary augmentation
      }
    }

    const routingGuidance = `\n\nDETECTED QUERY INTENT: \`${intent.intent}\` (confidence: ${Math.round(
      intent.confidence * 100
    )}%). Prefer these tools first to minimize unnecessary calls: ${intent.recommendedTools.join(", ")}.${glossaryContext}`;

    const result = streamText({
      model: google(getPrimaryGeminiModel()),
      system: buildChatAgentSystemPrompt(resolved) + routingGuidance,
      messages: await convertToModelMessages(messages),
      tools: createChatAgentTools(resolved),
      stopWhen: stepCountIs(8),
      temperature: 0.2,
    });

    return result.toUIMessageStreamResponse();
  } catch (error: unknown) {
    const message = redactSecretsFromText(
      error instanceof Error ? error.message : String(error)
    );
    console.error("[Chat Agent API] Error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
