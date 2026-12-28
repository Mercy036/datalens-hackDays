"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronRight,
  Gauge,
  LayoutGrid,
  LineChart,
  Loader2,
  PieChart,
  Radar,
  ScatterChart,
  ShieldCheck,
  Sparkles,
  Table2,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import {
  interpretDashboardGoalAction,
  saveAndGenerateTailoredDashboardAction,
} from "@/src/actions/dashboardIntent";
import type {
  ContextualIntentSuggestions,
  DashboardIntentConfig,
  SchemaExplorerSummary,
} from "@/src/lib/intelligence/dashboard-intent";
import { TableCombinationBuilder } from "./TableCombinationBuilder";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { cn } from "@/src/lib/utils";

const OBJECTIVE_OPTIONS = [
  "Overall business performance",
  "Revenue and profitability analysis",
  "Sales performance",
  "Customer behaviour and segmentation",
  "Inventory and supply chain monitoring",
  "Operational efficiency",
  "Employee and departmental performance",
  "Trend analysis and forecasting",
  "Anomaly detection",
];

const AUDIENCE_OPTIONS = [
  "Business owner / Founder",
  "CEO / Executive management",
  "Finance team",
  "Sales and marketing team",
  "Operations team",
  "Data analysts",
  "Department managers",
  "General employees",
];

const VIZ_OPTIONS = [
  { id: "kpi", label: "KPI cards", icon: Gauge },
  { id: "bar", label: "Bar charts", icon: BarChart3 },
  { id: "line", label: "Line charts", icon: LineChart },
  { id: "area", label: "Area charts", icon: TrendingUp },
  { id: "pie", label: "Pie & donut", icon: PieChart },
  { id: "scatter", label: "Scatter plots", icon: ScatterChart },
  { id: "radar", label: "Radar", icon: Radar },
  { id: "composed", label: "Bar + Line", icon: Activity },
  { id: "table", label: "Data tables", icon: Table2 },
];

const CALC_OPTIONS = [
  "Sum & totals",
  "Average",
  "Median",
  "Minimum & maximum",
  "Count & distinct count",
  "Growth rates",
  "Percentage change",
  "Ratios & margins",
  "Rankings",
  "Variance analysis",
  "Moving averages",
  "Percentiles",
];

const ANALYSIS_OPTIONS = [
  "Trend analysis",
  "Comparative analysis",
  "Anomaly detection",
  "Forecasting",
  "Correlation analysis",
  "Performance rankings",
  "Actionable recommendations",
];

const STEP_SECTIONS = [
  { id: "objectives", label: "Objectives", short: "A" },
  { id: "combine", label: "Tables & Joins", short: "B" },
  { id: "audience", label: "Audience", short: "C" },
  { id: "visuals", label: "Visualizations", short: "D" },
  { id: "metrics", label: "Metrics", short: "E" },
  { id: "analytics", label: "Dimensions & Time", short: "F" },
  { id: "final", label: "Preferences", short: "G" },
] as const;

type StepId = (typeof STEP_SECTIONS)[number]["id"];

