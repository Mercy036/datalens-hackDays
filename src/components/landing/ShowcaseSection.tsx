"use client";

import {
  Gauge,
  BarChart3,
  LineChart,
  AreaChart,
  PieChart,
  ScatterChart,
  Radar,
  Activity,
  Table2,
  MousePointerClick,
  Wand2,
  Undo2,
  Download,
  MessageCircleQuestion,
  Bot,
  ArrowDown,
  ShieldCheck,
} from "lucide-react";

const INSIGHT_BREAKDOWN = [
  { label: "Relationships", count: 7, pct: 100 },
  { label: "Trends", count: 6, pct: 86 },
  { label: "Key metrics", count: 4, pct: 57 },
  { label: "Distributions", count: 3, pct: 43 },
  { label: "Record snapshots", count: 3, pct: 43 },
];

const CHART_TYPES = [
  { icon: Gauge, label: "KPI" },
  { icon: BarChart3, label: "Bar" },
  { icon: LineChart, label: "Line" },
  { icon: AreaChart, label: "Area" },
  { icon: PieChart, label: "Pie" },
  { icon: ScatterChart, label: "Scatter" },
  { icon: Radar, label: "Radar" },
  { icon: Activity, label: "Composed" },
  { icon: Table2, label: "Table" },
];

const STUDIO_FEATURES = [
  { icon: MousePointerClick, title: "Drag and drop", desc: "Tables, columns, and joins" },
  { icon: Wand2, title: "AI Diagram Builder", desc: "English to a ready diagram" },
  { icon: Undo2, title: "Undo and save", desc: "Reopen queries later" },
  { icon: Download, title: "Results", desc: "Charts and CSV export" },
];

const RETRIEVAL_STEPS = [
  { label: "Reciprocal Rank Fusion", desc: "Merges vector & keyword rankings", accent: false },
  { label: "1-hop foreign key expansion", desc: "Pulls in related joined tables", accent: false },
  { label: "Gemini 2.5 Flash", desc: "Streams the grounded answer", accent: true },
];

