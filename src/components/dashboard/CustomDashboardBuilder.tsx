"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BarChart3,
  Check,
  Database,
  GripVertical,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  PieChart,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  createCustomDashboardsBatchAction,
  getCustomDashboardBuilderContextAction,
  type CustomDashboardMemberSummary,
} from "@/src/actions/customDashboards";
import { getUserConnections } from "@/src/actions/db";
import type { SafeConnectionDTO } from "@/src/lib/security/connections";
import type { SchemaExplorerSummary } from "@/src/lib/intelligence/dashboard-intent";
import { authClient } from "@/src/components/landing/auth";
import { SourceSwitcher } from "./SourceSwitcher";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Switch } from "@/src/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { cn } from "@/src/lib/utils";
import { toast } from "sonner";

const DEMO_ID = "demo-neon-db";

const PRESET_DASHBOARD_NAMES = [
  "Labs",
  "Inventory",
  "Stock",
  "Miscellaneous",
  "Operations",
  "Finance",
  "Sales",
];

const GROUP_ACCENTS = [
  { badge: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30", dot: "bg-emerald-500" },
  { badge: "bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/30", dot: "bg-blue-500" },
  { badge: "bg-violet-500/12 text-violet-600 dark:text-violet-400 border-violet-500/30", dot: "bg-violet-500" },
  { badge: "bg-amber-500/12 text-amber-600 dark:text-amber-400 border-amber-500/30", dot: "bg-amber-500" },
  { badge: "bg-cyan-500/12 text-cyan-600 dark:text-cyan-400 border-cyan-500/30", dot: "bg-cyan-500" },
  { badge: "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30", dot: "bg-rose-500" },
];

type DraftGroup = {
  id: string;
  name: string;
  description: string;
  tables: string[];
};

function estimateChartsForTables(
  selectedTables: string[],
  schema: SchemaExplorerSummary | null
): { kpis: number; trends: number; breakdowns: number; relationships: number } {
  if (!schema || selectedTables.length === 0) {
    return { kpis: 0, trends: 0, breakdowns: 0, relationships: 0 };
  }
  const selectedSet = new Set(selectedTables.map((t) => t.toLowerCase()));
  const shortSet = new Set(
    selectedTables.map((t) => (t.includes(".") ? t.split(".").pop()! : t).toLowerCase())
  );

  const tables = schema.tables.filter(
    (t) => selectedSet.has(t.fullName.toLowerCase()) || shortSet.has(t.name.toLowerCase())
  );

  let kpis = 0;
  let trends = 0;
  let breakdowns = tables.length >= 2 ? 1 : 0;

  for (const t of tables) {
    kpis += 1;
    const hasDate = t.columns.some((c) => /date|time|timestamp/i.test(c.dataType));
    const hasMeasure = t.columns.some(
      (c) =>
        !c.isPrimaryKey &&
        !c.isForeignKey &&
        /(int|numeric|decimal|float|double|real|money)/i.test(c.dataType)
    );
    const catCount = t.columns.filter(
      (c) =>
        /(char|text|enum|bool)/i.test(c.dataType) &&
        /(status|type|category|tier|plan|role|state|priority|department)/i.test(c.name)
    ).length;

    if (hasDate) trends += hasMeasure ? 2 : 1;
    if (hasMeasure) kpis += 1;
    breakdowns += Math.min(3, catCount);
  }

  const relationships = schema.relationships.filter(
    (r) =>
      shortSet.has(r.sourceTable.toLowerCase()) &&
      shortSet.has(r.targetTable.toLowerCase())
  ).length;

  return { kpis: Math.min(8, kpis), trends, breakdowns, relationships };
}

export function CustomDashboardBuilder({
  initialConnectionId,
}: {
  initialConnectionId?: string;
}) {
  const router = useRouter();
  const { data: session } = authClient.useSession();

  const [connectionId, setConnectionId] = useState<string>(() => {
    if (initialConnectionId) return initialConnectionId;
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("last_connection_id") || DEMO_ID;
      } catch {
        return DEMO_ID;
      }
    }
    return DEMO_ID;
  });
  const [connections, setConnections] = useState<SafeConnectionDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [connectionName, setConnectionName] = useState("");
  const [isDemo, setIsDemo] = useState(false);
  const [schemaContext, setSchemaContext] = useState<SchemaExplorerSummary | null>(null);
  const [existingMembers, setExistingMembers] = useState<CustomDashboardMemberSummary[]>([]);
  const [connRbacEnabled, setConnRbacEnabled] = useState(false);
  const [existingCustomCount, setExistingCustomCount] = useState(0);

  // Sidebar table search & filter
  const [tableSearch, setTableSearch] = useState("");
  const [tableFilter, setTableFilter] = useState<"all" | "unassigned">("all");
  const [draggingTable, setDraggingTable] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);

  // Dashboard groups
  const [groups, setGroups] = useState<DraftGroup[]>([
    { id: "group-1", name: "Labs", description: "", tables: [] },
  ]);
  const [activeGroupId, setActiveGroupId] = useState<string>("group-1");
  const [customGroupInput, setCustomGroupInput] = useState("");

  // RBAC Security Popup Modal state
  const [rbacModalOpen, setRbacModalOpen] = useState(false);
  const [rbacToggleOn, setRbacToggleOn] = useState(false);
  const [groupMembersMap, setGroupMembersMap] = useState<Record<string, string[]>>({});
  const [quickEmail, setQuickEmail] = useState("");
  const [quickEmailGroups, setQuickEmailGroups] = useState<string[]>([]);
  const [pendingNewTeammates, setPendingNewTeammates] = useState<
    Array<{ email: string; groupIds: string[] }>
  >([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid) return;
    getUserConnections(uid).then((res) => {
      if (res.success && res.data) {
        setConnections(res.data);
      }
    });
  }, [session?.user?.id]);

  const applyContextResponse = useCallback(
    (res: Awaited<ReturnType<typeof getCustomDashboardBuilderContextAction>>) => {
      if (!res.success || !res.data) {
        setError(res.error || "Unable to load schema tables for custom dashboards.");
        setSchemaContext(null);
      } else {
        setConnectionName(res.data.connectionName);
        setIsDemo(res.data.isDemo);
        setSchemaContext(res.data.schemaContext);
        setExistingMembers(res.data.members);
        setConnRbacEnabled(res.data.rbacEnabled);
        setRbacToggleOn(res.data.rbacEnabled);
        setExistingCustomCount(res.data.existingCustomDashboards.length);
      }
      setLoading(false);
    },
    []
  );

  useEffect(() => {
    if (!connectionId) return;
    let cancelled = false;
    getCustomDashboardBuilderContextAction(connectionId).then((res) => {
      if (!cancelled) applyContextResponse(res);
    });
    return () => {
      cancelled = true;
    };
  }, [connectionId, applyContextResponse]);

  const handleSwitchConnection = (newConnId: string) => {
    if (!newConnId || newConnId === connectionId) return;
    setLoading(true);
    setError(null);
    setConnectionId(newConnId);
    try {
      localStorage.setItem("last_connection_id", newConnId);
    } catch {
      // ignore
    }
    setGroups([{ id: "group-1", name: "Labs", description: "", tables: [] }]);
    setActiveGroupId("group-1");
  };

  // Map each table -> list of groups containing it
  const groupsByTable = useMemo(() => {
    const map = new Map<string, DraftGroup[]>();
    for (const g of groups) {
      for (const t of g.tables) {
        const list = map.get(t) ?? [];
        list.push(g);
        map.set(t, list);
      }
    }
    return map;
  }, [groups]);

  const allTables = useMemo(() => schemaContext?.tables ?? [], [schemaContext]);

  const filteredTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return allTables.filter((t) => {
      if (tableFilter === "unassigned" && (groupsByTable.get(t.fullName)?.length ?? 0) > 0) {
        return false;
      }
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.fullName.toLowerCase().includes(q) ||
        t.columns.some((c) => c.name.toLowerCase().includes(q))
      );
    });
  }, [allTables, tableSearch, tableFilter, groupsByTable]);

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? groups[0] ?? null;

  const addGroup = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const existing = groups.find(
      (g) => g.name.trim().toLowerCase() === clean.toLowerCase()
    );
    if (existing) {
      setActiveGroupId(existing.id);
      toast.info(`Selected existing "${existing.name}" group.`);
      return;
    }
    const newId = `group-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setGroups((prev) => [...prev, { id: newId, name: clean, description: "", tables: [] }]);
    setActiveGroupId(newId);
  };

  const removeGroup = (groupId: string) => {
    if (groups.length <= 1) {
      toast.error("Keep at least one dashboard group.");
      return;
    }
    setGroups((prev) => {
      const next = prev.filter((g) => g.id !== groupId);
      if (activeGroupId === groupId && next[0]) {
        setActiveGroupId(next[0].id);
      }
      return next;
    });
  };

  const updateGroup = (groupId: string, patch: Partial<DraftGroup>) => {
    setGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, ...patch } : g)));
  };

  const assignTableToGroup = (tableFullName: string, targetGroupId: string, toggle = false) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== targetGroupId) return g;
        const exists = g.tables.includes(tableFullName);
        if (exists) {
          return toggle
            ? { ...g, tables: g.tables.filter((t) => t !== tableFullName) }
            : g;
        }
        return { ...g, tables: [...g.tables, tableFullName] };
      })
    );
    setActiveGroupId(targetGroupId);
  };

  const removeTableFromGroup = (tableFullName: string, groupId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, tables: g.tables.filter((t) => t !== tableFullName) }
          : g
      )
    );
  };

  const handleOpenCreateModal = () => {
    const namedGroups = groups.filter((g) => g.name.trim().length > 0);
    if (namedGroups.length === 0) {
      toast.error("Please give your dashboard group a name.");
      return;
    }
    const emptyGroup = namedGroups.find((g) => g.tables.length === 0);
    if (emptyGroup) {
      toast.error(
        `Add at least one table to "${emptyGroup.name}" (drag or click tables from the sidebar).`
      );
      setActiveGroupId(emptyGroup.id);
      return;
    }

    // Initialize member assignment map for any new groups
    setGroupMembersMap((prev) => {
      const next = { ...prev };
      for (const g of namedGroups) {
        if (!next[g.id]) next[g.id] = [];
      }
      return next;
    });
    setQuickEmailGroups(namedGroups.map((g) => g.id));
    setRbacToggleOn(connRbacEnabled);
    setRbacModalOpen(true);
  };

  const toggleMemberForGroup = (groupId: string, memberId: string) => {
    setGroupMembersMap((prev) => {
      const current = prev[groupId] ?? [];
      const next = current.includes(memberId)
        ? current.filter((id) => id !== memberId)
        : [...current, memberId];
      return { ...prev, [groupId]: next };
    });
  };

  const handleAddQuickTeammate = () => {
    const clean = quickEmail.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      toast.error("Enter a valid teammate email address.");
      return;
    }
    // Check if already in existingMembers
    const existing = existingMembers.find((m) => m.email.toLowerCase() === clean);
    if (existing) {
      setGroupMembersMap((prev) => {
        const next = { ...prev };
        for (const gid of quickEmailGroups) {
          const curr = next[gid] ?? [];
          if (!curr.includes(existing.id)) next[gid] = [...curr, existing.id];
        }
        return next;
      });
      setQuickEmail("");
      toast.success(`Assigned existing member ${clean}.`);
      return;
    }

    setPendingNewTeammates((prev) => {
      const filtered = prev.filter((t) => t.email !== clean);
      return [...filtered, { email: clean, groupIds: [...quickEmailGroups] }];
    });
    setQuickEmail("");
    toast.success(`Added ${clean} to selected dashboard group(s).`);
  };

  const handleConfirmCreate = async () => {
    if (!rbacToggleOn) {
      toast.error("Turn on RBAC security first to proceed with custom dashboards.");
      return;
    }
    const readyGroups = groups.filter(
      (g) => g.name.trim().length > 0 && g.tables.length > 0
    );
    if (readyGroups.length === 0) return;

    setSubmitting(true);
    try {
      const groupIndexById = new Map(readyGroups.map((g, idx) => [g.id, idx]));
      const newTeammatesPayload = pendingNewTeammates
        .map((t) => ({
          email: t.email,
          groupIndexes: t.groupIds
            .map((gid) => groupIndexById.get(gid))
            .filter((idx): idx is number => idx !== undefined),
        }))
        .filter((t) => t.groupIndexes.length > 0);

      const res = await createCustomDashboardsBatchAction({
        connectionId,
        enableRbac: true,
        groups: readyGroups.map((g) => ({
          name: g.name.trim(),
          description: g.description.trim() || undefined,
          tables: g.tables,
          memberIds: groupMembersMap[g.id] ?? [],
        })),
        newTeammates: newTeammatesPayload,
      });

      if (!res.success || !res.dashboards || res.dashboards.length === 0) {
        toast.error(res.error || "Failed to create custom dashboards.");
        setSubmitting(false);
        return;
      }

      window.dispatchEvent(new CustomEvent("datalens:connections-updated"));
      window.dispatchEvent(new CustomEvent("datalens:custom-dashboards-updated"));

      toast.success(
        `Created ${res.dashboards.length} custom dashboard${res.dashboards.length > 1 ? "s" : ""} with RBAC security enabled!`
      );
      setRbacModalOpen(false);
      router.push(`/dashboard/custom/${encodeURIComponent(res.dashboards[0].id)}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to create dashboards.");
      setSubmitting(false);
    }
  };

  const readyGroupsCount = groups.filter(
    (g) => g.name.trim().length > 0 && g.tables.length > 0
  ).length;

  return (
    <div className="space-y-5">
      {/* Top Studio Header */}
      <div className="rounded-2xl border border-border/70 bg-gradient-to-br from-card via-card/90 to-primary/[0.04] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground px-2.5 py-1 rounded-lg border border-border/60 bg-background/60 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Dashboard
            </Link>
            <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-primary">
              <Sparkles className="w-3 h-3" /> Custom Dashboard Studio
            </span>
            {connectionName && (
              <span className="text-[11px] font-medium text-foreground/80">
                {connectionName}
              </span>
            )}
            {existingCustomCount > 0 && (
              <span className="text-[11px] text-muted-foreground">
                {existingCustomCount} existing custom dashboard{existingCustomCount !== 1 ? "s" : ""}
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            Create Custom Dashboards
          </h1>
          <p className="text-xs text-muted-foreground max-w-2xl">
            Organize tables into dedicated dashboard groups (such as Labs, Inventory, Stock, or Miscellaneous). Drag or click tables from the sidebar into each group to automatically generate tailored charts and enforce RBAC access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <SourceSwitcher
            variant="header"
            activeId={connectionId}
            connections={connections}
            onSelect={handleSwitchConnection}
          />
          <Button
            type="button"
            onClick={handleOpenCreateModal}
            disabled={loading || readyGroupsCount === 0}
            className="h-9 px-5 rounded-full gap-2 font-semibold shadow-sm"
          >
            <LayoutGrid className="w-4 h-4" />
            Create
            {readyGroupsCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-primary-foreground/20 text-[10px] tabular-nums">
                {readyGroupsCount}
              </span>
            )}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-500 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="py-24 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          <span>Loading database tables &amp; team roster…</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-5 items-start">
          {/* LEFT SIDEBAR: ALL TABLES */}
          <aside className="rounded-2xl border border-border/70 bg-card/75 p-4 space-y-3.5 lg:sticky lg:top-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                  <Table2 className="w-3.5 h-3.5 text-primary" />
                  Database Tables ({allTables.length})
                </h2>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Drag onto a group or click to add to{" "}
                  <span className="font-semibold text-foreground">
                    {activeGroup?.name || "selected group"}
                  </span>
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search tables or columns…"
                  className="h-8 pl-8 text-xs bg-background/70"
                />
              </div>

              <div className="flex items-center gap-1.5">
                {(
                  [
                    ["all", `All (${allTables.length})`],
                    [
                      "unassigned",
                      `Unassigned (${allTables.filter((t) => !groupsByTable.has(t.fullName)).length})`,
                    ],
                  ] as const
                ).map(([fid, label]) => (
                  <button
                    key={fid}
                    type="button"
                    onClick={() => setTableFilter(fid)}
                    className={cn(
                      "px-2.5 py-1 rounded-full text-[10.5px] font-medium border transition-colors",
                      tableFilter === fid
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background/60 text-muted-foreground border-border/60 hover:text-foreground"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[540px] overflow-y-auto pr-1 space-y-1.5 no-scrollbar">
              {filteredTables.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  No tables match your filter.
                </div>
              ) : (
                filteredTables.map((table) => {
                  const assignedGroups = groupsByTable.get(table.fullName) ?? [];
                  const isInActive = Boolean(
                    activeGroup && activeGroup.tables.includes(table.fullName)
                  );

                  return (
                    <div
                      key={table.fullName}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/datalens-table", table.fullName);
                        e.dataTransfer.effectAllowed = "copy";
                        setDraggingTable(table.fullName);
                      }}
                      onDragEnd={() => {
                        setDraggingTable(null);
                        setDragOverGroupId(null);
                      }}
                      onClick={() => {
                        if (activeGroup) {
                          assignTableToGroup(table.fullName, activeGroup.id, true);
                        }
                      }}
                      className={cn(
                        "group rounded-xl border px-3 py-2.5 cursor-pointer select-none transition-all",
                        isInActive
                          ? "border-primary/45 bg-primary/[0.06]"
                          : "border-border/60 bg-background/65 hover:border-border hover:bg-secondary/40",
                        draggingTable === table.fullName && "opacity-60 scale-[0.98]"
                      )}
                    >
                      <div className="flex items-start gap-2">
                        <GripVertical className="w-3.5 h-3.5 text-muted-foreground/50 mt-0.5 shrink-0 cursor-grab" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold font-mono truncate text-foreground">
                              {table.name}
                            </span>
                            <span
                              className={cn(
                                "inline-flex items-center justify-center w-5 h-5 rounded-md text-[10px] transition-colors shrink-0",
                                isInActive
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-secondary text-muted-foreground group-hover:bg-primary/15 group-hover:text-primary"
                              )}
                              title={
                                isInActive
                                  ? `Remove from ${activeGroup?.name}`
                                  : `Add to ${activeGroup?.name}`
                              }
                            >
                              {isInActive ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground">
                            <span>{table.columns.length} cols</span>
                            {table.schema && table.schema !== "public" && (
                              <span className="font-mono opacity-80">{table.schema}</span>
                            )}
                          </div>

                          {assignedGroups.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {assignedGroups.map((ag) => (
                                <span
                                  key={ag.id}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-secondary text-[9.5px] font-medium text-foreground/85"
                                >
                                  {ag.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* RIGHT WORKSPACE: DASHBOARD GROUPS */}
          <div className="space-y-4">
            {/* Quick Preset Chips & Custom Name Adder */}
            <div className="rounded-2xl border border-border/70 bg-card/70 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-primary" />
                    Dashboard Groups ({groups.length})
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Create one or multiple dashboard groups. Each group generates its own dedicated dashboard and charts from the tables assigned to it.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addGroup(customGroupInput);
                    setCustomGroupInput("");
                  }}
                  className="flex items-center gap-2 shrink-0"
                >
                  <Input
                    value={customGroupInput}
                    onChange={(e) => setCustomGroupInput(e.target.value)}
                    placeholder="Custom dashboard name…"
                    className="h-8 w-44 sm:w-52 text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={!customGroupInput.trim()}
                    className="h-8 gap-1 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Group
                  </Button>
                </form>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-border/45">
                <span className="text-[10.5px] font-medium text-muted-foreground mr-1">
                  Quick add:
                </span>
                {PRESET_DASHBOARD_NAMES.map((preset) => {
                  const exists = groups.some(
                    (g) => g.name.trim().toLowerCase() === preset.toLowerCase()
                  );
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => addGroup(preset)}
                      className={cn(
                        "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors",
                        exists
                          ? "bg-primary/10 border-primary/35 text-primary"
                          : "bg-background/70 border-border/70 text-muted-foreground hover:text-foreground hover:bg-secondary/70"
                      )}
                    >
                      {exists ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Groups Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {groups.map((group, idx) => {
                const isActive = group.id === activeGroup?.id;
                const isDragOver = dragOverGroupId === group.id;
                const accent = GROUP_ACCENTS[idx % GROUP_ACCENTS.length];
                const preview = estimateChartsForTables(group.tables, schemaContext);
                const estimatedTotal =
                  preview.kpis +
                  preview.trends +
                  preview.breakdowns +
                  preview.relationships +
                  (group.tables.length > 0 ? Math.min(3, group.tables.length) : 0);

                return (
                  <div
                    key={group.id}
                    onClick={() => setActiveGroupId(group.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                      setDragOverGroupId(group.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverGroupId === group.id) setDragOverGroupId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const droppedTable =
                        e.dataTransfer.getData("text/datalens-table") || draggingTable;
                      setDragOverGroupId(null);
                      setDraggingTable(null);
                      if (droppedTable) {
                        assignTableToGroup(droppedTable, group.id, false);
                      }
                    }}
                    className={cn(
                      "rounded-2xl border p-4 space-y-3.5 transition-all cursor-pointer",
                      isDragOver
                        ? "border-primary ring-2 ring-primary/30 bg-primary/[0.06]"
                        : isActive
                          ? "border-primary/60 ring-1 ring-primary/20 bg-card/90 shadow-sm"
                          : "border-border/70 bg-card/65 hover:border-border"
                    )}
                  >
                    {/* Card Header: Editable Name + Active Badge + Delete */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", accent.dot)} />
                        <Input
                          value={group.name}
                          onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveGroupId(group.id);
                          }}
                          placeholder="Dashboard name (e.g. Labs)"
                          className="h-8 text-sm font-semibold bg-background/70"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isActive && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/12 text-primary border border-primary/25">
                            Active Target
                          </span>
                        )}
                        {groups.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeGroup(group.id);
                            }}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                            aria-label={`Remove ${group.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      value={group.description}
                      onChange={(e) => updateGroup(group.id, { description: e.target.value })}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveGroupId(group.id);
                      }}
                      placeholder="Optional description (e.g. Lab operations & test metrics)…"
                      className="w-full h-7 rounded-lg border border-border/50 bg-background/40 px-2.5 text-[11px] text-muted-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary/40"
                    />

                    {/* Assigned Tables Drop Zone */}
                    <div
                      className={cn(
                        "min-h-[120px] rounded-xl border border-dashed p-3 transition-colors",
                        isDragOver
                          ? "border-primary bg-primary/[0.05]"
                          : group.tables.length > 0
                            ? "border-border/70 bg-background/50"
                            : "border-border/70 bg-background/30 flex items-center justify-center"
                      )}
                    >
                      {group.tables.length === 0 ? (
                        <div className="text-center space-y-1 py-4">
                          <Database className="w-5 h-5 text-muted-foreground/40 mx-auto" />
                          <p className="text-xs text-muted-foreground">
                            Drag tables here or click tables in the sidebar
                          </p>
                          <p className="text-[10.5px] text-muted-foreground/70">
                            Charts will be auto-generated strictly from tables added to{" "}
                            <span className="font-medium text-foreground">
                              {group.name || "this dashboard"}
                            </span>
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {group.tables.map((tbl) => {
                            const shortName = tbl.includes(".") ? tbl.split(".").pop() : tbl;
                            const meta = allTables.find((t) => t.fullName === tbl);
                            return (
                              <span
                                key={tbl}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-card px-2.5 py-1 text-xs font-medium shadow-2xs"
                              >
                                <Table2 className="w-3 h-3 text-primary shrink-0" />
                                <span className="font-mono text-[11.5px]">{shortName}</span>
                                {meta && (
                                  <span className="text-[10px] text-muted-foreground">
                                    {meta.columns.length}c
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeTableFromGroup(tbl, group.id);
                                  }}
                                  className="ml-0.5 text-muted-foreground hover:text-destructive transition-colors"
                                  aria-label={`Remove ${shortName}`}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Auto-Generated Chart Preview Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted-foreground border-t border-border/45">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn("px-2 py-0.5 rounded-full border text-[10px] font-semibold", accent.badge)}>
                          {group.tables.length} table{group.tables.length !== 1 ? "s" : ""}
                        </span>
                        {group.tables.length > 0 && (
                          <>
                            <span className="inline-flex items-center gap-1">
                              <BarChart3 className="w-3 h-3 text-primary" />
                              ~{estimatedTotal} charts
                            </span>
                            {preview.trends > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <TrendingUp className="w-3 h-3 text-emerald-500" />
                                {preview.trends} trends
                              </span>
                            )}
                            {preview.breakdowns > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <PieChart className="w-3 h-3 text-violet-500" />
                                {preview.breakdowns} breakdowns
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* RBAC SECURITY POP-UP MODAL */}
      <Dialog open={rbacModalOpen} onOpenChange={setRbacModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              {rbacToggleOn ? (
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-amber-500" />
              )}
              RBAC Security Required for Custom Dashboards
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed">
              For security and group isolation, Role-Based Access Control (RBAC) is necessary before creating custom dashboards. Turn on RBAC below, then assign existing team members to the custom dashboard groups they should access. Team members will <strong>not</strong> be able to see any other dashboard pages except the ones assigned to their group.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {/* Mandatory RBAC Toggle Box */}
            <div
              className={cn(
                "rounded-xl border p-4 flex items-center justify-between gap-4 transition-colors",
                rbacToggleOn
                  ? "border-emerald-500/40 bg-emerald-500/[0.06]"
                  : "border-amber-500/40 bg-amber-500/[0.06]"
              )}
            >
              <div className="space-y-0.5">
                <p className="text-sm font-semibold flex items-center gap-2">
                  <Lock className="w-4 h-4 text-primary" />
                  Turn On RBAC Protection
                </p>
                <p className="text-xs text-muted-foreground">
                  {rbacToggleOn
                    ? isDemo
                      ? "RBAC group isolation enabled for custom dashboard showcase."
                      : "RBAC is active — members only see their assigned custom dashboard pages."
                    : "RBAC is currently off. Turn it on to assign team members and create your dashboards."}
                </p>
              </div>
              <Switch
                checked={rbacToggleOn}
                onCheckedChange={setRbacToggleOn}
                aria-label="Enable RBAC for custom dashboards"
              />
            </div>

            {rbacToggleOn && (
              <div className="space-y-4 animate-in fade-in-0 duration-150">
                {/* Quick-add teammate email if needed */}
                <div className="rounded-xl border border-border/70 bg-muted/25 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-primary" />
                      Team Members ({existingMembers.length + pendingNewTeammates.length})
                    </p>
                    <span className="text-[10.5px] text-muted-foreground">
                      Select members below or invite by email
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      type="email"
                      value={quickEmail}
                      onChange={(e) => setQuickEmail(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddQuickTeammate();
                        }
                      }}
                      placeholder="Add teammate email (e.g. analyst@company.com)…"
                      className="h-8 text-xs flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAddQuickTeammate}
                      disabled={!quickEmail.trim()}
                      className="h-8 text-xs gap-1 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Member
                    </Button>
                  </div>
                  {pendingNewTeammates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {pendingNewTeammates.map((t) => (
                        <span
                          key={t.email}
                          className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-primary"
                        >
                          {t.email}
                          <button
                            type="button"
                            onClick={() =>
                              setPendingNewTeammates((prev) =>
                                prev.filter((item) => item.email !== t.email)
                              )
                            }
                            className="hover:text-destructive"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Per-Dashboard Group Member Assignment */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-primary" />
                    Assign Team Members to Custom Dashboard Groups
                  </p>

                  {groups
                    .filter((g) => g.name.trim().length > 0 && g.tables.length > 0)
                    .map((g, idx) => {
                      const assignedIds = groupMembersMap[g.id] ?? [];
                      const accent = GROUP_ACCENTS[idx % GROUP_ACCENTS.length];
                      const pendingForGroup = pendingNewTeammates.filter((t) =>
                        t.groupIds.includes(g.id)
                      );

                      return (
                        <div
                          key={g.id}
                          className="rounded-xl border border-border/70 bg-card/70 p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className={cn("w-2 h-2 rounded-full", accent.dot)} />
                              <span className="text-xs font-semibold">{g.name}</span>
                              <span className="text-[10.5px] text-muted-foreground">
                                ({g.tables.length} table{g.tables.length !== 1 ? "s" : ""})
                              </span>
                            </div>

                            {existingMembers.length > 0 && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGroupMembersMap((prev) => ({
                                      ...prev,
                                      [g.id]: existingMembers.map((m) => m.id),
                                    }))
                                  }
                                  className="text-[10px] px-2 py-0.5 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
                                >
                                  Select All
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGroupMembersMap((prev) => ({
                                      ...prev,
                                      [g.id]: [],
                                    }))
                                  }
                                  className="text-[10px] px-2 py-0.5 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
                                >
                                  Clear
                                </button>
                              </div>
                            )}
                          </div>

                          {existingMembers.length === 0 && pendingForGroup.length === 0 ? (
                            <p className="text-[11px] text-muted-foreground">
                              No team members present yet. Add an email above or configure members later in the RBAC page.
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {existingMembers.map((m) => {
                                const selected = assignedIds.includes(m.id);
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => toggleMemberForGroup(g.id, m.id)}
                                    className={cn(
                                      "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all",
                                      selected
                                        ? "border-primary/45 bg-primary/12 text-foreground"
                                        : "border-border/60 bg-background/70 text-muted-foreground hover:text-foreground"
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        "w-3.5 h-3.5 rounded flex items-center justify-center border",
                                        selected
                                          ? "bg-primary border-primary text-primary-foreground"
                                          : "border-border"
                                      )}
                                    >
                                      {selected && <Check className="w-2.5 h-2.5" />}
                                    </span>
                                    <span>{m.name || m.email}</span>
                                    <span className="text-[9.5px] opacity-70">({m.roleName})</span>
                                  </button>
                                );
                              })}
                              {pendingForGroup.map((t) => (
                                <button
                                  key={t.email}
                                  type="button"
                                  onClick={() =>
                                    setPendingNewTeammates((prev) =>
                                      prev.map((item) =>
                                        item.email === t.email
                                          ? {
                                              ...item,
                                              groupIds: item.groupIds.filter((id) => id !== g.id),
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                                >
                                  <Check className="w-3 h-3" />
                                  {t.email}
                                  <span className="text-[9.5px] opacity-75">(new)</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>

                <div className="rounded-xl border border-border/60 bg-background/60 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-muted-foreground">
                  <KeyRound className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                  <span>
                    Members only see the custom dashboards checked for their account. You can edit custom dashboard members anytime from the <strong>Team &amp; Governance (RBAC)</strong> page.
                  </span>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRbacModalOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmCreate}
              disabled={!rbacToggleOn || submitting}
              className="gap-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Creating Dashboards…
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  Enable RBAC &amp; Create Dashboards
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
