"use client";

import { use, useEffect, useState } from "react";
import DashboardLayout from "@/src/components/dashboard/DashboardLayout";
import { getIntegrationsStatusAction } from "@/src/actions/intelligence";
import { Button } from "@/src/components/ui/button";
import {
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Plug,
  ShieldCheck,
  XCircle,
} from "lucide-react";

const MCP_TOOLS = [
  { name: "inspect_database", desc: "Return schemas, table counts, dialect, and scan metadata" },
  { name: "list_schemas", desc: "List available namespaces/schemas" },
  { name: "list_tables", desc: "List tables and views with row estimates" },
  { name: "describe_table", desc: "Inspect columns, types, PK/FK constraints, and indexes" },
  { name: "get_column_details", desc: "Retrieve semantic type, nullability, default, and provenance" },
  { name: "get_relationships", desc: "Traverse foreign key dependencies between tables" },
  { name: "search_database_knowledge", desc: "Hybrid RAG search over metadata documentation" },
  { name: "ask_database_question", desc: "Zero-row natural language Q&A over schema knowledge" },
  { name: "generate_sql", desc: "Generate validated read-only SQL from plain English" },
  { name: "validate_sql", desc: "Check SQL syntax, table existence, and read-only safety" },
  { name: "execute_readonly_query", desc: "Run authorized read-only queries with row/timeout limits" },
  { name: "analyze_database_quality", desc: "Run deterministic structural quality checks" },
];

const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "datalens": {
      "command": "node",
      "args": ["vscode-extension/mcp-server/dist/index.js"],
      "env": {
        "DATALENS_DATABASE_URL": "postgresql://USER:PASSWORD@HOST:5432/DATABASE"
      }
    }
  }
}`;

export default function IntegrationsPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = use(params);
  const decodedId = decodeURIComponent(connectionId);

  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getIntegrationsStatusAction>>["data"]>(undefined);

  useEffect(() => {
    getIntegrationsStatusAction(decodedId).then((res) => {
      if (res.success) setStatus(res.data);
      setLoading(false);
    });
  }, [decodedId]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(MCP_CONFIG_SNIPPET);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">MCP &amp; Integrations</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Live provider status, Zero-Row Privacy boundaries, and Cursor / VS Code MCP setup. Zero credentials are ever exposed here.
          </p>
        </div>

        {loading ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {/* Provider Health */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {(status?.providers ?? []).map((p) => (
                <div
                  key={p.name}
                  className="rounded-xl border border-border/70 bg-card/60 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{p.name}</span>
                    {p.configured ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" /> Configured
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-secondary text-muted-foreground">
                        <XCircle className="w-3 h-3" /> Missing Env
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{p.purpose}</p>
                  <p className="text-[11px] font-mono text-foreground/75">{p.notes}</p>
                </div>
              ))}
            </div>

            {/* MCP Setup Snippet */}
            <div className="rounded-xl border border-border/70 bg-card/60 p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Plug className="w-4 h-4 text-muted-foreground" />
                  <h2 className="text-sm font-semibold">Cursor / VS Code MCP Configuration</h2>
                </div>
                <Button variant="outline" size="sm" onClick={handleCopy} className="h-8 gap-1.5 rounded-lg text-xs">
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? "Copied" : "Copy JSON"}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Build once with <code className="font-mono text-[11px] bg-secondary px-1.5 py-0.5 rounded">cd vscode-extension/mcp-server &amp;&amp; npm install &amp;&amp; npm run build</code>, then add this to <code className="font-mono text-[11px] bg-secondary px-1.5 py-0.5 rounded">.cursor/mcp.json</code> (replace placeholders locally).
              </p>
              <pre className="rounded-lg border border-border/60 bg-background/80 p-3.5 text-[11px] font-mono overflow-x-auto leading-relaxed">
                {MCP_CONFIG_SNIPPET}
              </pre>
            </div>

            {/* MCP Tool Catalog */}
            <div className="rounded-xl border border-border/70 bg-card/60 overflow-hidden">
              <div className="px-4 py-3 border-b border-border/60 flex items-center justify-between">
                <h2 className="text-sm font-semibold">MCP Tool Surface</h2>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {MCP_TOOLS.length} tools
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px md:bg-border/40">
                {MCP_TOOLS.map((t) => (
                  <div key={t.name} className="bg-card px-4 py-3 space-y-0.5">
                    <p className="text-xs font-mono font-semibold text-foreground">{t.name}</p>
                    <p className="text-[11px] text-muted-foreground">{t.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Zero-Row Privacy Disclosure Policy */}
            {status?.privacyPolicy && (
              <div className="rounded-xl border border-border/70 bg-card/60 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <h2 className="text-sm font-semibold">External Provider Privacy Boundary</h2>
                </div>
                <p className="text-xs text-muted-foreground">
                  Enforced server-side by <code className="font-mono text-[11px] bg-secondary px-1 py-0.5 rounded">assertNoRowLevelData()</code>. Uses deterministic small-group suppression (not formal differential privacy).
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  {Object.entries(status.privacyPolicy).map(([provider, rules]) => (
                    <div key={provider} className="rounded-lg border border-border/60 bg-background/60 p-3 space-y-2">
                      <p className="font-semibold uppercase text-[11px] tracking-wider">{provider}</p>
                      <div className="space-y-1">
                        <p className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Permitted</p>
                        <ul className="list-disc list-inside text-[11px] text-muted-foreground space-y-0.5">
                          {rules.permitted.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="space-y-1">
                        <p className="text-[10px] font-medium text-rose-600 dark:text-rose-400">Prohibited</p>
                        <ul className="list-disc list-inside text-[11px] text-muted-foreground space-y-0.5">
                          {rules.prohibited.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
