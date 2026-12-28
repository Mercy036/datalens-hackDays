"use client";

import { Cable, ClipboardCheck, SlidersHorizontal, Sparkles } from "lucide-react";
import { motion } from "framer-motion";

const steps = [
  {
    icon: Cable,
    num: "01",
    title: "Connect",
    desc: "Link cloud SQL, local DBs via the outbound HTTPS Bridge, upload a .sql dump, or import Excel/CSV.",
  },
  {
    icon: ClipboardCheck,
    num: "02",
    title: "Review & Enrich",
    desc: "Stage 1 presents AI-inferred tables, rules & ambiguities. Edit, add business context, and approve.",
  },
  {
    icon: SlidersHorizontal,
    num: "03",
    title: "Configure Intent",
    desc: "Stage 2 captures your goals, audience, metrics & chart preferences before building your workspace.",
  },
  {
    icon: Sparkles,
    num: "04",
    title: "Query & Explore",
    desc: "Use Visual SQL, tailored AI dashboards, Hybrid RAG chat, EXPLAIN tuning, and MCP in your IDE.",
  },
];

const HowItWorksSection = () => (
  <section id="how-it-works" className="py-24 border-t border-border/50">
    <div className="container mx-auto px-6">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="text-center mb-16"
      >
        <p className="text-primary text-xs font-semibold tracking-[0.2em] uppercase mb-4">
          Guided Workflow
        </p>
        <h2 className="text-3xl md:text-4xl font-bold tracking-tight">
          Human-verified before AI acts.
        </h2>
      </motion.div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8 max-w-5xl mx-auto">
        {steps.map((s, i) => (
          <motion.div
            key={s.num}
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.1 }}
            className="text-center relative"
          >
            {i < steps.length - 1 && (
              <div className="hidden lg:block absolute top-6 left-[calc(50%+28px)] w-[calc(100%-56px)] h-px bg-border" />
            )}
            <div className="w-12 h-12 rounded-full border border-primary/30 bg-primary/10 flex items-center justify-center mx-auto mb-5 relative z-10">
              <s.icon className="w-5 h-5 text-primary" />
            </div>
            <p className="text-xs text-primary font-medium tracking-widest mb-2">{s.num}</p>
            <h3 className="text-lg font-semibold mb-2">{s.title}</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">{s.desc}</p>
          </motion.div>
        ))}
      </div>
    </div>
  </section>
);

export default HowItWorksSection;
