import { NextRequest, NextResponse } from "next/server";
import { getCurrentSessionUserId } from "@/src/lib/security/connections";
import {
  runScanForReviewWithProgress,
  type OnboardingStreamEvent,
  type StageScanInputPayload,
} from "@/src/lib/intelligence/onboarding-stream";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const userId = await getCurrentSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Please sign in to connect a database." }, { status: 401 });
  }

  let body: StageScanInputPayload;
  try {
    body = (await req.json()) as StageScanInputPayload;
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (ev: OnboardingStreamEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
        } catch {
          // stream closed
        }
      };

      try {
        await runScanForReviewWithProgress(userId, body, emit);
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
