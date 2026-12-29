"use client";

import { User, Database, TrendingUp, CheckCircle2 } from "lucide-react";

const AUDIENCES = [
  {
    icon: User,
    title: "For users",
    desc: "Plain-English dashboards and answers, no SQL required.",
    points: ["Ask in plain English", "Filter live across widgets", "Question any chart via summary stats"],
  },
  {
    icon: Database,
    title: "For data teams",
    desc: "Documentation, governance, and SQL tools in one place.",
    points: ["Shared glossary and Metric Registry", "Lineage, EXPLAIN & impact simulation", "Department RBAC & audit trail"],
  },
  {
    icon: TrendingUp,
    title: "For leaders & security",
    desc: "A working product with privacy and human review at its core.",
    points: ["Zero-row boundary tested in CI", "Human approval before generation", "Built for team & enterprise scale"],
  },
];

export default function BenefitsSection() {
  return (
    <section id="why" className="py-20 sm:py-24 border-b border-border/60">
      <div className="mx-auto max-w-7xl px-6 space-y-12">
        <div className="max-w-2xl space-y-3">
          <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Why DataLens
          </span>
          <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
            Value for everyone at the table
          </h2>
          <p className="text-muted-foreground text-base">
            One platform designed around how teams actually explore, govern, and protect production databases.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {AUDIENCES.map(({ icon: Icon, title, desc, points }) => (
            <div
              key={title}
              className="rounded-2xl border border-border/70 bg-card/55 p-7 space-y-6 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-500">
                  <Icon className="w-5 h-5" />
                </span>
                <div className="space-y-1.5">
                  <h3 className="text-xl font-semibold tracking-tight text-foreground">{title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{desc}</p>
                </div>
              </div>

              <ul className="space-y-2.5 pt-4 border-t border-border/50">
                {points.map((p) => (
                  <li key={p} className="flex items-center gap-2.5 text-sm text-foreground/90">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
