import DashboardLayout from "@/src/components/dashboard/DashboardLayout";
import { CustomDashboardViewer } from "@/src/components/dashboard/CustomDashboardViewer";

export default async function CustomDashboardPage({
  params,
}: {
  params: Promise<{ dashboardId: string }>;
}) {
  const { dashboardId } = await params;

  return (
    <DashboardLayout>
      <CustomDashboardViewer dashboardId={decodeURIComponent(dashboardId)} />
    </DashboardLayout>
  );
}
