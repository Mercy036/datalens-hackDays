"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { BookOpen, Sigma, AlertCircle, CheckCircle2, ArrowUpRight } from "lucide-react";

const SAMPLE_TABLES = [
  {
    key: "employees.salary",
    domain: "Compensation",
    category: "transaction",
    confidence: 74,
    confidenceNote:
      "Low confidence: column `amount` lacks a DB comment specifying gross vs. net pay or currency unit.",
    desc: "Time-bounded employee compensation history where to_date = '9999-01-01' marks the active salary.",
    cols: [
      { name: "employee_id", type: "bigint", key: "FK", meaning: "References employees.employee.id" },
      { name: "amount", type: "bigint", key: "—", meaning: "Salary figure (verify currency & gross/net)" },
      { name: "from_date", type: "date", key: "PK", meaning: "Start of salary validity window" },
      { name: "to_date", type: "date", key: "—", meaning: "End of window ('9999-01-01' = active)" },
    ],
  },
  {
    key: "employees.department",
    domain: "Organization",
    category: "master",
    confidence: 96,
    confidenceNote: "High confidence: explicit PK constraint, clean naming, and referenced by 2 verified FKs.",
    desc: "Master list of organizational departments used for headcount, manager, and payroll breakdowns.",
    cols: [
      { name: "id", type: "char(4)", key: "PK", meaning: "Unique department identifier code" },
      { name: "dept_name", type: "varchar(40)", key: "UQ", meaning: "Display name (e.g. Sales, Finance)" },
    ],
  },
  {
    key: "employees.title",
    domain: "Human Resources",
    category: "event",
    confidence: 82,
    confidenceNote: "Moderate confidence: valid FK to employee, but role hierarchy rules are inferred.",
    desc: "Historical job title assignments tracking employee promotions and lateral moves over time.",
    cols: [
      { name: "employee_id", type: "bigint", key: "FK", meaning: "References employees.employee.id" },
      { name: "title", type: "varchar(50)", key: "PK", meaning: "Assigned job title string" },
      { name: "from_date", type: "date", key: "PK", meaning: "Effective date of role assignment" },
    ],
  },
];

const GLOSSARY_ROWS = [
  { term: "Revenue", status: "approved", def: "Recognized order value excluding cancelled & refunded rows." },
  { term: "Net Sales", status: "approved", def: "Gross order total minus discounts and returns (kept distinct from Revenue)." },
  { term: "Active Payroll", status: "user_confirmed", def: "SUM(salary.amount) filtered by to_date = '9999-01-01'." },
];

const METRIC_ROWS = [
  { name: "Total Active Payroll", formula: "SUM(amount) WHERE to_date = '9999-01-01'", deps: "employees.salary", status: "approved" },
  { name: "Average Salary", formula: "ROUND(AVG(amount), 2)", deps: "employees.salary", status: "approved" },
  { name: "Headcount by Dept", formula: "COUNT(DISTINCT de.employee_id)", deps: "department_employee", status: "draft" },
];

