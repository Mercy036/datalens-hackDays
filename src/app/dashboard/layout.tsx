import DashboardLayout from "@/src/components/dashboard/DashboardLayout";

/**
 * Persistent dashboard shell so the sidebar never unmounts, loses scroll position,
 * resets collapsed state, or flashes "demo-neon-db" when switching between /dashboard/* routes.
 */
export default function DashboardRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardLayout persistentRoot>{children}</DashboardLayout>;
}
