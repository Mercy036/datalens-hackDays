import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/src/db";
import { bridgeSessions } from "@/src/db/schema";
import { getCurrentSessionUserId } from "@/src/lib/security/connections";
import { redactSecretsFromText } from "@/src/lib/intelligence/privacy-guard";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token.trim()).digest("hex");
}

export async function POST(req: Request) {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const connectionName =
      typeof body?.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : "Local Bridge DB";
    const dialect = body?.dialect === "postgres" ? "postgres" : "mysql";

    const rawToken = `dlb_${crypto.randomBytes(24).toString("base64url")}`;
    const tokenHash = hashToken(rawToken);
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

    await db.insert(bridgeSessions).values({
      id,
      tokenHash,
      userId,
      connectionName,
      dialect,
      status: "waiting",
      expiresAt,
    });

    return NextResponse.json({
      success: true,
      sessionId: id,
      token: rawToken,
      dialect,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: redactSecretsFromText(err instanceof Error ? err.message : "Could not create bridge session.") },
      { status: 500 }
    );
  }
}

export async function GET(req: Request) {
  try {
    const userId = await getCurrentSessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    const sessionId = url.searchParams.get("sessionId");
    if (!sessionId) {
      return NextResponse.json({ error: "sessionId required" }, { status: 400 });
    }

    const [row] = await db
      .select({
        id: bridgeSessions.id,
        status: bridgeSessions.status,
        connectionId: bridgeSessions.connectionId,
        lastHeartbeatAt: bridgeSessions.lastHeartbeatAt,
        expiresAt: bridgeSessions.expiresAt,
      })
      .from(bridgeSessions)
      .where(and(eq(bridgeSessions.id, sessionId), eq(bridgeSessions.userId, userId)))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: "Bridge session not found." }, { status: 404 });
    }

    const isExpired = row.expiresAt.getTime() < Date.now() && row.status === "waiting";
    return NextResponse.json({
      status: isExpired ? "expired" : row.status,
      connectionId: row.connectionId,
      lastHeartbeatAt: row.lastHeartbeatAt?.toISOString() ?? null,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: redactSecretsFromText(err instanceof Error ? err.message : "Status check failed.") },
      { status: 500 }
    );
  }
}
