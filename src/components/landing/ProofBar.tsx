"use client";

const STATS = [
  { value: "0", label: "Raw rows sent to AI" },
  { value: "115/115", label: "Unit tests passing" },
  { value: "36", label: "Verified suites" },
  { value: "16", label: "Read-only MCP tools" },
  { value: "20/20", label: "Routes built cleanly" },
];

const SOURCES = ["PostgreSQL", "MySQL", "Snowflake", ".sql DDL", "Excel / CSV"];

export default function ProofBar() {
  return (
    <section
      aria-label="Platform metrics and supported sources"
      className="border-b border-border bg-card/30"
    >
      <div className="mx-auto max-w-7xl px-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-border/70">
          {STATS.map((s) => (
            <div key={s.label} className="py-7 sm:px-6 first:sm:pl-0 last:sm:pr-0">
              <p className="font-mono text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                {s.value}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{s.label}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 py-4 text-xs">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-muted-foreground">
            Works natively with
          </span>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 font-mono text-[11.5px] text-foreground/80">
            {SOURCES.map((src) => (
              <span key={src} className="flex items-center gap-2">
                <span className="h-1 w-1 rounded-full bg-primary" />
                {src}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
