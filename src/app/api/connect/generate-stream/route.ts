import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentSessionUserId } from "@/src/lib/security/connections";
import {
  runApproveWorkspaceWithProgress,
  type OnboardingStreamEvent,
} from "@/src/lib/intelligence/onboarding-stream";
import type { DatabaseUnderstanding } from "@/src/lib/intelligence/understanding-types";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const userId = await getCurrentSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let body: { connectionId: string; draft: DatabaseUnderstanding };
  try {
    body = (await req.json()) as { connectionId: string; draft: DatabaseUnderstanding };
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
        const res = await runApproveWorkspaceWithProgress(body.connectionId, body.draft, emit);
        if (res.success) {
          revalidatePath("/dashboard");
          revalidatePath(`/dashboard/tables/${body.connectionId}`);
          revalidatePath(`/dashboard/intelligence/${body.connectionId}`);
          revalidatePath(`/dashboard/glossary/${body.connectionId}`);
          revalidatePath(`/dashboard/metrics/${body.connectionId}`);
        }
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
