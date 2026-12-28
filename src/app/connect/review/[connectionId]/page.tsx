"use client";

import { use, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { getUnderstandingSessionAction } from "@/src/actions/understanding";
import type { UnderstandingSessionDTO } from "@/src/lib/intelligence/understanding-types";
import { AiUnderstandingPanel } from "@/src/components/connect/AiUnderstandingPanel";

export default function ReviewUnderstandingPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = use(params);
  const decodedId = decodeURIComponent(connectionId);
  const router = useRouter();

  const [session, setSession] = useState<UnderstandingSessionDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getUnderstandingSessionAction(decodedId).then((res) => {
      if (res.success && res.session) setSession(res.session);
      else setError(res.error || "Unable to load AI understanding draft.");
      setLoading(false);
    });
  }, [decodedId]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-xs text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <span>Loading AI database understanding…</span>
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="max-w-lg mx-auto py-20 px-6 text-center space-y-3">
        <p className="text-sm font-semibold text-destructive">{error || "Draft not found."}</p>
        <button
          type="button"
          onClick={() => router.push("/connect")}
          className="text-xs text-primary underline"
        >
          Back to Connect
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <AiUnderstandingPanel session={session} onBack={() => router.push("/connect")} />
    </div>
  );
}