export default function ShowcaseSection() {
  return (
    <section id="showcase" className="py-20 sm:py-24 border-b border-border/60">
      <div className="mx-auto max-w-7xl px-6 space-y-20">
        {/* Part 1: 23 insights + 9 chart types (PDF Page 9) */}
        <div className="space-y-10">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              AI Dashboards
            </span>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
              23 insights from one sample database
            </h2>
            <p className="text-muted-foreground text-base">
              Real section counts on the sample employee database — with 5 live parameterized filters bound cleanly across matching widgets.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Horizontal bar chart */}
            <div className="lg:col-span-6 rounded-2xl border border-border/70 bg-card/60 p-6 space-y-5 flex flex-col justify-center">
              {INSIGHT_BREAKDOWN.map((row) => (
                <div key={row.label} className="grid grid-cols-12 items-center gap-3">
                  <span className="col-span-4 text-xs sm:text-sm text-foreground/90 font-medium truncate">
                    {row.label}
                  </span>
                  <div className="col-span-7 h-7 rounded-md bg-secondary/40 overflow-hidden">
                    <div
                      className="h-full rounded-r-md bg-emerald-500/85 transition-all"
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                  <span className="col-span-1 text-right text-sm font-semibold tabular-nums text-foreground">
                    {row.count}
                  </span>
                </div>
              ))}
            </div>

            {/* 9 chart types */}
            <div className="lg:col-span-6 space-y-4">
              <p className="text-sm font-semibold text-foreground">
                9 chart tools the AI Dashboard Architect can pick
              </p>
              <div className="grid grid-cols-3 gap-3">
                {CHART_TYPES.map(({ icon: Icon, label }) => (
                  <div
                    key={label}
                    className="rounded-xl border border-border/70 bg-card/60 p-4 flex flex-col items-center justify-center gap-2 hover:border-emerald-500/40 transition-colors"
                  >
                    <Icon className="w-5 h-5 text-emerald-500" />
                    <span className="text-xs font-medium text-foreground">{label}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/[0.06] px-4 py-3 flex items-center gap-3 text-xs sm:text-sm text-foreground/90">
                <MessageCircleQuestion className="w-4.5 h-4.5 text-emerald-500 shrink-0" />
                <span>
                  <strong>&ldquo;Ask this Chart&rdquo;:</strong> follow-up Q&amp;A on any widget using local aggregate stats only.
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Part 2: SQL Studio (PDF Page 10) */}
        <div id="sql-studio" className="space-y-10 pt-10 border-t border-border/50">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              SQL Studio
            </span>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
              Draw the query, or just describe it
            </h2>
            <p className="text-muted-foreground text-base">
              Visual FK joins, generated SQL, paginated results, and inline charts on one unified screen.
            </p>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Diagram illustration */}
            <div className="lg:col-span-7 rounded-2xl border border-border/70 bg-card/60 p-6 flex items-center justify-center relative overflow-hidden">
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-4 w-full">
                {[
                  {
                    name: "departments",
                    cols: ["dept_no (PK)", "dept_name"],
                  },
                  {
                    name: "dept_emp",
                    cols: ["emp_no (FK)", "dept_no (FK)", "from_date"],
                  },
                  {
                    name: "salaries",
                    cols: ["emp_no (FK)", "salary", "from_date"],
                  },
                ].map((tbl, idx) => (
                  <div
                    key={tbl.name}
                    className={`rounded-xl border border-emerald-500/45 bg-background/90 p-3.5 space-y-2 ${
                      idx === 1 ? "sm:translate-y-4" : idx === 2 ? "sm:-translate-y-2" : ""
                    }`}
                  >
                    <p className="text-xs font-semibold text-emerald-500 border-b border-border/60 pb-1.5">
                      {tbl.name}
                    </p>
                    <div className="space-y-1 font-mono text-[11px] text-foreground/85">
                      {tbl.cols.map((c) => (
                        <p key={c}>{c}</p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <span className="absolute bottom-3 left-4 text-[10px] text-muted-foreground/70">
                Visual FK Canvas illustration
              </span>
            </div>

            {/* Generated SQL panel */}
            <div className="lg:col-span-5 rounded-2xl border border-border/70 bg-card/60 p-6 flex flex-col justify-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Generated SQL
              </p>
              <pre className="rounded-xl border border-border/60 bg-background/85 p-4 font-mono text-xs leading-relaxed overflow-x-auto text-foreground/90">
                <code>
                  <span className="text-emerald-500 font-semibold">SELECT</span> d.dept_name,{"\n"}
                  {"  "}<span className="text-emerald-500 font-semibold">AVG</span>(s.salary) AS avg_salary{"\n"}
                  <span className="text-emerald-500 font-semibold">FROM</span> departments d{"\n"}
                  <span className="text-emerald-500 font-semibold">JOIN</span> dept_emp de{"\n"}
                  {"  "}<span className="text-emerald-500 font-semibold">ON</span> de.dept_no = d.dept_no{"\n"}
                  <span className="text-emerald-500 font-semibold">JOIN</span> salaries s{"\n"}
                  {"  "}<span className="text-emerald-500 font-semibold">ON</span> s.emp_no = de.emp_no{"\n"}
                  <span className="text-emerald-500 font-semibold">GROUP BY</span> d.dept_name{"\n"}
                  <span className="text-emerald-500 font-semibold">LIMIT</span> 100;
                </code>
              </pre>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {STUDIO_FEATURES.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="flex items-center gap-3 rounded-xl border border-border/70 bg-card/55 px-4 py-3.5"
              >
                <Icon className="w-4.5 h-4.5 text-emerald-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-foreground">{title}</p>
                  <p className="text-[11px] text-muted-foreground">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Part 3: RAG Chat (PDF Page 11) */}
        <div id="rag-chat" className="space-y-10 pt-10 border-t border-border/50">
          <div className="max-w-2xl space-y-3">
            <span className="inline-flex items-center rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              RAG Chat
            </span>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
              Ask a question, get an answer you can check
            </h2>
            <p className="text-muted-foreground text-base">
              Hybrid retrieval finds the right tables; validated SQL runs inline in read-only mode.
            </p>
          </div>

          <div className="grid gap-8 lg:grid-cols-12 items-center">
            {/* Chat mock */}
            <div className="lg:col-span-7 rounded-2xl border border-border/70 bg-card/60 p-6 space-y-4">
              <div className="flex justify-end">
                <div className="rounded-2xl rounded-tr-sm bg-emerald-500 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-950">
                  What is the average salary by department?
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-500 shrink-0">
                  <Bot className="w-4 h-4" />
                </span>
                <div className="flex-1 rounded-2xl rounded-tl-sm border border-border/70 bg-background/85 p-4 space-y-3">
                  <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed">
                    Join <code className="font-mono text-xs text-emerald-500">departments → dept_emp → salaries</code> and aggregate average salary per department.
                  </p>
                  <pre className="rounded-lg border border-border/60 bg-card p-3 font-mono text-[11px] overflow-x-auto text-foreground/90">
                    <code>
                      <span className="text-emerald-500 font-semibold">SELECT</span> d.dept_name, <span className="text-emerald-500 font-semibold">AVG</span>(s.salary){"\n"}
                      <span className="text-emerald-500 font-semibold">FROM</span> departments d <span className="text-emerald-500 font-semibold">JOIN</span> dept_emp de …{"\n"}
                      <span className="text-emerald-500 font-semibold">GROUP BY</span> d.dept_name;
                    </code>
                  </pre>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/45 bg-emerald-500/10 px-3 py-1 font-medium text-emerald-500">
                      <ShieldCheck className="w-3 h-3" />
                      Run read-only
                    </span>
                    <span className="text-muted-foreground">Results stream straight to your screen</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Retrieval pipeline */}
            <div className="lg:col-span-5 space-y-3">
              <p className="text-sm font-semibold text-foreground mb-2">
                How it finds the right context
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-border/70 bg-card/60 p-3.5 text-center">
                  <p className="text-xs font-semibold text-foreground">Vector search</p>
                  <p className="text-[11px] text-muted-foreground">pgvector HNSW</p>
                </div>
                <div className="rounded-xl border border-border/70 bg-card/60 p-3.5 text-center">
                  <p className="text-xs font-semibold text-foreground">BM25 search</p>
                  <p className="text-[11px] text-muted-foreground">Exact identifiers</p>
                </div>
              </div>
              {RETRIEVAL_STEPS.map((step) => (
                <div key={step.label} className="space-y-2">
                  <div className="flex justify-center">
                    <ArrowDown className="w-4 h-4 text-emerald-500/80" />
                  </div>
                  <div
                    className={`rounded-xl border px-4 py-3 text-center ${
                      step.accent
                        ? "border-emerald-500/45 bg-emerald-500/[0.08]"
                        : "border-border/70 bg-card/60"
                    }`}
                  >
                    <p className="text-xs font-semibold text-foreground">{step.label}</p>
                    <p className="text-[11px] text-muted-foreground">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
