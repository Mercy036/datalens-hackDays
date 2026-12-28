"use client";

import {
  BarChart3,
  BookOpen,
  FlaskConical,
  Gauge,
  GitBranch,
  GitCommitHorizontal,
  Layers,
  LayoutDashboard,
  MessageSquare,
  Plug,
  Sigma,
  Workflow,
} from "lucide-react";
import { motion } from "framer-motion";

const features = [
  {
    icon: Workflow,
    title: "Visual SQL Studio",
    desc: "Drag tables onto a grid, connect column-level FK joins, edit clauses, or let AI build the entire query diagram.",
  },
  {
    icon: Layers,
    title: "Two-Stage AI Onboarding",
    desc: "Review & enrich AI database understanding (Stage 1) and configure dashboard goals (Stage 2) before anything generates.",
  },
  {
    icon: LayoutDashboard,
    title: "AI Dashboard Architect",
    desc: "12-tool agent builds tailored multi-section dashboards with global filters and per-chart Q&A.",
  },
  {
    icon: BookOpen,
    title: "Auto Data Dictionary",
    desc: "Searchable tables, columns, keys, indexes, and provenance badges distinguishing verified facts from AI inferences.",
  },
  {
    icon: MessageSquare,
    title: "Hybrid RAG Chat & Inline SQL",
    desc: "pgvector + BM25 + RRF retrieval with 1-hop FK expansion. Read-only SQL runs inline — raw rows never touch the LLM.",
  },
  {
    icon: Sigma,
    title: "Glossary & Metric Registry",
    desc: "Define approved business terms, synonyms, SQL formulas, and circular-dependency checks reused everywhere.",
  },
  {
    icon: Gauge,
    title: "SQL Performance Center",
    desc: "Analyze native PostgreSQL & MySQL EXPLAIN plans, spot sequential scans, and review index trade-offs.",
  },
  {
    icon: GitBranch,
    title: "Lineage & Impact Simulator",
    desc: "Interactive Neo4j-backed dependency graphs showing upstream/downstream blast radius before you change a column.",
  },
  {
    icon: GitCommitHorizontal,
    title: "Schema Change Center",
    desc: "Versioned snapshots detect added, modified, and removed tables, columns, constraints, and breaking changes.",
  },
  {
    icon: BarChart3,
    title: "Deterministic Quality Audits",
    desc: "Health score, structural grade, missing PKs, unindexed FKs, duplicate indexes, and PII flags — zero hallucinated issues.",
  },
  {
    icon: FlaskConical,
    title: "AI Evals & Team Governance",
    desc: "Real Text-to-SQL and RAG evaluation runs, workspace RBAC roles, doc comments, audit logs, and connection lifecycle controls.",
  },
  {
    icon: Plug,
    title: "Cursor & VS Code MCP",
    desc: "16 read-only MCP tools bringing schema inspection, SQL, quality audits, and Excel/CSV import into your IDE.",
  },
];

const FeaturesSection = () => (
  <section id="features" className="py-24 bg-white dark:bg-background">
    <div className="container mx-auto px-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="text-center mb-16"
      >
        <p className="text-primary text-xs font-semibold tracking-[0.2em] uppercase mb-4">
          Platform Capabilities
        </p>
        <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">
          One shared intelligence layer.
        </h2>
        <p className="text-muted-foreground max-w-lg mx-auto">
          From Visual SQL to semantic glossaries, EXPLAIN analysis to IDE integrations — every module reads the same verified metadata.
        </p>
      </motion.div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-px bg-border rounded-2xl overflow-hidden">
        {features.map((f, i) => (
          <motion.div
            key={f.title}
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.03 }}
            className="bg-card p-7 hover:bg-secondary/30 transition-colors group"
          >
            <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
              <f.icon className="w-4 h-4 text-primary" />
            </div>
            <h3 className="font-semibold mb-1.5">{f.title}</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">{f.desc}</p>
          </motion.div>
        ))}
      </div>
    </div>
  </section>
);

export default FeaturesSection;