function toggleItem(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function DashboardIntentPanel({
  connectionId,
  connectionName,
  dialect,
  environment,
  schemaContext,
  suggestions,
  initialConfig,
}: {
  connectionId: string;
  connectionName: string;
  dialect: string;
  environment: string;
  schemaContext: SchemaExplorerSummary;
  suggestions: ContextualIntentSuggestions;
  initialConfig: DashboardIntentConfig;
}) {
  const router = useRouter();
  const [config, setConfig] = useState<DashboardIntentConfig>(initialConfig);
  const [activeStep, setActiveStep] = useState<StepId>("objectives");
  const [interpreting, setInterpreting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stepIdx = STEP_SECTIONS.findIndex((s) => s.id === activeStep);
  const prevStep = stepIdx > 0 ? STEP_SECTIONS[stepIdx - 1] : null;
  const nextStep = stepIdx < STEP_SECTIONS.length - 1 ? STEP_SECTIONS[stepIdx + 1] : null;

  const handleInterpretGoal = async () => {
    if (!config.plainEnglishGoal.trim()) return;
    setInterpreting(true);
    setError(null);
    const res = await interpretDashboardGoalAction(connectionId, config.plainEnglishGoal);
    setInterpreting(false);
    if (!res.success || !res.interpretation) {
      toast.error(res.error || "Could not interpret description.");
      return;
    }
    const interp = res.interpretation;
    setConfig((prev) => ({
      ...prev,
      extractedInterpretation: interp,
      objectives: Array.from(new Set([...prev.objectives, ...interp.suggestedObjectives])),
      dimensions: Array.from(new Set([...prev.dimensions, ...interp.suggestedDimensions])),
      visualizationTypes:
        interp.suggestedVisualizations.length > 0
          ? Array.from(new Set([...prev.visualizationTypes, ...interp.suggestedVisualizations]))
          : prev.visualizationTypes,
    }));
    toast.success("Extracted goals, KPIs & dimensions from your description.");
  };

  const handleSubmit = async (useDefaults = false) => {
    setGenerating(true);
    setError(null);
    const payload = useDefaults ? suggestions.defaultConfig : config;
    try {
      const res = await saveAndGenerateTailoredDashboardAction(connectionId, payload);
      if (!res.success) {
        setError(res.error || "Dashboard generation failed.");
        setGenerating(false);
        return;
      }
      try {
        localStorage.setItem("last_connection_id", connectionId);
        window.dispatchEvent(new CustomEvent("datalens:connections-updated"));
      } catch {
        // ignore
      }
      if (res.offlineOnly) {
        toast.success("Preferences saved! Opening Intelligence Workspace.");
        router.push(`/dashboard/intelligence/${encodeURIComponent(connectionId)}`);
      } else {
        toast.success(`Tailored dashboard built with ${res.widgetCount ?? "multiple"} insights!`);
        router.push("/dashboard");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Generation failed.");
      setGenerating(false);
    }
  };

  const targetCountLabel =
    config.chartCountPreset === "compact"
      ? "4–6 charts"
      : config.chartCountPreset === "standard"
        ? "7–10 charts"
        : config.chartCountPreset === "detailed"
          ? "11–15 charts"
          : `${config.customChartCount} charts`;

  return (
    <>
      {/* Signature emerald ambient blurred gradients + fine fractal noise */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-background dark:bg-[#0c0e0d]">
        <div className="absolute -top-40 -left-32 h-[540px] w-[540px] rounded-full bg-emerald-500/[0.13] dark:bg-emerald-500/[0.14] blur-[140px]" />
        <div className="absolute top-[30%] -right-40 h-[500px] w-[500px] rounded-full bg-primary/[0.09] dark:bg-emerald-400/[0.09] blur-[150px]" />
        <div className="absolute -bottom-48 left-[25%] h-[460px] w-[620px] rounded-full bg-teal-500/[0.07] dark:bg-emerald-600/[0.09] blur-[150px]" />
        <div className="datalens-noise-overlay absolute inset-0 opacity-[0.03] dark:opacity-[0.048] mix-blend-overlay" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full space-y-6 pb-28"
      >
        {/* 4-Step Onboarding Rail */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <CheckCircle2 className="w-3.5 h-3.5 text-primary" /> 1. Connect
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40" />
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <CheckCircle2 className="w-3.5 h-3.5 text-primary" /> 2. Review &amp; Enrich
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40" />
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/12 text-primary border border-primary/25 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" />
              3. Dashboard Intent
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40" />
            <span className="text-muted-foreground/70">4. Generate</span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-zinc-200/70 dark:bg-zinc-800/70 text-muted-foreground border border-border/60 dark:border-white/[0.08]">
            <ShieldCheck className="w-3 h-3 text-primary" />
            {dialect.toUpperCase()} · {environment}
          </span>
        </div>

        {/* Header */}
        <div className="rounded-2xl border border-border/70 dark:border-white/[0.08] bg-card/80 dark:bg-zinc-900/60 backdrop-blur-xl p-5 sm:p-6 shadow-[0_8px_40px_-20px_rgba(0,0,0,0.45)] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
              Stage 2 · Analytics Consultation
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">
              Configure your dashboard for {connectionName}
            </h1>
            <p className="text-xs sm:text-[13px] text-muted-foreground max-w-2xl">
              Tell DataLens what you want to learn. We combine your approved Stage 1 schema understanding with these preferences before generating a single chart.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={generating}
            onClick={() => handleSubmit(true)}
            className="h-9 rounded-lg text-xs shrink-0 bg-background/60 dark:bg-zinc-800/60"
          >
            Skip &amp; Use AI Defaults
          </Button>
        </div>

        {/* Horizontal Step Pills */}
        <div className="flex flex-wrap gap-1.5">
          {STEP_SECTIONS.map((s) => {
            const active = s.id === activeStep;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveStep(s.id)}
                className={cn(
                  "inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors",
                  active
                    ? "bg-primary/12 border-primary/30 text-foreground"
                    : "border-transparent bg-card/40 dark:bg-zinc-900/40 text-muted-foreground hover:text-foreground hover:bg-zinc-800/40"
                )}
              >
                <span className={cn("text-[10px] font-mono", active ? "text-primary" : "text-muted-foreground/70")}>
                  {s.short}
                </span>
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Main Split: Guided Form + Live Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Guided Form Canvas */}
          <div className="lg:col-span-2">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeStep}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="rounded-2xl border border-border/70 dark:border-white/[0.08] bg-card/80 dark:bg-zinc-900/55 backdrop-blur-xl p-5 sm:p-6 space-y-5 shadow-[0_8px_40px_-22px_rgba(0,0,0,0.45)]"
              >
                {/* SECTION A: OBJECTIVES & PLAIN-ENGLISH GOAL */}
                {activeStep === "objectives" && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-base font-semibold">Describe what you want to understand</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Write in plain English — no SQL or analytics jargon needed.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={config.plainEnglishGoal}
                        onChange={(e) => setConfig((p) => ({ ...p, plainEnglishGoal: e.target.value }))}
                        placeholder={suggestions.examplePrompt}
                        className="w-full rounded-xl border border-border/70 dark:border-white/[0.09] bg-background/70 dark:bg-zinc-950/45 p-3.5 text-[13px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/40"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setConfig((p) => ({ ...p, plainEnglishGoal: suggestions.examplePrompt }))}
                          className="text-[11px] text-muted-foreground hover:text-primary underline underline-offset-2"
                        >
                          Use tailored example
                        </button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={interpreting || !config.plainEnglishGoal.trim()}
                          onClick={handleInterpretGoal}
                          className="h-8 gap-1.5 text-xs rounded-lg border-primary/30 text-primary hover:bg-primary/10"
                        >
                          {interpreting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                          Interpret Goal with AI
                        </Button>
                      </div>
                    </div>

                    {config.extractedInterpretation && (
                      <div className="rounded-xl border border-primary/25 bg-primary/[0.06] p-4 space-y-2 text-xs">
                        <p className="font-semibold text-primary">AI Extracted Understanding (pre-applied below)</p>
                        <p className="text-foreground/90">{config.extractedInterpretation.summary}</p>
                        {config.extractedInterpretation.suggestedKpis.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {config.extractedInterpretation.suggestedKpis.map((k) => (
                              <span key={k} className="px-2 py-0.5 rounded-full bg-background/70 border border-border/60 text-[11px]">
                                {k}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Select business objectives</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OBJECTIVE_OPTIONS.map((obj) => {
                          const selected = config.objectives.includes(obj);
                          return (
                            <button
                              key={obj}
                              type="button"
                              onClick={() => setConfig((p) => ({ ...p, objectives: toggleItem(p.objectives, obj) }))}
                              className={cn(
                                "flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs text-left transition-colors",
                                selected
                                  ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                  : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                              )}
                            >
                              <span>{obj}</span>
                              {selected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                      <Input
                        value={config.customObjective}
                        onChange={(e) => setConfig((p) => ({ ...p, customObjective: e.target.value }))}
                        placeholder="Custom objective (optional)…"
                        className="h-9 text-xs bg-background/60 mt-2"
                      />
                    </div>
                  </div>
                )}

                {/* SECTION B: DATA FOCUS, PRIORITY FEATURES & TABLE COMBINATIONS */}
                {activeStep === "combine" && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-base font-semibold">
                        Choose your priority tables, features &amp; combinations
                      </h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Tell DataLens which tables and columns matter most, add custom tags, and explicitly connect tables together with your preferred chart or table type.
                      </p>
                    </div>
                    <TableCombinationBuilder
                      schema={schemaContext}
                      value={{
                        preferredTables: config.preferredTables,
                        preferredColumns: config.preferredColumns,
                        customTags: config.customTags,
                        tableCombinations: config.tableCombinations,
                      }}
                      onChange={(nextFocus) =>
                        setConfig((prev) => ({
                          ...prev,
                          preferredTables: nextFocus.preferredTables,
                          preferredColumns: nextFocus.preferredColumns,
                          customTags: nextFocus.customTags,
                          tableCombinations: nextFocus.tableCombinations,
                        }))
                      }
                    />
                  </div>
                )}

                {/* SECTION C: AUDIENCE & DETAIL */}
                {activeStep === "audience" && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-base font-semibold">Who will use this dashboard?</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Tailors terminology, density, and executive framing.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {AUDIENCE_OPTIONS.map((aud) => {
                        const selected = config.audience.includes(aud);
                        return (
                          <button
                            key={aud}
                            type="button"
                            onClick={() => setConfig((p) => ({ ...p, audience: toggleItem(p.audience, aud) }))}
                            className={cn(
                              "flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs text-left transition-colors",
                              selected
                                ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                            )}
                          >
                            <span>{aud}</span>
                            {selected && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                    <Input
                      value={config.customAudience}
                      onChange={(e) => setConfig((p) => ({ ...p, customAudience: e.target.value }))}
                      placeholder="Other audience (optional)…"
                      className="h-9 text-xs bg-background/60"
                    />
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-muted-foreground">Preferred analytical detail</p>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(
                          [
                            ["executive", "Executive overview", "High-level KPIs & headline trends"],
                            ["balanced", "Balanced analytics", "KPIs + core breakdowns & trends"],
                            ["detailed", "Detailed workspace", "Deep comparisons & granular tables"],
                          ] as const
                        ).map(([id, title, desc]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setConfig((p) => ({ ...p, detailLevel: id }))}
                            className={cn(
                              "p-3 rounded-xl border text-left transition-colors space-y-0.5",
                              config.detailLevel === id
                                ? "bg-primary/12 border-primary/35"
                                : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] hover:bg-zinc-800/50"
                            )}
                          >
                            <p className="text-xs font-semibold">{title}</p>
                            <p className="text-[11px] text-muted-foreground">{desc}</p>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* SECTION C: VISUALIZATIONS */}
                {activeStep === "visuals" && (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold">Visualization Preferences</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">Pick preferred chart types or let DataLens choose automatically.</p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border border-border/60 bg-background/50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.autoCharts}
                          onChange={(e) => setConfig((p) => ({ ...p, autoCharts: e.target.checked }))}
                          className="accent-emerald-500"
                        />
                        <span>Let AI decide automatically</span>
                      </label>
                    </div>
                    <div className={cn("grid grid-cols-2 sm:grid-cols-3 gap-2.5", config.autoCharts && "opacity-55")}>
                      {VIZ_OPTIONS.map((v) => {
                        const Icon = v.icon;
                        const selected = config.visualizationTypes.includes(v.id);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              setConfig((p) => ({
                                ...p,
                                autoCharts: false,
                                visualizationTypes: toggleItem(p.visualizationTypes, v.id),
                              }))
                            }
                            className={cn(
                              "flex items-center gap-2.5 p-3 rounded-xl border text-xs transition-colors",
                              selected
                                ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                            )}
                          >
                            <Icon className={cn("w-4 h-4 shrink-0", selected && "text-primary")} />
                            <span>{v.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-medium text-muted-foreground">Target number of visualizations</p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {(
                          [
                            ["compact", "Compact", "4–6 charts"],
                            ["standard", "Standard", "7–10 charts"],
                            ["detailed", "Detailed", "11–15 charts"],
                            ["custom", "Custom", `${config.customChartCount} charts`],
                          ] as const
                        ).map(([id, title, sub]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setConfig((p) => ({ ...p, chartCountPreset: id }))}
                            className={cn(
                              "p-2.5 rounded-xl border text-left transition-colors",
                              config.chartCountPreset === id
                                ? "bg-primary/12 border-primary/35"
                                : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07]"
                            )}
                          >
                            <p className="text-xs font-semibold">{title}</p>
                            <p className="text-[11px] text-muted-foreground">{sub}</p>
                          </button>
                        ))}
                      </div>
                      {config.chartCountPreset === "custom" && (
                        <Input
                          type="number"
                          min={3}
                          max={24}
                          value={config.customChartCount}
                          onChange={(e) => setConfig((p) => ({ ...p, customChartCount: Math.max(3, Math.min(24, Number(e.target.value) || 8)) }))}
                          className="h-9 w-32 text-xs font-mono bg-background/60"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* SECTION D: METRICS & CALCULATIONS */}
                {activeStep === "metrics" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold">Metrics &amp; Calculations</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">Choose calculations to prioritize alongside automatic metric discovery.</p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border border-border/60 bg-background/50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.autoMetrics}
                          onChange={(e) => setConfig((p) => ({ ...p, autoMetrics: e.target.checked }))}
                          className="accent-emerald-500"
                        />
                        <span>Auto-discover metrics</span>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {CALC_OPTIONS.map((calc) => {
                        const selected = config.calculations.includes(calc);
                        return (
                          <button
                            key={calc}
                            type="button"
                            onClick={() => setConfig((p) => ({ ...p, calculations: toggleItem(p.calculations, calc) }))}
                            className={cn(
                              "px-3 py-1.5 rounded-full border text-xs transition-colors",
                              selected
                                ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {calc}
                          </button>
                        );
                      })}
                    </div>
                    {suggestions.suggestedMetrics.length > 0 && (
                      <div className="rounded-xl border border-border/60 bg-background/45 p-3.5 space-y-2 text-xs">
                        <p className="font-medium text-muted-foreground">Recommended from your approved Stage 1 understanding:</p>
                        <div className="flex flex-wrap gap-1.5">
                          {suggestions.suggestedMetrics.map((m) => (
                            <span key={m} className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 text-[11px]">
                              {m}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* SECTION E: DIMENSIONS, TIME & ANALYSIS */}
                {activeStep === "analytics" && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-base font-semibold">Dimensions, Time Range &amp; Analysis</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">Suggested dynamically from your connected schema.</p>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Analytical Dimensions</p>
                      <div className="flex flex-wrap gap-2">
                        {suggestions.suggestedDimensions.map((dim) => {
                          const selected = config.dimensions.includes(dim);
                          return (
                            <button
                              key={dim}
                              type="button"
                              onClick={() => setConfig((p) => ({ ...p, dimensions: toggleItem(p.dimensions, dim) }))}
                              className={cn(
                                "px-3 py-1.5 rounded-full border text-xs transition-colors",
                                selected
                                  ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                  : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                              )}
                            >
                              {dim}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Preferred Time Range</p>
                      <div className="flex flex-wrap gap-2">
                        {(
                          [
                            ["ai_recommended", "AI recommended"],
                            ["7d", "Last 7 days"],
                            ["30d", "Last 30 days"],
                            ["3m", "Last 3 months"],
                            ["6m", "Last 6 months"],
                            ["12m", "Last 12 months"],
                            ["all", "All historical data"],
                            ["custom", "Custom"],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setConfig((p) => ({ ...p, timeRange: id }))}
                            className={cn(
                              "px-3 py-1.5 rounded-lg border text-xs transition-colors",
                              config.timeRange === id
                                ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {config.timeRange === "custom" && (
                        <Input
                          value={config.customTimeRange}
                          onChange={(e) => setConfig((p) => ({ ...p, customTimeRange: e.target.value }))}
                          placeholder="e.g. FY 2025–2026"
                          className="h-9 max-w-xs text-xs bg-background/60"
                        />
                      )}
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-muted-foreground">Preferred Analysis Types</p>
                      <div className="flex flex-wrap gap-2">
                        {ANALYSIS_OPTIONS.map((a) => {
                          const selected = config.analysisTypes.includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              onClick={() => setConfig((p) => ({ ...p, analysisTypes: toggleItem(p.analysisTypes, a) }))}
                              className={cn(
                                "px-3 py-1.5 rounded-full border text-xs transition-colors",
                                selected
                                  ? "bg-primary/12 border-primary/35 text-foreground font-medium"
                                  : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground hover:text-foreground"
                              )}
                            >
                              {a}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* SECTION F: FINAL PREFERENCES */}
                {activeStep === "final" && (
                  <div className="space-y-5">
                    <div>
                      <h2 className="text-base font-semibold">Final Dashboard Preferences</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">Quick finishing touches before we generate your dashboard.</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(["executive", "balanced", "analytical"] as const).map((l) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => setConfig((p) => ({ ...p, layout: l }))}
                          className={cn(
                            "p-3 rounded-xl border text-left capitalize text-xs font-medium transition-colors",
                            config.layout === l
                              ? "bg-primary/12 border-primary/35 text-foreground"
                              : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground"
                          )}
                        >
                          {l} layout
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          ["historical", "Historical analysis"],
                          ["realtime", "Real-time monitoring"],
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setConfig((p) => ({ ...p, monitoringMode: m }))}
                          className={cn(
                            "p-3 rounded-xl border text-left text-xs font-medium transition-colors",
                            config.monitoringMode === m
                              ? "bg-primary/12 border-primary/35 text-foreground"
                              : "bg-background/40 dark:bg-zinc-800/30 border-border/60 dark:border-white/[0.07] text-muted-foreground"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.includeAiSummaries}
                          onChange={(e) => setConfig((p) => ({ ...p, includeAiSummaries: e.target.checked }))}
                          className="accent-emerald-500"
                        />
                        <span>Include AI-generated written summaries alongside visualizations</span>
                      </label>
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.includeRecommendations}
                          onChange={(e) => setConfig((p) => ({ ...p, includeRecommendations: e.target.checked }))}
                          className="accent-emerald-500"
                        />
                        <span>Generate actionable business recommendations</span>
                      </label>
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.includeFilters}
                          onChange={(e) => setConfig((p) => ({ ...p, includeFilters: e.target.checked }))}
                          className="accent-emerald-500"
                        />
                        <span>Include interactive global filters (date range, categories, search)</span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Prev / Next Navigation */}
                <div className="flex items-center justify-between pt-4 border-t border-border/45">
                  {prevStep ? (
                    <Button variant="ghost" size="sm" onClick={() => setActiveStep(prevStep.id)} className="h-8 text-xs gap-1.5 text-muted-foreground">
                      <ArrowLeft className="w-3.5 h-3.5" /> {prevStep.label}
                    </Button>
                  ) : <span />}
                  {nextStep && (
                    <Button variant="secondary" size="sm" onClick={() => setActiveStep(nextStep.id)} className="h-8 text-xs gap-1.5 rounded-lg">
                      Next: {nextStep.label} <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Live Preferences Summary Card */}
          <aside className="rounded-2xl border border-border/70 dark:border-white/[0.08] bg-card/80 dark:bg-zinc-900/55 backdrop-blur-xl p-5 space-y-4 lg:sticky lg:top-6 text-xs">
            <div className="flex items-center gap-2 pb-2 border-b border-border/50">
              <LayoutGrid className="w-4 h-4 text-primary" />
              <h3 className="text-sm font-semibold">Live Blueprint Summary</h3>
            </div>
            <div className="space-y-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Audience &amp; Depth</p>
                <p className="font-medium mt-0.5">{config.audience.slice(0, 2).join(", ") || "General"} · <span className="capitalize text-primary">{config.detailLevel}</span></p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Visualizations</p>
                <p className="font-medium mt-0.5">
                  {targetCountLabel} · {config.autoCharts ? "AI auto-selected" : `${config.visualizationTypes.length} types`}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Objectives ({config.objectives.length})</p>
                <div className="flex flex-wrap gap-1 mt-1">
                  {config.objectives.slice(0, 4).map((o) => (
                    <span key={o} className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-800/80 text-foreground/85">{o}</span>
                  ))}
                  {config.objectives.length > 4 && (
                    <span className="text-[10px] text-muted-foreground">+{config.objectives.length - 4}</span>
                  )}
                </div>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Data Focus &amp; Joins</p>
                <p className="font-medium mt-0.5">
                  {config.preferredTables.length} priority table{config.preferredTables.length !== 1 ? "s" : ""} ·{" "}
                  {config.preferredColumns.length} field{config.preferredColumns.length !== 1 ? "s" : ""} ·{" "}
                  {config.tableCombinations.length} combo{config.tableCombinations.length !== 1 ? "s" : ""}
                </p>
                {config.customTags.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-1">
                    {config.customTags.slice(0, 5).map((tg) => (
                      <span key={tg} className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                        #{tg}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Dimensions</p>
                <p className="text-foreground/85 mt-0.5">{config.dimensions.join(", ") || "Auto"}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Options</p>
                <p className="text-foreground/85 mt-0.5">
                  {config.layout} · {config.monitoringMode} · {config.includeFilters ? "Filters on" : "No filters"}
                </p>
              </div>
            </div>
          </aside>
        </div>

        {error && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive">
            {error}
          </div>
        )}

        {/* Floating Bottom Generate Bar */}
        <div className="fixed bottom-4 inset-x-4 z-40 max-w-7xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 dark:border-white/[0.1] bg-card/85 dark:bg-zinc-900/80 backdrop-blur-2xl px-4 sm:px-5 py-3 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.55)]">
            <div className="flex items-center gap-3 text-xs">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push(`/connect/review/${encodeURIComponent(connectionId)}`)}
                disabled={generating}
                className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="w-3.5 h-3.5 mr-1" /> Back to Review
              </Button>
              <span className="h-4 w-px bg-border/70 hidden sm:inline-block" />
              <span className="text-[11px] text-muted-foreground hidden sm:inline">
                Generates dashboard using Stage 1 understanding + Stage 2 intent
              </span>
            </div>

            <Button
              size="sm"
              onClick={() => handleSubmit(false)}
              disabled={generating}
              className="h-9 px-5 gap-2 rounded-xl font-semibold shadow-sm"
            >
              {generating ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Building Tailored Dashboard…</>
              ) : (
                <><Sparkles className="w-4 h-4" /> Generate Tailored Dashboard</>
              )}
            </Button>
          </div>
        </div>
      </motion.div>
    </>
  );
}
