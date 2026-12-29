"use client";

import { Check } from "lucide-react";

const GROUPS = [
  {
    index: "01",
    title: "For analysts & operators",
    desc: "Plain-English dashboards and answers, without waiting on SQL.",
    points: ["Describe goals in plain English", "Filter live across widgets", "Ask follow-up questions on any chart"],
  },
  {
    index: "02",
    title: "For data & engineering teams",
    desc: "Documentation, visual SQL, EXPLAIN, lineage, and evals in one workspace.",
    points: ["Shared glossary & Metric Registry", "FK lineage & impact blast radius", "Department RBAC & audit trail"],
  },
  {
    index: "03",
    title: "For security & leadership",
    desc: "Privacy-first architecture verified by automated tests and human review.",
    points: ["Zero raw rows sent to AI providers", "Human approval before workspace build", "AES-256-GCM encrypted credentials"],
  },
];

export default function AudienceIndex() {
  return (
    <section id="who" className="py-24 sm:py-28 border-b border-border bg-card/15">
      <div className="mx-auto max-w-7xl px-6 space-y-12">
        <div className="max-w-xl space-y-2">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
            Built for the whole table
          </p>
          <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
            One platform. Every role covered.
          </h2>
        </div>

        <div className="grid gap-10 md:grid-cols-3 border-t border-border pt-10">
          {GROUPS.map((g) => (
            <div key={g.index} className="space-y-5">
              <p className="font-mono text-xs text-primary">{g.index} /</p>
              <div className="space-y-2">
                <h3 className="text-xl font-semibold tracking-tight text-foreground">{g.title}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{g.desc}</p>
              </div>
              <ul className="space-y-2 pt-2">
                {g.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5 text-sm text-foreground/85">
                    <Check className="w-4 h-4 text-primary shrink-0 mt-0.5" />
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
