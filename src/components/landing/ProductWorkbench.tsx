"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  LayoutGrid,
  Workflow,
  MessageSquare,
  GitBranch,
  Gauge,
  BarChart3,
  LineChart,
  AreaChart,
  PieChart,
  ScatterChart,
  Radar,
  Activity,
  Table2,
  Sparkles,
  ShieldCheck,
  ArrowRight,
  Wand2,
  Undo2,
  Download,
  FlaskConical,
  History,
  AlertTriangle,
  Plug,
  Bot,
} from "lucide-react";

type TabId = "dashboards" | "sql" | "chat" | "governance";

const TABS: Array<{ id: TabId; label: string; icon: typeof LayoutGrid }> = [
  { id: "dashboards", label: "AI Dashboards", icon: LayoutGrid },
  { id: "sql", label: "SQL Studio", icon: Workflow },
  { id: "chat", label: "Hybrid RAG Chat", icon: MessageSquare },
  { id: "governance", label: "Governance & Team", icon: GitBranch },
];

const INSIGHT_ROWS = [
  { label: "Relationships", count: 7, pct: 100 },
  { label: "Trends & Time Series", count: 6, pct: 86 },
  { label: "Key Metrics", count: 4, pct: 57 },
  { label: "Distributions", count: 3, pct: 43 },
  { label: "Record Snapshots", count: 3, pct: 43 },
];

