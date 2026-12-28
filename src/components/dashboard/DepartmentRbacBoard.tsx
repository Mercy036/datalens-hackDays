"use client";

import { useMemo, useState } from "react";
import {
  Briefcase,
  Building2,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Crown,
  GripVertical,
  Landmark,
  Lock,
  Megaphone,
  Plus,
  Scale,
  Search,
  Settings2,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import {
  DEFAULT_RBAC_DEPARTMENTS,
  SIDEBAR_FEATURES,
  type SidebarFeatureKey,
} from "@/src/lib/security/rbac";
import type { ConnectionDepartmentDTO, ConnectionRoleDTO } from "@/src/actions/rbac";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { cn } from "@/src/lib/utils";
import { toast } from "sonner";

export interface DepartmentMemberItem {
  id: string;
  email: string;
  name: string | null;
  roleId: string | null;
  roleName: string;
  department: string | null;
  joined: boolean;
}

function getInitials(name?: string | null, email?: string | null): string {
  const src = (name || email || "U").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

function getStageBadgeClass(roleName: string): string {
  const lower = roleName.toLowerCase();
  if (lower.includes("admin")) {
    return "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30";
  }
  if (lower.includes("manager") || lower.includes("lead")) {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30";
  }
  return "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30";
}

function getDepartmentIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes("account")) return Calculator;
  if (lower.includes("finance")) return Landmark;
  if (lower.includes("legal") || lower.includes("compliance")) return Scale;
  if (lower.includes("sales") || lower.includes("market")) return Megaphone;
  if (lower.includes("eng") || lower.includes("tech") || lower.includes("data")) return Code2;
  if (lower.includes("human") || lower.includes("hr") || lower.includes("people")) return Users;
  if (lower.includes("exec") || lower.includes("lead")) return Crown;
  if (lower.includes("oper")) return Briefcase;
  return Building2;
}

