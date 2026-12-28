"use client";

import { Plus, ShieldCheck, Trash2, AlertCircle } from "lucide-react";
import type { DatabaseSnapshot } from "@/src/lib/intelligence/types";
import {
  findSchemaForeignKey,
  type Aggregation,
  type FilterOperator,
  type JoinOperator,
  type JoinType,
  type VisualQueryState,
} from "@/src/lib/intelligence/visual-sql-core";
import { cn } from "@/src/lib/utils";

const JOIN_TYPES: JoinType[] = ["INNER", "LEFT", "RIGHT", "FULL OUTER"];
const JOIN_OPS: JoinOperator[] = ["=", "!=", "<", "<=", ">", ">="];
const AGGREGATIONS: Aggregation[] = ["NONE", "COUNT", "COUNT_DISTINCT", "SUM", "AVG", "MIN", "MAX"];
const FILTER_OPS: FilterOperator[] = [
  "=", "!=", "<", "<=", ">", ">=", "LIKE", "ILIKE", "IN", "IS NULL", "IS NOT NULL",
];

function getColumnsForTable(snapshot: DatabaseSnapshot | null, schema: string, name: string): string[] {
  const t = snapshot?.tables.find(
    (tbl) => tbl.schema.toLowerCase() === schema.toLowerCase() && tbl.name.toLowerCase() === name.toLowerCase()
  );
  return t ? t.columns.map((c) => c.name) : [];
}

