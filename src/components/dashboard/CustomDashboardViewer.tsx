"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronUp,
  Gauge,
  GitFork,
  Layers,
  LayoutGrid,
  Loader2,
  PieChart,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Table2,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  deleteCustomDashboardAction,
  getCustomDashboardByIdAction,
  rebuildCustomDashboardAction,
  type SidebarCustomDashboardItem,
} from "@/src/actions/customDashboards";
import {
  executeDashboardWidgetsBatchAction,
  type WidgetExecutionResult,
} from "@/src/actions/dashboardAgent";
import type {
  DashboardSection,
  DashboardWidgetSpec,
  FilterValueMap,
  SavedDashboardDTO,
} from "@/src/lib/intelligence/dashboard-types";
import { DashboardChartCard } from "./DashboardChartCard";
import { ActionTooltip, InfoTip } from "@/src/components/ui/info-tip";
import { Button } from "@/src/components/ui/button";
import { cn } from "@/src/lib/utils";
import { toast } from "sonner";

const SECTION_META: Record<
  DashboardSection,
  { label: string; desc: string; icon: React.ComponentType<{ className?: string }> }
> = {
  kpis: {
    label: "Key Metrics",
    desc: "Live record counts and numeric measures across tables in this dashboard group",
    icon: Gauge,
  },
  trends: {
    label: "Trends & Time Series",
    desc: "Monthly volume and metric trends from temporal columns in this group",
    icon: TrendingUp,
  },
  breakdowns: {
    label: "Distributions & Breakdowns",
    desc: "Category donuts, segment bars, and table volume comparisons",
    icon: PieChart,
  },
  relationships: {
    label: "Relationships & Correlations",
    desc: "Cross-table foreign-key JOIN rankings, correlations, and radar profiles",
    icon: GitFork,
  },
  snapshots: {
    label: "Record Snapshots",
    desc: "Latest non-sensitive entries from this dashboard group",
    icon: Table2,
  },
};

const SECTION_ORDER: DashboardSection[] = [
  "kpis",
  "trends",
  "breakdowns",
  "relationships",
  "snapshots",
];

function inferSection(w: DashboardWidgetSpec): DashboardSection {
  if (w.section) return w.section;
  if (w.type === "kpi") return "kpis";
  if (w.type === "area" || w.type === "line" || w.type === "composed") return "trends";
  if (w.type === "pie" || w.type === "bar") return "breakdowns";
  if (w.type === "scatter" || w.type === "radar") return "relationships";
  return "snapshots";
}

