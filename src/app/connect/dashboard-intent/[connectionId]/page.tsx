"use client";

import { use, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { getDashboardIntentContextAction } from "@/src/actions/dashboardIntent";
import { DashboardIntentPanel } from "@/src/components/connect/DashboardIntentPanel";

export default function DashboardIntentPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = use(params);
  const decodedId = decodeURIComponent(connectionId);
  const router = useRouter();

  const [data, setData] = useState<Awaited<ReturnType<typeof getDashboardIntentContextAction>>["data"]>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getDashboardIntentContextAction(decodedId).then((res) => {
      if (res.success && res.data) setData(res.data);
      else setError(res.error || "Could not load dashboard configuration.");
      setLoading(false);
    });
  }, [decodedId]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-xs text-muted-foreground">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <span>Preparing tailored analytics consultation…</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-lg mx-auto py-20 px-6 text-center space-y-3">
        <p className="text-sm font-semibold text-destructive">{error || "Unavailable."}</p>
        <button type="button" onClick={() => router.push("/connect")} className="text-xs text-primary underline">
          Back to Connect
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <DashboardIntentPanel
        connectionId={data.connectionId}
        connectionName={data.connectionName}
        dialect={data.dialect}
        environment={data.environment}
        schemaContext={data.schemaContext}
        suggestions={data.suggestions}
        initialConfig={data.existingConfig ?? data.suggestions.defaultConfig}
      />
    </div>
  );
}
