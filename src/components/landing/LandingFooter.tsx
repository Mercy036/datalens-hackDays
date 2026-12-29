"use client";

import { Database } from "lucide-react";
import Link from "next/link";

const footerLinks = {
  Product: [
    { label: "Workbench", href: "#workbench" },
    { label: "Semantics & Metrics", href: "#semantics" },
    { label: "Zero-Row Privacy", href: "#privacy" },
    { label: "Onboarding", href: "#onboarding" },
    { label: "Developers & MCP", href: "#developers" },
    { label: "FAQ", href: "#faq" },
  ],
  Workspace: [
    { label: "AI Dashboard", href: "/dashboard" },
    { label: "SQL Studio", href: "/dashboard/visual-studio" },
    { label: "Connect DB", href: "/connect" },
  ],
  Governance: [
    { label: "Quality Audit", href: "/dashboard/quality" },
    { label: "Data Lineage", href: "/dashboard/lineage" },
    { label: "Impact Simulator", href: "/dashboard/impact" },
  ],
};

const LandingFooter = () => (
  <footer className="border-t border-border/70 py-14">
    <div className="mx-auto max-w-7xl px-6">
      <div className="grid gap-10 md:grid-cols-4">
        <div className="space-y-3">
          <Link href="/" className="inline-flex items-center gap-2 font-semibold text-sm">
            <Database className="w-4 h-4 text-emerald-500" />
            DataLens AI
          </Link>
          <p className="text-xs text-muted-foreground leading-relaxed max-w-xs">
            Zero-Row Privacy database intelligence platform. Turn schemas into dashboards, visual SQL, and answers without exposing raw rows.
          </p>
        </div>

        {Object.entries(footerLinks).map(([cat, items]) => (
          <div key={cat}>
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-3.5">
              {cat}
            </h4>
            <ul className="space-y-2">
              {items.map((l) => (
                <li key={l.label}>
                  <Link
                    href={l.href}
                    className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-12 pt-6 border-t border-border/50 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>© {new Date().getFullYear()} DataLens AI</span>
        <span className="font-mono text-[11px]">v2.3.0 · Zero-Row Privacy</span>
      </div>
    </div>
  </footer>
);

export default LandingFooter;
