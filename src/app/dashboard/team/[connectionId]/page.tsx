"use client";

import { use, useCallback, useEffect, useState } from "react";
import DashboardLayout from "@/src/components/dashboard/DashboardLayout";
import {
  addDocCommentAction,
  addWorkspaceMemberAction,
  getWorkspaceCollaborationAction,
  removeWorkspaceMemberAction,
  toggleDocCommentResolvedAction,
  updateWorkspaceMemberRoleAction,
} from "@/src/actions/enterprise";
import { ALL_WORKSPACE_ROLES, type WorkspaceRole } from "@/src/lib/security/rbac";
import { authClient } from "@/src/components/landing/auth";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Check, Loader2, MessageSquare, Shield, Trash2, UserPlus } from "lucide-react";
import { InfoTip } from "@/src/components/ui/info-tip";
import { cn } from "@/src/lib/utils";
import { toast } from "sonner";

export default function TeamCollaborationPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = use(params);
  const decodedId = decodeURIComponent(connectionId);
  const { data: session } = authClient.useSession();

  const [tab, setTab] = useState<"members" | "comments" | "audit">("members");
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<Awaited<ReturnType<typeof getWorkspaceCollaborationAction>>["data"]>(undefined);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("analyst");

  const [commentTable, setCommentTable] = useState("");
  const [commentCol, setCommentCol] = useState("");
  const [commentBody, setCommentBody] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const res = await getWorkspaceCollaborationAction(decodedId);
    if (res.success) setData(res.data);
    setLoading(false);
  }, [decodedId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await addWorkspaceMemberAction(decodedId, inviteEmail, inviteRole);
    if (!res.success) {
      toast.error(res.error || "Failed to add member.");
      return;
    }
    setInviteEmail("");
    toast.success("Workspace member added.");
    load();
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await addDocCommentAction({
      connectionId: decodedId,
      targetTable: commentTable,
      targetColumn: commentCol || undefined,
      authorEmail: session?.user?.email || "team@datalens.local",
      body: commentBody,
    });
    if (!res.success) {
      toast.error(res.error || "Could not post comment.");
      return;
    }
    setCommentBody("");
    toast.success("Comment added.");
    load();
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Team &amp; Governance</h1>
            <InfoTip label="Manage workspace role-based access (RBAC), schema discussion threads, and credential-redacted audit trails." />
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            Role-based access permissions, collaborative table/column comments, and credential-scrubbed audit history.
          </p>
        </div>

        <div className="flex items-center gap-1.5 border-b border-border/60 pb-2.5">
          {(
            [
              ["members", "Members & Roles", data?.members.length ?? 0],
              ["comments", "Doc Discussions", data?.comments.length ?? 0],
              ["audit", "Audit Log", data?.audits.length ?? 0],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors",
                tab === id ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
              )}
            >
              {label}
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-background/80 tabular-nums">{count}</span>
            </button>
          ))}
        </div>

        {loading ? (
          <div className="py-20 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : tab === "members" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-200">
              Adding new team members is temporarily disabled while Workspace RBAC is being rolled out. Existing connections remain strictly private to their owner.
            </div>
            <form onSubmit={handleInvite} className="rounded-xl border border-border/70 bg-card/60 p-4 flex flex-col sm:flex-row gap-2 opacity-60">
              <Input
                type="email"
                disabled
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@company.com (disabled until Workspace RBAC ships)"
                className="h-9 text-xs flex-1"
              />
              <select
                value={inviteRole}
                disabled
                onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs capitalize"
              >
                {ALL_WORKSPACE_ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              <Button type="submit" size="sm" disabled className="h-9 gap-1.5 rounded-lg shrink-0">
                <UserPlus className="w-3.5 h-3.5" /> Add Member
              </Button>
            </form>

            <div className="rounded-xl border border-border/70 bg-card/60 divide-y divide-border/50">
              {(data?.members ?? []).length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">No additional workspace members added yet.</p>
              ) : (
                data!.members.map((m) => (
                  <div key={m.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-muted-foreground" />
                        {m.email}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        Permissions: {m.permissions.join(", ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={m.role}
                        onChange={async (e) => {
                          await updateWorkspaceMemberRoleAction(decodedId, m.id, e.target.value as WorkspaceRole);
                          toast.success("Role updated.");
                          load();
                        }}
                        className="h-8 rounded-md border border-border bg-background px-2 text-xs capitalize"
                      >
                        {ALL_WORKSPACE_ROLES.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={async () => {
                          await removeWorkspaceMemberAction(decodedId, m.id);
                          load();
                        }}
                        className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : tab === "comments" ? (
          <div className="space-y-4">
            <form onSubmit={handleAddComment} className="rounded-xl border border-border/70 bg-card/60 p-4 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input required value={commentTable} onChange={(e) => setCommentTable(e.target.value)} placeholder="Table name (e.g. orders)" className="h-9 text-xs font-mono" />
                <Input value={commentCol} onChange={(e) => setCommentCol(e.target.value)} placeholder="Optional column (e.g. status)" className="h-9 text-xs font-mono" />
              </div>
              <textarea required value={commentBody} onChange={(e) => setCommentBody(e.target.value)} rows={2} placeholder="Add a documentation review note or question…" className="w-full rounded-lg border border-border bg-background p-2.5 text-xs" />
              <Button type="submit" size="sm" className="h-8 gap-1.5 rounded-lg">
                <MessageSquare className="w-3.5 h-3.5" /> Post Comment
              </Button>
            </form>

            <div className="rounded-xl border border-border/70 bg-card/60 divide-y divide-border/50">
              {(data?.comments ?? []).length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">No documentation comments yet.</p>
              ) : (
                data!.comments.map((c) => (
                  <div key={c.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <p className="font-mono text-[11px] font-medium">
                        {c.targetTable}{c.targetColumn ? `.${c.targetColumn}` : ""}
                        <span className="font-sans font-normal text-muted-foreground ml-2">by {c.authorEmail}</span>
                      </p>
                      <p className={cn("text-foreground/90", c.resolved && "line-through text-muted-foreground")}>
                        {c.body}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 text-[11px] rounded-md shrink-0"
                      onClick={async () => {
                        await toggleDocCommentResolvedAction(decodedId, c.id, !c.resolved);
                        load();
                      }}
                    >
                      <Check className="w-3 h-3" />
                      {c.resolved ? "Reopen" : "Resolve"}
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-border/70 bg-card/60 divide-y divide-border/50">
            {(data?.audits ?? []).length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">No audit events recorded yet for this connection.</p>
            ) : (
              data!.audits.map((a) => (
                <div key={a.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-mono font-medium">{a.action}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {new Date(a.createdAt).toLocaleString()}
                      {a.details ? ` · ${JSON.stringify(a.details)}` : ""}
                    </p>
                  </div>
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-secondary text-muted-foreground">
                    {a.status}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
