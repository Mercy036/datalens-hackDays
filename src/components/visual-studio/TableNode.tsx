"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import {
  ChevronDown,
  ChevronRight,
  KeyRound,
  Link2,
  Table2,
  X,
  Check,
} from "lucide-react";
import type { ColumnNode } from "@/src/lib/intelligence/types";
import { cn } from "@/src/lib/utils";

export type VisualTableNodeData = {
  tableId: string;
  schema: string;
  name: string;
  alias: string;
  tableType: string;
  columns: ColumnNode[];
  selectedColumns: Set<string>;
  joinedColumns: Set<string>;
  collapsed: boolean;
  onToggleCollapse: (tableId: string) => void;
  onToggleColumn: (tableId: string, column: string) => void;
  onSelectAll: (tableId: string) => void;
  onRemoveTable: (tableId: string) => void;
};

export type VisualTableFlowNode = Node<VisualTableNodeData, "visualTable">;

function TableNodeComponent({ data, selected }: NodeProps<VisualTableFlowNode>) {
  const {
    tableId,
    schema,
    name,
    alias,
    columns,
    selectedColumns,
    joinedColumns,
    collapsed,
    onToggleCollapse,
    onToggleColumn,
    onSelectAll,
    onRemoveTable,
  } = data;

  const allSelected = columns.length > 0 && selectedColumns.size === columns.length;
  const someSelected = selectedColumns.size > 0 && !allSelected;

  return (
    <div
      className={cn(
        "w-[244px] rounded-xl border bg-card text-card-foreground shadow-[0_8px_28px_-10px_rgba(0,0,0,0.35)] overflow-visible transition-all",
        selected
          ? "border-dashed border-primary ring-2 ring-primary/20"
          : "border-border/80 hover:border-primary/50"
      )}
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-t-[11px] border-b border-border/70 bg-secondary/70 cursor-grab active:cursor-grabbing">
        <div className="flex items-center gap-1.5 min-w-0">
          <Table2 className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="text-[12px] font-semibold text-foreground truncate">{name}</span>
          {alias !== name && (
            <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded-md bg-primary/10 text-primary border border-primary/20 shrink-0">
              {alias}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse(tableId);
            }}
            className="nodrag p-0.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-background/60 transition-colors"
            title={collapsed ? "Expand columns" : "Collapse columns"}
          >
            {collapsed ? (
              <ChevronRight className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemoveTable(tableId);
            }}
            className="nodrag p-0.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
            title={`Remove ${schema}.${name}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsed Anchor Handles */}
      {collapsed ? (
        <div className="relative px-2.5 py-2 text-[10.5px] text-muted-foreground flex items-center justify-between bg-card rounded-b-[11px]">
          <span>{columns.length} columns ({selectedColumns.size} selected)</span>
          {columns.map((col) => (
            <span key={col.name} className="contents">
              <Handle
                type="target"
                position={Position.Left}
                id={`L:${col.name}`}
                style={{ opacity: 0, pointerEvents: "none", top: "50%" }}
              />
              <Handle
                type="source"
                position={Position.Right}
                id={`R:${col.name}`}
                style={{ opacity: 0, pointerEvents: "none", top: "50%" }}
              />
            </span>
          ))}
        </div>
      ) : (
        <div className="py-0.5 bg-card rounded-b-[11px] overflow-visible">
          {/* *(All Columns) row */}
          <div
            onClick={() => onSelectAll(tableId)}
            className={cn(
              "nodrag flex items-center gap-2 px-2.5 py-1 text-[11px] cursor-pointer border-b border-border/50 transition-colors",
              allSelected
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
            )}
          >
            <span
              className={cn(
                "w-3 h-3 rounded-[3px] flex items-center justify-center border shrink-0 transition-colors",
                allSelected
                  ? "bg-primary border-primary text-primary-foreground"
                  : someSelected
                    ? "bg-primary/25 border-primary/60 text-primary"
                    : "border-border bg-background"
              )}
            >
              {(allSelected || someSelected) && <Check className="w-2.5 h-2.5 stroke-[3]" />}
            </span>
            <span className="font-medium">*(All Columns)</span>
            <span className="ml-auto text-[9.5px] text-muted-foreground/70">{schema}</span>
          </div>

          {columns.map((col) => {
            const isSelected = selectedColumns.has(col.name);
            const isJoined = joinedColumns.has(col.name);

            return (
              <div
                key={col.name}
                onClick={() => onToggleColumn(tableId, col.name)}
                className={cn(
                  "nodrag group relative flex items-center justify-between gap-2 px-2.5 py-[4px] text-[11px] cursor-pointer transition-colors",
                  isSelected
                    ? "bg-primary/10 text-foreground"
                    : "hover:bg-secondary/50 text-foreground/85"
                )}
              >
                <Handle
                  type="target"
                  position={Position.Left}
                  id={`L:${col.name}`}
                  isConnectable
                  onClick={(e) => e.stopPropagation()}
                  style={{ left: -6 }}
                  title={`Drag to connect ${name}.${col.name}`}
                  className={cn(
                    "!w-3 !h-3 !border-2 !border-background !rounded-full !cursor-crosshair transition-transform hover:!scale-125 z-20",
                    isJoined
                      ? "!bg-primary"
                      : col.isPrimaryKey
                        ? "!bg-amber-400"
                        : col.isForeignKey
                          ? "!bg-sky-400"
                          : "!bg-zinc-400 hover:!bg-primary"
                  )}
                />

                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={cn(
                      "w-3 h-3 rounded-[3px] flex items-center justify-center border shrink-0 transition-colors",
                      isSelected
                        ? "bg-primary border-primary text-primary-foreground"
                        : "border-border bg-background"
                    )}
                  >
                    {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  {col.isPrimaryKey && (
                    <span title="Primary Key">
                      <KeyRound className="w-2.5 h-2.5 text-amber-500 dark:text-amber-400 shrink-0" />
                    </span>
                  )}
                  {col.isForeignKey && !col.isPrimaryKey && (
                    <span title="Foreign Key">
                      <Link2 className="w-2.5 h-2.5 text-sky-500 dark:text-sky-400 shrink-0" />
                    </span>
                  )}
                  <span className="truncate">{col.name}</span>
                </div>

                <span className="text-[9.5px] font-mono text-muted-foreground shrink-0 max-w-[68px] truncate">
                  {col.dataType}
                </span>

                <Handle
                  type="source"
                  position={Position.Right}
                  id={`R:${col.name}`}
                  isConnectable
                  onClick={(e) => e.stopPropagation()}
                  style={{ right: -6 }}
                  title={`Drag to connect ${name}.${col.name}`}
                  className={cn(
                    "!w-3 !h-3 !border-2 !border-background !rounded-full !cursor-crosshair transition-transform hover:!scale-125 z-20",
                    isJoined
                      ? "!bg-primary"
                      : col.isPrimaryKey
                        ? "!bg-amber-400"
                        : col.isForeignKey
                          ? "!bg-sky-400"
                          : "!bg-zinc-400 hover:!bg-primary"
                  )}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const TableNode = memo(TableNodeComponent);
