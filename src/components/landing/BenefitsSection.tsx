"use client";

import { CheckCircle2, Globe2, Lock, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";

const benefits = [
  {
    icon: ShieldCheck,
    title: "Zero-Row Privacy",
    desc: "AI only ever sees schema metadata and user-approved context — raw database rows never leave your network to an LLM.",
  },
  {
    icon: CheckCircle2,
    title: "Human-Verified AI",
    desc: "Every inferred description, domain, and join distinguishes verified facts from AI interpretations.",
  },
  {
    icon: Globe2,
    title: "Cloud & Local Hybrid",
    desc: "Connect Neon, RDS, or Snowflake directly — or scan local MySQL/Postgres with the zero-tunnel HTTPS Bridge or .sql upload.",
  },
  {
    icon: Lock,
    title: "Read-Only & Encrypted",
    desc: "Credentials encrypted at rest with AES-256-GCM, AST-validated read-only SQL, timeouts, and row limits enforced server-side.",
  },
];

const BenefitsSection = () => (
  <section className="py-24 border-t border-border/50 bg-slate-50 dark:bg-muted/20">
    <div className="container mx-auto px-6">
      <motion.h2
        initial={{ opacity: 0, y: 16 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="text-3xl md:text-4xl font-bold tracking-tight text-center mb-16"
      >
        Built for trust &amp; real databases.
      </motion.h2>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-8 max-w-5xl mx-auto">
        {benefits.map((b, i) => (
          <motion.div
            key={b.title}
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.08 }}
            className="text-center p-6 rounded-2xl border border-border/50 bg-card/50 hover:border-primary/25 transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <b.icon className="w-5 h-5 text-primary" />
            </div>
            <h3 className="font-semibold text-sm mb-1.5">{b.title}</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">{b.desc}</p>
          </motion.div>
        ))}
      </div>
    </div>
  </section>
);

export default BenefitsSection;
