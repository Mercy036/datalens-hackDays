"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Database,
  LayoutGrid,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import DashboardLayout from "@/src/components/dashboard/DashboardLayout";
import {
  deleteConnectionWithConfirmAction,
  getConnectionSettingsAction,
  updateConnectionSettingsAction,
  type ConnectionSettingsDTO,
} from "@/src/actions/connectionSettings";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Textarea } from "@/src/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { InfoTip } from "@/src/components/ui/info-tip";

const CONFIRMATION_PHRASE = "delete my connection";
const DEMO_ID = "demo-neon-db";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "—";
  }
}

export default function ConnectionSettingsPage({
  params,
}: {
  params: Promise<{ connectionId: string }>;
}) {
  const { connectionId } = use(params);
  const decodedId = decodeURIComponent(connectionId);
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ConnectionSettingsDTO | null>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getConnectionSettingsAction(decodedId).then((res) => {
      if (!active) return;
      if (res.success && res.data) {
        setData(res.data);
        setName(res.data.name);
        setDescription(res.data.description ?? "");
      } else {
        setError(res.error || "Could not load connection settings.");
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [decodedId]);

  const isDirty =
    data !== null &&
    (name.trim() !== data.name || (description.trim() || "") !== (data.description ?? ""));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || data.isDemo) return;
    setSaving(true);
    const res = await updateConnectionSettingsAction(data.id, { name, description });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Failed to update connection.");
      return;
    }
    setData((prev) =>
      prev
        ? {
            ...prev,
            name: name.trim(),
            description: description.trim() || null,
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
    window.dispatchEvent(new CustomEvent("datalens:connections-updated"));
    toast.success("Connection settings saved.");
  };

  const confirmMatches = confirmText.trim().toLowerCase() === CONFIRMATION_PHRASE;

  const handleDelete = async () => {
    if (!data || data.isDemo || !confirmMatches) return;
    setDeleting(true);
    const res = await deleteConnectionWithConfirmAction(data.id, confirmText);
    setDeleting(false);
    if (!res.success) {
      toast.error(res.error || "Failed to delete connection.");
      return;
    }

    try {
      const current = localStorage.getItem("last_connection_id");
      if (current === data.id) {
        localStorage.setItem("last_connection_id", DEMO_ID);
      }
    } catch {
      // ignore storage errors
    }

    setDeleteOpen(false);
    setConfirmText("");
    window.dispatchEvent(new CustomEvent("datalens:connections-updated"));
    toast.success(`Deleted "${data.name}" from DataLens.`);
    router.push("/dashboard");
  };

  return (
    <DashboardLayout>
      <div className="max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">Connection Settings</h1>
              <InfoTip label="Manage display metadata, review onboarding stages, inspect encrypted connection details, or permanently remove this connection from DataLens." />
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">
              {data ? `Configure "${data.name}" and manage its lifecycle.` : "Manage connection metadata and lifecycle."}
            </p>
          </div>
          {data && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-secondary/60 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-foreground">
                <Database className="w-3 h-3 text-primary" />
                {data.provider}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-secondary/60 px-2.5 py-1 text-[11px] font-medium capitalize text-muted-foreground">
                {data.environment}
              </span>
            </div>
          )}
        </div>

        {loading ? (
          <div className="py-24 flex flex-col items-center justify-center gap-2.5 text-xs text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin text-primary" />
            <span>Loading connection settings…</span>
          </div>
        ) : error || !data ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-6 text-sm text-destructive space-y-2">
            <p className="font-medium">{error || "Connection unavailable."}</p>
            <Button variant="outline" size="sm" onClick={() => router.push("/dashboard")}>
              Return to Dashboard
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* General Settings Card */}
            <form
              onSubmit={handleSave}
              className="rounded-2xl border border-border/70 bg-card/70 p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/50">
                <div>
                  <h2 className="text-sm font-semibold">General</h2>
                  <p className="text-xs text-muted-foreground">
                    Display name and workspace notes used across DataLens.
                  </p>
                </div>
                {data.isDemo && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground rounded-md bg-secondary px-2 py-1">
                    <Lock className="w-3 h-3" /> Read-only Demo
                  </span>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="conn-name" className="text-xs">
                    Connection Name
                  </Label>
                  <Input
                    id="conn-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={data.isDemo || saving}
                    maxLength={100}
                    placeholder="e.g. Production Analytics DB"
                    className="max-w-md"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="conn-desc" className="text-xs">
                    Description
                  </Label>
                  <Textarea
                    id="conn-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    disabled={data.isDemo || saving}
                    maxLength={500}
                    rows={3}
                    placeholder="Optional context about what this database stores or who owns it…"
                    className="resize-none"
                  />
                </div>
              </div>

              {!data.isDemo && (
                <div className="flex items-center justify-end pt-1">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!isDirty || !name.trim() || saving}
                    className="gap-1.5 rounded-lg"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Save Changes
                  </Button>
                </div>
              )}
            </form>

            {/* Connection Details Card */}
            <div className="rounded-2xl border border-border/70 bg-card/70 p-6 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/50">
                <div>
                  <h2 className="text-sm font-semibold">Connection Details</h2>
                  <p className="text-xs text-muted-foreground">
                    Credentials stay encrypted at rest with AES-256-GCM and are never sent to the browser.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
                  <ShieldCheck className="w-3.5 h-3.5" /> Zero-Row Privacy
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-xl border border-border/60 bg-secondary/30 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Redacted Endpoint</p>
                  <p className="font-mono text-[11.5px] break-all text-foreground">{data.redactedUri}</p>
                </div>
                <div className="rounded-xl border border-border/60 bg-secondary/30 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Connection ID</p>
                  <p className="font-mono text-[11.5px] break-all text-foreground">{data.id}</p>
                </div>
                <div className="rounded-xl border border-border/60 bg-secondary/30 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Neo4j Graph</p>
                  <p className="font-medium text-foreground">
                    {data.hasCustomNeo4j ? "Custom Neo4j instance" : "Auto-isolated graph"}
                  </p>
                </div>
                <div className="rounded-xl border border-border/60 bg-secondary/30 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Schema Version</p>
                  <p className="font-medium text-foreground">
                    {data.latestScanVersion > 0 ? `v${data.latestScanVersion}` : "Not scanned yet"}
                    {data.lastScannedAt ? ` · ${formatDate(data.lastScannedAt)}` : ""}
                  </p>
                </div>
              </div>

              {!data.isDemo && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  {[
                    { label: "Tables", value: data.counts.tables },
                    { label: "Dashboards", value: data.counts.dashboards },
                    { label: "Metrics", value: data.counts.metrics },
                    { label: "Saved Queries", value: data.counts.savedQueries },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-xl border border-border/50 bg-background/50 px-3 py-2.5 text-center"
                    >
                      <p className="text-lg font-semibold tabular-nums">{stat.value}</p>
                      <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                    </div>
                  ))}
                </div>
              )}

              {!data.isDemo && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-border/50">
                  <Link
                    href={`/connect/review/${encodeURIComponent(data.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-secondary/50 hover:bg-secondary px-3 py-1.5 text-xs font-medium transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    Stage 1: AI Understanding
                    {data.understandingStatus === "approved" && (
                      <Check className="w-3 h-3 text-primary" />
                    )}
                    <ArrowRight className="w-3 h-3 text-muted-foreground" />
                  </Link>
                  <Link
                    href={`/connect/dashboard-intent/${encodeURIComponent(data.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-secondary/50 hover:bg-secondary px-3 py-1.5 text-xs font-medium transition-colors"
                  >
                    <LayoutGrid className="w-3.5 h-3.5 text-primary" />
                    Stage 2: Dashboard Config
                    <ArrowRight className="w-3 h-3 text-muted-foreground" />
                  </Link>
                </div>
              )}

              <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] text-muted-foreground pt-1">
                <span>Created: {formatDate(data.createdAt)}</span>
                <span>Last updated: {formatDate(data.updatedAt)}</span>
              </div>
            </div>

            {/* Danger Zone */}
            <div className="rounded-2xl border border-destructive/35 bg-destructive/[0.04] p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-xl">
                  <div className="flex items-center gap-2 text-destructive">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <h2 className="text-sm font-semibold">Danger Zone</h2>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Permanently delete <strong className="text-foreground">{data.name}</strong> and all
                    DataLens artifacts associated with it (Data Dictionary, Stage 1 understanding, Stage 2
                    dashboard preferences, AI dashboards, RAG embeddings, saved queries, metrics, and team
                    settings). Your actual source SQL database is <strong className="text-foreground">never</strong>{" "}
                    modified or dropped.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={data.isDemo}
                  onClick={() => {
                    setConfirmText("");
                    setDeleteOpen(true);
                  }}
                  className="gap-1.5 rounded-lg shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Connection
                </Button>
              </div>
              {data.isDemo && (
                <p className="text-[11px] text-muted-foreground">
                  The built-in demo database cannot be deleted.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Dialog */}
      <Dialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (deleting) return;
          setDeleteOpen(open);
          if (!open) setConfirmText("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-4 h-4" />
              Delete Connection
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed pt-1">
              This will permanently remove <strong className="text-foreground">{data?.name}</strong> and all
              its DataLens metadata, dictionaries, AI dashboards, embeddings, metrics, and saved queries. This
              action cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            <Label htmlFor="delete-confirm-input" className="text-xs text-muted-foreground">
              Type <span className="font-mono font-semibold text-foreground select-all">{CONFIRMATION_PHRASE}</span> to confirm:
            </Label>
            <Input
              id="delete-confirm-input"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={CONFIRMATION_PHRASE}
              autoComplete="off"
              spellCheck={false}
              disabled={deleting}
              onKeyDown={(e) => {
                if (e.key === "Enter" && confirmMatches && !deleting) {
                  e.preventDefault();
                  handleDelete();
                }
              }}
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={deleting}
              onClick={() => {
                setDeleteOpen(false);
                setConfirmText("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={!confirmMatches || deleting}
              onClick={handleDelete}
              className="gap-1.5"
            >
              {deleting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Deleting…
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Connection
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
