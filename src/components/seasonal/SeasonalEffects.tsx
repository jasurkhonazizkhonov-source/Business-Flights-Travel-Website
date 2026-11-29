"use client";

import { useEffect, useState, type ComponentType } from "react";

// The only part of the seasonal decoration in the page's first JavaScript: it fetches the rest (calendar, shapes, styles) after the page has loaded and the
// browser is idle, and not at all for a visitor who asks for reduced motion. If that fetch fails the page is simply without decoration.
export function SeasonalEffects() {
  const [Layer, setLayer] = useState<ComponentType | null>(null);

  useEffect(() => {
    let cancelled = false;
    let cancelWait: (() => void) | undefined;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

    function load() {
      if (cancelled || motion.matches) return;
      import("./SeasonalLayer").then(
        (mod) => {
          if (!cancelled) setLayer(() => mod.SeasonalLayer);
        },
        () => undefined,
      );
    }
    function whenIdle() {
      if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(load, { timeout: 5000 });
        cancelWait = () => cancelIdleCallback(id);
      } else {
        const id = window.setTimeout(load, 2000);
        cancelWait = () => window.clearTimeout(id);
      }
    }

    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    motion.addEventListener("change", load); // reduced motion switched off while the page is open

    return () => {
      cancelled = true;
      window.removeEventListener("load", whenIdle);
      motion.removeEventListener("change", load);
      cancelWait?.();
    };
  }, []);

  return Layer ? <Layer /> : null;
}
