"use client";

import * as React from "react";
import Link from "next/link";
import {
  Check,
  ChevronsUpDown,
  Cloud,
  Database,
  Laptop,
  Plus,
  Search,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/src/components/ui/popover";
import type { SafeConnectionDTO } from "@/src/lib/security/connections";
import { cn } from "@/src/lib/utils";

const DEMO_ID = "demo-neon-db";

export function SourceSwitcher({
  activeId,
  connections,
  onSelect,
  variant = "header",
  collapsed = false,
}: {
  activeId: string;
  connections: SafeConnectionDTO[];
  onSelect: (connectionId: string) => void;
  variant?: "header" | "sidebar";
  collapsed?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");

  const isDemo = activeId === DEMO_ID || activeId === "demo-mode";
  const activeConn = connections.find((c) => c.id === activeId) ?? null;

  const activeLabel = isDemo
    ? "Demo eCommerce"
    : activeConn?.name || "Select source";

  const activeSub = isDemo
    ? "postgres · demo"
    : activeConn
      ? `${activeConn.provider} · ${activeConn.environment}`
      : "database";

  const dotColor = activeConn?.needsReconnect
    ? "bg-amber-500"
    : isDemo
      ? "bg-sky-500"
      : "bg-emerald-500";

  const filteredConnections = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return connections;
    return connections.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.provider.toLowerCase().includes(q) ||
        c.environment.toLowerCase().includes(q)
    );
  }, [connections, search]);

  const handleChoose = (id: string) => {
    setOpen(false);
    setSearch("");
    if (id !== activeId) onSelect(id);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {variant === "sidebar" && collapsed ? (
          <button
            type="button"
            className="relative w-8 h-8 rounded-lg border border-border/60 bg-background/60 hover:bg-background flex items-center justify-center transition-colors"
            aria-label="Switch database source"
          >
            <Database className="w-3.5 h-3.5 text-muted-foreground" />
            <span className={cn("absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-sidebar", dotColor)} />
          </button>
        ) : variant === "sidebar" ? (
          <button
            type="button"
            className="w-full h-8 px-2.5 rounded-lg border border-border/70 bg-background/70 hover:bg-background flex items-center justify-between gap-2 text-left transition-colors focus:outline-none focus:ring-1 focus:ring-ring"
            aria-label="Switch active database"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", dotColor)} />
              <span className="text-[12px] font-medium text-foreground truncate">
                {activeLabel}
              </span>
            </span>
            <ChevronsUpDown className="w-3 h-3 text-muted-foreground/70 shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            className="inline-flex items-center justify-between gap-2.5 h-9 px-3.5 rounded-full border border-border/70 bg-card/70 hover:bg-card hover:border-border shadow-xs text-left transition-all focus:outline-none focus:ring-2 focus:ring-primary/25 max-w-[280px]"
            aria-label="Select database source"
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className={cn("w-2 h-2 rounded-full shrink-0", dotColor)} />
              <span className="text-xs font-semibold text-foreground truncate">
                {activeLabel}
              </span>
              <span className="hidden sm:inline-flex text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-secondary/80 text-muted-foreground shrink-0">
                {isDemo ? "demo" : activeConn?.provider || "db"}
              </span>
            </span>
            <ChevronsUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          </button>
        )}
      </PopoverTrigger>

      <PopoverContent
        align={variant === "sidebar" ? "start" : "end"}
        sideOffset={6}
        className="w-72 p-1.5 rounded-xl border border-border/80 bg-popover/95 backdrop-blur-xl shadow-xl"
      >
        <div className="px-2 py-1.5 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Database Sources
          </span>
          <span className="text-[10px] text-muted-foreground tabular-nums">
            {connections.length + 1} available
          </span>
        </div>

        {connections.length > 2 && (
          <div className="px-1.5 pb-1.5">
            <div className="relative">
              <Search className="w-3 h-3 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search databases…"
                className="w-full h-7 pl-7 pr-2 rounded-lg border border-border/70 bg-background text-xs focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
          </div>
        )}

        <div className="max-h-64 overflow-y-auto no-scrollbar space-y-0.5 p-0.5">
          {/* Demo Source */}
          {(!search.trim() || "demo ecommerce".includes(search.trim().toLowerCase())) && (
            <button
              type="button"
              onClick={() => handleChoose(DEMO_ID)}
              className={cn(
                "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors",
                isDemo
                  ? "bg-primary/10 text-foreground"
                  : "hover:bg-secondary/70 text-foreground/85"
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center shrink-0">
                  <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">Demo eCommerce</p>
                  <p className="text-[10px] text-muted-foreground font-mono">postgres · sample dataset</p>
                </div>
              </div>
              {isDemo && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
            </button>
          )}

          {/* User Connected Sources */}
          {filteredConnections.map((c) => {
            const selected = c.id === activeId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleChoose(c.id)}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors",
                  selected
                    ? "bg-primary/10 text-foreground"
                    : "hover:bg-secondary/70 text-foreground/85"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={cn(
                      "w-7 h-7 rounded-lg border flex items-center justify-center shrink-0",
                      c.needsReconnect
                        ? "bg-amber-500/10 border-amber-500/25 text-amber-500"
                        : "bg-secondary/80 border-border/70 text-primary"
                    )}
                  >
                    {c.needsReconnect ? (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    ) : c.environment === "local" ? (
                      <Laptop className="w-3.5 h-3.5" />
                    ) : (
                      <Cloud className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium truncate">
                      {c.name}
                    </p>
                    <p className="text-[10px] text-muted-foreground font-mono truncate">
                      {c.needsReconnect
                        ? `Needs reconnect · ${c.id.slice(0, 6)}`
                        : !c.isOwner && c.roleName
                          ? `${c.provider} · ${c.roleName}`
                          : (() => {
                              const hostDb = c.redactedUri
                                ?.replace(/^[a-z]+:\/\/(?:\*\*\*:\*\*\*@)?/i, "")
                                .split("?")[0];
                              return hostDb && hostDb !== "***"
                                ? `${c.provider} · ${hostDb}`
                                : `${c.provider} · ${c.environment} · #${c.id.slice(0, 6)}`;
                            })()}
                    </p>
                  </div>
                </div>
                {selected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
              </button>
            );
          })}

          {filteredConnections.length === 0 && search.trim() && (
            <p className="text-[11px] text-muted-foreground text-center py-4">
              No matching sources
            </p>
          )}
        </div>

        <div className="mt-1 pt-1 border-t border-border/60">
          <Link
            href="/connect"
            onClick={() => setOpen(false)}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Connect new source
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