export default function SemanticLayerSection() {
  const [selectedKey, setSelectedKey] = useState(SAMPLE_TABLES[0].key);
  const current = SAMPLE_TABLES.find((t) => t.key === selectedKey) ?? SAMPLE_TABLES[0];
  const isLow = current.confidence < 85;

  return (
    <section id="semantics" className="py-24 sm:py-28 border-b border-border bg-card/10">
      <div className="mx-auto max-w-7xl px-6 space-y-12">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
              Semantic Intelligence &amp; Business Layer
            </p>
            <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
              Schemas know types. DataLens learns meaning.
            </h2>
          </div>
          <p className="text-sm text-muted-foreground max-w-sm leading-relaxed">
            Every table, column, glossary term, and KPI lives in one versioned contract — never silently conflating terms like <em className="text-foreground not-italic">Revenue</em> and <em className="text-foreground not-italic">Net Sales</em>.
          </p>
        </div>

        <div className="grid gap-px bg-border border border-border lg:grid-cols-12">
          {/* Left (7 cols): Interactive Data Dictionary & Confidence Explorer */}
          <div className="lg:col-span-7 bg-background flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 bg-card/50">
              <span className="inline-flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                <BookOpen className="w-3.5 h-3.5 text-primary" />
                Data Dictionary · Click a table to inspect
              </span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Fullscreen portal at /document
              </span>
            </div>

            {/* Table selector tabs */}
            <div className="flex flex-wrap border-b border-border bg-card/25">
              {SAMPLE_TABLES.map((t) => {
                const active = t.key === selectedKey;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setSelectedKey(t.key)}
                    className={`relative px-4 py-2.5 font-mono text-xs transition-colors cursor-pointer border-r border-border ${
                      active
                        ? "bg-background text-primary font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.key}
                    {active && <span className="absolute inset-x-0 bottom-0 h-[2px] bg-primary" />}
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={current.key}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="p-6 space-y-5 flex-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider border border-border bg-card px-2 py-0.5 text-foreground">
                      {current.domain}
                    </span>
                    <span className="font-mono text-[10.5px] uppercase tracking-wider border border-border bg-card px-2 py-0.5 text-muted-foreground">
                      {current.category}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold px-2.5 py-0.5 border tabular-nums ${
                      isLow
                        ? "border-amber-500/45 bg-amber-500/10 text-amber-500"
                        : "border-primary/45 bg-primary/10 text-primary"
                    }`}
                  >
                    {current.confidence}% confidence
                  </span>
                </div>

                <p className="text-sm text-foreground/90 leading-relaxed">{current.desc}</p>

                {/* Confidence Reason Banner */}
                <div
                  className={`flex items-start gap-2.5 border-l-2 px-3.5 py-2.5 text-xs ${
                    isLow
                      ? "border-amber-500 bg-amber-500/[0.06] text-amber-600 dark:text-amber-300"
                      : "border-primary bg-primary/[0.06] text-muted-foreground"
                  }`}
                >
                  {isLow ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  )}
                  <span>{current.confidenceNote}</span>
                </div>

                {/* Column table */}
                <div className="border border-border overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-card/60 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Column</th>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Key</th>
                        <th className="px-3 py-2">Business Meaning</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {current.cols.map((c) => (
                        <tr key={c.name} className="hover:bg-card/40">
                          <td className="px-3 py-2 font-mono text-foreground">{c.name}</td>
                          <td className="px-3 py-2 font-mono text-muted-foreground">{c.type}</td>
                          <td className="px-3 py-2 font-mono text-[10.5px] text-primary">{c.key}</td>
                          <td className="px-3 py-2 text-muted-foreground">{c.meaning}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Right (5 cols): Business Glossary + Metric Registry */}
          <div className="lg:col-span-5 bg-card/40 flex flex-col divide-y divide-border">
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-primary">
                  Business Glossary
                </p>
                <span className="font-mono text-[10px] text-muted-foreground">
                  Synonyms stay explicit
                </span>
              </div>
              <div className="divide-y divide-border/70 border-y border-border/70">
                {GLOSSARY_ROWS.map((g) => (
                  <div key={g.term} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">{g.term}</span>
                      <span className="font-mono text-[9.5px] uppercase tracking-wider text-primary">
                        {g.status.replace("_", " ")}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{g.def}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-6 space-y-4 flex-1">
              <div className="flex items-center justify-between">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-primary inline-flex items-center gap-1.5">
                  <Sigma className="w-3.5 h-3.5" />
                  Metric Registry
                </p>
                <span className="font-mono text-[10px] text-muted-foreground">
                  Cycle &amp; blast-radius checks
                </span>
              </div>
              <div className="space-y-2.5">
                {METRIC_ROWS.map((m) => (
                  <div key={m.name} className="border border-border bg-background/80 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">{m.name}</span>
                      <span
                        className={`font-mono text-[9.5px] uppercase px-1.5 py-0.5 border ${
                          m.status === "approved"
                            ? "border-primary/40 text-primary"
                            : "border-border text-muted-foreground"
                        }`}
                      >
                        {m.status}
                      </span>
                    </div>
                    <code className="block font-mono text-[10.5px] text-muted-foreground truncate">
                      {m.formula}
                    </code>
                    <p className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground/80">
                      <ArrowUpRight className="w-3 h-3 text-primary" />
                      depends on {m.deps}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
