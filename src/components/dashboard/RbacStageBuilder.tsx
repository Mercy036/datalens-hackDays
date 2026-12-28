"use client";

import React, { useState } from "react";
import { Plus, ShieldCheck, Trash2, X, Check } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import {
  ALL_SIDEBAR_FEATURE_KEYS,
  SIDEBAR_FEATURES,
  type SidebarFeatureKey,
} from "@/src/lib/security/rbac";
import type { RbacStageInput } from "@/src/actions/rbac";
import { cn } from "@/src/lib/utils";

export function RbacStageBuilder({
  stages,
  onChange,
  disabled = false,
}: {
  stages: RbacStageInput[];
  onChange: (next: RbacStageInput[]) => void;
  disabled?: boolean;
}) {
  const [emailDrafts, setEmailDrafts] = useState<Record<number, string>>({});

  const updateStage = (idx: number, patch: Partial<RbacStageInput>) => {
    onChange(stages.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const toggleFeature = (idx: number, key: SidebarFeatureKey) => {
    const current = stages[idx]?.allowedFeatures ?? [];
    const next = current.includes(key)
      ? current.filter((f) => f !== key)
      : [...current, key];
    updateStage(idx, { allowedFeatures: next });
  };

  const addEmailsToStage = (idx: number) => {
    const raw = (emailDrafts[idx] ?? "").trim();
    if (!raw) return;
    const candidates = raw
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.includes("@"));
    if (candidates.length === 0) return;

    const existing = new Set(stages[idx].emails.map((e) => e.toLowerCase()));
    const merged = [...stages[idx].emails];
    for (const c of candidates) {
      if (!existing.has(c)) {
        existing.add(c);
        merged.push(c);
      }
    }
    updateStage(idx, { emails: merged });
    setEmailDrafts((prev) => ({ ...prev, [idx]: "" }));
  };

  const removeEmail = (idx: number, email: string) => {
    updateStage(idx, {
      emails: stages[idx].emails.filter((e) => e !== email),
    });
  };

  const addStage = () => {
    onChange([
      ...stages,
      {
        name: `Stage ${stages.length + 1}`,
        allowedFeatures: ["dashboard", "tables"],
        emails: [],
      },
    ]);
  };

  const removeStage = (idx: number) => {
    if (stages.length <= 1) return;
    onChange(stages.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-3">
      {stages.map((stage, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-border/70 bg-background/70 p-4 space-y-3"
        >
          {/* Stage Name & Actions */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-1">
              <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
              <Input
                value={stage.name}
                disabled={disabled}
                onChange={(e) => updateStage(idx, { name: e.target.value })}
                placeholder="Stage name (e.g. Member, Manager, Admin)"
                className="h-8 text-xs font-semibold max-w-[240px]"
              />
              <span className="text-[10px] text-muted-foreground tabular-nums">
                {stage.allowedFeatures.length}/{ALL_SIDEBAR_FEATURE_KEYS.length} features ·{" "}
                {stage.emails.length} email{stage.emails.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => updateStage(idx, { allowedFeatures: [...ALL_SIDEBAR_FEATURE_KEYS] })}
                className="text-[10px] px-2 py-1 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
              >
                All
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => updateStage(idx, { allowedFeatures: ["dashboard", "tables"] })}
                className="text-[10px] px-2 py-1 rounded border border-border/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
              >
                Minimal
              </button>
              {stages.length > 1 && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeStage(idx)}
                  className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                  aria-label="Remove stage"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Sidebar Feature Selection */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Visible Sidebar Features for {stage.name || "this stage"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {SIDEBAR_FEATURES.map((feat) => {
                const selected = stage.allowedFeatures.includes(feat.key);
                return (
                  <button
                    key={feat.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleFeature(idx, feat.key)}
                    title={feat.description}
                    className={cn(
                      "inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-all",
                      selected
                        ? "bg-primary/12 border-primary/40 text-primary font-medium"
                        : "bg-card/60 border-border/60 text-muted-foreground hover:text-foreground hover:border-border"
                    )}
                  >
                    {selected && <Check className="w-2.5 h-2.5" />}
                    {feat.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Emails for this stage */}
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-medium text-muted-foreground">
              Member Emails for {stage.name || "this stage"}
            </p>
            <div className="flex gap-2">
              <Input
                type="text"
                disabled={disabled}
                value={emailDrafts[idx] ?? ""}
                onChange={(e) =>
                  setEmailDrafts((prev) => ({ ...prev, [idx]: e.target.value }))
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addEmailsToStage(idx);
                  }
                }}
                placeholder="teammate@company.com (press Enter or comma to add)"
                className="h-8 text-xs flex-1"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => addEmailsToStage(idx)}
                className="h-8 text-xs px-3"
              >
                Add
              </Button>
            </div>
            {stage.emails.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {stage.emails.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary text-foreground text-[11px] font-mono border border-border/60"
                  >
                    {email}
                    {!disabled && (
                      <button
                        type="button"
                        onClick={() => removeEmail(idx, email)}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${email}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}

      {!disabled && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addStage}
          className="h-8 gap-1.5 text-xs rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" /> Add Custom Stage
        </Button>
      )}
    </div>
  );
}
