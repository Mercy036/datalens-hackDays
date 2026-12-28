"use client";

import { motion } from "framer-motion";
import {
  Database,
  FileCode2,
  FileSpreadsheet,
  Laptop,
  Network,
  Server,
  Snowflake,
  Sparkles,
} from "lucide-react";

const dbs = [
  { name: "PostgreSQL", icon: Database },
  { name: "MySQL", icon: Server },
  { name: "Snowflake", icon: Snowflake },
  { name: "Neo4j", icon: Network },
  { name: "pgvector RAG", icon: Sparkles },
  { name: "Local Bridge", icon: Laptop },
  { name: ".sql Upload", icon: FileCode2 },
  { name: "Excel / CSV", icon: FileSpreadsheet },
];

const TrustedBySection = () => (
  <section className="py-16 border-t border-border/50">
    <div className="container mx-auto px-6">
      <p className="text-center text-xs text-muted-foreground uppercase tracking-[0.2em] mb-8">
        Cloud, local &amp; schema-only sources
      </p>
      <div className="flex flex-wrap justify-center gap-x-8 gap-y-4 md:gap-x-12">
        {dbs.map((db, i) => (
          <motion.div
            key={db.name}
            initial={{ opacity: 0, y: 8 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.05 }}
            className="flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors"
          >
            <db.icon className="w-4 h-4 text-primary/75" />
            <span className="text-sm font-medium">{db.name}</span>
          </motion.div>
        ))}
      </div>
    </div>
  </section>
);

export default TrustedBySection;
