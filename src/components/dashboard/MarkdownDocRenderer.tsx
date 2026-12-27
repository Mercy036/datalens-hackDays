"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Normalizes LLM-generated Markdown before rendering so tables always parse cleanly:
 * - Strips wrapping ```markdown fences
 * - Fixes malformed separator rows (e.g. `|------||----|` or missing spaces)
 * - Removes excessive blank lines
 */
export function normalizeMarkdownForDisplay(raw: string): string {
  if (!raw) return "";
  let text = raw.replace(/\r\n/g, "\n").trim();

  // Strip outer markdown code fence if LLM wrapped the entire document
  text = text.replace(/^```(?:markdown|md)?\s*\n/i, "").replace(/\n```\s*$/i, "");

  // Clean up individual lines & normalize GFM table separator rows
  const lines = text.split("\n").map((line) => {
    const trimmed = line.trim();
    // Collapse accidental double pipes inside table rows except empty cells
    if (/^\|[\s\-:|]+\|$/.test(trimmed) && trimmed.includes("-")) {
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim())
        .filter((c) => c.length > 0);
      if (cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))) {
        return `| ${cells.map((c) => (c.startsWith(":") && c.endsWith(":") ? ":---:" : c.startsWith(":") ? ":---" : c.endsWith(":") ? "---:" : "---")).join(" | ")} |`;
      }
    }
    return line;
  });

  // Collapse 3+ consecutive newlines down to 2
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function MarkdownDocRenderer({ content }: { content: string }) {
  const normalized = normalizeMarkdownForDisplay(content);

  return (
    <div className="space-y-2">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ ...props }) => (
            <h1
              className="text-xl font-bold tracking-tight text-foreground pb-3 mb-4 border-b border-border/60"
              {...props}
            />
          ),
          h2: ({ ...props }) => (
            <h2
              className="text-sm font-bold uppercase tracking-wider text-foreground/90 mt-7 mb-3 flex items-center gap-2"
              {...props}
            />
          ),
          h3: ({ ...props }) => (
            <h3
              className="text-xs font-bold uppercase tracking-wider text-primary font-mono mt-5 mb-2"
              {...props}
            />
          ),
          p: ({ ...props }) => (
            <p className="text-sm leading-relaxed text-muted-foreground mb-3" {...props} />
          ),
          ul: ({ ...props }) => (
            <ul className="my-3 ml-5 list-disc space-y-1.5 text-sm text-muted-foreground" {...props} />
          ),
          ol: ({ ...props }) => (
            <ol className="my-3 ml-5 list-decimal space-y-1.5 text-sm text-muted-foreground" {...props} />
          ),
          li: ({ ...props }) => (
            <li className="leading-relaxed" {...props} />
          ),
          blockquote: ({ ...props }) => (
            <blockquote
              className="my-4 pl-4 border-l-2 border-primary/50 text-sm text-muted-foreground italic bg-muted/20 py-2 pr-3 rounded-r-lg"
              {...props}
            />
          ),
          code: ({ className, children, ...props }) => {
            const isBlock = Boolean(className);
            if (isBlock) {
              return (
                <code className="block text-xs font-mono text-foreground" {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code
                className="inline-block rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11.5px] text-primary border border-border/60"
                {...props}
              >
                {children}
              </code>
            );
          },
          pre: ({ ...props }) => (
            <pre
              className="my-4 p-4 rounded-xl bg-muted/40 border border-border overflow-x-auto text-xs font-mono"
              {...props}
            />
          ),
          table: ({ ...props }) => (
            <div className="my-4 w-full overflow-x-auto rounded-xl border border-border bg-card">
              <table className="w-full text-xs text-left border-collapse" {...props} />
            </div>
          ),
          thead: ({ ...props }) => (
            <thead
              className="bg-muted/50 text-muted-foreground text-[10px] font-bold uppercase tracking-wider border-b border-border"
              {...props}
            />
          ),
          th: ({ ...props }) => (
            <th className="px-4 py-3 font-semibold text-foreground/90 whitespace-nowrap" {...props} />
          ),
          tbody: ({ ...props }) => (
            <tbody className="divide-y divide-border/50" {...props} />
          ),
          tr: ({ ...props }) => (
            <tr className="hover:bg-muted/25 transition-colors" {...props} />
          ),
          td: ({ ...props }) => (
            <td className="px-4 py-3 text-muted-foreground align-top leading-relaxed" {...props} />
          ),
          strong: ({ ...props }) => (
            <strong className="font-semibold text-foreground" {...props} />
          ),
          hr: () => <hr className="my-6 border-border/60" />,
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
