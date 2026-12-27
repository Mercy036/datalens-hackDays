"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Key,
  Layers,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Table2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  generateDataDictionaryAction,
  getStructuredDictionaryAction,
  updateColumnDocumentationAction,
  updateTableDocumentationAction,
} from "@/src/actions/dictionary";
import { scanAndPersistConnection } from "@/src/actions/metadata";
import { ActionTooltip, InfoTip } from "@/src/components/ui/info-tip";
import type { DatabaseSnapshot, Provenance, TableNode } from "@/src/lib/intelligence/types";

function ProvenanceIndicator({
  provenance,
  confidence,
  compact = false,
}: {
  provenance: Provenance;
  confidence?: number;
  compact?: boolean;
}) {
  const pct = confidence != null ? ` ${Math.round(confidence * 100)}%` : "";
  switch (provenance) {
    case "user_confirmed":
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          {compact ? "Confirmed" : "User Confirmed"}
        </span>
      );
    case "ai_inferred":
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
          {compact ? `AI${pct}` : `AI Inferred${pct}`}
        </span>
      );
    case "verified_db":
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sky-600 dark:text-sky-400 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
          {compact ? "DB" : "Verified DB"}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground/60 whitespace-nowrap">
          <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />
          {compact ? "—" : "Undocumented"}
        </span>
      );
  }
}

