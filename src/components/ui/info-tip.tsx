"use client";

import * as React from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";
import { cn } from "@/src/lib/utils";

type Side = "top" | "right" | "bottom" | "left";

/**
 * Wraps any button, link, or control with a crisp, Apple-style hover description.
 */
export function ActionTooltip({
  label,
  side = "top",
  align = "center",
  children,
  disabled = false,
}: {
  label: React.ReactNode;
  side?: Side;
  align?: "start" | "center" | "end";
  children: React.ReactElement;
  disabled?: boolean;
}) {
  if (disabled || !label) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Subtle inline info icon button that reveals a concise explanation on hover or focus.
 */
export function InfoTip({
  label,
  side = "top",
  className,
}: {
  label: React.ReactNode;
  side?: Side;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="button"
          tabIndex={0}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.stopPropagation();
            }
          }}
          className={cn(
            "inline-flex items-center justify-center rounded-full text-muted-foreground/65 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring transition-colors align-middle cursor-help",
            className
          )}
          aria-label="More information"
        >
          <Info className="w-3.5 h-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}
