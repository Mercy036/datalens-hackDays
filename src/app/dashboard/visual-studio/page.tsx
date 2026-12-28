"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import DashboardLayout from "@/src/components/dashboard/DashboardLayout";

const DEMO_ID = "demo-neon-db";

export default function VisualStudioIndexPage() {
  const router = useRouter();

  useEffect(() => {
    let targetId = DEMO_ID;
    try {
      const stored = localStorage.getItem("last_connection_id");
      if (stored) targetId = stored;
    } catch {
      // ignore
    }
    router.replace(`/dashboard/visual-studio/${encodeURIComponent(targetId)}`);
  }, [router]);

  return (
    <DashboardLayout>
      <div className="py-24 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
        <span>Opening Visual SQL Query Studio…</span>
      </div>
    </DashboardLayout>
  );
}
