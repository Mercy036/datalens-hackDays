"use client";

import { Gauge, GitCommitHorizontal, FlaskConical, AlertTriangle, CheckCircle2 } from "lucide-react";

const DIFF_LINES = [
  { type: "ctx", text: "table employees.salary (snapshot v3 → v4)" },
  { type: "add", text: "+  currency        varchar(3)   DEFAULT 'USD'" },
  { type: "mod", text: "~  amount          bigint       NOT NULL" },
  { type: "del", text: "-  legacy_band     varchar(12)" },
  { type: "ctx", text: "impact: 2 metrics · 4 dashboard widgets" },
];

const QUALITY_FINDINGS = [
  { code: "SENSITIVE_COLUMN_REVIEW", target: "employee.birth_date", sev: "warn" },
  { code: "UNINDEXED_FOREIGN_KEY", target: "salary.employee_id", sev: "warn" },
  { code: "PRIMARY_KEY_VERIFIED", target: "6 / 6 tables", sev: "ok" },
];

const EVAL_SUITES = [
  { name: "SQL safety & mutation block", score: "100%" },
  { name: "Schema reference accuracy", score: "100%" },
  { name: "Hybrid RAG recall & RRF", score: "100%" },
];

export default function PerformanceAndChangesSection() {
  return (
    <section id="engineering" className="py-24 sm:py-28 border-b border-border bg-card/15">
      <div className="mx-auto max-w-7xl px-6 space-y-12">
        <div className="max-w-2xl space-y-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
            Database Engineering Suite
          </p>
          <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
            Know what slows down, drifts, or breaks.
          </h2>
          <p className="text-base text-muted-foreground leading-relaxed">
            Built-in diagnostics powered by native database introspection — never guessing execution plans or fabricating evaluation scores.
          </p>
        </div>

        <div className="grid gap-px bg-border border border-border lg:grid-cols-3">
          {/* Panel A: SQL EXPLAIN Performance Center */}
          <div className="bg-background p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary">
                  <Gauge className="w-3.5 h-3.5" />
                  EXPLAIN Analyzer
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">PG · MySQL</span>
              </div>
              <h3 className="text-lg font-semibold tracking-tight">
                Spot expensive scans before production
              </h3>

              <div className="border border-border bg-card/60 p-4 space-y-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[10.5px]">
                    <span className="text-amber-500 font-semibold inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      Seq Scan on salary
                    </span>
                    <span className="text-muted-foreground">est. 48,210</span>
                  </div>
                  <div className="h-1.5 bg-secondary overflow-hidden">
                    <div className="h-full w-[86%] bg-amber-500/80" />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[10.5px]">
                    <span className="text-primary font-semibold">Hash Join (department)</span>
                    <span className="text-muted-foreground">est. 1,420</span>
                  </div>
                  <div className="h-1.5 bg-secondary overflow-hidden">
                    <div className="h-full w-[18%] bg-primary" />
                  </div>
                </div>
                <div className="border-t border-border/70 pt-2.5 font-mono text-[10.5px] text-muted-foreground">
                  Suggestion: evaluate index on <code className="text-foreground">(employee_id, to_date)</code> — never auto-applied.
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Strictly separates estimated plan costs from actual measurements, explaining index trade-offs.
            </p>
          </div>

          {/* Panel B: Schema Change Center */}
          <div className="bg-background p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary">
                  <GitCommitHorizontal className="w-3.5 h-3.5" />
                  Schema Change Center
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">SHA-256 diff</span>
              </div>
              <h3 className="text-lg font-semibold tracking-tight">
                Versioned snapshots &amp; structural diffs
              </h3>

              <pre className="border border-border bg-card/60 p-4 font-mono text-[10.5px] leading-6 overflow-x-auto">
                {DIFF_LINES.map((line, i) => (
                  <div
                    key={i}
                    className={
                      line.type === "add"
                        ? "text-primary"
                        : line.type === "del"
                          ? "text-rose-400"
                          : line.type === "mod"
                            ? "text-amber-400"
                            : "text-muted-foreground"
                    }
                  >
                    {line.text}
                  </div>
                ))}
              </pre>
            </div>
            <p className="text-xs text-muted-foreground">
              Ignores volatile row counts so diffs surface only real schema drift across scans.
            </p>
          </div>

          {/* Panel C: Quality Audit & AI Evaluations */}
          <div className="bg-background p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary">
                  <FlaskConical className="w-3.5 h-3.5" />
                  Quality &amp; AI Evals
                </span>
                <span className="font-mono text-[10.5px] font-semibold text-primary">
                  Grade A · 97%
                </span>
              </div>
              <h3 className="text-lg font-semibold tracking-tight">
                Deterministic audits &amp; regression suites
              </h3>

              <div className="border border-border bg-card/60 divide-y divide-border/70 text-[11px]">
                {QUALITY_FINDINGS.map((f) => (
                  <div key={f.code} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] text-foreground truncate">{f.code}</p>
                      <p className="text-[10.5px] text-muted-foreground truncate">{f.target}</p>
                    </div>
                    {f.sev === "ok" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 pt-1">
                {EVAL_SUITES.map((s) => (
                  <div key={s.name} className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{s.name}</span>
                    <span className="font-mono text-[11px] text-primary font-semibold">{s.score}</span>
                  </div>
                ))}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Every score comes from real executed evaluations — zero fabricated metrics.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
