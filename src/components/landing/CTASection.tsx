"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

const PLANS = [
  {
    name: "Starter",
    tag: "Free beta",
    desc: "Individuals exploring local, cloud, or uploaded schemas.",
    featured: false,
  },
  {
    name: "Team",
    tag: "Shared workspaces",
    desc: "Teams collaborating with roles, glossary, metrics & dept RBAC.",
    featured: true,
  },
  {
    name: "Enterprise",
    tag: "Custom deployment",
    desc: "Dedicated governance, VPC hosting & private DB access controls.",
    featured: false,
  },
];

export default function CTASection() {
  return (
    <section id="plans" className="py-24 sm:py-28">
      <div className="mx-auto max-w-7xl px-6 space-y-16">
        {/* Compact horizontal plans strip */}
        <div className="grid gap-px bg-border border border-border md:grid-cols-3">
          {PLANS.map((p) => (
            <div
              key={p.name}
              className={`p-7 space-y-2 ${
                p.featured ? "bg-primary/[0.06]" : "bg-background"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-lg font-semibold tracking-tight text-foreground">{p.name}</h3>
                <span className="font-mono text-[11px] text-primary">{p.tag}</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{p.desc}</p>
            </div>
          ))}
        </div>

        {/* Bold editorial closing CTA matching the original hero */}
        <div className="border-t border-border pt-14 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="space-y-4 max-w-2xl">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
              Start in under 2 minutes
            </p>
            <h2 className="font-serif text-4xl sm:text-6xl tracking-tight leading-[1.0] text-foreground">
              Connect a database.
              <span className="block text-primary">See it for yourself.</span>
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 font-sans text-xs font-semibold tracking-wider uppercase shrink-0">
            <Link
              href="/connect"
              className="inline-flex h-12 items-center justify-center gap-2 bg-primary px-8 text-primary-foreground border border-primary hover:bg-foreground hover:text-background hover:border-foreground transition-colors"
            >
              Connect Database
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/dashboard/visual-studio"
              className="inline-flex h-12 items-center justify-center px-7 border border-foreground text-foreground hover:bg-foreground hover:text-background transition-colors"
            >
              Try SQL Studio
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
