import { Loader2 } from "lucide-react";

/**
 * Inner content skeleton rendered inside the persistent DashboardRootLayout sidebar
 * while any /dashboard/* route segment streams in.
 */
export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-xl bg-muted/60 animate-pulse" />
          <div className="h-4 w-80 max-w-full rounded-lg bg-muted/40 animate-pulse" />
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Loading page…
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-8 w-28 rounded-full bg-muted/45 animate-pulse" />
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 rounded-2xl border border-border/50 bg-card/45 animate-pulse" />
        ))}
        {[1, 2].map((i) => (
          <div
            key={`chart-${i}`}
            className="md:col-span-2 h-72 rounded-2xl border border-border/50 bg-card/45 animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}