const CHART_TOOLS = [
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

export default function ProductWorkbench() {
  const [active, setActive] = useState<TabId>("dashboards");

  return (
    <section id="workbench" className="py-24 sm:py-28 border-b border-border">
      {/* Keep #showcase anchor compatible with HeroSection's "See Features" button */}
      <span id="showcase" className="sr-only" aria-hidden="true" />

      <div className="mx-auto max-w-7xl px-6 space-y-10">
        {/* Editorial Heading + Tab Rail */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
              One shared intelligence layer
            </p>
            <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
              Every answer, built from the same approved schema.
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Product workspace modules"
            className="inline-flex flex-wrap gap-1 border border-border bg-card/50 p-1 rounded-none self-start lg:self-auto"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isSelected = active === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={isSelected}
                  onClick={() => setActive(tab.id)}
                  className={`relative inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? "text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="landing-workbench-tab"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      className="absolute inset-0 bg-primary"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5" />
                  <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Single Crisp Interactive Stage */}
        <div className="border border-border bg-card/40 overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-5 py-2.5 bg-background/60 text-[11px] font-mono text-muted-foreground">
            <span>
              datalens://workspace/{active === "dashboards" ? "dashboard" : active === "sql" ? "visual-studio" : active === "chat" ? "chat-rag" : "team-governance"}
            </span>
            <span className="inline-flex items-center gap-1.5 text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Zero-Row Privacy Mode
            </span>
          </div>

          <AnimatePresence mode="wait">
            {active === "dashboards" && (
              <motion.div
                key="dashboards"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border"
              >
                <div className="lg:col-span-7 p-6 sm:p-8 space-y-6">
                  <div className="space-y-1.5">
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
                      Sample employee database · 23 insights · 5 live filters
                    </p>
                    <h3 className="text-xl font-semibold tracking-tight">
                      Unrestricted discovery across your schema
                    </h3>
                    <p className="text-sm text-muted-foreground max-w-xl">
                      Global filters auto-bind to real SQL aliases across every widget with <code className="font-mono text-xs text-foreground">$1 / ?</code> parameterization — and a floating green <strong className="text-foreground">AI Architect</strong> button lets you rebuild or combine tables anytime.
                    </p>
                  </div>

                  <div className="space-y-3.5 pt-2">
                    {INSIGHT_ROWS.map((row) => (
                      <div key={row.label} className="grid grid-cols-12 items-center gap-3">
                        <span className="col-span-5 sm:col-span-4 text-xs text-foreground/85 truncate">
                          {row.label}
                        </span>
                        <div className="col-span-6 sm:col-span-7 h-2 bg-secondary overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${row.pct}%` }}
                            transition={{ duration: 0.45, ease: "easeOut" }}
                            className="h-full bg-primary"
                          />
                        </div>
                        <span className="col-span-1 text-right font-mono text-xs font-semibold tabular-nums">
                          {row.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 p-6 sm:p-8 bg-background/40 flex flex-col justify-between gap-6">
                  <div className="space-y-3">
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
                      9 native chart tools
                    </p>
                    <div className="grid grid-cols-3 gap-px bg-border border border-border">
                      {CHART_TOOLS.map(({ icon: Icon, label }) => (
                        <div
                          key={label}
                          className="bg-card px-3 py-3.5 flex flex-col items-center gap-1.5 text-center"
                        >
                          <Icon className="w-4 h-4 text-primary" />
                          <span className="text-[11px] font-medium text-foreground/90">{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-start gap-3 border-l-2 border-primary pl-4 py-1">
                    <Sparkles className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      <strong className="text-foreground">Ask this Chart:</strong> interrogate any single widget using strictly local summary stats (<code className="font-mono text-[11px]">min / max / avg / trend %</code>).
                    </p>
                  </div>
                </div>
              </motion.div>
            )}

            {active === "sql" && (
              <motion.div
                key="sql"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border"
              >
                <div className="lg:col-span-7 p-6 sm:p-8 space-y-6 bg-[linear-gradient(to_right,rgba(128,128,128,0.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(128,128,128,0.06)_1px,transparent_1px)] bg-[size:28px_28px]">
                  <div className="space-y-1">
                    <h3 className="text-xl font-semibold tracking-tight">
                      Draw the query, or just describe it.
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      Drag tables onto a blueprint canvas, connect FK handles, or let AI build the diagram from plain English.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-3 items-center gap-3 pt-2">
                    {[
                      { name: "departments", cols: ["PK  dept_no", "    dept_name"] },
                      { name: "dept_emp", cols: ["FK  emp_no", "FK  dept_no", "    from_date"] },
                      { name: "salaries", cols: ["FK  emp_no", "    salary", "    from_date"] },
                    ].map((t, i) => (
                      <div
                        key={t.name}
                        className={`border border-border bg-card shadow-sm ${
                          i === 1 ? "sm:translate-y-4 border-primary/60" : ""
                        }`}
                      >
                        <div className="border-b border-border px-3 py-1.5 font-mono text-[11px] font-semibold text-primary">
                          {t.name}
                        </div>
                        <div className="p-3 space-y-1 font-mono text-[10.5px] text-muted-foreground whitespace-pre">
                          {t.cols.map((c) => (
                            <p key={c}>{c}</p>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-5 pt-4 text-xs text-muted-foreground">
                    {[
                      { icon: Wand2, text: "AI Diagram Builder" },
                      { icon: Undo2, text: "Undo / Redo & Save" },
                      { icon: Download, text: "Paginated Results & CSV" },
                    ].map(({ icon: Icon, text }) => (
                      <span key={text} className="inline-flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 text-primary" />
                        {text}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 p-6 sm:p-8 bg-background/50 flex flex-col justify-center space-y-3">
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
                    Live generated SQL (read-only)
                  </p>
                  <pre className="border border-border bg-card p-5 font-mono text-xs leading-relaxed overflow-x-auto text-foreground/90">
                    <code>
                      <span className="text-primary font-semibold">SELECT</span> d.dept_name,{"\n"}
                      {"  "}<span className="text-primary font-semibold">AVG</span>(s.salary) <span className="text-muted-foreground">AS</span> avg_salary{"\n"}
                      <span className="text-primary font-semibold">FROM</span> departments d{"\n"}
                      <span className="text-primary font-semibold">JOIN</span> dept_emp de{"\n"}
                      {"  "}<span className="text-primary font-semibold">ON</span> de.dept_no = d.dept_no{"\n"}
                      <span className="text-primary font-semibold">JOIN</span> salaries s{"\n"}
                      {"  "}<span className="text-primary font-semibold">ON</span> s.emp_no = de.emp_no{"\n"}
                      <span className="text-primary font-semibold">GROUP BY</span> d.dept_name{"\n"}
                      <span className="text-primary font-semibold">LIMIT</span> 100;
                    </code>
                  </pre>
                  <p className="text-[11px] text-muted-foreground">
                    Bidirectional sync with an honest SQL-Only Mode fallback for complex CTEs.
                  </p>
                </div>
              </motion.div>
            )}

            {active === "chat" && (
              <motion.div
                key="chat"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border"
              >
                <div className="lg:col-span-7 p-6 sm:p-8 space-y-5">
                  <div className="flex justify-end">
                    <div className="bg-primary text-primary-foreground px-4 py-2.5 text-sm font-medium">
                      What is the average salary by department?
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 items-center justify-center border border-border bg-background text-primary shrink-0">
                      <Bot className="w-4 h-4" />
                    </span>
                    <div className="flex-1 border border-border bg-background/70 p-4 space-y-3">
                      <p className="text-sm text-foreground/90">
                        Join <code className="font-mono text-xs text-primary">departments → dept_emp → salaries</code> and group by department name.
                      </p>
                      <pre className="border border-border bg-card p-3 font-mono text-[11px] overflow-x-auto text-foreground/90">
                        <code>
                          <span className="text-primary font-semibold">SELECT</span> d.dept_name, <span className="text-primary font-semibold">AVG</span>(s.salary){"\n"}
                          <span className="text-primary font-semibold">FROM</span> departments d <span className="text-primary font-semibold">JOIN</span> dept_emp de …{"\n"}
                          <span className="text-primary font-semibold">GROUP BY</span> d.dept_name;
                        </code>
                      </pre>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="inline-flex items-center gap-1.5 border border-primary/50 bg-primary/10 px-2.5 py-1 text-primary font-medium">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Run inline read-only
                        </span>
                        <span className="text-muted-foreground">
                          Rows render straight in your browser — never sent back to the model.
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 p-6 sm:p-8 bg-background/40 space-y-4">
                  <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
                    4-stage hybrid retrieval pipeline
                  </p>
                  <div className="divide-y divide-border border border-border bg-card">
                    {[
                      { num: "01", title: "pgvector HNSW + BM25", desc: "1024-dim semantic vectors + exact identifiers" },
                      { num: "02", title: "Reciprocal Rank Fusion", desc: "Merges both rankings deterministically" },
                      { num: "03", title: "1-hop FK Expansion", desc: "Pulls in connected tables & glossary terms" },
                      { num: "04", title: "Gemini 2.5 Flash", desc: "Streams grounded answers & validated SQL" },
                    ].map((s) => (
                      <div key={s.num} className="flex items-start gap-3.5 px-4 py-3.5">
                        <span className="font-mono text-[11px] font-semibold text-primary mt-0.5">
                          {s.num}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-foreground">{s.title}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{s.desc}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {active === "governance" && (
              <motion.div
                key="governance"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.2 }}
                className="grid lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border"
              >
                <div className="lg:col-span-7 p-6 sm:p-8 grid sm:grid-cols-2 gap-x-6 gap-y-5">
                  {[
                    { icon: GitBranch, title: "Lineage Explorer", desc: "Interactive ER & dependency graph" },
                    { icon: ShieldCheck, title: "Quality Audit", desc: "Deterministic health scores & findings" },
                    { icon: Gauge, title: "EXPLAIN Performance", desc: "Native Postgres & MySQL plan analysis" },
                    { icon: History, title: "Schema Changes", desc: "Versioned snapshots & structural diffs" },
                    { icon: AlertTriangle, title: "Impact Simulator", desc: "Trace downstream blast radius before edits" },
                    { icon: FlaskConical, title: "AI Evaluations", desc: "Automated Text-to-SQL & RAG suites" },
                  ].map(({ icon: Icon, title, desc }) => (
                    <div key={title} className="flex items-start gap-3">
                      <Icon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-foreground">{title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="lg:col-span-5 p-6 sm:p-8 bg-background/40 flex flex-col justify-between gap-6">
                  <div className="space-y-3">
                    <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-muted-foreground">
                      Blast-radius preview
                    </p>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                      <span className="border border-primary/60 bg-primary/10 px-2.5 py-1.5 text-primary font-semibold">
                        salaries
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <div className="space-y-1.5 text-center">
                        <div className="border border-border bg-card px-2.5 py-1">avg_salary</div>
                        <div className="border border-border bg-card px-2.5 py-1">payroll_view</div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="border border-border bg-card px-2.5 py-1.5 text-foreground font-medium">
                        HR Dash
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-border">
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px]">
                      {["Owner", "Admin", "Editor", "Analyst", "Viewer"].map((r) => (
                        <span key={r} className="border border-border bg-card px-2 py-0.5 text-foreground/85">
                          {r}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-2">
                      <Plug className="w-3.5 h-3.5 text-primary shrink-0" />
                      Drag-and-drop Department RBAC Board + <strong className="text-foreground">16 read-only MCP tools</strong>.
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
