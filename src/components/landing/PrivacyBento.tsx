"use client";

import {
  ArrowRight,
  ArrowLeft,
  Monitor,
  Server,
  Bot,
  Database,
  Lock,
  FileCheck2,
  Ban,
  Check,
  ShieldAlert,
} from "lucide-react";

export default function PrivacyBento() {
  return (
    <section id="privacy" className="py-24 sm:py-28 border-b border-border bg-card/15">
      <div className="mx-auto max-w-7xl px-6 space-y-12">
        <div className="max-w-2xl space-y-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
            The Zero-Row Architecture
          </p>
          <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
            The AI plans the query. Your database answers it.
          </h2>
          <p className="text-base text-muted-foreground leading-relaxed">
            Teams stall between unclear schemas, SQL bottlenecks, and privacy risk. DataLens solves all three with a hard, server-enforced boundary before anything touches a model.
          </p>
        </div>

        {/* Asymmetric Bento Grid */}
        <div className="grid gap-px bg-border border border-border lg:grid-cols-12">
          {/* Top-Left (7 cols): Data-flow diagram */}
          <div className="lg:col-span-7 bg-background p-6 sm:p-8 flex flex-col justify-between gap-8">
            <div className="space-y-1">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
                Where your data goes — and where it stops
              </p>
              <h3 className="text-lg font-semibold tracking-tight">
                Live rows never cross into external AI providers
              </h3>
            </div>

            <div className="grid gap-4 sm:grid-cols-11 items-center text-xs">
              <div className="sm:col-span-3 border border-border bg-card p-4 space-y-1.5">
                <Monitor className="w-4 h-4 text-primary" />
                <p className="font-semibold text-foreground">Your browser</p>
                <p className="text-[11px] text-muted-foreground">Asks, filters & renders</p>
              </div>

              <div className="sm:col-span-1 flex sm:flex-col items-center justify-center gap-1 text-[10px] font-mono">
                <ArrowRight className="w-3.5 h-3.5 text-primary" />
                <ArrowLeft className="w-3.5 h-3.5 text-amber-500" />
              </div>

              <div className="sm:col-span-3 border border-primary/60 bg-primary/[0.06] p-4 space-y-1.5">
                <Server className="w-4 h-4 text-primary" />
                <p className="font-semibold text-foreground">DataLens server</p>
                <p className="text-[11px] text-muted-foreground">SQL checks + read-only exec</p>
              </div>

              <div className="sm:col-span-1 flex sm:flex-col items-center justify-center gap-1 text-[10px] font-mono">
                <ArrowRight className="w-3.5 h-3.5 text-primary" />
                <ArrowLeft className="w-3.5 h-3.5 text-amber-500" />
              </div>

              <div className="sm:col-span-3 space-y-2.5">
                <div className="border border-border bg-card p-3 flex items-center gap-2.5">
                  <Bot className="w-4 h-4 text-primary shrink-0" />
                  <div>
                    <p className="font-semibold leading-none">AI providers</p>
                    <p className="text-[10px] text-muted-foreground mt-1">Metadata only</p>
                  </div>
                </div>
                <div className="border border-border bg-card p-3 flex items-center gap-2.5">
                  <Database className="w-4 h-4 text-amber-500 shrink-0" />
                  <div>
                    <p className="font-semibold leading-none">Your database</p>
                    <p className="text-[10px] text-muted-foreground mt-1">Rows stay in memory</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[11.5px] font-mono text-muted-foreground pt-4 border-t border-border/70">
              <span>
                <span className="inline-block w-2 h-2 bg-primary mr-2" />
                Questions, metadata &amp; SQL
              </span>
              <span>
                <span className="inline-block w-2 h-2 bg-amber-500 mr-2" />
                Raw rows (browser ↔ DB only)
              </span>
            </div>
          </div>

          {/* Top-Right (5 cols): Redacted Rows Boundary */}
          <div className="lg:col-span-5 bg-card/70 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-primary font-mono text-[10.5px] uppercase tracking-[0.16em]">
                <ShieldAlert className="w-3.5 h-3.5" />
                assertNoRowLevelData()
              </div>
              <h3 className="text-lg font-semibold tracking-tight">
                What never leaves your perimeter
              </h3>
            </div>

            <div className="border border-border bg-background overflow-hidden">
              <div className="grid grid-cols-3 border-b border-border px-3.5 py-2 font-mono text-[10.5px] text-muted-foreground bg-card/60">
                <span>emp_no</span>
                <span>full_name</span>
                <span>salary</span>
              </div>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="grid grid-cols-3 gap-4 px-3.5 py-3 border-b last:border-0 border-border/50"
                >
                  <span className="h-3 w-12 bg-muted" />
                  <span className="h-3 w-20 bg-muted" />
                  <span className="h-3 w-14 bg-muted" />
                </div>
              ))}
            </div>

            <ul className="space-y-2 text-xs text-muted-foreground">
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <span>Schemas, PK/FK, comments &amp; glossary only in LLM prompts</span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <span>Zero rows embedded in <code className="font-mono text-[11px]">pgvector</code></span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <span>Credentials &amp; giant vector params scrubbed from logs and UI</span>
              </li>
            </ul>
          </div>

          {/* Bottom 3-column Security Strip */}
          {[
            {
              icon: Lock,
              title: "AES-256-GCM Credential Vault",
              desc: "Connection strings are encrypted at rest and decrypted only inside trusted server actions.",
            },
            {
              icon: FileCheck2,
              title: "Validated Read-Only SQL",
              desc: "Every generated query passes comment-aware keyword checks, read-only transactions, row limits, and timeouts.",
            },
            {
              icon: Ban,
              title: "SSRF Guards & Owner-Only Delete",
              desc: "Metadata/link-local hosts blocked, role checks enforced server-side, typed confirmation on delete.",
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div key={title} className="lg:col-span-4 bg-background p-6 space-y-2">
              <Icon className="w-4 h-4 text-primary" />
              <h4 className="text-sm font-semibold text-foreground">{title}</h4>
              <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
