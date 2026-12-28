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
import {
  assignMemberToStageAction,
  getRbacConfigAction,
  regenerateJoinSecretAction,
  saveRbacStagesAction,
  type RbacStageInput,
} from "@/src/actions/rbac";
import {
  ASSIGNABLE_WORKSPACE_ROLES,
  DEFAULT_RBAC_STAGES,
  type WorkspaceRole,
} from "@/src/lib/security/rbac";
import { RbacStageBuilder } from "@/src/components/dashboard/RbacStageBuilder";
import { authClient } from "@/src/components/landing/auth";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Check, Copy, KeyRound, Loader2, MessageSquare, RefreshCw, Save, Shield, ShieldCheck, Trash2, UserPlus } from "lucide-react";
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
  const [rbacConfig, setRbacConfig] = useState<Awaited<ReturnType<typeof getRbacConfigAction>>["data"]>(undefined);
  const [rbacEnabled, setRbacEnabled] = useState(false);
  const [rbacStages, setRbacStages] = useState<RbacStageInput[]>(() =>
    DEFAULT_RBAC_STAGES.map((s) => ({ ...s, emails: [] }))
  );
  const [savingRbac, setSavingRbac] = useState(false);
  const [regeneratingSecret, setRegeneratingSecret] = useState(false);
  const [inviteStageId, setInviteStageId] = useState("");

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>("analyst");

  const [commentTable, setCommentTable] = useState("");
  const [commentCol, setCommentCol] = useState("");
  const [commentBody, setCommentBody] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const [res, rbacRes] = await Promise.all([
      getWorkspaceCollaborationAction(decodedId),
      getRbacConfigAction(decodedId),
    ]);
    if (res.success) setData(res.data);
    if (rbacRes.success && rbacRes.data) {
      const cfg = rbacRes.data;
      setRbacConfig(cfg);
      setRbacEnabled(cfg.rbacEnabled);
      if (cfg.stages.length > 0) {
        const mapped: RbacStageInput[] = cfg.stages.map((st) => ({
          id: st.id,
          name: st.name,
          allowedFeatures: st.allowedFeatures,
          emails: cfg.members
            .filter((m) => m.roleId === st.id || (!m.roleId && m.roleName === st.name))
            .map((m) => m.email),
        }));
        setRbacStages(mapped);
        setInviteStageId((prev) => prev || cfg.stages[0].id);
      } else {
        setRbacStages(DEFAULT_RBAC_STAGES.map((s) => ({ ...s, emails: [] })));
        setInviteStageId("");
      }
    }
    setLoading(false);
  }, [decodedId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveRbac = async () => {
    setSavingRbac(true);
    const res = await saveRbacStagesAction(decodedId, rbacEnabled, rbacStages);
    setSavingRbac(false);
    if (!res.success) {
      toast.error(res.error || "Failed to save RBAC configuration.");
      return;
    }
    toast.success(rbacEnabled ? "RBAC stages & Secret Key saved." : "RBAC disabled for this connection.");
    load();
  };

  const handleRegenerateSecret = async () => {
    setRegeneratingSecret(true);
    const res = await regenerateJoinSecretAction(decodedId);
    setRegeneratingSecret(false);
    if (!res.success) {
      toast.error(res.error || "Failed to rotate Secret Key.");
      return;
    }
    toast.success("New Connection Secret Key generated.");
    load();
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (rbacConfig?.rbacEnabled && rbacConfig.stages.length > 0 && inviteStageId) {
      const res = await assignMemberToStageAction(decodedId, inviteEmail, inviteStageId);
      if (!res.success) {
        toast.error(res.error || "Failed to assign member to stage.");
        return;
      }
      setInviteEmail("");
      toast.success("Member assigned to RBAC stage.");
      load();
      return;
    }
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

  const canManageTeam = Boolean(data?.canManageTeam);

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight">Team &amp; Governance</h1>
            <InfoTip label="Manage workspace role-based access (RBAC), schema discussion threads, and credential-redacted audit trails." />
            {data?.workspaceName && (
              <span className="inline-flex items-center rounded-md border border-border/70 bg-secondary/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {data.workspaceName} · Your role: <span className="capitalize ml-1 text-foreground">{data.currentUserRole}</span>
              </span>
            )}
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
          <div className="space-y-5">
            {(rbacConfig?.isOwner || canManageTeam) && (
              <div className="rounded-xl border border-border/70 bg-card/70 p-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-primary" />
                      Stage-Based Access Control (RBAC) &amp; Secret Key
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Define custom member stages, toggle which sidebar features each stage sees, and manage the Secret Key teammates use to join.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rbacEnabled}
                      onChange={(e) => setRbacEnabled(e.target.checked)}
                    />
                    Enable RBAC
                  </label>
                </div>

                {rbacEnabled && rbacConfig?.joinSecret && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5" /> Connection Secret Key
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px] gap-1"
                          onClick={() => {
                            if (rbacConfig.joinSecret) {
                              navigator.clipboard.writeText(rbacConfig.joinSecret);
                              toast.success("Secret Key copied.");
                            }
                          }}
                        >
                          <Copy className="w-3 h-3" /> Copy
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 text-[11px] gap-1"
                          disabled={regeneratingSecret}
                          onClick={handleRegenerateSecret}
                        >
                          <RefreshCw className={cn("w-3 h-3", regeneratingSecret && "animate-spin")} />
                          Rotate Key
                        </Button>
                      </div>
                    </div>
                    <code className="block w-full rounded border border-emerald-500/20 bg-background px-2.5 py-1.5 text-xs font-mono break-all select-all">
                      {rbacConfig.joinSecret}
                    </code>
                  </div>
                )}

                {rbacEnabled && (
                  <RbacStageBuilder
                    stages={rbacStages}
                    onChange={setRbacStages}
                    disabled={savingRbac}
                  />
                )}

                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveRbac}
                    disabled={savingRbac}
                    className="h-8 gap-1.5 rounded-lg"
                  >
                    {savingRbac ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    Save RBAC Settings
                  </Button>
                </div>
              </div>
            )}

            {canManageTeam ? (
              <form onSubmit={handleInvite} className="rounded-xl border border-border/70 bg-card/60 p-4 flex flex-col sm:flex-row gap-2">
                <Input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teammate@company.com"
                  className="h-9 text-xs flex-1"
                />
                {rbacConfig?.rbacEnabled && rbacConfig.stages.length > 0 ? (
                  <select
                    value={inviteStageId}
                    onChange={(e) => setInviteStageId(e.target.value)}
                    className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs"
                  >
                    {rbacConfig.stages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as WorkspaceRole)}
                    className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs capitalize"
                  >
                    {ASSIGNABLE_WORKSPACE_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                )}
                <Button type="submit" size="sm" className="h-9 gap-1.5 rounded-lg shrink-0">
                  <UserPlus className="w-3.5 h-3.5" /> Add Member
                </Button>
              </form>
            ) : (
              <div className="rounded-xl border border-border/70 bg-secondary/30 px-4 py-3 text-xs text-muted-foreground">
                Only workspace <span className="text-foreground font-medium">owners</span> and <span className="text-foreground font-medium">admins</span> can invite, update, or remove members.
              </div>
            )}

            <div className="rounded-xl border border-border/70 bg-card/60 divide-y divide-border/50">
              {(data?.members ?? []).length === 0 ? (
                <p className="py-10 text-center text-xs text-muted-foreground">No workspace members found yet.</p>
              ) : (
                data!.members.map((m) => {
                  const rbacMember = rbacConfig?.members.find(
                    (rm) => rm.email.toLowerCase() === m.email.toLowerCase()
                  );
                  return (
                    <div key={m.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-medium flex flex-wrap items-center gap-1.5">
                          <Shield className="w-3.5 h-3.5 text-muted-foreground" />
                          {m.name ? `${m.name} ` : ""}
                          <span className={m.name ? "text-muted-foreground font-normal" : ""}>{m.email}</span>
                          {m.isOwner && (
                            <span className="ml-1 inline-flex items-center rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                              Owner
                            </span>
                          )}
                          {rbacMember?.roleName && (
                            <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-semibold">
                              {rbacMember.roleName}
                            </span>
                          )}
                          {rbacMember && (
                            <span
                              className={cn(
                                "px-1.5 py-0.5 rounded text-[10px]",
                                rbacMember.joined
                                  ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : "bg-muted text-muted-foreground"
                              )}
                            >
                              {rbacMember.joined ? "Joined" : "Awaiting Secret Key"}
                            </span>
                          )}
                        </p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          Permissions: {m.permissions.join(", ")}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {m.isOwner || !canManageTeam ? (
                          <span className="inline-flex h-8 items-center rounded-md border border-border/60 bg-secondary/40 px-2.5 text-xs capitalize text-muted-foreground">
                            {m.role}
                          </span>
                        ) : (
                          <>
                            {rbacConfig?.rbacEnabled && rbacConfig.stages.length > 0 && rbacConfig.isOwner ? (
                              <select
                                value={rbacMember?.roleId ?? ""}
                                onChange={async (e) => {
                                  const nextRoleId = e.target.value;
                                  if (!nextRoleId) return;
                                  const res = await assignMemberToStageAction(decodedId, m.email, nextRoleId);
                                  if (!res.success) {
                                    toast.error(res.error || "Failed to update stage.");
                                    return;
                                  }
                                  toast.success("Member stage updated.");
                                  load();
                                }}
                                className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                              >
                                {!rbacMember?.roleId && <option value="">Select stage…</option>}
                                {rbacConfig.stages.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <select
                                value={m.role}
                                onChange={async (e) => {
                                  const res = await updateWorkspaceMemberRoleAction(decodedId, m.id, e.target.value as WorkspaceRole);
                                  if (!res.success) {
                                    toast.error(res.error || "Failed to update role.");
                                    return;
                                  }
                                  toast.success("Role updated.");
                                  load();
                                }}
                                className="h-8 rounded-md border border-border bg-background px-2 text-xs capitalize"
                              >
                                {ASSIGNABLE_WORKSPACE_ROLES.map((r) => (
                                  <option key={r} value={r}>{r}</option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await removeWorkspaceMemberAction(decodedId, m.id);
                                if (!res.success) {
                                  toast.error(res.error || "Failed to remove member.");
                                  return;
                                }
                                toast.success("Member removed.");
                                load();
                              }}
                              className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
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
