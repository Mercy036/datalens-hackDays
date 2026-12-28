"use client";

import { memo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from "@xyflow/react";
import { X } from "lucide-react";
import type { JoinOperator, JoinType } from "@/src/lib/intelligence/visual-sql-core";
import { cn } from "@/src/lib/utils";

export type JoinEdgeData = {
  joinId: string;
  joinType: JoinType;
  operator: JoinOperator;
  sourceLabel: string;
  targetLabel: string;
  isVerifiedFk: boolean;
  constraintName?: string | null;
  onSelectJoin: (joinId: string) => void;
  onDeleteJoin: (joinId: string) => void;
};

export type VisualJoinFlowEdge = Edge<JoinEdgeData, "visualJoin">;

function JoinEdgeComponent({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<VisualJoinFlowEdge>) {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 8,
  });

  if (!data) return null;

  const isFk = data.isVerifiedFk;
  const strokeColor = selected
    ? "#34d399"
    : isFk
      ? "#10b981"
      : "#f59e0b";

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: selected ? 2.6 : 1.9,
          strokeDasharray: isFk ? undefined : "5 4",
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
          }}
          className="nodrag nopan group"
        >
          <button
            type="button"
            onClick={() => data.onSelectJoin(data.joinId)}
            title={`${data.joinType} JOIN: ${data.sourceLabel} ${data.operator} ${data.targetLabel}${isFk ? " (Verified FK)" : " (Manual)"}`}
            className={cn(
              "relative flex items-center justify-center w-4 h-4 rotate-45 border-[1.5px] transition-all cursor-pointer shadow-sm",
              selected
                ? "bg-primary border-primary-foreground scale-125"
                : isFk
                  ? "bg-card border-foreground/60 hover:border-primary hover:bg-primary/15"
                  : "bg-card border-amber-500 hover:scale-110"
            )}
          >
            {data.joinType === "LEFT" && (
              <span className="absolute -left-0.5 -top-0.5 w-1.5 h-1.5 rounded-full bg-primary -rotate-45" />
            )}
            {data.joinType === "RIGHT" && (
              <span className="absolute -right-0.5 -bottom-0.5 w-1.5 h-1.5 rounded-full bg-primary -rotate-45" />
            )}
            {data.joinType === "INNER" && (
              <span className={cn("w-1.5 h-1.5", selected ? "bg-primary-foreground" : "bg-foreground/60")} />
            )}
          </button>

          <div
            onClick={() => data.onSelectJoin(data.joinId)}
            className={cn(
              "absolute left-1/2 -translate-x-1/2 top-5 flex items-center gap-1 rounded-md border px-2 py-0.5 text-[9.5px] font-mono whitespace-nowrap shadow-md cursor-pointer transition-opacity",
              selected
                ? "opacity-100 bg-popover border-primary/60 text-foreground"
                : "opacity-0 group-hover:opacity-100 bg-popover/95 border-border text-popover-foreground"
            )}
          >
            <span className={cn("font-sans font-semibold", isFk ? "text-primary" : "text-amber-500")}>
              {data.joinType === "FULL OUTER" ? "FULL" : data.joinType}
            </span>
            <span>
              {data.sourceLabel} {data.operator} {data.targetLabel}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                data.onDeleteJoin(data.joinId);
              }}
              className="ml-0.5 text-muted-foreground hover:text-destructive"
              title="Delete join"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

export const JoinEdge = memo(JoinEdgeComponent);