export function CustomDashboardViewer({ dashboardId }: { dashboardId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [accessRestricted, setAccessRestricted] = useState(false);
  const [allowedDashboards, setAllowedDashboards] = useState<SidebarCustomDashboardItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<SavedDashboardDTO | null>(null);
  const [connectionName, setConnectionName] = useState<string>("");
  const [isOwner, setIsOwner] = useState(false);
  const [assignedMemberCount, setAssignedMemberCount] = useState(0);

  const [filterValues, setFilterValues] = useState<FilterValueMap>({});
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [sectionFilter, setSectionFilter] = useState<DashboardSection | "all">("all");
  const [refreshTick, setRefreshTick] = useState(0);
  const [widgetResults, setWidgetResults] = useState<Record<string, WidgetExecutionResult>>({});
  const [batchLoading, setBatchLoading] = useState(true);
  const [initialReady, setInitialReady] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const navReleasedRef = useRef(false);

  const releaseNavHold = useCallback(() => {
    if (!navReleasedRef.current) {
      navReleasedRef.current = true;
      window.dispatchEvent(new Event("datalens:nav-release"));
    }
  }, []);

  const applyDashboardResponse = useCallback(
    (res: Awaited<ReturnType<typeof getCustomDashboardByIdAction>>) => {
      if (!res.success || !res.dashboard) {
        setDashboard(null);
        setAccessRestricted(Boolean(res.accessRestricted));
        setAllowedDashboards(res.allowedDashboards ?? []);
        setError(res.error || "Unable to load custom dashboard.");
        setBatchLoading(false);
        setLoading(false);
        setInitialReady(true);
        releaseNavHold();
        return;
      }

      setDashboard(res.dashboard);
      setConnectionName(res.connectionName ?? "");
      setIsOwner(Boolean(res.isOwner));
      setAssignedMemberCount(res.assignedMemberIds?.length ?? 0);
      setFilterValues({});
      setSectionFilter("all");
      setBatchLoading(true);
      try {
        localStorage.setItem("last_connection_id", res.dashboard.connectionId);
      } catch {
        // ignore
      }
      setLoading(false);
    },
    [releaseNavHold]
  );

  useEffect(() => {
    let cancelled = false;
    navReleasedRef.current = false;
    window.dispatchEvent(new Event("datalens:nav-hold"));

    getCustomDashboardByIdAction(dashboardId)
      .then((res) => {
        if (!cancelled) applyDashboardResponse(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load custom dashboard.");
          setBatchLoading(false);
          setLoading(false);
          setInitialReady(true);
          releaseNavHold();
        }
      });

    return () => {
      cancelled = true;
      releaseNavHold();
    };
  }, [dashboardId, applyDashboardResponse, releaseNavHold]);

  const activeFiltersJson = useMemo(() => JSON.stringify(filterValues), [filterValues]);

  useEffect(() => {
    if (!dashboard) {
      return;
    }

    let cancelled = false;
    executeDashboardWidgetsBatchAction(
      dashboard.connectionId,
      dashboard.spec.widgets,
      filterValues,
      {
        dashboardId: dashboard.id,
        filterSpecs: dashboard.spec.filters,
      }
    )
      .then((res) => {
        if (cancelled) return;
        setWidgetResults(res.results ?? {});
        if (!res.success && res.error) {
          setError(res.error);
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to execute dashboard widgets.");
      })
      .finally(() => {
        if (!cancelled) {
          setBatchLoading(false);
          setInitialReady(true);
          releaseNavHold();
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashboard?.id, dashboard?.updatedAt, activeFiltersJson, refreshTick]);

  const groupedSections = useMemo(() => {
    if (!dashboard) return [];
    const buckets: Record<DashboardSection, DashboardWidgetSpec[]> = {
      kpis: [],
      trends: [],
      breakdowns: [],
      relationships: [],
      snapshots: [],
    };
    for (const w of dashboard.spec.widgets) {
      buckets[inferSection(w)].push(w);
    }
    return SECTION_ORDER.filter((sec) => buckets[sec].length > 0).map((sec) => ({
      id: sec,
      meta: SECTION_META[sec],
      widgets: buckets[sec],
    }));
  }, [dashboard]);

  const visibleSections = useMemo(
    () =>
      sectionFilter === "all"
        ? groupedSections
        : groupedSections.filter((s) => s.id === sectionFilter),
    [groupedSections, sectionFilter]
  );

  const handleRebuild = async () => {
    if (!dashboard || rebuilding) return;
    setRebuilding(true);
    const res = await rebuildCustomDashboardAction(dashboard.connectionId, dashboard.id);
    setRebuilding(false);
    if (!res.success || !res.dashboard) {
      toast.error(res.error || "Failed to rebuild custom dashboard.");
      return;
    }
    setDashboard(res.dashboard);
    setBatchLoading(true);
    setRefreshTick((t) => t + 1);
    window.dispatchEvent(new CustomEvent("datalens:custom-dashboards-updated"));
    toast.success("Custom dashboard charts rebuilt from assigned tables.");
  };

  const handleDelete = async () => {
    if (!dashboard || deleting) return;
    setDeleting(true);
    const res = await deleteCustomDashboardAction(dashboard.connectionId, dashboard.id);
    setDeleting(false);
    if (!res.success) {
      toast.error(res.error || "Failed to delete dashboard.");
      return;
    }
    window.dispatchEvent(new CustomEvent("datalens:custom-dashboards-updated"));
    toast.success(`Deleted "${dashboard.groupName || dashboard.title}".`);
    router.push("/dashboard");
  };

  const activeFilterCount = Object.values(filterValues).filter(
    (fv) => Boolean(fv.from || fv.to || (fv.value && fv.value.trim()))
  ).length;

  const updateFilter = (
    filterId: string,
    patch: Partial<{ from: string; to: string; value: string }>
  ) => {
    setBatchLoading(true);
    setFilterValues((prev) => ({
      ...prev,
      [filterId]: { ...(prev[filterId] ?? {}), ...patch },
    }));
  };

  if (loading || !initialReady) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-border/60 bg-card/60 p-6 flex items-center gap-3">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-500 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-foreground">
              Loading custom dashboard &amp; live charts…
            </p>
            <p className="text-xs text-muted-foreground">
              Executing read-only queries for your assigned table group
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 1, 1, 1, 2, 2, 2, 2].map((span, idx) => (
            <div
              key={idx}
              className={cn(
                "rounded-2xl border border-border/50 bg-card/40 p-5 animate-pulse",
                span === 2 ? "lg:col-span-2 h-72" : "lg:col-span-1 h-32"
              )}
            />
          ))}
        </div>
      </div>
    );
  }

  if (accessRestricted) {
    return (
      <div className="max-w-lg mx-auto my-20 rounded-2xl border border-border/70 bg-card/75 p-8 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5 text-amber-500" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold tracking-tight">Dashboard Access Restricted</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {error ||
              "This custom dashboard group is protected by RBAC. You can only view dashboard pages assigned to your group."}
          </p>
        </div>

        {allowedDashboards.length > 0 ? (
          <div className="pt-2 space-y-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              Your Assigned Dashboard Pages:
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {allowedDashboards.map((d) => (
                <Link key={d.id} href={`/dashboard/custom/${encodeURIComponent(d.id)}`}>
                  <Button size="sm" variant="outline" className="gap-1.5 rounded-full text-xs">
                    <LayoutGrid className="w-3.5 h-3.5 text-primary" />
                    {d.groupName || d.title}
                  </Button>
                </Link>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            Ask the connection owner to assign you to a custom dashboard group in Team &amp; Governance.
          </p>
        )}
      </div>
    );
  }

  if (!dashboard) {
    return (
      <div className="max-w-lg mx-auto my-20 rounded-2xl border border-border/70 bg-card/70 p-8 text-center space-y-3">
        <LayoutGrid className="w-8 h-8 text-muted-foreground/50 mx-auto" />
        <p className="text-sm font-semibold">{error || "Custom dashboard not found."}</p>
        <Link href="/dashboard">
          <Button size="sm" variant="outline" className="rounded-full">
            Return to Dashboard
          </Button>
        </Link>
      </div>
    );
  }

  const assignedTables = dashboard.assignedTables ?? [];

  return (
    <div className="space-y-6">
      {/* Custom Dashboard Header */}
      <div className="rounded-2xl border border-border/70 bg-gradient-to-br from-card via-card/90 to-primary/[0.04] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-primary">
              <Layers className="w-3 h-3" /> Custom Dashboard
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-3 h-3" /> RBAC Scoped
            </span>
            {connectionName && (
              <span className="text-[11px] text-muted-foreground">{connectionName}</span>
            )}
            <span className="text-[11px] text-muted-foreground tabular-nums">
              · {dashboard.spec.widgets.length} charts
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight truncate">
            {dashboard.groupName || dashboard.title}
          </h1>

          {dashboard.description && (
            <p className="text-xs text-muted-foreground max-w-2xl">{dashboard.description}</p>
          )}

          {assignedTables.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10.5px] font-medium text-muted-foreground mr-0.5">
                Tables:
              </span>
              {assignedTables.map((tbl) => (
                <span
                  key={tbl}
                  className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 py-0.5 text-[11px] font-mono"
                >
                  <Table2 className="w-3 h-3 text-primary" />
                  {tbl.includes(".") ? tbl.split(".").pop() : tbl}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <ActionTooltip label="Refresh all live queries in this dashboard">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setBatchLoading(true);
                setRefreshTick((t) => t + 1);
              }}
              className="h-9 rounded-full gap-1.5 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </Button>
          </ActionTooltip>

          {isOwner && (
            <>
              <ActionTooltip label="Regenerate charts from the tables assigned to this group">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={rebuilding}
                  onClick={handleRebuild}
                  className="h-9 rounded-full gap-1.5 text-xs"
                >
                  <RotateCcw className={cn("w-3.5 h-3.5", rebuilding && "animate-spin")} />
                  Rebuild
                </Button>
              </ActionTooltip>

              {dashboard.connectionId !== "demo-neon-db" && (
                <Link href={`/dashboard/team/${encodeURIComponent(dashboard.connectionId)}?tab=custom_dashboards`}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 rounded-full gap-1.5 text-xs"
                  >
                    <Users className="w-3.5 h-3.5 text-primary" />
                    Edit Members ({assignedMemberCount})
                  </Button>
                </Link>
              )}

              <Link href={`/dashboard/custom?connectionId=${encodeURIComponent(dashboard.connectionId)}`}>
                <Button size="sm" className="h-9 rounded-full gap-1.5 text-xs">
                  <Plus className="w-3.5 h-3.5" />
                  Create Custom
                </Button>
              </Link>

              <ActionTooltip label="Delete this custom dashboard">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="h-9 w-9 p-0 rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </ActionTooltip>
            </>
          )}
        </div>
      </div>

      {/* Section Focus Bar + Filters */}
      <div className="space-y-2.5">
        {groupedSections.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSectionFilter("all")}
              className={cn(
                "inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border transition-all",
                sectionFilter === "all"
                  ? "bg-primary/10 text-primary border-primary/30 font-medium"
                  : "bg-card/40 text-muted-foreground border-border/60 hover:text-foreground hover:border-border"
              )}
            >
              All Sections
              <span className="text-[10px] opacity-75 tabular-nums">
                {dashboard.spec.widgets.length}
              </span>
            </button>
            {groupedSections.map((sec) => {
              const Icon = sec.meta.icon;
              const active = sectionFilter === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSectionFilter(sec.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border transition-all",
                    active
                      ? "bg-primary/10 text-primary border-primary/30 font-medium"
                      : "bg-card/40 text-muted-foreground border-border/60 hover:text-foreground hover:border-border"
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {sec.meta.label}
                  <span className="text-[10px] opacity-75 tabular-nums">
                    {sec.widgets.length}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {dashboard.spec.filters.length > 0 && (
          <div className="rounded-2xl border border-border/60 bg-card/50 backdrop-blur-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-border/40 bg-muted/20">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="text-xs font-semibold text-foreground">Filters</span>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-secondary text-muted-foreground tabular-nums">
                  {dashboard.spec.filters.length} available
                </span>
                {activeFilterCount > 0 && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/15 text-primary tabular-nums">
                    {activeFilterCount} active
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBatchLoading(true);
                      setFilterValues({});
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-secondary/60"
                  >
                    <X className="w-3 h-3" />
                    Clear all
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFiltersOpen((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground px-2 py-1 rounded-md hover:bg-secondary/60"
                >
                  {filtersOpen ? (
                    <>
                      Hide <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      Show <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {filtersOpen && (
              <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {dashboard.spec.filters.map((f) => {
                  const val = filterValues[f.id] ?? {};
                  const labelText = f.label.replace(/_/g, " ");

                  if (f.type === "date_range") {
                    const isSet = Boolean(val.from || val.to);
                    return (
                      <div
                        key={f.id}
                        className={cn(
                          "rounded-xl border px-3 py-2.5 bg-background/70 space-y-1.5",
                          isSet ? "border-primary/40 bg-primary/[0.03]" : "border-border/60"
                        )}
                      >
                        <span className="block text-[11px] font-medium text-muted-foreground capitalize truncate">
                          {labelText}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="date"
                            value={val.from ?? ""}
                            onChange={(e) => updateFilter(f.id, { from: e.target.value })}
                            className="h-8 flex-1 min-w-0 rounded-lg border border-border/70 bg-background px-2 text-xs"
                          />
                          <span className="text-muted-foreground/60 text-xs">to</span>
                          <input
                            type="date"
                            value={val.to ?? ""}
                            onChange={(e) => updateFilter(f.id, { to: e.target.value })}
                            className="h-8 flex-1 min-w-0 rounded-lg border border-border/70 bg-background px-2 text-xs"
                          />
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={f.id}
                      className="rounded-xl border border-border/60 px-3 py-2.5 bg-background/70 space-y-1.5"
                    >
                      <span className="block text-[11px] font-medium text-muted-foreground capitalize truncate">
                        {labelText}
                      </span>
                      <input
                        type="text"
                        value={val.value ?? ""}
                        onChange={(e) => updateFilter(f.id, { value: e.target.value })}
                        placeholder={`Filter ${labelText.toLowerCase()}…`}
                        className="h-8 w-full rounded-lg border border-border/70 bg-background px-2.5 text-xs"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Charts Grid */}
      <div className="space-y-9">
        {visibleSections.map((sec) => {
          const Icon = sec.meta.icon;
          return (
            <section key={sec.id} className="space-y-3.5">
              <div className="flex items-center gap-2 px-0.5">
                <div className="w-6 h-6 rounded-lg bg-secondary/80 border border-border/60 flex items-center justify-center">
                  <Icon className="w-3.5 h-3.5 text-primary" />
                </div>
                <h3 className="text-sm font-semibold tracking-tight text-foreground">
                  {sec.meta.label}
                </h3>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-secondary/70 text-muted-foreground tabular-nums">
                  {sec.widgets.length}
                </span>
                <InfoTip label={sec.meta.desc} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {sec.widgets.map((widget) => (
                  <DashboardChartCard
                    key={`${dashboard.id}-${widget.id}`}
                    connectionId={dashboard.connectionId}
                    widget={widget}
                    filterValues={filterValues}
                    filterSpecs={dashboard.spec.filters}
                    prefetched={widgetResults[widget.id]}
                    batchLoading={batchLoading}
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
