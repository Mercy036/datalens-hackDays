"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/src/lib/utils";

export interface OnboardingProgressState {
  step: number;
  totalSteps: number;
  percent: number;
  label: string;
  detail: string;
  elapsedSec: number;
}

export function OnboardingProgressCard({
  progress,
  stages = ["Validate", "Scan Schema", "Save Snapshot", "AI Analysis"],
}: {
  progress: OnboardingProgressState;
  stages?: string[];
}) {
  const serverTarget = Math.max(4, Math.min(100, progress.percent));
  const [displayPercent, setDisplayPercent] = useState<number>(serverTarget);
  const currentRef = useRef<number>(serverTarget);
  const targetRef = useRef<number>(serverTarget);
  const lastFrameRef = useRef<number>(0);

  useEffect(() => {
    if (serverTarget < currentRef.current - 25 || (serverTarget <= 15 && targetRef.current >= 95)) {
      currentRef.current = serverTarget;
      targetRef.current = serverTarget;
      setDisplayPercent(serverTarget);
      return;
    }
    targetRef.current = Math.max(targetRef.current, serverTarget);
  }, [serverTarget]);

  useEffect(() => {
    let rafId = 0;

    const tick = (now: number) => {
      if (!lastFrameRef.current) lastFrameRef.current = now;
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      const cur = currentRef.current;
      const milestone = targetRef.current;

      // Soft micro-creep bounded strictly before the next milestone ceiling so the bar stays alive
      // without ever hitting 100% before the server finishes.
      const softCeiling =
        milestone >= 100 ? 100 : Math.min(96, milestone + 14);
      const effectiveTarget =
        milestone >= 100
          ? 100
          : cur < milestone
            ? milestone
            : Math.min(softCeiling, cur + dt * 2.2);

      // Exponential ease-out toward effectiveTarget (fast catch-up on server events, silky glide)
      const diff = effectiveTarget - cur;
      const speed = milestone >= 100 ? 8.5 : cur < milestone ? 5.2 : 2.5;
      const next =
        Math.abs(diff) < 0.08
          ? effectiveTarget
          : cur + diff * (1 - Math.exp(-speed * dt));

      currentRef.current = next;
      setDisplayPercent(next);

      if (next < 99.95 || milestone < 100) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = 100;
        setDisplayPercent(100);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      lastFrameRef.current = 0;
    };
  }, []);

  const clampedPercent = Math.max(4, Math.min(100, displayPercent));
  const roundedPercent = Math.round(clampedPercent);
  const activeStepIdx = Math.max(
    0,
    Math.min(stages.length - 1, (progress.step || 1) - 1)
  );
  const mins = Math.floor(progress.elapsedSec / 60);
  const secs = progress.elapsedSec % 60;
  const elapsedLabel = mins > 0 ? `${mins}:${String(secs).padStart(2, "0")}` : `${secs}s`;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl border border-primary/30 bg-gradient-to-br from-card via-card/95 to-emerald-500/[0.06] p-4 sm:p-5 space-y-4 shadow-md"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="relative flex h-3 w-3 shrink-0">
            {roundedPercent < 100 && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            )}
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" />
          </span>
          <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
            {progress.label}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
            {elapsedLabel}
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-primary/15 border border-primary/25 text-primary text-[11px] font-mono font-bold tabular-nums min-w-[46px] text-center">
            {roundedPercent}%
          </span>
        </div>
      </div>

      {/* Smooth 60fps Animated Progress Track + Sliding Shimmer Sweep */}
      <div className="relative h-3 w-full rounded-full bg-secondary/90 overflow-hidden border border-border/40 shadow-inner">
        <div
          className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-primary to-emerald-400 relative overflow-hidden"
          style={{ width: `${clampedPercent}%` }}
        >
          {roundedPercent < 100 && (
            <motion.div
              aria-hidden
              initial={{ x: "-100%" }}
              animate={{ x: "220%" }}
              transition={{ repeat: Infinity, duration: 1.35, ease: "linear" }}
              className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/40 to-transparent skew-x-[-20deg]"
            />
          )}
        </div>
      </div>

      {/* 4-Stage Milestone Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
        {stages.map((stageName, idx) => {
          const isCompleted = roundedPercent >= 100 || idx < activeStepIdx;
          const isCurrent = roundedPercent < 100 && idx === activeStepIdx;
          return (
            <motion.div
              key={stageName}
              layout
              transition={{ duration: 0.2 }}
              className={cn(
                "flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] transition-colors duration-300",
                isCompleted
                  ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-medium"
                  : isCurrent
                    ? "border-primary/45 bg-primary/12 text-foreground font-semibold shadow-xs"
                    : "border-border/50 bg-background/40 text-muted-foreground"
              )}
            >
              {isCompleted ? (
                <motion.span
                  initial={{ scale: 0.6 }}
                  animate={{ scale: 1 }}
                  className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0"
                >
                  <Check className="w-2.5 h-2.5" />
                </motion.span>
              ) : isCurrent ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />
              ) : (
                <span className="w-4 h-4 rounded-full border border-muted-foreground/35 text-[9px] flex items-center justify-center shrink-0 font-mono">
                  {idx + 1}
                </span>
              )}
              <span className="truncate">{stageName}</span>
            </motion.div>
          );
        })}
      </div>

      {/* Live Milestone Detail */}
      <motion.p
        key={progress.detail}
        initial={{ opacity: 0.5, y: 2 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="text-[11px] text-muted-foreground leading-relaxed"
      >
        {progress.detail}
      </motion.p>
    </motion.div>
  );
}
