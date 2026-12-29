"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Check,
  ExternalLink,
  Layers,
  Loader2,
  Plus,
  ShieldCheck,
  Table2,
  Trash2,
  UserPlus,
  Users,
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
  onAddEmailAndAssign,
  onDeleteDashboard,
}: {
  connectionId: string;
  dashboards: CustomDashboardGroupMatrixItem[];
  members: CustomDashboardMemberSummary[];
  onUpdateMembers: (dashboardId: string, memberIds: string[]) => Promise<void>;
  onAddEmailAndAssign: (dashboardId: string, email: string) => Promise<boolean>;
  onDeleteDashboard: (dashboardId: string) => Promise<void>;
}) {
  const [savingDashId, setSavingDashId] = useState<string | null>(null);
  const [emailInputs, setEmailInputs] = useState<Record<string, string>>({});
  const [addingForDashId, setAddingForDashId] = useState<string | null>(null);

  const handleToggleMember = async (dash: CustomDashboardGroupMatrixItem, memberId: string) => {
    const exists = dash.memberIds.includes(memberId);
    const nextIds = exists
      ? dash.memberIds.filter((id) => id !== memberId)
      : [...dash.memberIds, memberId];
    setSavingDashId(dash.id);
    await onUpdateMembers(dash.id, nextIds);
    setSavingDashId(null);
  };

  const handleBulkSet = async (dash: CustomDashboardGroupMatrixItem, memberIds: string[]) => {
    setSavingDashId(dash.id);
    await onUpdateMembers(dash.id, memberIds);
    setSavingDashId(null);
  };

  const handleInviteAndAssign = async (e: React.FormEvent, dashId: string) => {
    e.preventDefault();
    const email = (emailInputs[dashId] ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      toast.error("Enter a valid email address.");
      return;
    }
    setAddingForDashId(dashId);
    const ok = await onAddEmailAndAssign(dashId, email);
    setAddingForDashId(null);
    if (ok) {
      setEmailInputs((prev) => ({ ...prev, [dashId]: "" }));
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
            Edit which team members have access to each custom dashboard page. Team members can only see the dashboard pages assigned to their group and are blocked from viewing all other dashboards.
          </p>
        </div>

        <Link href={`/dashboard/custom?connectionId=${encodeURIComponent(connectionId)}`}>
          <Button size="sm" variant="outline" className="h-9 rounded-full gap-1.5 text-xs">
            <Plus className="w-3.5 h-3.5" />
            New Custom Dashboard
          </Button>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {dashboards.map((dash) => {
          const isSaving = savingDashId === dash.id;
          const isAdding = addingForDashId === dash.id;

          return (
            <div
              key={dash.id}
              className="rounded-2xl border border-border/70 bg-card/75 p-4 space-y-3.5"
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
                      {dash.memberIds.length} member{dash.memberIds.length !== 1 ? "s" : ""}
                    </span>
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
                  <Link href={`/dashboard/custom/${encodeURIComponent(dash.id)}`}>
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
                    onClick={() => onDeleteDashboard(dash.id)}
                    className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Member Toggle Matrix */}
              <div className="rounded-xl border border-border/60 bg-background/55 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                    <Users className="w-3 h-3 text-primary" />
                    Assigned Team Members
                    {isSaving && <Loader2 className="w-3 h-3 animate-spin text-primary" />}
                  </span>

                  {members.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                          handleBulkSet(
                            dash,
                            members.map((m) => m.id)
                          )
                        }
                        className="text-[10px] px-2 py-0.5 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
                      >
                        Allow All
                      </button>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleBulkSet(dash, [])}
                        className="text-[10px] px-2 py-0.5 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>

                {members.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    No team members added yet. Add a member email below to grant access.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {members.map((m) => {
                      const assigned = dash.memberIds.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleToggleMember(dash, m.id)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all",
                            assigned
                              ? "border-primary/45 bg-primary/12 text-foreground"
                              : "border-border/60 bg-card/70 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <span
                            className={cn(
                              "w-3.5 h-3.5 rounded flex items-center justify-center border",
                              assigned
                                ? "bg-primary border-primary text-primary-foreground"
                                : "border-border"
                            )}
                          >
                            {assigned && <Check className="w-2.5 h-2.5" />}
                          </span>
                          <span className="truncate max-w-[160px]">{m.name || m.email}</span>
                          <span className="text-[9.5px] opacity-70">({m.roleName})</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Add Teammate by Email directly into this dashboard group */}
              <form
                onSubmit={(e) => handleInviteAndAssign(e, dash.id)}
                className="flex items-center gap-2"
              >
                <Input
                  type="email"
                  value={emailInputs[dash.id] ?? ""}
                  onChange={(e) =>
                    setEmailInputs((prev) => ({ ...prev, [dash.id]: e.target.value }))
                  }
                  placeholder={`Add member email to ${dash.groupName || dash.title}…`}
                  className="h-8 text-xs flex-1"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={isAdding || !(emailInputs[dash.id] ?? "").trim()}
                  className="h-8 text-xs gap-1 shrink-0"
                >
                  {isAdding ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <UserPlus className="w-3 h-3" />
                  )}
                  Add
                </Button>
              </form>
            </div>
          );
        })}
      </div>
    </div>
  );
}
