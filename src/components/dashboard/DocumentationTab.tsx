"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  Loader2,
  Lock,
  Search,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import NextLink from "next/link";
import { toast } from "sonner";
import { getSchemaDocumentation } from "@/src/actions/db";
import { getOrGenerateBusinessReport } from "@/src/actions/rag";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/src/components/ui/dropdown-menu";
import { StructuredDictionaryView } from "./StructuredDictionaryView";
import { MarkdownDocRenderer } from "./MarkdownDocRenderer";
import { ActionTooltip, InfoTip } from "@/src/components/ui/info-tip";

type DocSection = "dictionary" | "overview" | "quality" | "markdown";

export function DocumentationTab({
  connectionId,
  userId,
}: {
  connectionId: string;
  userId: string;
}) {
  const [section, setSection] = useState<DocSection>("dictionary");
  const [docs, setDocs] = useState<{ tableName: string; content: string }[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [qualityFilter, setQualityFilter] = useState<"all" | "critical" | "warning">("all");
  const [selectedMdTable, setSelectedMdTable] = useState<string | null>(null);
  const [mdSearch, setMdSearch] = useState("");

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setError(null);
      try {
        const [docsRes, reportRes] = await Promise.all([
          getSchemaDocumentation(connectionId, userId),
          getOrGenerateBusinessReport(connectionId, userId),
        ]);
        if (docsRes.success && docsRes.data) {
          const tableDocs = (docsRes.data as { tableName: string; content: string }[]).filter(
            (d) => d.tableName !== "__business_report__"
          );
          setDocs(tableDocs);
          if (tableDocs.length > 0) setSelectedMdTable(tableDocs[0].tableName);
        } else if (!reportRes.success) {
          setError(docsRes.error || "Failed to load documentation.");
        }
        if (reportRes.success && reportRes.data) {
          setReport(reportRes.data);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "An unexpected error occurred.");
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [connectionId, userId]);

  const criticalCount = useMemo(
    () => (report?.qualityIssues ?? []).filter((q: any) => q.severity === "critical").length,
    [report]
  );
  const warningCount = useMemo(
    () => (report?.qualityIssues ?? []).filter((q: any) => q.severity === "warning").length,
    [report]
  );
  const filteredIssues = useMemo(() => {
    const list: any[] = report?.qualityIssues ?? [];
    if (qualityFilter === "all") return list;
    return list.filter((i) => i.severity === qualityFilter);
  }, [report, qualityFilter]);

  const filteredMdDocs = useMemo(() => {
    const q = mdSearch.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter((d) => d.tableName.toLowerCase().includes(q));
  }, [docs, mdSearch]);
  const activeMdDoc = useMemo(
    () => docs.find((d) => d.tableName === selectedMdTable) ?? filteredMdDocs[0] ?? null,
    [docs, selectedMdTable, filteredMdDocs]
  );

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportDictMd = () =>
    downloadBlob(
      docs.map((doc) => doc.content).join("\n\n---\n\n"),
      `data_dictionary_${connectionId.slice(0, 8)}.md`,
      "text/markdown"
    );

  const exportDictJson = () =>
    downloadBlob(
      JSON.stringify(docs, null, 2),
      `data_dictionary_${connectionId.slice(0, 8)}.json`,
      "application/json"
    );

  const exportReportMd = () => {
    if (!report) return;
    let md = `# Executive Report — ${report.domain}\n\n${report.overview}\n\n`;
    md += `## Key Findings\n` + (report.keyFindings ?? []).map((f: string) => `- ${f}`).join("\n") + "\n\n";
    md += `## Recommendations\n` + (report.recommendations ?? []).map((r: string) => `- ${r}`).join("\n") + "\n\n";
    md += `## Data Governance\n${report.dataGovernance}\n\n---\n\n`;
    md += docs.map((doc) => doc.content).join("\n\n---\n\n");
    downloadBlob(md, `business_report_${connectionId.slice(0, 8)}.md`, "text/markdown");
  };

  const exportReportJson = () => {
    if (!report) return;
    downloadBlob(
      JSON.stringify({ report, dictionary: docs }, null, 2),
      `business_report_${connectionId.slice(0, 8)}.json`,
      "application/json"
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-28 rounded-2xl border border-border/50 bg-card/40 text-sm text-muted-foreground gap-2.5">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
        Loading documentation…
      </div>
    );
  }

  if (error && docs.length === 0 && !report) {
    return (
      <div className="rounded-2xl border border-destructive/20 bg-destructive/5 py-16 px-6 text-center text-destructive space-y-2">
        <FileText className="w-8 h-8 mx-auto opacity-60" />
        <p className="text-sm font-semibold">{error}</p>
        <p className="text-xs opacity-80">Run SYNC ALL above to generate documentation for this database.</p>
      </div>
    );
  }

  const healthScore = Math.max(0, Math.min(100, Number(report?.healthScore ?? 0)));
  const ringR = 26;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC - (healthScore / 100) * ringC;

  const segments: Array<{ id: DocSection; label: string; desc: string; count?: number }> = [
    { id: "dictionary", label: "Dictionary", desc: "Interactive 3-pane table and column dictionary with editing & provenance" },
    { id: "overview", label: "Overview", desc: "Executive summary, key findings, recommendations, and health ring" },
    { id: "quality", label: "Quality", desc: "Deterministic structural quality checks grounded in metadata", count: report?.qualityIssues?.length || undefined },
    { id: "markdown", label: "Markdown", desc: "Clean single-table Markdown reference reader", count: docs.length || undefined },
  ];

  return (
    <div className="space-y-5 pb-16">
      {/* ── Sleek Apple-Style Unified Toolbar ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        {/* Segmented Control */}
        <div
          role="tablist"
          className="inline-flex items-center p-1 rounded-xl bg-muted/60 border border-border/50 self-start"
        >
          {segments.map((seg) => {
            const active = section === seg.id;
            return (
              <ActionTooltip key={seg.id} label={seg.desc} side="bottom">
                <button
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setSection(seg.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    active
                      ? "bg-background text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.08)] ring-1 ring-border/50"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {seg.label}
                  {seg.count != null && (
                    <span
                      className={`text-[10px] tabular-nums px-1.5 rounded-full ${
                        active ? "bg-muted text-foreground" : "text-muted-foreground/70"
                      }`}
                    >
                      {seg.count}
                    </span>
                  )}
                </button>
              </ActionTooltip>
            );
          })}
        </div>

        {/* Minimal Actions */}
        <div className="flex items-center gap-2 self-start md:self-auto">
          <ActionTooltip
            side="bottom"
            label="Open the widescreen printable documentation portal with entity relationship graph"
          >
            <NextLink
              href={`/dashboard/tables/${encodeURIComponent(connectionId)}/document`}
              target="_blank"
            >
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs font-medium text-muted-foreground hover:text-foreground gap-1.5 rounded-lg"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Reference Portal
              </Button>
            </NextLink>
          </ActionTooltip>

          <DropdownMenu>
            <ActionTooltip side="bottom" label="Download dictionary or full report as Markdown or JSON">
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs font-medium rounded-lg border-border/70 gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Export
                  <ChevronDown className="w-3 h-3 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
            </ActionTooltip>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={exportDictMd} className="text-xs gap-2 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> Dictionary (.md)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={exportDictJson} className="text-xs gap-2 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> Dictionary (.json)
              </DropdownMenuItem>
              {report && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={exportReportMd} className="text-xs gap-2 cursor-pointer">
                    <FileDown className="w-3.5 h-3.5" /> Full Report (.md)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={exportReportJson} className="text-xs gap-2 cursor-pointer">
                    <FileDown className="w-3.5 h-3.5" /> Full Report (.json)
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* ── Whisper-Quiet Typographic KPI Strip ── */}
      {report && (
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-y-4 lg:gap-y-0 lg:divide-x divide-border/50 px-2 py-1">
          {[
            { label: "Tables", value: report.tableCount, tip: "Total tables and views discovered in the latest metadata scan" },
            { label: "Columns", value: report.columnCount, tip: "Total fields cataloged across all scanned tables and views" },
            { label: "Est. Rows", value: report.totalRows?.toLocaleString() || "0", tip: "Estimated from database catalog statistics — zero rows are read" },
            {
              label: "Health Score",
              value: `${report.healthScore}%`,
              sub: report.grade ? `Grade ${report.grade}` : undefined,
              tip: "Computed deterministically from missing PKs, unindexed FKs, duplicate indexes, and PII flags",
              accent:
                healthScore >= 85
                  ? "text-emerald-600 dark:text-emerald-400"
                  : healthScore >= 70
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-destructive",
            },
            { label: "Sensitive Cols", value: report.piiCount, tip: "Columns flagged by name pattern (email, phone, password, token, ssn, etc.) for governance review" },
            { label: "FK Links", value: report.relationsCount, tip: "Verified foreign key relationships linking tables in this schema" },
          ].map((stat) => (
            <div key={stat.label} className="lg:px-6 first:lg:pl-2 last:lg:pr-2">
              <p className="text-[11px] font-medium text-muted-foreground mb-1 inline-flex items-center gap-1">
                {stat.label}
                <InfoTip label={stat.tip} />
              </p>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-xl font-semibold tracking-tight tabular-nums ${
                    stat.accent ?? "text-foreground"
                  }`}
                >
                  {stat.value}
                </span>
                {stat.sub && (
                  <span className="text-[11px] font-medium text-muted-foreground">{stat.sub}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── 1. Interactive 3-Column Dictionary ── */}
      {section === "dictionary" && (
        <StructuredDictionaryView connectionId={connectionId} />
      )}

      {/* ── 2. Editorial Executive Overview ── */}
      {section === "overview" && (
        report ? (
          <div className="rounded-2xl border border-border/60 bg-card/70 p-6 sm:p-10 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-8 border-b border-border/50">
              <div className="space-y-3 max-w-2xl">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <BookOpen className="w-3.5 h-3.5 text-primary" />
                  <span className="font-medium">Executive Report</span>
                  <span className="text-border">•</span>
                  <span className="font-mono text-primary">{report.domain}</span>
                </div>
                <p className="text-lg sm:text-[21px] font-medium leading-[1.45] tracking-tight text-foreground">
                  {report.overview}
                </p>
              </div>

              {/* Minimal Health Ring */}
              <div className="flex items-center gap-4 shrink-0">
                <div className="relative w-16 h-16">
                  <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                    <circle
                      cx="32"
                      cy="32"
                      r={ringR}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="4"
                      className="text-muted/60"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r={ringR}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeDasharray={ringC}
                      strokeDashoffset={ringOffset}
                      className={
                        healthScore >= 85
                          ? "text-emerald-500"
                          : healthScore >= 70
                            ? "text-amber-500"
                            : "text-destructive"
                      }
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-sm font-bold tabular-nums leading-none">
                      {Math.round(healthScore)}
                    </span>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    Grade {report.grade ?? "—"}
                  </p>
                  <p className="text-[11px] text-muted-foreground">Structural Health</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
              <div className="space-y-4">
                <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500" /> Key Findings
                </h3>
                <ul className="space-y-3">
                  {(report.keyFindings ?? []).map((finding: string, i: number) => (
                    <li
                      key={i}
                      className="text-sm leading-relaxed text-muted-foreground pl-4 border-l-2 border-border/70"
                    >
                      {finding}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-4">
                <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-primary" /> Recommendations
                </h3>
                <ul className="space-y-3">
                  {(report.recommendations ?? []).map((rec: string, i: number) => (
                    <li
                      key={i}
                      className="text-sm leading-relaxed text-muted-foreground pl-4 border-l-2 border-primary/40"
                    >
                      {rec}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {report.dataGovernance && (
              <div className="flex gap-3 p-4 rounded-xl bg-amber-500/5 border border-amber-500/15 text-sm leading-relaxed">
                <Lock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 block mb-0.5">
                    Governance &amp; Privacy
                  </span>
                  <p className="text-muted-foreground text-[13px]">{report.dataGovernance}</p>
                </div>
              </div>
            )}

            <p className="text-xs text-muted-foreground pt-2 border-t border-border/50">
              <strong className="text-foreground font-medium mr-1.5">Assessment:</strong>
              {report.overallAssessment}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed bg-card/40 p-16 text-center text-sm text-muted-foreground">
            No executive report yet. Run SYNC ALL to generate one.
          </div>
        )
      )}

      {/* ── 3. Hairline Quality Audit Table ── */}
      {section === "quality" && (
        <div className="rounded-2xl border border-border/60 bg-card/70 overflow-hidden">
          <div className="px-6 py-4 border-b border-border/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              <h3 className="text-sm font-semibold">Deterministic Findings</h3>
              <span className="text-xs text-muted-foreground hidden sm:inline">
                · Zero LLM guesses
              </span>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-muted/60 border border-border/50">
              {[
                { id: "all" as const, label: `All (${report?.qualityIssues?.length ?? 0})` },
                { id: "critical" as const, label: `Critical (${criticalCount})` },
                { id: "warning" as const, label: `Warning (${warningCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setQualityFilter(f.id)}
                  className={`px-3 py-1 rounded-md text-[11px] font-medium transition-all ${
                    qualityFilter === f.id
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredIssues.length === 0 ? (
            <div className="p-16 text-center text-sm text-muted-foreground">
              No findings match this filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/60 text-[11px] font-medium text-muted-foreground">
                    <th className="px-6 py-3 font-medium">Severity</th>
                    <th className="px-4 py-3 font-medium">Object</th>
                    <th className="px-4 py-3 font-medium">Finding</th>
                    <th className="px-6 py-3 font-medium">Recommended Fix</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 text-[13px]">
                  {filteredIssues.map((issue: any, i: number) => (
                    <tr key={i} className="hover:bg-muted/20 align-top transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-[11px] font-medium capitalize ${
                            issue.severity === "critical"
                              ? "text-destructive"
                              : "text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              issue.severity === "critical" ? "bg-destructive" : "bg-amber-500"
                            }`}
                          />
                          {issue.severity}
                        </span>
                      </td>
                      <td className="px-4 py-4 font-mono text-xs whitespace-nowrap">
                        <span className="font-medium text-foreground">{issue.table}</span>
                        {issue.column && issue.column !== "—" && (
                          <span className="text-muted-foreground">.{issue.column}</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-foreground/85 leading-relaxed min-w-[220px]">
                        {issue.issue}
                      </td>
                      <td className="px-6 py-4 text-muted-foreground leading-relaxed min-w-[240px]">
                        {issue.suggestion}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── 4. Clean Editorial Markdown Reader ── */}
      {section === "markdown" && (
        docs.length === 0 ? (
          <div className="rounded-2xl border border-dashed bg-card/40 p-16 text-center text-sm text-muted-foreground">
            No Markdown docs generated yet.
          </div>
        ) : (
          <div className="rounded-2xl border border-border/60 bg-card/70 overflow-hidden grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] min-h-[600px]">
            <aside className="border-b lg:border-b-0 lg:border-r border-border/60 bg-muted/20 flex flex-col">
              <div className="p-3.5 border-b border-border/50">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-muted-foreground/70 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={mdSearch}
                    onChange={(e) => setMdSearch(e.target.value)}
                    placeholder="Find document…"
                    className="pl-8 h-8 text-xs rounded-lg bg-background/80 border-border/60"
                  />
                </div>
              </div>
              <div className="flex-1 overflow-y-auto max-h-[280px] lg:max-h-[620px] p-2 space-y-0.5">
                {filteredMdDocs.map((d) => {
                  const active = activeMdDoc?.tableName === d.tableName;
                  return (
                    <button
                      key={d.tableName}
                      type="button"
                      onClick={() => setSelectedMdTable(d.tableName)}
                      className={`w-full text-left px-3 py-1.5 rounded-lg text-[12.5px] font-mono truncate transition-all ${
                        active
                          ? "bg-background text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border/70 font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                      }`}
                    >
                      {d.tableName}
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="p-6 lg:p-10 min-w-0 bg-background/40">
              {activeMdDoc ? (
                <div className="max-w-4xl">
                  <div className="flex justify-end mb-2">
                    <ActionTooltip label="Copy the raw Markdown source for this table document">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1.5 rounded-lg"
                        onClick={() => {
                          navigator.clipboard?.writeText(activeMdDoc.content);
                          toast.success("Copied Markdown");
                        }}
                      >
                        <Copy className="w-3 h-3" /> Copy Markdown
                      </Button>
                    </ActionTooltip>
                  </div>
                  <MarkdownDocRenderer content={activeMdDoc.content} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Select a table from the sidebar.</p>
              )}
            </section>
          </div>
        )
      )}
    </div>
  );
}
