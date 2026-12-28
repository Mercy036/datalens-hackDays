"use client";

import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Columns3,
  Filter,
  GitCommitHorizontal,
  ListTree,
  Search,
  ShieldCheck,
  Table2,
  AlertCircle,
} from "lucide-react";
import type { VisualQueryState } from "@/src/lib/intelligence/visual-sql-core";
import { cn } from "@/src/lib/utils";

export function DocumentOutlinePanel({
  state,
  onSelectTable,
  onSelectJoin,
  onJumpToTab,
}: {
  state: VisualQueryState;
  onSelectTable: (tableId: string) => void;
  onSelectJoin: (joinId: string) => void;
  onJumpToTab: (tab: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setCollapsed((p) => {
      const next = new Set(p);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const tblMap = useMemo(() => new Map(state.tables.map((t) => [t.id, t])), [state.tables]);
  const q = search.trim().toLowerCase();

  const filteredSelects = state.selects.filter((s) => {
    const t = tblMap.get(s.tableId);
    return !q || `${t?.name}.${s.column} ${s.alias}`.toLowerCase().includes(q);
  });
  const filteredJoins = state.joins.filter((j) => {
    const src = tblMap.get(j.sourceTableId);
    const tgt = tblMap.get(j.targetTableId);
    return !q || `${src?.name}.${j.sourceColumn} ${tgt?.name}.${j.targetColumn}`.toLowerCase().includes(q);
  });
  const filteredTables = state.tables.filter(
    (t) => !q || `${t.schema}.${t.name} ${t.alias}`.toLowerCase().includes(q)
  );
  const filteredFilters = state.filters.filter((f) => {
    const t = tblMap.get(f.tableId);
    return !q || `${t?.name}.${f.column} ${f.value}`.toLowerCase().includes(q);
  });

  const renderHeader = (key: string, label: string, count: number, tabTarget: string) => {
    const isClosed = collapsed.has(key);
    return (
      <div
        onClick={() => toggle(key)}
        onDoubleClick={() => onJumpToTab(tabTarget)}
        className="flex items-center gap-1 px-1.5 py-1 rounded-md hover:bg-secondary/70 cursor-pointer text-[11px] font-semibold text-foreground/90 select-none transition-colors"
      >
        {isClosed ? (
          <ChevronRight className="w-3 h-3 text-muted-foreground" />
        ) : (
          <ChevronDown className="w-3 h-3 text-muted-foreground" />
        )}
        <span className="text-[9.5px] font-mono text-primary mr-0.5">SQL</span>
        <span className="flex-1 truncate">{label}</span>
        <span className="text-[10px] font-normal text-muted-foreground">{count}</span>
      </div>
    );
  };

  return (
    <aside className="flex flex-col h-full pl-3 text-foreground overflow-hidden">
      <div className="flex items-center justify-between px-2 h-8 shrink-0">
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold">
          <ListTree className="w-3.5 h-3.5 text-primary" />
          Document Outline
        </span>
      </div>

      <div className="px-1 pb-2 shrink-0">
        <div className="relative">
          <Search className="w-3 h-3 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search outline…"
            className="w-full h-7 pl-7 pr-2 rounded-lg bg-secondary/50 text-[11px] text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-primary/40"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar p-2 space-y-1 text-[11px]">
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-secondary/60 text-[11px] font-semibold">
          <span className="text-primary font-mono text-[10px]">●</span>
          <span>Root Query</span>
          {state.distinct && (
            <span className="ml-auto text-[9px] font-mono px-1.5 rounded bg-primary/15 text-primary">
              DISTINCT
            </span>
          )}
        </div>

        <div className="pl-2 space-y-0.5">
          {renderHeader("select", "Selection", state.selects.length, "select")}
          {!collapsed.has("select") && (
            <div className="pl-4 space-y-0.5">
              {filteredSelects.length === 0 ? (
                <div className="px-1.5 py-0.5 text-[10.5px] text-muted-foreground italic">
                  {state.tables.length > 0 ? `${state.tables[0].name}.*` : "No columns selected"}
                </div>
              ) : (
                filteredSelects.map((s) => {
                  const t = tblMap.get(s.tableId);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onJumpToTab("select")}
                      className="w-full flex items-center gap-1.5 px-1.5 py-0.5 rounded-md hover:bg-secondary/60 text-left text-[10.5px] text-foreground/80 transition-colors"
                    >
                      <Columns3 className="w-3 h-3 text-muted-foreground shrink-0" />
                      <span className="truncate">
                        {s.aggregation !== "NONE" ? `${s.aggregation}(` : ""}
                        {t?.name}.{s.column}
                        {s.aggregation !== "NONE" ? ")" : ""}
                        {s.alias ? ` AS ${s.alias}` : ""}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}

          {renderHeader("joins", "Joins", state.joins.length, "joins")}
          {!collapsed.has("joins") && (
            <div className="pl-4 space-y-0.5">
              {filteredJoins.length === 0 ? (
                <div className="px-1.5 py-0.5 text-[10.5px] text-muted-foreground italic">None</div>
              ) : (
                filteredJoins.map((j) => {
                  const src = tblMap.get(j.sourceTableId);
                  const tgt = tblMap.get(j.targetTableId);
                  return (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => onSelectJoin(j.id)}
                      title={`${j.joinType} JOIN: ${src?.name}.${j.sourceColumn} ${j.operator} ${tgt?.name}.${j.targetColumn}`}
                      className="w-full flex items-center gap-1.5 px-1.5 py-0.5 rounded-md hover:bg-secondary/60 text-left text-[10.5px] text-foreground/80 transition-colors"
                    >
                      <GitCommitHorizontal
                        className={cn(
                          "w-3 h-3 shrink-0",
                          j.isVerifiedFk ? "text-primary" : "text-amber-500"
                        )}
                      />
                      <span className="truncate font-mono text-[10px]">
                        {src?.alias} → {tgt?.alias}
                      </span>
                      <span className="text-[9px] text-muted-foreground shrink-0">
                        {j.joinType === "FULL OUTER" ? "FULL" : j.joinType}
                      </span>
                      {j.isVerifiedFk ? (
                        <ShieldCheck className="w-2.5 h-2.5 text-primary ml-auto shrink-0" />
                      ) : (
                        <AlertCircle className="w-2.5 h-2.5 text-amber-500 ml-auto shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}

          {renderHeader("from", "From", state.tables.length, "select")}
          {!collapsed.has("from") && (
            <div className="pl-4 space-y-0.5">
              {filteredTables.length === 0 ? (
                <div className="px-1.5 py-0.5 text-[10.5px] text-muted-foreground italic">Drop a table</div>
              ) : (
                filteredTables.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectTable(t.id)}
                    className="w-full flex items-center gap-1.5 px-1.5 py-0.5 rounded-md hover:bg-secondary/60 text-left text-[10.5px] text-foreground/80 transition-colors"
                  >
                    <Table2 className="w-3 h-3 text-primary/80 shrink-0" />
                    <span className="truncate">
                      {t.name}{" "}
                      <span className="text-muted-foreground">({t.alias})</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          )}

          {renderHeader("where", "Where", state.filters.length, "where")}
          {!collapsed.has("where") && filteredFilters.length > 0 && (
            <div className="pl-4 space-y-0.5">
              {filteredFilters.map((f) => {
                const t = tblMap.get(f.tableId);
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onJumpToTab("where")}
                    className="w-full flex items-center gap-1.5 px-1.5 py-0.5 rounded-md hover:bg-secondary/60 text-left text-[10.5px] text-foreground/80 transition-colors"
                  >
                    <Filter className="w-3 h-3 text-sky-500 shrink-0" />
                    <span className="truncate">
                      {t?.alias}.{f.column} {f.operator} {f.value}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
