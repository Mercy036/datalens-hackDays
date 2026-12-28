import { NextRequest, NextResponse } from "next/server";
import { getCurrentSessionUserId } from "@/src/lib/security/connections";
import { readConnectProgress } from "@/src/lib/intelligence/connect-progress";

export async function GET(req: NextRequest) {
  const userId = await getCurrentSessionUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ progress: null });
  }
  const progress = readConnectProgress(id);
  return NextResponse.json({ progress });
}
