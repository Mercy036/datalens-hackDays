"use client";

import { use } from "react";
import DashboardLayout from "@/src/components/dashboard/DashboardLayout";
import { VisualStudioClient } from "@/src/components/visual-studio/VisualStudioClient";

export default function VisualStudioConnectionPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = use(params);
  const decodedId = decodeURIComponent(connectionId);

  return (
    <DashboardLayout drawerOnly fullWidth>
      <VisualStudioClient connectionId={decodedId} />
    </DashboardLayout>
  );
}
