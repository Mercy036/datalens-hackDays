"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ExternalLink,
  GripVertical,
  Layers,
  Loader2,
  Plus,
  ShieldCheck,
  Table2,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type {
  CustomDashboardGroupMatrixItem,
  CustomDashboardMemberSummary,
} from "@/src/actions/customDashboards";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { cn } from "@/src/lib/utils";
import { toast } from "sonner";

export function CustomDashboardRbacManager({
  connectionId,
  dashboards,
  members,
  onUpdateMembers,
  onAddMemberToPool,
  onDeleteDashboard,
}: {
  connectionId: string;
  dashboards: CustomDashboardGroupMatrixItem[];
  members: CustomDashboardMemberSummary[];
  onUpdateMembers: (dashboardId: string, memberIds: string[]) => Promise<void>;
  onAddMemberToPool: (email: string) => Promise<boolean>;
  onDeleteDashboard: (dashboardId: string) => Promise<void>;
}) {
  const [savingDashId, setSavingDashId] = useState<string | null>(null);
  const [newMemberEmail, setNewMemberEmail] = useState("");
  const [addingMember, setAddingMember] = useState(false);
  const [draggingMemberId, setDraggingMemberId] = useState<string | null>(null);
  const [dragOverDashId, setDragOverDashId] = useState<string | null>(null);
  const [activeDashId, setActiveDashId] = useState<string | null>(
    dashboards[0]?.id ?? null
  );

  const handleAssignMemberToDash = async (
    dash: CustomDashboardGroupMatrixItem,
    memberId: string
  ) => {
    if (dash.memberIds.includes(memberId)) {
      toast.info(`Member already has access to ${dash.groupName || dash.title}.`);
      return;
    }
    setSavingDashId(dash.id);
    await onUpdateMembers(dash.id, [...dash.memberIds, memberId]);
    setSavingDashId(null);
  };

  const handleRemoveMemberFromDash = async (
    dash: CustomDashboardGroupMatrixItem,
    memberId: string
  ) => {
    const nextIds = dash.memberIds.filter((id) => id !== memberId);
    setSavingDashId(dash.id);
    await onUpdateMembers(dash.id, nextIds);
    setSavingDashId(null);
  };

  const handleBulkSet = async (dash: CustomDashboardGroupMatrixItem, memberIds: string[]) => {
    setSavingDashId(dash.id);
    await onUpdateMembers(dash.id, memberIds);
    setSavingDashId(null);
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newMemberEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      toast.error("Enter a valid email address.");
      return;
    }
    setAddingMember(true);
    const ok = await onAddMemberToPool(email);
    setAddingMember(false);
    if (ok) {
      setNewMemberEmail("");
    }
  };

  if (dashboards.length === 0) {
    return (
      <div className="rounded-2xl border border-border/70 bg-card/70 p-8 text-center space-y-3">
        <Layers className="w-8 h-8 text-muted-foreground/45 mx-auto" />
        <div className="space-y-1">
          <p className="text-sm font-semibold">No Custom Dashboards Created Yet</p>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Create custom dashboard groups (such as Labs, Inventory, Stock, or Miscellaneous) to control exactly which tables and dashboard pages each team member can see.
          </p>
        </div>
        <Link href={`/dashboard/custom?connectionId=${encodeURIComponent(connectionId)}`}>
          <Button size="sm" className="rounded-full gap-1.5">
            <Plus className="w-3.5 h-3.5" />
            Create Custom Dashboard
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-border/70 bg-card/70 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" />
            Custom Dashboard Group Permissions
          </h2>
          <p className="text-xs text-muted-foreground max-w-2xl">
            Drag and drop team members onto the custom dashboard groups they should access, or click <strong>×</strong> next to an email to remove them from a group. Newly added members stay unassigned until you drop them into a group.
          </p>
        </div>

        <Link href={`/dashboard/custom?connectionId=${encodeURIComponent(connectionId)}`}>
          <Button size="sm" variant="outline" className="h-9 rounded-full gap-1.5 text-xs">
            <Plus className="w-3.5 h-3.5" />
            New Custom Dashboard
          </Button>
        </Link>
      </div>

      {/* Draggable Team Members Roster */}
      <div className="rounded-2xl border border-border/70 bg-card/75 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-primary" />
              Team Members ({members.length})
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Drag any member below onto a custom dashboard group card, or add a new member email (unassigned by default).
            </p>
          </div>
        </div>

        <form onSubmit={handleAddMemberSubmit} className="flex flex-col sm:flex-row gap-2">
          <Input
            type="email"
            value={newMemberEmail}
            onChange={(e) => setNewMemberEmail(e.target.value)}
            placeholder="Add teammate email to team list (e.g. analyst@company.com)…"
            className="h-8 text-xs flex-1"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={addingMember || !newMemberEmail.trim()}
            className="h-8 text-xs gap-1 shrink-0"
          >
            {addingMember ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <UserPlus className="w-3 h-3" />
            )}
            Add Member
          </Button>
        </form>

        {members.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No team members present yet. Add an email above to build your draggable member roster.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2 pt-1">
            {members.map((m) => {
              const assignedDashCount = dashboards.filter((d) =>
                d.memberIds.includes(m.id)
              ).length;
              return (
                <div
                  key={m.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/datalens-rbac-member", m.id);
                    e.dataTransfer.effectAllowed = "copy";
                    setDraggingMemberId(m.id);
                  }}
                  onDragEnd={() => {
                    setDraggingMemberId(null);
                    setDragOverDashId(null);
                  }}
                  onClick={() => {
                    const target =
                      dashboards.find((d) => d.id === activeDashId) ?? dashboards[0];
                    if (target) {
                      handleAssignMemberToDash(target, m.id);
                    }
                  }}
                  title="Drag onto any dashboard group below (or click to add to the selected group)"
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium cursor-grab active:cursor-grabbing select-none transition-all",
                    assignedDashCount > 0
                      ? "border-primary/40 bg-primary/[0.08] text-foreground"
                      : "border-border/70 bg-background/80 text-foreground hover:border-primary/40",
                    draggingMemberId === m.id && "opacity-55 scale-[0.97]"
                  )}
                >
                  <GripVertical className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0" />
                  <span>{m.email}</span>
                  <span className="text-[10px] text-muted-foreground">({m.roleName})</span>
                  {assignedDashCount > 0 ? (
                    <span className="px-1.5 py-0.2 rounded-full bg-primary text-primary-foreground text-[9.5px] tabular-nums">
                      {assignedDashCount}
                    </span>
                  ) : (
                    <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-secondary text-muted-foreground">
                      Unassigned
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Custom Dashboard Drop Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {dashboards.map((dash) => {
          const isSaving = savingDashId === dash.id;
          const isDragOver = dragOverDashId === dash.id;
          const isActiveTarget = activeDashId === dash.id;
          const assignedMembers = members.filter((m) => dash.memberIds.includes(m.id));

          return (
            <div
              key={dash.id}
              onClick={() => setActiveDashId(dash.id)}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                setDragOverDashId(dash.id);
              }}
              onDragLeave={() => {
                if (dragOverDashId === dash.id) setDragOverDashId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const memberId =
                  e.dataTransfer.getData("text/datalens-rbac-member") || draggingMemberId;
                setDragOverDashId(null);
                setDraggingMemberId(null);
                if (memberId) {
                  handleAssignMemberToDash(dash, memberId);
                }
              }}
              className={cn(
                "rounded-2xl border p-4 space-y-3.5 transition-all cursor-pointer",
                isDragOver
                  ? "border-primary ring-2 ring-primary/30 bg-primary/[0.06]"
                  : isActiveTarget
                    ? "border-primary/45 bg-card/85"
                    : "border-border/70 bg-card/75 hover:border-border"
              )}
            >
              {/* Dashboard Group Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold truncate">
                      {dash.groupName || dash.title}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-muted-foreground tabular-nums">
                      {dash.widgetCount} charts
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/12 text-primary font-medium tabular-nums">
                      {assignedMembers.length} member{assignedMembers.length !== 1 ? "s" : ""}
                    </span>
                    {isSaving && <Loader2 className="w-3 h-3 animate-spin text-primary" />}
                  </div>
                  {dash.assignedTables.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {dash.assignedTables.map((tbl) => (
                        <span
                          key={tbl}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-background/80 border border-border/60 text-[10px] font-mono text-muted-foreground"
                        >
                          <Table2 className="w-2.5 h-2.5 text-primary" />
                          {tbl.includes(".") ? tbl.split(".").pop() : tbl}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Link
                    href={`/dashboard/custom/${encodeURIComponent(dash.id)}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-[11px] gap-1"
                    >
                      Open <ExternalLink className="w-3 h-3" />
                    </Button>
                  </Link>
                  <button
                    type="button"
                    title="Delete custom dashboard"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteDashboard(dash.id);
                    }}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Drop Zone & Assigned Members with "x" Remove next to Email */}
              <div
                className={cn(
                  "rounded-xl border border-dashed p-3 space-y-2.5 transition-colors min-h-[76px]",
                  isDragOver
                    ? "border-primary bg-primary/[0.04]"
                    : "border-border/60 bg-background/55"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Users className="w-3 h-3 text-primary" />
                    Assigned Members (Drop here)
                  </span>

                  {assignedMembers.length > 0 && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleBulkSet(dash, []);
                      }}
                      className="text-[10px] px-2 py-0.5 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {assignedMembers.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground/80 py-1">
                    Drag team members from above onto this card to grant access to{" "}
                    <span className="font-medium text-foreground">
                      {dash.groupName || dash.title}
                    </span>
                    .
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {assignedMembers.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-foreground"
                      >
                        <span>{m.email}</span>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveMemberFromDash(dash, m.id);
                          }}
                          className="ml-0.5 rounded p-0.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                          title={`Remove ${m.email} from ${dash.groupName || dash.title}`}
                          aria-label={`Remove ${m.email} from ${dash.groupName || dash.title}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
