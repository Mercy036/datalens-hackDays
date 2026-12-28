"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Columns3,
  GitMerge,
  Link2,
  Plus,
  Search,
  Star,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type {
  DashboardFocusSelection,
  SchemaExplorerSummary,
  TableCombination,
  TableCombinationChartType,
} from "@/src/lib/intelligence/dashboard-intent";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { cn } from "@/src/lib/utils";

const CHART_TYPE_CHOICES: Array<{ id: TableCombinationChartType; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "bar", label: "Bar Chart" },
  { id: "line", label: "Line Chart" },
  { id: "area", label: "Area Chart" },
  { id: "pie", label: "Pie / Donut" },
  { id: "composed", label: "Bar + Line" },
  { id: "scatter", label: "Scatter Plot" },
  { id: "radar", label: "Radar" },
  { id: "kpi", label: "KPI Card" },
  { id: "table", label: "Data Table" },
];

function toggleString(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

function makeComboId(): string {
  return `combo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function TableCombinationBuilder({
  schema,
  value,
  onChange,
  compact = false,
}: {
  schema: SchemaExplorerSummary;
  value: DashboardFocusSelection;
  onChange: (next: DashboardFocusSelection) => void;
  compact?: boolean;
}) {
  const tables = schema.tables;
  const relationships = schema.relationships;

  const [tableQuery, setTableQuery] = useState("");
  const [colQuery, setColQuery] = useState("");
  const [tagDraft, setTagDraft] = useState("");

  // New combination builder draft state
  const [leftTable, setLeftTable] = useState<string>(() => tables[0]?.name ?? "");
  const [leftColumn, setLeftColumn] = useState<string>(() => tables[0]?.columns[0]?.name ?? "");
  const [joinType, setJoinType] = useState<"INNER" | "LEFT" | "RIGHT">("INNER");
  const [rightTable, setRightTable] = useState<string>(
    () => tables[1]?.name ?? tables[0]?.name ?? ""
  );
  const [rightColumn, setRightColumn] = useState<string>(
    () => (tables[1] ?? tables[0])?.columns[0]?.name ?? ""
  );
  const [comboLabel, setComboLabel] = useState("");
  const [comboChartType, setComboChartType] = useState<TableCombinationChartType>("auto");
  const [comboExtraCols, setComboExtraCols] = useState<string[]>([]);
  const [comboTagDraft, setComboTagDraft] = useState("");
  const [comboTags, setComboTags] = useState<string[]>([]);
  const [comboNote, setComboNote] = useState("");

  const tableMap = useMemo(() => {
    const m = new Map<string, (typeof tables)[number]>();
    for (const t of tables) m.set(t.name, t);
    return m;
  }, [tables]);

  const filteredTables = useMemo(() => {
    const q = tableQuery.trim().toLowerCase();
    if (!q) return tables;
    return tables.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.fullName.toLowerCase().includes(q) ||
        (t.purpose ?? "").toLowerCase().includes(q)
    );
  }, [tables, tableQuery]);

  // Show columns from preferred tables first (or all tables if none selected)
  const visibleColumnTables = useMemo(() => {
    const base =
      value.preferredTables.length > 0
        ? tables.filter((t) => value.preferredTables.includes(t.name))
        : tables.slice(0, 8);
    const q = colQuery.trim().toLowerCase();
    if (!q) return base;
    return tables
      .map((t) => ({
        ...t,
        columns: t.columns.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.dataType.toLowerCase().includes(q) ||
            t.name.toLowerCase().includes(q)
        ),
      }))
      .filter((t) => t.columns.length > 0);
  }, [tables, value.preferredTables, colQuery]);

  const leftCols = tableMap.get(leftTable)?.columns ?? [];
  const rightCols = tableMap.get(rightTable)?.columns ?? [];

  // Columns available from the two tables being combined
  const availableComboExtraCols = useMemo(() => {
    const out: string[] = [];
    for (const tbl of [leftTable, rightTable]) {
      const info = tableMap.get(tbl);
      if (!info) continue;
      for (const c of info.columns) {
        const ref = `${tbl}.${c.name}`;
        if (!out.includes(ref)) out.push(ref);
      }
    }
    return out;
  }, [leftTable, rightTable, tableMap]);

  const isFkPair = (lt: string, lc: string, rt: string, rc: string) =>
    relationships.some(
      (r) =>
        (r.sourceTable === lt &&
          r.sourceColumn === lc &&
          r.targetTable === rt &&
          r.targetColumn === rc) ||
        (r.sourceTable === rt &&
          r.sourceColumn === rc &&
          r.targetTable === lt &&
          r.targetColumn === lc)
    );

  const handleAddFocusTag = () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    if (!value.customTags.includes(clean)) {
      onChange({ ...value, customTags: [...value.customTags, clean] });
    }
    setTagDraft("");
  };

  const handleAddComboTag = () => {
    const clean = comboTagDraft.trim();
    if (!clean) return;
    if (!comboTags.includes(clean)) setComboTags((p) => [...p, clean]);
    setComboTagDraft("");
  };

  const handleAddCombination = () => {
    if (!leftTable || !leftColumn || !rightTable || !rightColumn) return;
    const verified = isFkPair(leftTable, leftColumn, rightTable, rightColumn);
    const nextCombo: TableCombination = {
      id: makeComboId(),
      label: comboLabel.trim() || `${leftTable} + ${rightTable}`,
      leftTable,
      leftColumn,
      joinType,
      rightTable,
      rightColumn,
      extraColumns: comboExtraCols,
      chartType: comboChartType,
      tags: comboTags,
      note: comboNote.trim(),
      isVerifiedFk: verified,
    };
    onChange({
      ...value,
      preferredTables: Array.from(
        new Set([...value.preferredTables, leftTable, rightTable])
      ),
      tableCombinations: [...value.tableCombinations, nextCombo],
    });
    setComboLabel("");
    setComboExtraCols([]);
    setComboTags([]);
    setComboNote("");
  };

  const handleQuickAddFk = (r: SchemaExplorerSummary["relationships"][number]) => {
    const alreadyExists = value.tableCombinations.some(
      (c) =>
        (c.leftTable === r.sourceTable &&
          c.leftColumn === r.sourceColumn &&
          c.rightTable === r.targetTable &&
          c.rightColumn === r.targetColumn) ||
        (c.leftTable === r.targetTable &&
          c.leftColumn === r.targetColumn &&
          c.rightTable === r.sourceTable &&
          c.rightColumn === r.sourceColumn)
    );
    if (alreadyExists) return;
    const nextCombo: TableCombination = {
      id: makeComboId(),
      label: `${r.sourceTable} ↔ ${r.targetTable}`,
      leftTable: r.sourceTable,
      leftColumn: r.sourceColumn,
      joinType: "INNER",
      rightTable: r.targetTable,
      rightColumn: r.targetColumn,
      extraColumns: [],
      chartType: "auto",
      tags: [],
      note: "",
      isVerifiedFk: true,
    };
    onChange({
      ...value,
      preferredTables: Array.from(
        new Set([...value.preferredTables, r.sourceTable, r.targetTable])
      ),
      tableCombinations: [...value.tableCombinations, nextCombo],
    });
  };

  const handleRemoveCombo = (id: string) => {
    onChange({
      ...value,
      tableCombinations: value.tableCombinations.filter((c) => c.id !== id),
    });
  };

  const handleUpdateComboChart = (id: string, chartType: TableCombinationChartType) => {
    onChange({
      ...value,
      tableCombinations: value.tableCombinations.map((c) =>
        c.id === id ? { ...c, chartType } : c
      ),
    });
  };

  if (tables.length === 0) {
    return (
      <div className="rounded-xl border border-border/60 bg-background/40 p-4 text-xs text-muted-foreground">
        No schema metadata is available yet for this connection. Scan or enrich your database first to select priority tables and combinations.
      </div>
    );
  }

  return (
    <div className={cn("space-y-6", compact && "space-y-4")}>
      {/* 1. Major / Priority Tables */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-primary" />
              Major / Priority Tables
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Star the core tables your dashboard should prioritize first.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {value.preferredTables.length > 0 && (
              <button
                type="button"
                onClick={() => onChange({ ...value, preferredTables: [] })}
                className="text-[11px] text-muted-foreground hover:text-foreground underline"
              >
                Clear ({value.preferredTables.length})
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={tableQuery}
            onChange={(e) => setTableQuery(e.target.value)}
            placeholder="Filter tables…"
            className="h-8 pl-8 text-xs bg-background/60"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
          {filteredTables.map((t) => {
            const selected = value.preferredTables.includes(t.name);
            return (
              <button
                key={t.fullName}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    preferredTables: toggleString(value.preferredTables, t.name),
                  })
                }
                className={cn(
                  "flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-colors",
                  selected
                    ? "bg-primary/12 border-primary/40 text-foreground"
                    : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground hover:border-border"
                )}
              >
                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium truncate">{t.name}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {t.columns.length} cols{t.purpose ? ` · ${t.purpose}` : ""}
                  </p>
                </div>
                <span
                  className={cn(
                    "w-5 h-5 rounded-md flex items-center justify-center shrink-0 border",
                    selected
                      ? "bg-primary text-primary-foreground border-primary"
                      : "border-border/70 text-transparent"
                  )}
                >
                  <Check className="w-3 h-3" />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Preferred Columns / Features */}
      <div className="space-y-2.5 pt-4 border-t border-border/45">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <Columns3 className="w-3.5 h-3.5 text-primary" />
              Preferred Columns &amp; Features
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Click the fields you care about most (amounts, status, tags, dates, categories).
            </p>
          </div>
          {value.preferredColumns.length > 0 && (
            <button
              type="button"
              onClick={() => onChange({ ...value, preferredColumns: [] })}
              className="text-[11px] text-muted-foreground hover:text-foreground underline"
            >
              Clear ({value.preferredColumns.length})
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={colQuery}
            onChange={(e) => setColQuery(e.target.value)}
            placeholder="Search any column or type (e.g. amount, tag, date, status)…"
            className="h-8 pl-8 text-xs bg-background/60"
          />
        </div>

        <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
          {visibleColumnTables.map((t) => (
            <div key={t.fullName} className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground font-mono">
                {t.name}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {t.columns.slice(0, 24).map((c) => {
                  const ref = `${t.name}.${c.name}`;
                  const active = value.preferredColumns.includes(ref);
                  return (
                    <button
                      key={ref}
                      type="button"
                      onClick={() =>
                        onChange({
                          ...value,
                          preferredColumns: toggleString(value.preferredColumns, ref),
                        })
                      }
                      className={cn(
                        "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border transition-colors",
                        active
                          ? "bg-primary/15 border-primary/40 text-foreground font-medium"
                          : "bg-background/40 border-border/60 text-muted-foreground hover:text-foreground hover:border-border"
                      )}
                    >
                      <span className="font-mono">{c.name}</span>
                      {c.isPrimaryKey && (
                        <span className="text-[9px] font-semibold text-amber-500">PK</span>
                      )}
                      {c.isForeignKey && (
                        <span className="text-[9px] font-semibold text-emerald-500">FK</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Custom Focus Tags / Topics */}
      <div className="space-y-2 pt-4 border-t border-border/45">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-primary" />
            Custom Focus Tags &amp; Topics
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Add tags, segments, or custom concepts you want grouped or emphasized (e.g. &ldquo;VIP Customers&rdquo;, &ldquo;Tags&rdquo;, &ldquo;Pending&rdquo;, &ldquo;Monthly SLA&rdquo;).
          </p>
        </div>
        <div className="flex gap-2">
          <Input
            value={tagDraft}
            onChange={(e) => setTagDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddFocusTag();
              }
            }}
            placeholder="Type a tag or feature and press Enter…"
            className="h-8 text-xs bg-background/60"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleAddFocusTag}
            className="h-8 px-3 text-xs rounded-lg gap-1 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add Tag
          </Button>
        </div>
        {value.customTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {value.customTags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/12 border border-primary/30 text-[11px] text-foreground"
              >
                #{tag}
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...value,
                      customTags: value.customTags.filter((x) => x !== tag),
                    })
                  }
                  className="opacity-70 hover:opacity-100"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 4. Multi-Table Combination Builder */}
      <div className="space-y-3 pt-4 border-t border-border/45">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <GitMerge className="w-3.5 h-3.5 text-primary" />
            Table Combinations &amp; Chart Mapping
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Connect multiple tables together, attach extra fields/tags, and choose what chart or table each combination should become.
          </p>
        </div>

        {/* Verified FK One-Click Suggestions */}
        {relationships.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Quick-add verified foreign keys
            </p>
            <div className="flex flex-wrap gap-1.5">
              {relationships.slice(0, 12).map((r, i) => {
                const key = `${r.sourceTable}.${r.sourceColumn}->${r.targetTable}.${r.targetColumn}-${i}`;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleQuickAddFk(r)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-500/25 bg-emerald-500/5 hover:bg-emerald-500/15 text-[11px] text-foreground transition-colors"
                  >
                    <Link2 className="w-3 h-3 text-emerald-500 shrink-0" />
                    <span className="font-mono">
                      {r.sourceTable}.{r.sourceColumn} → {r.targetTable}.{r.targetColumn}
                    </span>
                    <Plus className="w-3 h-3 text-muted-foreground" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Custom Join Composer */}
        <div className="rounded-xl border border-border/70 dark:border-white/[0.08] bg-background/50 dark:bg-zinc-950/35 p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 items-end">
            <label className="space-y-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Left Table
              <select
                value={leftTable}
                onChange={(e) => {
                  const next = e.target.value;
                  setLeftTable(next);
                  setLeftColumn(tableMap.get(next)?.columns[0]?.name ?? "");
                  setComboExtraCols([]);
                }}
                className="w-full h-8 rounded-lg border border-border bg-background px-2 text-xs font-mono text-foreground"
              >
                {tables.map((t) => (
                  <option key={t.fullName} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Left Field
              <select
                value={leftColumn}
                onChange={(e) => setLeftColumn(e.target.value)}
                className="w-full h-8 rounded-lg border border-border bg-background px-2 text-xs font-mono text-foreground"
              >
                {leftCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.dataType})
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Join
              <select
                value={joinType}
                onChange={(e) => setJoinType(e.target.value as "INNER" | "LEFT" | "RIGHT")}
                className="w-full h-8 rounded-lg border border-border bg-background px-2 text-xs font-semibold text-foreground"
              >
                <option value="INNER">INNER JOIN</option>
                <option value="LEFT">LEFT JOIN</option>
                <option value="RIGHT">RIGHT JOIN</option>
              </select>
            </label>

            <label className="space-y-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Right Table
              <select
                value={rightTable}
                onChange={(e) => {
                  const next = e.target.value;
                  setRightTable(next);
                  setRightColumn(tableMap.get(next)?.columns[0]?.name ?? "");
                  setComboExtraCols([]);
                }}
                className="w-full h-8 rounded-lg border border-border bg-background px-2 text-xs font-mono text-foreground"
              >
                {tables.map((t) => (
                  <option key={t.fullName} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-[10px] uppercase tracking-wider text-muted-foreground">
              Right Field
              <select
                value={rightColumn}
                onChange={(e) => setRightColumn(e.target.value)}
                className="w-full h-8 rounded-lg border border-border bg-background px-2 text-xs font-mono text-foreground"
              >
                {rightCols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.dataType})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Input
              value={comboLabel}
              onChange={(e) => setComboLabel(e.target.value)}
              placeholder="Label (e.g. Revenue by Region)"
              className="h-8 text-xs bg-background"
            />
            <select
              value={comboChartType}
              onChange={(e) => setComboChartType(e.target.value as TableCombinationChartType)}
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
            >
              {CHART_TYPE_CHOICES.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  Chart: {ch.label}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <Input
                value={comboTagDraft}
                onChange={(e) => setComboTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddComboTag();
                  }
                }}
                placeholder="Combo tag…"
                className="h-8 text-xs bg-background"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddComboTag}
                className="h-8 px-2.5 text-xs shrink-0"
              >
                Tag
              </Button>
            </div>
          </div>

          {comboTags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {comboTags.map((tg) => (
                <span
                  key={tg}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary text-[10px]"
                >
                  #{tg}
                  <button
                    type="button"
                    onClick={() => setComboTags((p) => p.filter((x) => x !== tg))}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {availableComboExtraCols.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Include extra fields in this combination (optional)
              </p>
              <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                {availableComboExtraCols.slice(0, 28).map((ref) => {
                  const active = comboExtraCols.includes(ref);
                  return (
                    <button
                      key={ref}
                      type="button"
                      onClick={() => setComboExtraCols((p) => toggleString(p, ref))}
                      className={cn(
                        "px-2 py-0.5 rounded-md border text-[10px] font-mono transition-colors",
                        active
                          ? "bg-primary/15 border-primary/40 text-foreground"
                          : "bg-background/60 border-border/60 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {ref}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
            <Input
              value={comboNote}
              onChange={(e) => setComboNote(e.target.value)}
              placeholder="Optional goal for this join (e.g. compare average salary per department over time)"
              className="h-8 text-xs bg-background flex-1"
            />
            <Button
              type="button"
              size="sm"
              onClick={handleAddCombination}
              className="h-8 px-3.5 text-xs rounded-lg gap-1.5 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Add Combination
            </Button>
          </div>
        </div>

        {/* Added Combinations List */}
        {value.tableCombinations.length > 0 && (
          <div className="space-y-2">
            {value.tableCombinations.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-border/70 bg-card/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold">{c.label}</span>
                    <span
                      className={cn(
                        "text-[9px] font-semibold px-1.5 py-0.5 rounded-full border uppercase tracking-wider",
                        c.isVerifiedFk
                          ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/25"
                          : "bg-amber-500/10 text-amber-500 border-amber-500/25"
                      )}
                    >
                      {c.isVerifiedFk ? "Verified FK" : "Custom Join"}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground break-all">
                    {c.leftTable}.{c.leftColumn}{" "}
                    <span className="text-primary font-semibold">{c.joinType} JOIN</span>{" "}
                    {c.rightTable}.{c.rightColumn}
                  </p>
                  {(c.extraColumns.length > 0 || c.tags.length > 0 || c.note) && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      {c.extraColumns.length > 0 && (
                        <span className="font-mono">fields: {c.extraColumns.join(", ")}</span>
                      )}
                      {c.tags.map((tg) => (
                        <span
                          key={tg}
                          className="px-1.5 py-0.5 rounded bg-secondary text-foreground/80"
                        >
                          #{tg}
                        </span>
                      ))}
                      {c.note && <span className="italic">&ldquo;{c.note}&rdquo;</span>}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={c.chartType}
                    onChange={(e) =>
                      handleUpdateComboChart(c.id, e.target.value as TableCombinationChartType)
                    }
                    className="h-7 rounded-md border border-border bg-background px-2 text-[11px]"
                  >
                    {CHART_TYPE_CHOICES.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleRemoveCombo(c.id)}
                    className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                    aria-label="Remove combination"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
