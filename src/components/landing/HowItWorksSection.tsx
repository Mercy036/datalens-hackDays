"use client";

import {
  Plug,
  ScanSearch,
  UserCheck,
  Target,
  Sparkles,
  Cloud,
  Server,
  FileCode2,
  Sheet,
  Database,
  Terminal,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";

const STEPS = [
  {
    num: "1. Connect",
    desc: "Credentials, URI, local bridge, or file",
    icon: Plug,
    highlight: false,
    tag: null,
  },
  {
    num: "2. Scan",
    desc: "Tables, columns, keys, and indexes only",
    icon: ScanSearch,
    highlight: false,
    tag: null,
  },
  {
    num: "3. Review",
    desc: "Edit meanings, confidence gaps & rules",
    icon: UserCheck,
    highlight: true,
    tag: "STAGE 1: your approval",
  },
  {
    num: "4. Set intent",
    desc: "Goals, audience, dept RBAC & chart types",
    icon: Target,
    highlight: true,
    tag: "STAGE 2: your goals",
  },
  {
    num: "5. Explore",
    desc: "Tailored dashboard, SQL Studio & chat",
    icon: Sparkles,
    highlight: false,
    tag: null,
  },
];

const CONNECTORS = [
  {
    icon: Cloud,
    title: "Cloud SQL",
    desc: "Neon, Supabase, RDS, and Snowflake with automatic SSL detection.",
  },
  {
    icon: Server,
    title: "Local SQL",
    desc: "localhost, Docker, or LAN via credentials or a one-command bridge.",
  },
  {
    icon: FileCode2,
    title: "Schema only",
    desc: "Upload a .sql DDL file. No live database or tunnel required.",
  },
  {
    icon: Sheet,
    title: "Spreadsheets",
    desc: "Multi-table Excel & CSV import with automatic PK/FK inference.",
  },
];

export default function HowItWorksSection() {
  return (
    <section id="how-it-works" className="py-20 sm:py-24 border-b border-border/60">
      <div className="mx-auto max-w-7xl px-6 space-y-16">
        {/* Part A: 5-step Guided Onboarding */}
        <div className="space-y-10">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              How It Works
            </span>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
              You approve the AI&apos;s understanding first
            </h2>
            <p className="text-muted-foreground text-base">
              No generic dashboard appears the moment you connect. Both review stages stream live progress via SSE.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map(({ num, desc, icon: Icon, highlight, tag }) => (
              <div key={num} className="flex flex-col items-center gap-3">
                <span
                  className={`flex h-12 w-12 items-center justify-center rounded-full border ${
                    highlight
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-500"
                      : "border-emerald-500/35 bg-emerald-500/[0.06] text-emerald-500"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <div
                  className={`w-full flex-1 rounded-2xl border p-4 text-center space-y-1.5 ${
                    highlight
                      ? "border-emerald-500/45 bg-emerald-500/[0.07]"
                      : "border-border/70 bg-card/55"
                  }`}
                >
                  <p className="text-sm font-semibold text-foreground">{num}</p>
                  <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
                </div>
                {tag ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    {tag}
                  </span>
                ) : (
                  <span className="h-[22px]" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>

          <p className="text-center text-sm font-medium text-emerald-600 dark:text-emerald-400">
            Nothing is built from the AI&apos;s guesses until you approve them.
          </p>
        </div>

        {/* Part B: Connectors & Local Bridge */}
        <div className="space-y-6 pt-6 border-t border-border/50">
          <div className="max-w-2xl space-y-2">
            <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Connect
            </span>
            <h3 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
              Meets your database where it lives
            </h3>
            <p className="text-sm text-muted-foreground">
              Cloud, laptop, schema file, or spreadsheet — with source-scoped inputs and duplicate connection detection.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CONNECTORS.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-2xl border border-border/70 bg-card/55 p-5 space-y-3"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-500">
                  <Icon className="w-4 h-4" />
                </span>
                <div className="space-y-1">
                  <h4 className="text-sm font-semibold text-foreground">{title}</h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">{desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Local Bridge flow */}
          <div className="rounded-2xl border border-border/70 bg-card/55 p-6">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 mb-5">
              Local Bridge
            </p>
            <div className="grid items-center gap-4 md:grid-cols-5">
              <div className="flex flex-col items-center text-center gap-1.5">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-500">
                  <Database className="w-5 h-5" />
                </span>
                <p className="text-sm font-semibold">Your database</p>
                <p className="text-xs text-muted-foreground">Stays on your network</p>
              </div>

              <div className="hidden md:flex flex-col items-center gap-1">
                <span className="text-[11px] text-muted-foreground">reads locally</span>
                <div className="flex items-center w-full">
                  <ArrowLeft className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <div className="h-[2px] flex-1 bg-emerald-500/70" />
                </div>
              </div>

              <div className="flex flex-col items-center text-center gap-1.5">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-500">
                  <Terminal className="w-5 h-5" />
                </span>
                <p className="text-sm font-semibold">Bridge script</p>
                <p className="text-xs text-muted-foreground">Runs on your machine</p>
              </div>

              <div className="hidden md:flex flex-col items-center gap-1">
                <span className="text-[11px] text-muted-foreground">outbound HTTPS only</span>
                <div className="flex items-center w-full">
                  <div className="h-[2px] flex-1 bg-emerald-500/70" />
                  <ArrowRight className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                </div>
              </div>

              <div className="flex flex-col items-center text-center gap-1.5">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-500">
                  <Cloud className="w-5 h-5" />
                </span>
                <p className="text-sm font-semibold">DataLens</p>
                <p className="text-xs text-muted-foreground">Receives schema sync</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
