"use client";

import { useMemo, useRef } from "react";
import { cn } from "@/src/lib/utils";

const KEYWORDS = new Set([
  "SELECT", "DISTINCT", "FROM", "WHERE", "AND", "OR", "NOT", "IN", "IS", "NULL",
  "AS", "ON", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "OUTER", "CROSS",
  "GROUP", "BY", "HAVING", "ORDER", "ASC", "DESC", "LIMIT", "OFFSET",
  "UNION", "ALL", "WITH", "CASE", "WHEN", "THEN", "ELSE", "END", "LIKE", "ILIKE",
  "COUNT", "SUM", "AVG", "MIN", "MAX", "CAST", "TRUE", "FALSE",
]);

function highlightSql(code: string) {
  const regex =
    /(--[^\n]*|'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|\$\d+|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(code)) !== null) {
    if (match.index > lastIndex) {
      parts.push(code.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("--")) {
      parts.push(<span key={key++} className="text-muted-foreground italic">{token}</span>);
    } else if (token.startsWith("'")) {
      parts.push(<span key={key++} className="text-amber-600 dark:text-amber-300">{token}</span>);
    } else if (token.startsWith('"') || token.startsWith("`")) {
      parts.push(<span key={key++} className="text-foreground">{token}</span>);
    } else if (token.startsWith("$") || /^\d/.test(token)) {
      parts.push(<span key={key++} className="text-sky-600 dark:text-sky-300">{token}</span>);
    } else if (KEYWORDS.has(token.toUpperCase())) {
      parts.push(<span key={key++} className="text-primary font-semibold">{token}</span>);
    } else {
      parts.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < code.length) {
    parts.push(code.slice(lastIndex));
  }
  return parts;
}

export function SqlHighlightEditor({
  value,
  onChange,
  placeholder = "SELECT * FROM ...",
  readOnly = false,
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  readOnly?: boolean;
  className?: string;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const highlighted = useMemo(() => highlightSql(value || ""), [value]);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    if (preRef.current) {
      preRef.current.scrollTop = e.currentTarget.scrollTop;
      preRef.current.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  return (
    <div
      className={cn(
        "relative w-full h-full min-h-[100px] overflow-hidden rounded-xl border border-border/70 bg-background font-mono text-[12px] leading-6",
        className
      )}
    >
      <pre
        ref={preRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre-wrap break-words p-3 text-foreground/85"
      >
        {value ? highlighted : <span className="text-muted-foreground/70">{placeholder}</span>}
        {"\n"}
      </pre>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={handleScroll}
        readOnly={readOnly}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={placeholder}
        className="relative z-10 h-full w-full resize-none bg-transparent p-3 text-transparent caret-primary outline-none whitespace-pre-wrap break-words selection:bg-primary/25"
      />
    </div>
  );
}
