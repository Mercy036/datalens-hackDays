"use client";

import { ArrowLeft, ArrowRight, Terminal } from "lucide-react";

const STEPS = [
  {
    n: "01",
    title: "Connect",
    desc: "Credentials, URI, Local Bridge, .sql DDL, or Excel/CSV.",
    badge: null,
  },
  {
    n: "02",
    title: "Scan metadata",
    desc: "Live SSE stream extracts tables, columns, keys & indexes only.",
    badge: null,
  },
  {
    n: "03",
    title: "Review & enrich",
    desc: "See why any table is low confidence, fix meanings & add rules.",
    badge: "Stage 1 · Approval",
  },
  {
    n: "04",
    title: "Set intent",
    desc: "Pick objectives, tables & joins, detail previews & dept RBAC.",
    badge: "Stage 2 · Goals",
  },
  {
    n: "05",
    title: "Explore",
    desc: "Tailored dashboard, Visual SQL Studio, RAG chat & lineage.",
    badge: null,
  },
];

export default function OnboardingTimeline() {
  return (
    <section id="onboarding" className="py-24 sm:py-28 border-b border-border">
      <div className="mx-auto max-w-7xl px-6 space-y-16">
        {/* Heading */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
              Human-in-the-loop onboarding
            </p>
            <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
              You approve the AI&apos;s understanding first.
            </h2>
          </div>
          <p className="text-sm text-muted-foreground max-w-xs">
            Nothing downstream is generated from AI guesses until you review and confirm them.
          </p>
        </div>

        {/* Clean 5-column horizontal editorial timeline */}
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-5 border-t border-border pt-8">
          {STEPS.map((s) => (
            <div key={s.n} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`font-mono text-xs font-semibold ${
                    s.badge ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  {s.n}
                </span>
                {s.badge && (
                  <span className="font-mono text-[9.5px] uppercase tracking-wider border border-primary/50 bg-primary/10 px-2 py-0.5 text-primary">
                    {s.badge}
                  </span>
                )}
              </div>
              <h3 className="text-base font-semibold tracking-tight text-foreground">
                {s.title}
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>

        {/* Compact Connector + Local Bridge split */}
        <div className="grid gap-6 lg:grid-cols-12 pt-4">
          <div className="lg:col-span-5 space-y-3">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
              Meets your database where it lives
            </p>
            <div className="divide-y divide-border border-y border-border text-sm">
              {[
                ["Cloud SQL", "Neon, Supabase, RDS, Snowflake (auto SSL)"],
                ["Local SQL", "localhost, Docker, LAN or Local Bridge"],
                ["Schema only", "Upload .sql DDL — zero live connection"],
                ["Spreadsheets", "Multi-table Excel / CSV with PK/FK inference"],
              ].map(([name, detail]) => (
                <div key={name} className="flex items-baseline justify-between gap-4 py-3">
                  <span className="font-medium text-foreground shrink-0">{name}</span>
                  <span className="text-xs text-muted-foreground text-right">{detail}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 border border-border bg-card/50 p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div className="flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-primary">
                <Terminal className="w-3.5 h-3.5" />
                Zero-tunnel Local Bridge
              </div>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                outbound HTTPS only
              </span>
            </div>

            <div className="grid sm:grid-cols-5 items-center gap-3 text-xs">
              <div className="border border-border bg-background p-3.5 text-center sm:col-span-1">
                <p className="font-semibold">Local DB</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Stays private</p>
              </div>
              <div className="hidden sm:flex flex-col items-center gap-1 text-[10px] font-mono text-muted-foreground">
                <span>reads locally</span>
                <div className="flex items-center w-full">
                  <ArrowLeft className="w-3 h-3 text-primary" />
                  <div className="h-px flex-1 bg-primary/70" />
                </div>
              </div>
              <div className="border border-primary/60 bg-primary/[0.06] p-3.5 text-center sm:col-span-1">
                <p className="font-semibold text-foreground">Bridge CLI</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">On your laptop</p>
              </div>
              <div className="hidden sm:flex flex-col items-center gap-1 text-[10px] font-mono text-muted-foreground">
                <span>schema sync</span>
                <div className="flex items-center w-full">
                  <div className="h-px flex-1 bg-primary/70" />
                  <ArrowRight className="w-3 h-3 text-primary" />
                </div>
              </div>
              <div className="border border-border bg-background p-3.5 text-center sm:col-span-1">
                <p className="font-semibold">DataLens</p>
                <p className="text-[10px] text-muted-foreground mt-0.5">Zero passwords</p>
              </div>
            </div>

            <p className="text-xs text-muted-foreground">
              Connect local MySQL or PostgreSQL databases to a cloud DataLens deployment without port forwarding or uploading raw dumps.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