export function StructuredDictionaryView({ connectionId }: { connectionId: string }) {
  const [snapshot, setSnapshot] = useState<DatabaseSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [search, setSearch] = useState("");
  const [schemaFilter, setSchemaFilter] = useState<string>("all");
  const [selectedTableKey, setSelectedTableKey] = useState<string | null>(null);

  // Editing states
  const [editingTable, setEditingTable] = useState(false);
  const [tableDraft, setTableDraft] = useState({ businessDescription: "", technicalPurpose: "" });
  const [editingCol, setEditingCol] = useState<string | null>(null);
  const [colDraft, setColDraft] = useState({
    businessDescription: "",
    technicalDescription: "",
    semanticType: "",
  });
  const [saving, setSaving] = useState(false);

  const loadDictionary = async (preserveSelection = true) => {
    setLoading(true);
    try {
      const res = await getStructuredDictionaryAction(connectionId);
      if (res.success && res.snapshot) {
        setSnapshot(res.snapshot);
        if (res.snapshot.tables.length > 0) {
          setSelectedTableKey((prev) => {
            if (
              preserveSelection &&
              prev &&
              res.snapshot!.tables.some((t) => `${t.schema}.${t.name}` === prev)
            ) {
              return prev;
            }
            const first = res.snapshot!.tables[0];
            return `${first.schema}.${first.name}`;
          });
        }
      } else {
        setSnapshot(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDictionary(false);
  }, [connectionId]);

  const handleScanNow = async () => {
    setScanning(true);
    try {
      const res = await scanAndPersistConnection(connectionId);
      if (res.success) {
        toast.success("Schema scanned and saved.");
        await loadDictionary(true);
      } else {
        toast.error(res.error || "Scan failed.");
      }
    } finally {
      setScanning(false);
    }
  };

  const handleGenerateDocs = async (force = false) => {
    setGenerating(true);
    try {
      const res = await generateDataDictionaryAction(connectionId, { force });
      if (res.success) {
        toast.success(
          `${res.generatedCount} generated · ${res.skippedCount} unchanged · ${res.preservedApprovedCount} approved preserved`
        );
        await loadDictionary(true);
      } else {
        toast.error(res.error || "Failed to enrich dictionary.");
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveTableDoc = async (t: TableNode) => {
    setSaving(true);
    try {
      const res = await updateTableDocumentationAction(connectionId, t.schema, t.name, {
        businessDescription: tableDraft.businessDescription,
        technicalPurpose: tableDraft.technicalPurpose,
        approve: true,
      });
      if (res.success) {
        toast.success(`Approved ${t.schema}.${t.name}`);
        setEditingTable(false);
        await loadDictionary(true);
      } else {
        toast.error(res.error || "Save failed.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveColumnDoc = async (t: TableNode, colName: string) => {
    setSaving(true);
    try {
      const res = await updateColumnDocumentationAction(connectionId, t.schema, t.name, colName, {
        businessDescription: colDraft.businessDescription,
        technicalDescription: colDraft.technicalDescription,
        semanticType: colDraft.semanticType || null,
        approve: true,
      });
      if (res.success) {
        toast.success(`Approved ${t.name}.${colName}`);
        setEditingCol(null);
        await loadDictionary(true);
      } else {
        toast.error(res.error || "Save failed.");
      }
    } finally {
      setSaving(false);
    }
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    toast.success(`Copied ${label}`);
  };

  const filteredTables = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    return snapshot.tables.filter((t) => {
      if (schemaFilter !== "all" && t.schema !== schemaFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.schema.toLowerCase().includes(q) ||
        (t.businessDescription ?? "").toLowerCase().includes(q) ||
        t.columns.some(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.businessDescription ?? "").toLowerCase().includes(q) ||
            (c.semanticType ?? "").toLowerCase().includes(q)
        )
      );
    });
  }, [snapshot, search, schemaFilter]);

  const activeTable = useMemo(() => {
    if (!snapshot || !selectedTableKey) return null;
    return (
      snapshot.tables.find((t) => `${t.schema}.${t.name}` === selectedTableKey) ??
      filteredTables[0] ??
      null
    );
  }, [snapshot, selectedTableKey, filteredTables]);

  const activeOutgoing = useMemo(() => {
    if (!snapshot || !activeTable) return [];
    return snapshot.relationships.filter(
      (r) => r.sourceSchema === activeTable.schema && r.sourceTable === activeTable.name
    );
  }, [snapshot, activeTable]);

  const activeIncoming = useMemo(() => {
    if (!snapshot || !activeTable) return [];
    return snapshot.relationships.filter(
      (r) => r.targetSchema === activeTable.schema && r.targetTable === activeTable.name
    );
  }, [snapshot, activeTable]);

  const coverageStats = useMemo(() => {
    if (!activeTable || activeTable.columns.length === 0) {
      return { total: 0, confirmed: 0, inferred: 0, db: 0, empty: 0, pct: 0 };
    }
    let confirmed = 0;
    let inferred = 0;
    let db = 0;
    let empty = 0;
    for (const c of activeTable.columns) {
      if (c.isApproved || c.provenance === "user_confirmed") confirmed++;
      else if (c.businessDescription) inferred++;
      else if (c.comment) db++;
      else empty++;
    }
    const total = activeTable.columns.length;
    const pct = Math.round(((total - empty) / total) * 100);
    return { total, confirmed, inferred, db, empty, pct };
  }, [activeTable]);

  // Group tables by schema for the sidebar rail
  const groupedTables = useMemo(() => {
    const map = new Map<string, TableNode[]>();
    for (const t of filteredTables) {
      const list = map.get(t.schema) ?? [];
      list.push(t);
      map.set(t.schema, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredTables]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-28 rounded-2xl border border-border/50 bg-card/50 text-muted-foreground text-sm gap-2.5">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
        Loading data dictionary…
      </div>
    );
  }

  if (!snapshot || snapshot.tables.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border/70 bg-card/40 px-8 py-16 text-center space-y-4">
        <div className="w-11 h-11 rounded-2xl bg-muted/60 flex items-center justify-center mx-auto">
          <Table2 className="w-5 h-5 text-muted-foreground" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-semibold tracking-tight">No schema snapshot yet</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
            Scan your database metadata to populate the interactive data dictionary with columns, keys, indexes, and AI explanations.
          </p>
        </div>
        <Button onClick={handleScanNow} disabled={scanning} size="sm" className="rounded-full px-5 gap-1.5">
          {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Scan Schema
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border/60 bg-card/70 backdrop-blur-sm overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      {/* Unified 3-Column App Shell (Master | Detail | Inspector) */}
      <div className="grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)] xl:grid-cols-[248px_minmax(0,1fr)_280px] min-h-[680px]">
        {/* ── Column 1: Schema Navigation Rail ── */}
        <aside className="border-b lg:border-b-0 lg:border-r border-border/60 bg-muted/20 flex flex-col">
          <div className="p-3.5 space-y-2.5 border-b border-border/50">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground/70 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tables or fields…"
                className="pl-8 h-8 text-xs rounded-lg bg-background/80 border-border/60 focus-visible:ring-1"
              />
            </div>

            {snapshot.schemas.length > 1 && (
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSchemaFilter("all")}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-medium transition-colors ${
                    schemaFilter === "all"
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  All
                </button>
                {snapshot.schemas.map((s) => (
                  <button
                    key={s.name}
                    type="button"
                    onClick={() => setSchemaFilter(s.name)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium font-mono transition-colors ${
                      schemaFilter === s.name
                        ? "bg-foreground text-background"
                        : "text-muted-foreground hover:bg-muted"
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto max-h-[320px] lg:max-h-[680px] p-2 space-y-3">
            {groupedTables.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">
                No matches for &ldquo;{search}&rdquo;
              </p>
            ) : (
              groupedTables.map(([schemaName, tables]) => (
                <div key={schemaName} className="space-y-0.5">
                  <div className="px-2.5 py-1 flex items-center justify-between text-[10px] font-semibold text-muted-foreground/80">
                    <span className="font-mono">{schemaName}</span>
                    <span className="tabular-nums opacity-60">{tables.length}</span>
                  </div>
                  {tables.map((t) => {
                    const tKey = `${t.schema}.${t.name}`;
                    const isActive =
                      activeTable && `${activeTable.schema}.${activeTable.name}` === tKey;
                    const dotColor =
                      t.isApproved || t.provenance === "user_confirmed"
                        ? "bg-emerald-500"
                        : t.businessDescription
                          ? "bg-indigo-500"
                          : t.comment
                            ? "bg-sky-500"
                            : "bg-muted-foreground/25";

                    return (
                      <button
                        key={tKey}
                        type="button"
                        onClick={() => {
                          setSelectedTableKey(tKey);
                          setEditingTable(false);
                          setEditingCol(null);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 transition-all ${
                          isActive
                            ? "bg-background text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border/70 font-medium"
                            : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                          <span className="text-[12.5px] font-mono truncate">{t.name}</span>
                        </span>
                        <span className="text-[10px] text-muted-foreground/60 tabular-nums shrink-0">
                          {t.columns.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </aside>

        {/* ── Column 2: Focused Document Canvas ── */}
        <main className="min-w-0 bg-background/40 flex flex-col">
          {activeTable ? (
            <div className="p-6 lg:p-8 space-y-8">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                    <span>{activeTable.schema}</span>
                    <span className="opacity-40">/</span>
                    <span className="capitalize font-sans">{activeTable.type.replace("_", " ")}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-2xl sm:text-[26px] font-semibold font-mono tracking-tight text-foreground truncate">
                      {activeTable.name}
                    </h3>
                    <ActionTooltip label="Copy schema.table identifier to clipboard">
                      <button
                        type="button"
                        onClick={() => copyText(`${activeTable.schema}.${activeTable.name}`, "table name")}
                        className="p-1.5 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted/60 transition-colors"
                        aria-label="Copy full table name"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </ActionTooltip>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-0.5">
                    <ProvenanceIndicator
                      provenance={
                        activeTable.businessDescription
                          ? activeTable.provenance
                          : activeTable.comment
                            ? "verified_db"
                            : "unknown"
                      }
                      confidence={activeTable.businessDescription ? activeTable.confidence : undefined}
                    />
                    <span className="text-border">•</span>
                    <span className="tabular-nums">
                      {activeTable.rowCount != null
                        ? `~${activeTable.rowCount.toLocaleString()} rows`
                        : "Row count N/A"}
                    </span>
                    <span className="text-border">•</span>
                    <span className="tabular-nums">{activeTable.columns.length} fields</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <ActionTooltip label="Generate AI descriptions for undocumented tables and columns using metadata only (zero raw rows sent)">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs font-medium border-border/70 hover:bg-muted/60 gap-1.5"
                      onClick={() => handleGenerateDocs(false)}
                      disabled={generating}
                    >
                      {generating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-primary" />
                      )}
                      Enrich AI
                    </Button>
                  </ActionTooltip>
                  <ActionTooltip label="Regenerate rich, comprehensive AI documentation for ALL tables and relationships (preserves user-approved entries)">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs font-medium border-border/70 hover:bg-muted/60 gap-1.5"
                      onClick={() => handleGenerateDocs(true)}
                      disabled={generating}
                    >
                      {generating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
                      )}
                      Regenerate All
                    </Button>
                  </ActionTooltip>
                  {!editingTable && (
                    <ActionTooltip label="Write and approve your own description (preserved across future scans)">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground gap-1.5"
                        onClick={() => {
                          setTableDraft({
                            businessDescription:
                              activeTable.businessDescription ?? activeTable.comment ?? "",
                            technicalPurpose: activeTable.technicalPurpose ?? "",
                          });
                          setEditingTable(true);
                        }}
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </Button>
                    </ActionTooltip>
                  )}
                </div>
              </div>

              {/* Description / Overview */}
              <div className="space-y-2.5 pb-6 border-b border-border/50">
                {editingTable ? (
                  <div className="space-y-3 rounded-xl bg-muted/30 border border-border/60 p-4">
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        Business Description
                      </label>
                      <textarea
                        value={tableDraft.businessDescription}
                        onChange={(e) =>
                          setTableDraft((d) => ({ ...d, businessDescription: e.target.value }))
                        }
                        rows={2}
                        placeholder="Describe what this table represents for the business…"
                        className="w-full rounded-lg border border-border/70 bg-background px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-muted-foreground">
                        Technical Purpose
                      </label>
                      <Input
                        value={tableDraft.technicalPurpose}
                        onChange={(e) =>
                          setTableDraft((d) => ({ ...d, technicalPurpose: e.target.value }))
                        }
                        placeholder="Grain, primary keys, or downstream role…"
                        className="h-9 text-xs bg-background"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingTable(false)}
                        className="h-8 text-xs rounded-lg"
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => handleSaveTableDoc(activeTable)}
                        disabled={saving}
                        className="h-8 text-xs rounded-lg gap-1.5"
                      >
                        {saving ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        Save &amp; Approve
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-[14.5px] leading-[1.65] text-foreground/85 max-w-3xl">
                      {activeTable.businessDescription || activeTable.comment || (
                        <span className="italic text-muted-foreground">
                          No description yet. Click <strong className="font-medium text-foreground">Enrich AI</strong> to generate one from schema metadata only, or <strong className="font-medium text-foreground">Edit</strong> to write your own.
                        </span>
                      )}
                    </p>
                    {activeTable.technicalPurpose && (
                      <p className="text-xs text-muted-foreground leading-relaxed max-w-3xl">
                        <span className="font-medium text-foreground/75 mr-1.5">Technical role:</span>
                        {activeTable.technicalPurpose}
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* Fields Table — Hairline Minimalism */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-foreground/80">
                    Fields
                    <span className="ml-2 text-muted-foreground font-normal tabular-nums">
                      {activeTable.columns.length}
                    </span>
                  </h4>
                  <span className="text-[11px] text-muted-foreground/70 hidden sm:inline">
                    Hover any row to edit &amp; approve
                  </span>
                </div>

                <div className="overflow-x-auto -mx-2 px-2">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border/70 text-[11px] font-medium text-muted-foreground">
                        <th className="py-2.5 pr-4 font-medium">Field</th>
                        <th className="py-2.5 pr-4 font-medium">Type</th>
                        <th className="py-2.5 pr-4 font-medium min-w-[230px]">Description</th>
                        <th className="py-2.5 pr-3 font-medium">
                          <span className="inline-flex items-center gap-1">
                            Source
                            <InfoTip label="Provenance of the field description: Confirmed (team-approved), AI (generated from metadata), DB (catalog comment), or Undocumented." />
                          </span>
                        </th>
                        <th className="py-2.5 w-9"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {activeTable.columns.map((col) => {
                        const isEditingThisCol = editingCol === col.name;
                        return (
                          <tr
                            key={col.name}
                            className="group hover:bg-muted/25 transition-colors align-top"
                          >
                            {/* Field name + compact key flags */}
                            <td className="py-3.5 pr-4 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[12.5px] font-medium text-foreground">
                                  {col.name}
                                </span>
                                {col.isPrimaryKey && (
                                  <span
                                    title="Primary Key"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[9.5px] font-semibold bg-amber-500/12 text-amber-600 dark:text-amber-400"
                                  >
                                    <Key className="w-2.5 h-2.5" /> PK
                                  </span>
                                )}
                                {col.isForeignKey && (
                                  <span
                                    title="Foreign Key"
                                    className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[9.5px] font-semibold bg-blue-500/12 text-blue-600 dark:text-blue-400"
                                  >
                                    <Link2 className="w-2.5 h-2.5" /> FK
                                  </span>
                                )}
                                {col.isUnique && !col.isPrimaryKey && (
                                  <span
                                    title="Unique"
                                    className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold bg-violet-500/12 text-violet-600 dark:text-violet-400"
                                  >
                                    UQ
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Data type + nullability */}
                            <td className="py-3.5 pr-4 whitespace-nowrap">
                              <div className="font-mono text-[11.5px] text-muted-foreground">
                                {col.dataType}
                              </div>
                              <div className="text-[10px] text-muted-foreground/55 mt-0.5">
                                {col.nullable ? "nullable" : "required"}
                              </div>
                            </td>

                            {/* Description + semantic tag + FK jump */}
                            <td className="py-3.5 pr-4 text-[12.5px]">
                              {isEditingThisCol ? (
                                <div className="space-y-1.5 max-w-md">
                                  <Input
                                    value={colDraft.businessDescription}
                                    onChange={(e) =>
                                      setColDraft((d) => ({
                                        ...d,
                                        businessDescription: e.target.value,
                                      }))
                                    }
                                    placeholder="Business meaning…"
                                    className="h-8 text-xs bg-background"
                                    autoFocus
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <Input
                                      value={colDraft.semanticType}
                                      onChange={(e) =>
                                        setColDraft((d) => ({
                                          ...d,
                                          semanticType: e.target.value,
                                        }))
                                      }
                                      placeholder="Tag (e.g. email, currency)"
                                      className="h-7 text-[11px] flex-1 bg-background"
                                    />
                                    <Button
                                      size="sm"
                                      onClick={() => handleSaveColumnDoc(activeTable, col.name)}
                                      disabled={saving}
                                      className="h-7 px-2.5 text-xs rounded-md"
                                    >
                                      <Check className="w-3 h-3" />
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => setEditingCol(null)}
                                      className="h-7 px-2 text-xs rounded-md"
                                    >
                                      <X className="w-3 h-3" />
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <p className="leading-relaxed text-foreground/80">
                                    {col.businessDescription ||
                                      col.comment ||
                                      col.technicalDescription || (
                                        <span className="text-muted-foreground/45">—</span>
                                      )}
                                  </p>
                                  {(col.semanticType || col.references) && (
                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                      {col.semanticType && (
                                        <span className="text-[10px] font-mono px-1.5 py-[1px] rounded bg-muted/70 text-muted-foreground">
                                          {col.semanticType}
                                        </span>
                                      )}
                                      {col.references && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setSelectedTableKey(
                                              `${col.references!.schema}.${col.references!.table}`
                                            )
                                          }
                                          className="inline-flex items-center gap-0.5 text-[10.5px] font-mono text-primary hover:underline"
                                        >
                                          {col.references.table}.{col.references.column}
                                          <ArrowUpRight className="w-2.5 h-2.5" />
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Provenance */}
                            <td className="py-3.5 pr-3 whitespace-nowrap">
                              <ProvenanceIndicator
                                compact
                                provenance={
                                  col.businessDescription || col.comment
                                    ? col.provenance
                                    : "unknown"
                                }
                                confidence={col.businessDescription ? col.confidence : undefined}
                              />
                            </td>

                            {/* Hover-reveal edit action */}
                            <td className="py-3 text-right">
                              {!isEditingThisCol && (
                                <ActionTooltip label="Edit & approve this field's description and semantic tag" side="left">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setColDraft({
                                        businessDescription:
                                          col.businessDescription ?? col.comment ?? "",
                                        technicalDescription: col.technicalDescription ?? "",
                                        semanticType: col.semanticType ?? "",
                                      });
                                      setEditingCol(col.name);
                                    }}
                                    className="p-1.5 rounded-md text-muted-foreground/60 hover:text-foreground hover:bg-muted opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-all"
                                    aria-label="Edit & approve field"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                </ActionTooltip>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}
        </main>

        {/* ── Column 3: Right Context Inspector (Widescreen Utilization) ── */}
        {activeTable && (
          <aside className="border-t xl:border-t-0 xl:border-l border-border/60 bg-muted/15 p-5 space-y-6">
            {/* Documentation Coverage */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground/85 inline-flex items-center gap-1.5">
                  Doc Coverage
                  <InfoTip
                    side="left"
                    label="Share of fields with a Confirmed description, AI explanation, or database comment."
                  />
                </span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {coverageStats.pct}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-500"
                  style={{ width: `${coverageStats.pct}%` }}
                />
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground pt-0.5">
                <span className="flex items-center justify-between">
                  <span>Confirmed</span>
                  <strong className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {coverageStats.confirmed}
                  </strong>
                </span>
                <span className="flex items-center justify-between">
                  <span>AI Inferred</span>
                  <strong className="text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {coverageStats.inferred}
                  </strong>
                </span>
                <span className="flex items-center justify-between">
                  <span>DB Comment</span>
                  <strong className="text-sky-600 dark:text-sky-400 tabular-nums">
                    {coverageStats.db}
                  </strong>
                </span>
                <span className="flex items-center justify-between">
                  <span>Missing</span>
                  <strong className="text-foreground/70 tabular-nums">
                    {coverageStats.empty}
                  </strong>
                </span>
              </div>
            </div>

            <hr className="border-border/50" />

            {/* Relationships */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground/85 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-muted-foreground" /> Relationships
                  <InfoTip
                    side="left"
                    label="Click any relationship below to jump straight to that connected table."
                  />
                </span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {activeOutgoing.length + activeIncoming.length}
                </span>
              </div>

              {activeOutgoing.length === 0 && activeIncoming.length === 0 ? (
                <p className="text-[11.5px] text-muted-foreground/70">
                  No declared foreign keys.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeOutgoing.map((r, i) => (
                    <button
                      key={`out-${i}`}
                      type="button"
                      onClick={() => setSelectedTableKey(`${r.targetSchema}.${r.targetTable}`)}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-background/80 border border-transparent hover:border-border/60 transition-all group"
                    >
                      <span className="text-[10px] text-blue-500 font-medium block">
                        Outgoing · {r.relationType.replace(/_/g, " ")}
                      </span>
                      <span className="text-[11.5px] font-mono text-foreground/85 flex items-center justify-between gap-1 mt-0.5">
                        <span className="truncate">
                          {r.sourceColumn} → <span className="text-primary">{r.targetTable}</span>
                        </span>
                        <ArrowUpRight className="w-3 h-3 text-muted-foreground/40 group-hover:text-primary shrink-0" />
                      </span>
                    </button>
                  ))}
                  {activeIncoming.map((r, i) => (
                    <button
                      key={`in-${i}`}
                      type="button"
                      onClick={() => setSelectedTableKey(`${r.sourceSchema}.${r.sourceTable}`)}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-background/80 border border-transparent hover:border-border/60 transition-all group"
                    >
                      <span className="text-[10px] text-emerald-500 font-medium block">
                        Incoming · {r.relationType.replace(/_/g, " ")}
                      </span>
                      <span className="text-[11.5px] font-mono text-foreground/85 flex items-center justify-between gap-1 mt-0.5">
                        <span className="truncate">
                          <span className="text-primary">{r.sourceTable}</span>.{r.sourceColumn}
                        </span>
                        <ArrowUpRight className="w-3 h-3 text-muted-foreground/40 group-hover:text-primary shrink-0" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <hr className="border-border/50" />

            {/* Indexes */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground/85 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-muted-foreground" /> Indexes
                </span>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {activeTable.indexes.length}
                </span>
              </div>

              {activeTable.indexes.length === 0 ? (
                <p className="text-[11.5px] text-muted-foreground/70">No indexes detected.</p>
              ) : (
                <div className="space-y-2">
                  {activeTable.indexes.map((idx) => (
                    <div key={idx.name} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-medium text-foreground/85 truncate">
                          {idx.name}
                        </span>
                        <span className="text-[9.5px] font-semibold text-muted-foreground shrink-0">
                          {idx.isPrimary ? "PK" : idx.isUnique ? "UQ" : idx.method?.toUpperCase() ?? ""}
                        </span>
                      </div>
                      <p className="text-[10.5px] font-mono text-muted-foreground/75 truncate">
                        {idx.columns.join(", ") || "—"}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <hr className="border-border/50" />

            {/* Privacy Footer */}
            <div className="space-y-2 text-[11px] text-muted-foreground">
              <div className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" /> Zero-Row Privacy Active
              </div>
              <p className="leading-relaxed">
                AI enrichment reads schema metadata only — never raw row values.
              </p>
              <ActionTooltip
                side="left"
                label="Re-run AI generation for fields you haven't manually approved yet. Your Confirmed entries are always kept."
              >
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => handleGenerateDocs(true)}
                  disabled={generating}
                  className="w-full justify-start h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground gap-1.5"
                >
                  <RefreshCw className={`w-3 h-3 ${generating ? "animate-spin" : ""}`} />
                  Regenerate unapproved AI docs
                </Button>
              </ActionTooltip>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
