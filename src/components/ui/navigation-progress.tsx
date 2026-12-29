"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

const SLOW_NAV_LABEL_DELAY_MS = 350;
const SAFETY_TIMEOUT_MS = 20_000;

/**
 * Global route-transition indicator for Next.js App Router.
 * - Immediately starts a glowing emerald top progress bar on internal link clicks
 *   or `datalens:nav-start` events (for programmatic `router.push()` transitions).
 * - Shows a compact "Loading page…" pill only when a transition takes >350ms,
 *   so fast prefetched navigations stay silent while slower renders reassure users.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showSlowPill, setShowSlowPill] = useState(false);

  const activeRef = useRef(false);
  const holdCountRef = useRef(0);
  const tricklerRef = useRef<number | null>(null);
  const finishTimerRef = useRef<number | null>(null);
  const slowTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const prevRouteRef = useRef(routeKey);

  const clearTimers = () => {
    if (tricklerRef.current != null) {
      window.clearInterval(tricklerRef.current);
      tricklerRef.current = null;
    }
    if (finishTimerRef.current != null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (slowTimerRef.current != null) {
      window.clearTimeout(slowTimerRef.current);
      slowTimerRef.current = null;
    }
    if (safetyTimerRef.current != null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  };

  const finish = () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    clearTimers();
    setShowSlowPill(false);
    setProgress(100);
    finishTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 220);
  };

  const start = () => {
    clearTimers();
    activeRef.current = true;
    setVisible(true);
    setShowSlowPill(false);
    setProgress(12);

    tricklerRef.current = window.setInterval(() => {
      setProgress((p) => {
        if (p < 40) return p + 9;
        if (p < 70) return p + 4;
        if (p < 88) return p + 1.2;
        if (p < 94) return p + 0.3;
        return p;
      });
    }, 180);

    slowTimerRef.current = window.setTimeout(() => {
      if (activeRef.current) setShowSlowPill(true);
    }, SLOW_NAV_LABEL_DELAY_MS);

    safetyTimerRef.current = window.setTimeout(() => {
      holdCountRef.current = 0;
      finish();
    }, SAFETY_TIMEOUT_MS);
  };

  // Finish when pathname or query string changes (unless a page holds the indicator until data is ready)
  useEffect(() => {
    if (prevRouteRef.current !== routeKey) {
      prevRouteRef.current = routeKey;
      if (holdCountRef.current === 0) {
        finish();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  // Listen for internal link clicks & programmatic router.push events
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:")) {
        return;
      }

      let dest: URL;
      try {
        dest = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (dest.origin !== window.location.origin) return;
      if (dest.pathname === window.location.pathname && dest.search === window.location.search) {
        return;
      }

      start();
    };

    const onNavStart = () => start();
    const onNavDone = () => {
      holdCountRef.current = 0;
      finish();
    };
    const onNavHold = () => {
      holdCountRef.current += 1;
      if (!activeRef.current) {
        start();
      }
    };
    const onNavRelease = () => {
      holdCountRef.current = Math.max(0, holdCountRef.current - 1);
      if (holdCountRef.current === 0) {
        finish();
      }
    };

    document.addEventListener("click", onClick, true);
    window.addEventListener("datalens:nav-start", onNavStart);
    window.addEventListener("datalens:nav-done", onNavDone);
    window.addEventListener("datalens:nav-hold", onNavHold);
    window.addEventListener("datalens:nav-release", onNavRelease);

    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("datalens:nav-start", onNavStart);
      window.removeEventListener("datalens:nav-done", onNavDone);
      window.removeEventListener("datalens:nav-hold", onNavHold);
      window.removeEventListener("datalens:nav-release", onNavRelease);
      clearTimers();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible && !showSlowPill) return null;

  return (
    <>
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 z-[100] h-[2.5px] pointer-events-none"
      >
        <div
          className="h-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-teal-300 shadow-[0_0_10px_rgba(16,185,129,0.75)] transition-all duration-200 ease-out motion-reduce:transition-none"
          style={{
            width: `${progress}%`,
            opacity: visible ? 1 : 0,
          }}
        />
      </div>

      {showSlowPill && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-3.5 left-1/2 -translate-x-1/2 z-[100] pointer-events-none inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-card/95 backdrop-blur-xl px-3.5 py-1.5 text-[11px] font-medium text-foreground shadow-[0_10px_30px_-8px_rgba(0,0,0,0.55),0_0_0_1px_rgba(16,185,129,0.12)]"
        >
          <Loader2 className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
          <span>Loading page…</span>
        </div>
      )}
    </>
  );
}
