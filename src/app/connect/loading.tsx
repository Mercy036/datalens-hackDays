import { Loader2 } from "lucide-react";

export default function ConnectLoading() {
  return (
    <div className="min-h-screen w-full bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-3xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-7 w-64 rounded-xl bg-muted/60 animate-pulse" />
            <div className="h-4 w-80 max-w-full rounded-lg bg-muted/40 animate-pulse" />
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Loading…
          </div>
        </div>
        <div className="h-[420px] rounded-2xl border border-border/50 bg-card/45 animate-pulse" />
      </div>
    </div>
  );
}
