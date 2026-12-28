import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { db } from "@/src/db";
import { bridgeSessions, connections } from "@/src/db/schema";
import { assertNoRowLevelData } from "@/src/lib/intelligence/ai";
import { generateDictionaryForConnection } from "@/src/lib/intelligence/dictionary";
import { persistCanonicalSnapshot } from "@/src/lib/intelligence/persistence";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";
import { indexKnowledgeForConnection } from "@/src/lib/intelligence/retrieval";
import { DatabaseSnapshotSchema } from "@/src/lib/intelligence/types";
import { invalidateConnectionCache } from "@/src/lib/cache/cache";
import { encryptCredential, fingerprintCredential } from "@/src/lib/security/credentials";
import { ensurePersonalWorkspace } from "@/src/lib/security/workspaces";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token.trim()).digest("hex");
}

/**
 * Receives a metadata-only canonical DatabaseSnapshot pushed over outbound HTTPS
 * from the user's Local Bridge agent. Zero database passwords ever leave the laptop,
 * and zero raw row-level values are accepted.
 */
export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token.startsWith("dlb_")) {
      return NextResponse.json({ error: "Missing or invalid bridge token." }, { status: 401 });
    }

    const tokenHash = hashToken(token);
    const [sessionRow] = await db
      .select()
      .from(bridgeSessions)
      .where(eq(bridgeSessions.tokenHash, tokenHash))
      .limit(1);

    if (!sessionRow) {
      return NextResponse.json({ error: "Bridge session not found." }, { status: 401 });
    }

    if (sessionRow.expiresAt.getTime() < Date.now()) {
      return NextResponse.json({ error: "Bridge pairing token expired. Generate a new one on /connect." }, { status: 401 });
    }

    const body = await req.json();
    const rawSnapshot = body?.snapshot;
    if (!rawSnapshot || typeof rawSnapshot !== "object" || Array.isArray(rawSnapshot)) {
      return NextResponse.json({ error: "snapshot payload must be a JSON object." }, { status: 400 });
    }

    // Strict Zero-Row Privacy + canonical contract enforcement
    assertNoRowLevelData(rawSnapshot as Record<string, unknown>);
    const parsed = DatabaseSnapshotSchema.safeParse(rawSnapshot);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid DatabaseSnapshot contract.", issues: parsed.error.issues.slice(0, 5) },
        { status: 400 }
      );
    }

    const now = new Date();
    const snapshot = parsed.data;
    const connectionId = sessionRow.connectionId || crypto.randomUUID();
    const provider = snapshot.dialect === "postgres" ? "postgresql" : snapshot.dialect;
    const placeholderUri = `local-bridge://${provider}/${encodeURIComponent(
      (snapshot.databaseName || sessionRow.connectionName).toLowerCase().replace(/\s+/g, "_")
    )}`;

    if (sessionRow.connectionId) {
      const [existing] = await db
        .select({ id: connections.id, workspaceId: connections.workspaceId })
        .from(connections)
        .where(and(eq(connections.id, sessionRow.connectionId), eq(connections.userId, sessionRow.userId)))
        .limit(1);
      if (!existing) {
        return NextResponse.json(
          { error: "Associated connection was revoked or deleted. Create a new bridge session." },
          { status: 409 }
        );
      }
      const nextWorkspaceId = existing.workspaceId
        ? existing.workspaceId
        : (await ensurePersonalWorkspace(sessionRow.userId)).workspaceId;
      await db
        .update(connections)
        .set({
          lastScannedAt: now,
          updatedAt: now,
          ...(existing.workspaceId ? {} : { workspaceId: nextWorkspaceId }),
        })
        .where(and(eq(connections.id, connectionId), eq(connections.userId, sessionRow.userId)));
    } else {
      const { workspaceId } = await ensurePersonalWorkspace(sessionRow.userId);
      await db.insert(connections).values({
        id: connectionId,
        userId: sessionRow.userId,
        workspaceId,
        name: sessionRow.connectionName || snapshot.databaseName || "Local Bridge DB",
        provider,
        environment: "bridge",
        tableUri: encryptCredential(placeholderUri),
        uriFingerprint: fingerprintCredential(`bridge:${sessionRow.userId}:${snapshot.databaseName || snapshot.snapshotHash}`),
        description: "Synced securely via DataLens Local Bridge (DB credentials stay on your machine).",
      });
    }

    const persistedSnapshot = { ...snapshot, connectionId };
    const persistRes = await persistCanonicalSnapshot(connectionId, persistedSnapshot);

    // Best-effort AI Data Dictionary + pgvector indexing (strictly metadata-only!)
    let documentedCount = 0;
    let indexedCount = 0;
    try {
      const dict = await generateDictionaryForConnection(connectionId);
      if (dict.success) documentedCount = dict.generatedCount ?? 0;
    } catch {
      // Non-fatal
    }
    try {
      const idx = await indexKnowledgeForConnection(connectionId);
      if (idx.success) indexedCount = idx.indexedCount ?? 0;
    } catch {
      // Non-fatal
    }

    await db
      .update(bridgeSessions)
      .set({
        connectionId,
        status: "synced",
        lastHeartbeatAt: now,
      })
      .where(eq(bridgeSessions.id, sessionRow.id));

    await invalidateConnectionCache(sessionRow.userId, connectionId);
    revalidatePath("/dashboard");
    revalidatePath(`/dashboard/tables/${connectionId}`);

    return NextResponse.json({
      success: true,
      connectionId,
      snapshotVersion: persistRes.version,
      tableCount: snapshot.stats.tableCount,
      columnCount: snapshot.stats.columnCount,
      relationshipCount: snapshot.stats.relationshipCount,
      documentedCount,
      indexedCount,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: redactSecretsFromText(err instanceof Error ? err.message : "Bridge sync failed.") },
      { status: 500 }
    );
  }
}