export function QueryClauseEditor({
  section,
  state,
  snapshot,
  selectedJoinId,
  onChange,
}: {
  section: "select" | "joins" | "where" | "group" | "having" | "order";
  state: VisualQueryState;
  snapshot: DatabaseSnapshot | null;
  selectedJoinId: string | null;
  onChange: (updater: (prev: VisualQueryState) => VisualQueryState) => void;
}) {
  const firstTable = state.tables[0];
  const tableColumnsMap = new Map(
    state.tables.map((t) => [t.id, getColumnsForTable(snapshot, t.schema, t.name)])
  );

  const selectCls =
    "h-7 rounded-lg border border-border/80 bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary/60";
  const inputCls =
    "h-7 rounded-lg border border-border/80 bg-background px-2 text-[11px] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/60";
  const addBtnCls =
    "inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-secondary hover:bg-secondary/80 border border-border/70 text-[10.5px] text-primary font-medium disabled:opacity-40 transition-colors";

  if (section === "select") {
    return (
      <div className="h-full overflow-y-auto no-scrollbar p-3 space-y-2 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-foreground/85 cursor-pointer">
            <input
              type="checkbox"
              checked={state.distinct}
              onChange={(e) => onChange((p) => ({ ...p, distinct: e.target.checked }))}
              className="accent-primary"
            />
            <span className="font-medium">SELECT DISTINCT</span>
          </label>
          <button
            type="button"
            disabled={!firstTable}
            className={addBtnCls}
            onClick={() => {
              if (!firstTable) return;
              const cols = tableColumnsMap.get(firstTable.id) ?? [];
              if (!cols[0]) return;
              onChange((p) => ({
                ...p,
                selects: [
                  ...p.selects,
                  { id: `sel-${Date.now()}`, tableId: firstTable.id, column: cols[0], alias: "", aggregation: "NONE" },
                ],
              }));
            }}
          >
            <Plus className="w-3 h-3" /> Add Column
          </button>
        </div>
        {state.selects.length === 0 ? (
          <p className="text-muted-foreground py-5 text-center">
            Check columns on any table card above (defaults to <code>*</code>).
          </p>
        ) : (
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="border-b border-border/70 text-muted-foreground text-[10px] uppercase">
                <th className="py-1.5 px-2">Column</th>
                <th className="py-1.5 px-2">Aggregation</th>
                <th className="py-1.5 px-2">Alias</th>
                <th className="py-1.5 px-2 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {state.selects.map((sel) => {
                const t = state.tables.find((x) => x.id === sel.tableId);
                return (
                  <tr key={sel.id} className="hover:bg-secondary/35">
                    <td className="py-1.5 px-2 font-mono text-primary">
                      {t?.alias ?? "t"}.{sel.column}
                    </td>
                    <td className="py-1.5 px-2">
                      <select
                        value={sel.aggregation}
                        onChange={(e) =>
                          onChange((p) => ({
                            ...p,
                            selects: p.selects.map((s) =>
                              s.id === sel.id ? { ...s, aggregation: e.target.value as Aggregation } : s
                            ),
                          }))
                        }
                        className={selectCls}
                      >
                        {AGGREGATIONS.map((a) => (
                          <option key={a} value={a}>
                            {a === "NONE" ? "None" : a === "COUNT_DISTINCT" ? "COUNT(DISTINCT)" : a}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-2">
                      <input
                        value={sel.alias}
                        onChange={(e) =>
                          onChange((p) => ({
                            ...p,
                            selects: p.selects.map((s) =>
                              s.id === sel.id ? { ...s, alias: e.target.value } : s
                            ),
                          }))
                        }
                        placeholder="alias"
                        className={cn(inputCls, "w-36")}
                      />
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => onChange((p) => ({ ...p, selects: p.selects.filter((s) => s.id !== sel.id) }))}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  if (section === "joins") {
    const canAddJoin = state.tables.length >= 2;
    const recomputeFk = (
      tables: VisualQueryState["tables"],
      srcId: string,
      srcCol: string,
      tgtId: string,
      tgtCol: string
    ) => {
      const s = tables.find((t) => t.id === srcId);
      const t = tables.find((x) => x.id === tgtId);
      if (!s || !t) return { isVerifiedFk: false, constraintName: null };
      return findSchemaForeignKey(snapshot, s.schema, s.name, srcCol, t.schema, t.name, tgtCol);
    };
    return (
      <div className="h-full overflow-y-auto no-scrollbar p-2 space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between px-1">
          <span className="text-[10.5px] text-muted-foreground">
            Drag any circle dot on a column to connect tables, or add a join directly.
          </span>
          <button
            type="button"
            disabled={!canAddJoin}
            className={addBtnCls}
            onClick={() => {
              if (!canAddJoin) return;
              const t1 = state.tables[0];
              const t2 = state.tables[1];
              const c1 = (tableColumnsMap.get(t1.id) ?? [])[0] ?? "id";
              const c2 = (tableColumnsMap.get(t2.id) ?? [])[0] ?? "id";
              const fk = recomputeFk(state.tables, t1.id, c1, t2.id, c2);
              onChange((p) => ({
                ...p,
                joins: [
                  ...p.joins,
                  {
                    id: `join-manual-${Date.now()}`,
                    sourceTableId: t1.id,
                    sourceColumn: c1,
                    targetTableId: t2.id,
                    targetColumn: c2,
                    joinType: "INNER",
                    operator: "=",
                    isVerifiedFk: fk.isVerifiedFk,
                    constraintName: fk.constraintName,
                  },
                ],
              }));
            }}
          >
            <Plus className="w-3 h-3" /> Add Join
          </button>
        </div>

        {state.joins.length === 0 ? (
          <p className="text-muted-foreground py-4 text-center">
            {canAddJoin
              ? "No joins yet — drag a handle dot between two tables or click Add Join."
              : "Add at least 2 tables onto the canvas to create a join."}
          </p>
        ) : (
          <div className="divide-y divide-border/50">
            {state.joins.map((j) => (
              <div
                key={j.id}
                className={cn(
                  "flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-md transition-colors",
                  j.id === selectedJoinId ? "bg-primary/10" : "hover:bg-secondary/40"
                )}
              >
                <span
                  className={cn(
                    "inline-flex items-center gap-1 text-[9.5px] font-medium px-1.5 py-0.5 rounded-full w-[66px] justify-center shrink-0",
                    j.isVerifiedFk ? "bg-primary/15 text-primary" : "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                  )}
                >
                  {j.isVerifiedFk ? <><ShieldCheck className="w-2.5 h-2.5" /> FK</> : <><AlertCircle className="w-2.5 h-2.5" /> Manual</>}
                </span>
                <select
                  value={j.joinType}
                  onChange={(e) =>
                    onChange((p) => ({
                      ...p,
                      joins: p.joins.map((x) => (x.id === j.id ? { ...x, joinType: e.target.value as JoinType } : x)),
                    }))
                  }
                  className="h-6 rounded-md border border-border/70 bg-background px-1.5 text-[10.5px] text-foreground outline-none focus:border-primary/60"
                >
                  {JOIN_TYPES.map((jt) => <option key={jt} value={jt}>{jt} JOIN</option>)}
                </select>
                <select
                  value={`${j.sourceTableId}::${j.sourceColumn}`}
                  onChange={(e) => {
                    const [tId, col] = e.target.value.split("::");
                    onChange((p) => ({
                      ...p,
                      joins: p.joins.map((x) => {
                        if (x.id !== j.id) return x;
                        const fk = recomputeFk(p.tables, tId, col, x.targetTableId, x.targetColumn);
                        return { ...x, sourceTableId: tId, sourceColumn: col, isVerifiedFk: fk.isVerifiedFk, constraintName: fk.constraintName };
                      }),
                    }));
                  }}
                  className="h-6 rounded-md border border-border/70 bg-background px-1.5 text-[10.5px] font-mono text-foreground outline-none focus:border-primary/60"
                >
                  {state.tables.flatMap((t) =>
                    (tableColumnsMap.get(t.id) ?? []).map((c) => (
                      <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.name}.{c}</option>
                    ))
                  )}
                </select>
                <select
                  value={j.operator}
                  onChange={(e) =>
                    onChange((p) => ({
                      ...p,
                      joins: p.joins.map((x) => (x.id === j.id ? { ...x, operator: e.target.value as JoinOperator } : x)),
                    }))
                  }
                  className="h-6 w-12 rounded-md border border-border/70 bg-background px-1 text-[10.5px] font-mono text-foreground outline-none focus:border-primary/60"
                >
                  {JOIN_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
                </select>
                <select
                  value={`${j.targetTableId}::${j.targetColumn}`}
                  onChange={(e) => {
                    const [tId, col] = e.target.value.split("::");
                    onChange((p) => ({
                      ...p,
                      joins: p.joins.map((x) => {
                        if (x.id !== j.id) return x;
                        const fk = recomputeFk(p.tables, x.sourceTableId, x.sourceColumn, tId, col);
                        return { ...x, targetTableId: tId, targetColumn: col, isVerifiedFk: fk.isVerifiedFk, constraintName: fk.constraintName };
                      }),
                    }));
                  }}
                  className="h-6 rounded-md border border-border/70 bg-background px-1.5 text-[10.5px] font-mono text-foreground outline-none focus:border-primary/60"
                >
                  {state.tables.flatMap((t) =>
                    (tableColumnsMap.get(t.id) ?? []).map((c) => (
                      <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.name}.{c}</option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => onChange((p) => ({ ...p, joins: p.joins.filter((x) => x.id !== j.id) }))}
                  className="ml-auto p-1 text-muted-foreground hover:text-destructive rounded hover:bg-destructive/10 transition-colors"
                  title="Remove join"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === "where") {
    return (
      <div className="h-full overflow-y-auto no-scrollbar p-3 space-y-2 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground text-[10.5px]">Parameterized WHERE conditions</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={!firstTable}
              className={addBtnCls}
              onClick={() => {
                if (!firstTable) return;
                const cols = tableColumnsMap.get(firstTable.id) ?? [];
                onChange((p) => ({
                  ...p,
                  filters: [
                    ...p.filters,
                    { id: `flt-${Date.now()}`, logic: "AND", tableId: firstTable.id, column: cols[0] ?? "", operator: "=", value: "", groupId: null },
                  ],
                }));
              }}
            >
              <Plus className="w-3 h-3" /> Condition
            </button>
            <button
              type="button"
              disabled={!firstTable}
              className={cn(addBtnCls, "text-sky-600 dark:text-sky-400")}
              onClick={() =>
                onChange((p) => ({
                  ...p,
                  filterGroups: [...p.filterGroups, { id: `grp-${Date.now()}`, logic: "AND", innerLogic: "OR" }],
                }))
              }
            >
              <Plus className="w-3 h-3" /> AND/OR Group
            </button>
          </div>
        </div>
        {state.filters.filter((f) => !f.groupId).map((f, idx) => (
          <div key={f.id} className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-secondary/35 border border-border/70">
            {idx > 0 ? (
              <select
                value={f.logic}
                onChange={(e) =>
                  onChange((p) => ({
                    ...p,
                    filters: p.filters.map((x) => (x.id === f.id ? { ...x, logic: e.target.value as "AND" | "OR" } : x)),
                  }))
                }
                className={cn(selectCls, "text-primary w-16")}
              >
                <option value="AND">AND</option>
                <option value="OR">OR</option>
              </select>
            ) : (
              <span className="text-[10px] font-mono text-muted-foreground w-16 text-center">WHERE</span>
            )}
            <select
              value={`${f.tableId}::${f.column}`}
              onChange={(e) => {
                const [tId, col] = e.target.value.split("::");
                onChange((p) => ({ ...p, filters: p.filters.map((x) => (x.id === f.id ? { ...x, tableId: tId, column: col } : x)) }));
              }}
              className={selectCls}
            >
              {state.tables.flatMap((t) =>
                (tableColumnsMap.get(t.id) ?? []).map((c) => (
                  <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.alias}.{c}</option>
                ))
              )}
            </select>
            <select
              value={f.operator}
              onChange={(e) =>
                onChange((p) => ({ ...p, filters: p.filters.map((x) => (x.id === f.id ? { ...x, operator: e.target.value as FilterOperator } : x)) }))
              }
              className={selectCls}
            >
              {FILTER_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
            {f.operator !== "IS NULL" && f.operator !== "IS NOT NULL" && (
              <input
                value={f.value}
                onChange={(e) =>
                  onChange((p) => ({ ...p, filters: p.filters.map((x) => (x.id === f.id ? { ...x, value: e.target.value } : x)) }))
                }
                placeholder={f.operator === "IN" ? "a, b, c" : "value"}
                className={cn(inputCls, "w-44")}
              />
            )}
            <button
              type="button"
              onClick={() => onChange((p) => ({ ...p, filters: p.filters.filter((x) => x.id !== f.id) }))}
              className="ml-auto text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        {state.filterGroups.map((g) => (
          <div key={g.id} className="rounded-xl border border-sky-500/35 bg-sky-500/[0.06] p-2.5 space-y-1.5">
            <div className="flex items-center gap-2">
              <select
                value={g.logic}
                onChange={(e) =>
                  onChange((p) => ({ ...p, filterGroups: p.filterGroups.map((x) => (x.id === g.id ? { ...x, logic: e.target.value as "AND" | "OR" } : x)) }))
                }
                className={cn(selectCls, "text-sky-600 dark:text-sky-300")}
              >
                <option value="AND">AND</option>
                <option value="OR">OR</option>
              </select>
              <span className="text-muted-foreground">Group joined by</span>
              <select
                value={g.innerLogic}
                onChange={(e) =>
                  onChange((p) => ({ ...p, filterGroups: p.filterGroups.map((x) => (x.id === g.id ? { ...x, innerLogic: e.target.value as "AND" | "OR" } : x)) }))
                }
                className={cn(selectCls, "text-sky-600 dark:text-sky-300")}
              >
                <option value="OR">OR</option>
                <option value="AND">AND</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!firstTable) return;
                  const cols = tableColumnsMap.get(firstTable.id) ?? [];
                  onChange((p) => ({
                    ...p,
                    filters: [...p.filters, { id: `flt-${Date.now()}`, logic: g.innerLogic, tableId: firstTable.id, column: cols[0] ?? "", operator: "=", value: "", groupId: g.id }],
                  }));
                }}
                className="text-sky-600 dark:text-sky-300 hover:underline text-[10.5px]"
              >
                + Rule
              </button>
              <button
                type="button"
                onClick={() => onChange((p) => ({ ...p, filterGroups: p.filterGroups.filter((x) => x.id !== g.id), filters: p.filters.filter((f) => f.groupId !== g.id) }))}
                className="ml-auto text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
            {state.filters.filter((f) => f.groupId === g.id).map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-1.5 pl-3">
                <select
                  value={`${f.tableId}::${f.column}`}
                  onChange={(e) => {
                    const [tId, col] = e.target.value.split("::");
                    onChange((p) => ({ ...p, filters: p.filters.map((x) => (x.id === f.id ? { ...x, tableId: tId, column: col } : x)) }));
                  }}
                  className={selectCls}
                >
                  {state.tables.flatMap((t) =>
                    (tableColumnsMap.get(t.id) ?? []).map((c) => (
                      <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.alias}.{c}</option>
                    ))
                  )}
                </select>
                <select
                  value={f.operator}
                  onChange={(e) =>
                    onChange((p) => ({ ...p, filters: p.filters.map((x) => (x.id === f.id ? { ...x, operator: e.target.value as FilterOperator } : x)) }))
                  }
                  className={selectCls}
                >
                  {FILTER_OPS.slice(0, 8).map((op) => <option key={op} value={op}>{op}</option>)}
                </select>
                <input
                  value={f.value}
                  onChange={(e) =>
                    onChange((p) => ({ ...p, filters: p.filters.map((x) => (x.id === f.id ? { ...x, value: e.target.value } : x)) }))
                  }
                  placeholder="value"
                  className={cn(inputCls, "w-36")}
                />
                <button
                  type="button"
                  onClick={() => onChange((p) => ({ ...p, filters: p.filters.filter((x) => x.id !== f.id) }))}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  if (section === "group") {
    return (
      <div className="h-full overflow-y-auto no-scrollbar p-3 space-y-2 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground text-[10.5px]">GROUP BY columns</span>
          <button
            type="button"
            disabled={!firstTable}
            className={addBtnCls}
            onClick={() => {
              if (!firstTable) return;
              const cols = tableColumnsMap.get(firstTable.id) ?? [];
              if (!cols[0]) return;
              onChange((p) => ({ ...p, groupBy: [...p.groupBy, { tableId: firstTable.id, column: cols[0] }] }));
            }}
          >
            <Plus className="w-3 h-3" /> Add Group Column
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {state.groupBy.map((g, idx) => (
            <div key={`${g.tableId}-${g.column}-${idx}`} className="flex items-center gap-1 rounded-xl bg-secondary/40 border border-border/70 p-1.5">
              <select
                value={`${g.tableId}::${g.column}`}
                onChange={(e) => {
                  const [tId, col] = e.target.value.split("::");
                  onChange((p) => ({ ...p, groupBy: p.groupBy.map((item, i) => (i === idx ? { tableId: tId, column: col } : item)) }));
                }}
                className={selectCls}
              >
                {state.tables.flatMap((t) =>
                  (tableColumnsMap.get(t.id) ?? []).map((c) => (
                    <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.alias}.{c}</option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={() => onChange((p) => ({ ...p, groupBy: p.groupBy.filter((_, i) => i !== idx) }))}
                className="px-1 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === "having") {
    return (
      <div className="h-full overflow-y-auto no-scrollbar p-3 space-y-2 text-[11px]">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground text-[10.5px]">HAVING aggregate filters</span>
          <button
            type="button"
            disabled={!firstTable}
            className={addBtnCls}
            onClick={() => {
              if (!firstTable) return;
              const cols = tableColumnsMap.get(firstTable.id) ?? [];
              onChange((p) => ({
                ...p,
                having: [
                  ...p.having,
                  { id: `hav-${Date.now()}`, logic: "AND", aggregation: "COUNT", tableId: firstTable.id, column: cols[0] ?? "*", operator: ">", value: "1" },
                ],
              }));
            }}
          >
            <Plus className="w-3 h-3" /> Add HAVING
          </button>
        </div>
        {state.having.map((h) => (
          <div key={h.id} className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-secondary/35 border border-border/70">
            <select
              value={h.aggregation}
              onChange={(e) =>
                onChange((p) => ({ ...p, having: p.having.map((x) => (x.id === h.id ? { ...x, aggregation: e.target.value as Aggregation } : x)) }))
              }
              className={selectCls}
            >
              {AGGREGATIONS.filter((a) => a !== "NONE").map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <select
              value={`${h.tableId}::${h.column}`}
              onChange={(e) => {
                const [tId, col] = e.target.value.split("::");
                onChange((p) => ({ ...p, having: p.having.map((x) => (x.id === h.id ? { ...x, tableId: tId, column: col } : x)) }));
              }}
              className={selectCls}
            >
              {state.tables.flatMap((t) =>
                (tableColumnsMap.get(t.id) ?? []).map((c) => (
                  <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.alias}.{c}</option>
                ))
              )}
            </select>
            <select
              value={h.operator}
              onChange={(e) =>
                onChange((p) => ({ ...p, having: p.having.map((x) => (x.id === h.id ? { ...x, operator: e.target.value as JoinOperator } : x)) }))
              }
              className={selectCls}
            >
              {JOIN_OPS.map((op) => <option key={op} value={op}>{op}</option>)}
            </select>
            <input
              value={h.value}
              onChange={(e) =>
                onChange((p) => ({ ...p, having: p.having.map((x) => (x.id === h.id ? { ...x, value: e.target.value } : x)) }))
              }
              className={cn(inputCls, "w-24")}
            />
            <button
              type="button"
              onClick={() => onChange((p) => ({ ...p, having: p.having.filter((x) => x.id !== h.id) }))}
              className="ml-auto text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto no-scrollbar p-3 space-y-2 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-muted-foreground">
            LIMIT
            <input
              type="number"
              min={1}
              max={1000}
              value={state.limit ?? ""}
              onChange={(e) =>
                onChange((p) => ({ ...p, limit: e.target.value ? Math.min(1000, Math.max(1, Number(e.target.value))) : null }))
              }
              className={cn(inputCls, "w-20")}
            />
          </label>
          <label className="flex items-center gap-1.5 text-muted-foreground">
            OFFSET
            <input
              type="number"
              min={0}
              value={state.offset ?? ""}
              onChange={(e) =>
                onChange((p) => ({ ...p, offset: e.target.value ? Math.max(0, Number(e.target.value)) : null }))
              }
              className={cn(inputCls, "w-20")}
            />
          </label>
        </div>
        <button
          type="button"
          disabled={!firstTable}
          className={addBtnCls}
          onClick={() => {
            if (!firstTable) return;
            const cols = tableColumnsMap.get(firstTable.id) ?? [];
            if (!cols[0]) return;
            onChange((p) => ({
              ...p,
              orderBy: [...p.orderBy, { id: `ord-${Date.now()}`, tableId: firstTable.id, column: cols[0], aggregation: "NONE", direction: "DESC" }],
            }));
          }}
        >
          <Plus className="w-3 h-3" /> Add Sort
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {state.orderBy.map((o) => (
          <div key={o.id} className="flex items-center gap-1.5 rounded-xl bg-secondary/40 border border-border/70 p-1.5">
            <select
              value={`${o.tableId}::${o.column}`}
              onChange={(e) => {
                const [tId, col] = e.target.value.split("::");
                onChange((p) => ({ ...p, orderBy: p.orderBy.map((x) => (x.id === o.id ? { ...x, tableId: tId, column: col } : x)) }));
              }}
              className={selectCls}
            >
              {state.tables.flatMap((t) =>
                (tableColumnsMap.get(t.id) ?? []).map((c) => (
                  <option key={`${t.id}::${c}`} value={`${t.id}::${c}`}>{t.alias}.{c}</option>
                ))
              )}
            </select>
            <select
              value={o.direction}
              onChange={(e) =>
                onChange((p) => ({ ...p, orderBy: p.orderBy.map((x) => (x.id === o.id ? { ...x, direction: e.target.value as "ASC" | "DESC" } : x)) }))
              }
              className={selectCls}
            >
              <option value="ASC">ASC</option>
              <option value="DESC">DESC</option>
            </select>
            <button
              type="button"
              onClick={() => onChange((p) => ({ ...p, orderBy: p.orderBy.filter((x) => x.id !== o.id) }))}
              className="px-1 text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
