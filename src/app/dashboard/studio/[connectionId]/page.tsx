import { redirect } from "next/navigation";

export default async function StudioDynamicPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = await params;
  redirect(`/dashboard/visual-studio/${encodeURIComponent(decodeURIComponent(connectionId))}`);
}
