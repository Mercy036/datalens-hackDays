"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, Minus } from "lucide-react";

const FAQS = [
  {
    q: "How does the AI answer questions without seeing my raw rows?",
    a: "External AI models (Gemini, Groq, Mixedbread) receive only structural metadata — schemas, tables, columns, PK/FK constraints, DB comments, and approved glossary context. They return a validated read-only SQL blueprint, which executes server-side so raw rows flow straight to your browser. Ask-this-Chart sends only local summary stats (min, max, avg, sum, trend %, count).",
  },
  {
    q: "How do I connect a local MySQL or PostgreSQL database to a cloud deployment?",
    a: "Use the one-command outbound HTTPS Local Bridge in /connect. It reads metadata locally on your machine and pushes only schema syncs outbound — no port forwarding, no public IP exposure, and your database password stays on your laptop. You can also upload a .sql DDL file or Excel/CSV workbook.",
  },
  {
    q: "Can DataLens modify or delete data in my source database?",
    a: "No. Every AI-generated query, dashboard widget, Visual SQL run, and chat inline query passes comment/literal-aware read-only SQL validation, snapshot table checks, forced row limits, statement timeouts, and read-only transactions on PostgreSQL/MySQL.",
  },
  {
    q: "Do I need Redis or a separate vector database like Qdrant?",
    a: "No. Semantic embeddings (1024-dim Mixedbread) live directly inside PostgreSQL via pgvector with an HNSW cosine index, and repeat dashboard/context loads use a bounded per-user, per-connection local LRU cache with O(1) epoch invalidation.",
  },
  {
    q: "What happens if my database credentials were encrypted with a different key?",
    a: "Metadata pages (Data Dictionary, Glossary, Metrics, Lineage, Settings) stay fully accessible with a clear Reconnect banner so you never hit a confusing blank or unauthorized error.",
  },
  {
    q: "Does deleting a connection touch my actual database?",
    a: "Never for external databases. Deletion is owner-only, requires typing your connection name (or “delete my connection”) inside Settings, and removes only DataLens's stored metadata, snapshots, embeddings, saved dashboards, and any hosted CSV/Excel ds_* schema — leaving external SQL databases completely untouched.",
  },
];

export default function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="py-24 sm:py-28 border-b border-border bg-card/10">
      <div className="mx-auto max-w-7xl px-6">
        <div className="grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-3 lg:sticky lg:top-24 self-start">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
              FAQ
            </p>
            <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
              Questions engineers ask first.
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Straight answers on privacy boundaries, local databases, caching, and safety invariants.
            </p>
          </div>

          <div className="lg:col-span-8 divide-y divide-border border-y border-border">
            {FAQS.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left cursor-pointer group"
                  >
                    <span className="text-base font-medium text-foreground group-hover:text-primary transition-colors">
                      {item.q}
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center border border-border bg-card text-muted-foreground shrink-0">
                      {isOpen ? <Minus className="w-3.5 h-3.5 text-primary" /> : <Plus className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="overflow-hidden"
                      >
                        <p className="pb-5 pr-10 text-sm text-muted-foreground leading-relaxed">
                          {item.a}
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
