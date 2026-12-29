import DashboardLayout from "@/src/components/dashboard/DashboardLayout";
import { CustomDashboardBuilder } from "@/src/components/dashboard/CustomDashboardBuilder";

export default async function CustomDashboardStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ connectionId?: string }>;
}) {
  const sp = await searchParams;
  const initialConnectionId = sp?.connectionId ? decodeURIComponent(sp.connectionId) : undefined;

  return (
    <DashboardLayout>
      <CustomDashboardBuilder initialConnectionId={initialConnectionId} />
    </DashboardLayout>
  );
}