export function DepartmentRbacBoard({
  departments,
  members,
  stages,
  owner,
  onAssignDepartment,
  onCreateDepartment,
  onDeleteDepartment,
  onUpdateDepartmentPermissions,
  onAssignStage,
  onGoToAllMembers,
}: {
  departments: ConnectionDepartmentDTO[];
  members: DepartmentMemberItem[];
  stages: ConnectionRoleDTO[];
  owner: { id: string; name: string; email: string } | null;
  onAssignDepartment: (memberId: string, departmentName: string | null) => Promise<void>;
  onCreateDepartment: (name: string) => Promise<boolean>;
  onDeleteDepartment: (departmentId: string) => Promise<void>;
  onUpdateDepartmentPermissions: (
    departmentId: string,
    allowedFeatures: SidebarFeatureKey[] | null
  ) => Promise<void>;
  onAssignStage?: (email: string, roleId: string) => Promise<void>;
  onGoToAllMembers?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [draggingMemberId, setDraggingMemberId] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const [newDeptName, setNewDeptName] = useState("");
  const [creatingDept, setCreatingDept] = useState(false);
  const [editingAccessDeptId, setEditingAccessDeptId] = useState<string | null>(null);
  const [draftDeptFeatures, setDraftDeptFeatures] = useState<
    Record<string, SidebarFeatureKey[] | null>
  >({});
  const [savingAccessDeptId, setSavingAccessDeptId] = useState<string | null>(null);

  const stageNames = useMemo(() => {
    const names = new Set<string>();
    stages.forEach((s) => names.add(s.name));
    members.forEach((m) => {
      if (m.roleName) names.add(m.roleName);
    });
    return Array.from(names);
  }, [stages, members]);

  const filteredRoster = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (stageFilter === "unassigned" && m.department) return false;
      if (
        stageFilter !== "all" &&
        stageFilter !== "unassigned" &&
        m.roleName.toLowerCase() !== stageFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        m.email.toLowerCase().includes(q) ||
        (m.name && m.name.toLowerCase().includes(q)) ||
        m.roleName.toLowerCase().includes(q) ||
        (m.department && m.department.toLowerCase().includes(q))
      );
    });
  }, [members, search, stageFilter]);

  const membersByDept = useMemo(() => {
    const map = new Map<string, DepartmentMemberItem[]>();
    for (const d of departments) {
      map.set(d.name.toLowerCase(), []);
    }
    for (const m of members) {
      if (!m.department) continue;
      const key = m.department.toLowerCase();
      const bucket = map.get(key) ?? [];
      bucket.push(m);
      map.set(key, bucket);
    }
    return map;
  }, [departments, members]);

  const handleDragStart = (e: React.DragEvent, memberId: string) => {
    e.dataTransfer.setData("text/plain", memberId);
    e.dataTransfer.effectAllowed = "move";
    setDraggingMemberId(memberId);
  };

  const handleDragEnd = () => {
    setDraggingMemberId(null);
    setDragOverTarget(null);
  };

  const handleDropOnDepartment = async (e: React.DragEvent, deptName: string) => {
    e.preventDefault();
    const memberId = e.dataTransfer.getData("text/plain") || draggingMemberId;
    setDraggingMemberId(null);
    setDragOverTarget(null);
    if (!memberId) return;
    const member = members.find((m) => m.id === memberId);
    if (!member || member.department?.toLowerCase() === deptName.toLowerCase()) return;
    await onAssignDepartment(memberId, deptName);
  };

  const handleDropToUnassign = async (e: React.DragEvent) => {
    e.preventDefault();
    const memberId = e.dataTransfer.getData("text/plain") || draggingMemberId;
    setDraggingMemberId(null);
    setDragOverTarget(null);
    if (!memberId) return;
    const member = members.find((m) => m.id === memberId);
    if (!member || !member.department) return;
    await onAssignDepartment(memberId, null);
  };

  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newDeptName.trim();
    if (!trimmed) return;
    setCreatingDept(true);
    const ok = await onCreateDepartment(trimmed);
    setCreatingDept(false);
    if (ok) setNewDeptName("");
  };

  const toggleOpenAccessPanel = (dept: ConnectionDepartmentDTO) => {
    if (editingAccessDeptId === dept.id) {
      setEditingAccessDeptId(null);
      return;
    }
    setDraftDeptFeatures((prev) => ({
      ...prev,
      [dept.id]: dept.allowedFeatures ? [...dept.allowedFeatures] : null,
    }));
    setEditingAccessDeptId(dept.id);
  };

  const enableCustomFeaturesForDept = (dept: ConnectionDepartmentDTO) => {
    const preset = DEFAULT_RBAC_DEPARTMENTS.find(
      (d) => d.name.toLowerCase() === dept.name.toLowerCase()
    );
    const baseFeatures: SidebarFeatureKey[] = preset?.suggestedFeatures ?? [
      "dashboard",
      "chat",
      "tables",
      "glossary",
    ];
    setDraftDeptFeatures((prev) => ({
      ...prev,
      [dept.id]: [...baseFeatures],
    }));
  };

  const toggleFeatureInDraft = (deptId: string, key: SidebarFeatureKey) => {
    setDraftDeptFeatures((prev) => {
      const current = prev[deptId] ?? [];
      const next = current.includes(key)
        ? current.filter((k) => k !== key)
        : [...current, key];
      return { ...prev, [deptId]: next };
    });
  };

  const unassignedCount = members.filter((m) => !m.department).length;

  return (
    <div className="space-y-5">
      {/* Header & Add Department Toolbar */}
      <div className="rounded-2xl border border-border/70 bg-card/70 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Building2 className="w-4 h-4 text-primary" />
            Department-Wise Access &amp; Assignments
          </h2>
          <p className="text-xs text-muted-foreground max-w-2xl">
            Drag and drop any <strong>Member</strong>, <strong>Manager</strong>, or <strong>Admin</strong> from the team list into departments like{" "}
            <span className="text-foreground font-medium">Accounting</span>,{" "}
            <span className="text-foreground font-medium">Finance</span>, or{" "}
            <span className="text-foreground font-medium">Legal</span>, or drop back onto the roster to unassign. Optionally customize sidebar permissions per department.
          </p>
        </div>

        <form onSubmit={handleAddDepartment} className="flex items-center gap-2 shrink-0">
          <Input
            value={newDeptName}
            onChange={(e) => setNewDeptName(e.target.value)}
            placeholder="Add custom department…"
            className="h-9 w-48 sm:w-56 text-xs"
          />
          <Button
            type="submit"
            size="sm"
            disabled={creatingDept || !newDeptName.trim()}
            className="h-9 gap-1.5 px-3 text-xs shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Dept
          </Button>
        </form>
      </div>

      {/* Main Split Workspace: Draggable People Roster (Left) + Department Drop Grid (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5 items-start">
        {/* Left Sticky Roster Panel */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setDragOverTarget("__unassign__");
          }}
          onDragLeave={() => {
            if (dragOverTarget === "__unassign__") setDragOverTarget(null);
          }}
          onDrop={handleDropToUnassign}
          className={cn(
            "rounded-2xl border bg-card/75 p-4 space-y-3.5 lg:sticky lg:top-6 transition-all",
            dragOverTarget === "__unassign__"
              ? "border-amber-500 ring-2 ring-amber-500/25 bg-amber-500/[0.04]"
              : "border-border/70"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" />
                Team People ({members.length})
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {dragOverTarget === "__unassign__"
                  ? "Drop here to remove from department"
                  : `${unassignedCount} unassigned · Drag any person`}
              </p>
            </div>
          </div>

          {/* Search & Stage Filter Pills */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, stage…"
                className="h-8 pl-8 text-xs bg-background/70"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { id: "all", label: `All (${members.length})` },
                { id: "unassigned", label: `Unassigned (${unassignedCount})` },
                ...stageNames.map((s) => ({ id: s, label: s })),
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStageFilter(pill.id)}
                  className={cn(
                    "px-2 py-0.5 rounded-full text-[10.5px] font-medium border transition-colors",
                    stageFilter.toLowerCase() === pill.id.toLowerCase()
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-background/60 text-muted-foreground border-border/60 hover:text-foreground"
                  )}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          {/* Connection Owner Note */}
          {owner && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2 min-w-0">
                <Crown className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-medium truncate">{owner.name || owner.email}</span>
              </div>
              <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                Owner (All Access)
              </span>
            </div>
          )}

          {/* Draggable Member List */}
          {members.length === 0 ? (
            <div className="py-10 px-3 text-center rounded-xl border border-dashed border-border/70 space-y-2.5">
              <Users className="w-6 h-6 text-muted-foreground/50 mx-auto" />
              <p className="text-xs text-muted-foreground leading-relaxed">
                No members, managers, or admins have been added to this connection yet.
              </p>
              {onGoToAllMembers && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onGoToAllMembers}
                  className="h-7 text-[11px]"
                >
                  Add Team Members First
                </Button>
              )}
            </div>
          ) : filteredRoster.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">
              No matching people for this filter.
            </p>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-0.5">
              {filteredRoster.map((m) => {
                const isDragging = draggingMemberId === m.id;
                return (
                  <div
                    key={m.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, m.id)}
                    onDragEnd={handleDragEnd}
                    className={cn(
                      "group rounded-xl border bg-background/80 p-2.5 cursor-grab active:cursor-grabbing transition-all select-none",
                      "hover:border-primary/45 hover:shadow-xs",
                      isDragging
                        ? "opacity-45 scale-[0.98] border-primary ring-2 ring-primary/25"
                        : "border-border/70"
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <GripVertical className="w-3.5 h-3.5 text-muted-foreground/60 mt-1 shrink-0 group-hover:text-primary transition-colors" />
                      <div className="w-7 h-7 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center text-[10px] font-bold shrink-0">
                        {getInitials(m.name, m.email)}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="text-xs font-semibold truncate">{m.name || m.email}</p>
                          <span
                            className={cn(
                              "px-1.5 py-0.5 rounded-full border text-[9.5px] font-semibold shrink-0",
                              getStageBadgeClass(m.roleName)
                            )}
                          >
                            {m.roleName}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-muted-foreground truncate">{m.email}</p>
                        <div className="flex items-center justify-between gap-1.5 pt-0.5">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded",
                              m.department
                                ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                                : "bg-secondary text-muted-foreground"
                            )}
                          >
                            <Building2 className="w-2.5 h-2.5" />
                            {m.department || "Unassigned"}
                          </span>

                          {/* Quick Click-Assign Fallback for Keyboard / Mobile */}
                          <select
                            aria-label={`Assign ${m.email} to department`}
                            value={m.department ?? ""}
                            onChange={(e) =>
                              onAssignDepartment(m.id, e.target.value ? e.target.value : null)
                            }
                            className="h-6 max-w-[115px] rounded border border-border/70 bg-card px-1.5 text-[10px] text-foreground cursor-pointer"
                          >
                            <option value="">Unassigned</option>
                            {departments.map((d) => (
                              <option key={d.id} value={d.name}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Department Drop Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {departments.map((dept) => {
            const Icon = getDepartmentIcon(dept.name);
            const assigned = membersByDept.get(dept.name.toLowerCase()) ?? [];
            const isDropTarget = dragOverTarget === dept.id;
            const isEditingAccess = editingAccessDeptId === dept.id;
            const currentDraft = draftDeptFeatures[dept.id];
            const hasSavedCustomAccess = Array.isArray(dept.allowedFeatures);

            return (
              <div
                key={dept.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  setDragOverTarget(dept.id);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setDragOverTarget((cur) => (cur === dept.id ? null : cur));
                  }
                }}
                onDrop={(e) => handleDropOnDepartment(e, dept.name)}
                className={cn(
                  "rounded-2xl border bg-card/75 p-4 flex flex-col justify-between gap-3 transition-all min-h-[210px]",
                  isDropTarget
                    ? "border-primary ring-2 ring-primary/30 bg-primary/[0.06] scale-[1.01] shadow-md"
                    : "border-border/70 hover:border-border"
                )}
              >
                {/* Department Card Header */}
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-semibold truncate">{dept.name}</h4>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-secondary text-[10.5px] font-semibold tabular-nums">
                            {assigned.length} {assigned.length === 1 ? "person" : "people"}
                          </span>
                        </div>
                        {dept.description && (
                          <p className="text-[11px] text-muted-foreground line-clamp-1 mt-0.5">
                            {dept.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      title={`Delete ${dept.name} department`}
                      onClick={() => onDeleteDepartment(dept.id)}
                      className="p-1.5 rounded-lg text-muted-foreground/70 hover:text-destructive hover:bg-destructive/10 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Assigned Members List / Drop Placeholder */}
                  {assigned.length === 0 ? (
                    <div
                      className={cn(
                        "rounded-xl border border-dashed py-6 px-3 text-center text-[11px] transition-colors",
                        isDropTarget
                          ? "border-primary text-primary font-medium bg-primary/5"
                          : "border-border/70 text-muted-foreground"
                      )}
                    >
                      {isDropTarget
                        ? `Drop to assign into ${dept.name}`
                        : `Drag & drop Members, Managers, or Admins into ${dept.name}`}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {assigned.map((m) => (
                        <div
                          key={m.id}
                          draggable
                          onDragStart={(e) => handleDragStart(e, m.id)}
                          onDragEnd={handleDragEnd}
                          className={cn(
                            "rounded-xl border border-border/70 bg-background/80 px-2.5 py-2 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing hover:border-primary/40 transition-colors",
                            draggingMemberId === m.id && "opacity-45"
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <GripVertical className="w-3 h-3 text-muted-foreground/50 shrink-0" />
                            <div className="w-6 h-6 rounded-full bg-primary/10 text-primary text-[9.5px] font-bold flex items-center justify-center shrink-0">
                              {getInitials(m.name, m.email)}
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11.5px] font-semibold truncate">
                                {m.name || m.email}
                              </p>
                              <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                <span className="truncate max-w-[140px]">{m.email}</span>
                                <span>·</span>
                                {m.joined ? (
                                  <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5 shrink-0">
                                    <UserCheck className="w-2.5 h-2.5" /> Active
                                  </span>
                                ) : (
                                  <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5 shrink-0">
                                    <Lock className="w-2.5 h-2.5" /> Invited
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {stages.length > 0 && onAssignStage ? (
                              <select
                                aria-label={`Change stage for ${m.email}`}
                                value={m.roleId ?? ""}
                                onChange={(e) => {
                                  if (e.target.value) onAssignStage(m.email, e.target.value);
                                }}
                                className={cn(
                                  "h-6 rounded-full border px-2 text-[10px] font-semibold cursor-pointer",
                                  getStageBadgeClass(m.roleName)
                                )}
                              >
                                {!m.roleId && <option value="">{m.roleName}</option>}
                                {stages.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span
                                className={cn(
                                  "px-2 py-0.5 rounded-full border text-[10px] font-semibold",
                                  getStageBadgeClass(m.roleName)
                                )}
                              >
                                {m.roleName}
                              </span>
                            )}

                            <button
                              type="button"
                              title={`Remove from ${dept.name}`}
                              onClick={() => onAssignDepartment(m.id, null)}
                              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Department RBAC Access Rules Footer */}
                <div className="pt-2.5 border-t border-border/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 font-medium",
                        hasSavedCustomAccess
                          ? "text-primary"
                          : "text-muted-foreground"
                      )}
                    >
                      <Shield className="w-3 h-3" />
                      {hasSavedCustomAccess
                        ? `Dept Rules: ${dept.allowedFeatures!.length} sidebar features`
                        : "Access: Inherits member stage"}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleOpenAccessPanel(dept)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-border/70 bg-background/70 hover:bg-secondary text-[10.5px] font-medium transition-colors"
                    >
                      <Settings2 className="w-3 h-3 text-primary" />
                      Access Rules
                      {isEditingAccess ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                  </div>

                  {isEditingAccess && (
                    <div className="rounded-xl border border-border/70 bg-background/75 p-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-semibold flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                          Sidebar Features for {dept.name}
                        </p>
                        {currentDraft === null ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => enableCustomFeaturesForDept(dept)}
                            className="h-6 text-[10.5px] px-2"
                          >
                            Customize Features
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setDraftDeptFeatures((prev) => ({ ...prev, [dept.id]: null }))
                            }
                            className="h-6 text-[10.5px] px-2 text-muted-foreground"
                          >
                            Reset to Stage Default
                          </Button>
                        )}
                      </div>

                      {currentDraft === null ? (
                        <p className="text-[11px] text-muted-foreground">
                          Currently following each member&apos;s Stage permissions (Member / Manager / Admin). Click <strong>Customize Features</strong> to define dedicated rules for <strong>{dept.name}</strong>.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
                          {SIDEBAR_FEATURES.map((feat) => {
                            const checked = currentDraft.includes(feat.key);
                            return (
                              <button
                                key={feat.key}
                                type="button"
                                onClick={() => toggleFeatureInDraft(dept.id, feat.key)}
                                className={cn(
                                  "flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-left text-[10.5px] transition-colors",
                                  checked
                                    ? "bg-primary/12 border-primary/40 text-foreground font-medium"
                                    : "bg-card/60 border-border/60 text-muted-foreground hover:text-foreground"
                                )}
                              >
                                <span
                                  className={cn(
                                    "w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0",
                                    checked
                                      ? "bg-primary border-primary text-primary-foreground"
                                      : "border-border"
                                  )}
                                >
                                  {checked && <Check className="w-2.5 h-2.5" />}
                                </span>
                                <span className="truncate">{feat.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingAccessDeptId(null)}
                          className="h-7 text-[11px] px-2.5"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={savingAccessDeptId === dept.id}
                          onClick={async () => {
                            setSavingAccessDeptId(dept.id);
                            await onUpdateDepartmentPermissions(
                              dept.id,
                              draftDeptFeatures[dept.id] ?? null
                            );
                            setSavingAccessDeptId(null);
                            setEditingAccessDeptId(null);
                            toast.success(`Updated access rules for ${dept.name}.`);
                          }}
                          className="h-7 text-[11px] px-3"
                        >
                          {savingAccessDeptId === dept.id ? "Saving…" : "Save Rules"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
