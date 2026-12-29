"use client";

import { useState } from "react";
import { Plug, Copy, Check, Zap, ArrowRight, Layers, HardDrive } from "lucide-react";

const MCP_SNIPPET = `{
  "mcpServers": {
    "datalens": {
      "command": "node",
      "args": ["mcp-server/dist/index.js"],
      "env": { "DATALENS_CONNECTION_ID": "your-connection-id" }
    }
  }
}`;

const MCP_GROUPS = [
  { group: "Schema & Dictionary", count: 5, items: "list_tables, get_table_schema, search_dictionary…" },
  { group: "Glossary & Metrics", count: 4, items: "list_glossary, get_metrics, check_metric_deps…" },
  { group: "Lineage & Quality", count: 4, items: "get_lineage_graph, simulate_impact, quality_audit…" },
  { group: "Safe Read-Only SQL", count: 3, items: "validate_sql, explain_query, run_select_readonly" },
];

export default function McpAndCachingSection() {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section id="developers" className="py-24 sm:py-28 border-b border-border">
      <div className="mx-auto max-w-7xl px-6 space-y-12">
        <div className="max-w-2xl space-y-3">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-primary">
            For Developers &amp; Performance
          </p>
          <h2 className="font-serif text-4xl sm:text-5xl tracking-tight leading-[1.06] text-foreground">
            Plug into your IDE. Cache without Redis.
          </h2>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: MCP Server */}
          <div className="lg:col-span-6 border border-border bg-card/40 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary">
                  <Plug className="w-3.5 h-3.5" />
                  16 Read-Only MCP Tools
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  Cursor · VS Code · Antigravity
                </span>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Give your coding agent verified schema context, foreign keys, glossary rules, and safe read-only SQL checks right inside your editor.
              </p>

              <div className="divide-y divide-border/70 border-y border-border/70">
                {MCP_GROUPS.map((g) => (
                  <div key={g.group} className="py-2.5 flex items-baseline justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-foreground">{g.group}</span>
                      <p className="font-mono text-[10px] text-muted-foreground truncate mt-0.5">
                        {g.items}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] text-primary shrink-0">{g.count} tools</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-border bg-background overflow-hidden">
              <div className="flex items-center justify-between px-3.5 py-2 border-b border-border bg-card/50 text-[10.5px] font-mono text-muted-foreground">
                <span>mcp.json</span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 text-foreground hover:text-primary transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-primary" /> : <Copy className="w-3 h-3" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="p-4 font-mono text-[11px] leading-relaxed overflow-x-auto text-foreground/85">
                <code>{MCP_SNIPPET}</code>
              </pre>
            </div>
          </div>

          {/* Right: Per-User, Per-Connection Local Caching */}
          <div className="lg:col-span-6 border border-border bg-card/40 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary">
                  <Zap className="w-3.5 h-3.5" />
                  Zero-Redis Local Caching
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  O(1) epoch invalidation
                </span>
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Fast repeat loads without standing up external Redis infrastructure. Every entry is isolated strictly by workspace, user, and connection.
              </p>

              {/* Cache flow layers */}
              <div className="space-y-3 pt-2">
                {[
                  {
                    icon: Layers,
                    title: "Browser localStorage TTL",
                    meta: "120s TTL",
                    desc: "Instant sidebar & connection list hydration on repeat visits.",
                  },
                  {
                    icon: Zap,
                    title: "Server Bounded L1 LRU Cache",
                    meta: "500 entries · 180s widgets",
                    desc: "Hashes widget SQL + bound filter params; only cache misses touch your DB.",
                  },
                  {
                    icon: HardDrive,
                    title: "Pooled Read-Only Execution",
                    meta: "SET TRANSACTION READ ONLY",
                    desc: "Batches all dashboard widgets over one pooled connection with timeouts.",
                  },
                ].map(({ icon: Icon, title, meta, desc }, i) => (
                  <div key={title} className="space-y-2">
                    <div className="border border-border bg-background p-4 flex items-start gap-3.5">
                      <Icon className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-foreground">{title}</span>
                          <span className="font-mono text-[10px] text-primary">{meta}</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{desc}</p>
                      </div>
                    </div>
                    {i < 2 && (
                      <div className="flex justify-center">
                        <ArrowRight className="w-3.5 h-3.5 text-primary/70 rotate-90" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-border pt-4 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-muted-foreground">
              <span>key scope:</span>
              <code className="text-foreground break-all">
                dl:v2:w:&lt;ws&gt;:u:&lt;user&gt;:c:&lt;conn&gt;:&lt;hash&gt;
              </code>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
