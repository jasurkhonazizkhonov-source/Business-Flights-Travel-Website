"use client";

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { SEASONAL_CONFIG, type EffectId } from "@/data/seasonal-calendar";
import { resolveTheme, todayFor, type SeasonalTheme } from "@/lib/seasonal/calendar";
import { formatIsoDate, parseIsoDate } from "@/lib/flight-date-window";
import { isSeasonalPaused, subscribeSeasonalPaused } from "@/lib/seasonal/pause";
import { EFFECTS, Shape } from "./effects";
import "./seasonal.css";

// Four pieces to a side (two below 1024 px). Fixed numbers, not random ones: the same on every visit, and nothing to compute.
//   x: place across the strip (0 to 1); y: height for the pieces that only twinkle; size: pixels on a phone and wider; the rest: seconds and pixels.
const PLACES = {
  left: [
    { x: 0.2, y: "22%", size: 9, wide: 15, duration: 19, delay: -3, sway: 4, swayDuration: 4.6, twinkle: 6 },
    { x: 0.7, y: "58%", size: 8, wide: 11, duration: 27, delay: -17, sway: 5, swayDuration: 5.8, twinkle: 7.5 },
    { x: 0.45, y: "82%", size: 10, wide: 13, duration: 23, delay: -11, sway: 7, swayDuration: 5.1, twinkle: 5.5 },
    { x: 0.9, y: "38%", size: 8, wide: 10, duration: 31, delay: -24, sway: 4, swayDuration: 6.4, twinkle: 8 },
  ],
  right: [
    { x: 0.75, y: "40%", size: 9, wide: 14, duration: 22, delay: -13, sway: 5, swayDuration: 5.4, twinkle: 6.8 },
    { x: 0.25, y: "72%", size: 8, wide: 11, duration: 29, delay: -6, sway: 4, swayDuration: 4.9, twinkle: 5.8 },
    { x: 0.55, y: "14%", size: 10, wide: 12, duration: 21, delay: -19, sway: 7, swayDuration: 6.1, twinkle: 7.2 },
    { x: 0.1, y: "90%", size: 8, wide: 10, duration: 33, delay: -28, sway: 4, swayDuration: 5.6, twinkle: 8.4 },
  ],
} as const;

/** DEVELOPMENT ONLY: ?season-preview=2026-12-25 shows that date's decoration, ?season-preview=hearts shows one effect. A production build ignores it. */
function previewFromAddress(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return new URLSearchParams(window.location.search).get("season-preview");
}

function currentKey(): string {
  const preview = previewFromAddress();
  if (preview && preview in EFFECTS) return `effect:${preview}`;
  if (preview && parseIsoDate(preview)) return preview;
  return formatIsoDate(todayFor(new Date(), SEASONAL_CONFIG.timeZone));
}

// The date is looked at again when the tab is shown again and every quarter hour, so a page left open over midnight moves on.
function subscribeToDate(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  const timer = window.setInterval(listener, 15 * 60_000);
  return () => {
    document.removeEventListener("visibilitychange", listener);
    window.clearInterval(timer);
  };
}

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(listener: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function themeFor(key: string): SeasonalTheme {
  if (key.startsWith("effect:")) return { effect: key.slice(7) as EffectId, occasion: "preview", season: "spring" };
  return resolveTheme(parseIsoDate(key)!);
}

/** How long the outgoing effect takes to fade when the date moves on while a page is open (seasonal.css, bft-season-leave). */
const FADE_OUT_MS = 1500;

/** Only ever rendered in the browser (see SeasonalEffects.tsx). Purely decorative: hidden from assistive technology, out of the way of the pointer. */
export function SeasonalLayer() {
  usePathname(); // a change of page is another moment to look at the date (and at a preview address in development)
  const dateKey = useSyncExternalStore(subscribeToDate, currentKey, () => "");
  const reducedMotion = useSyncExternalStore(subscribeToMotion, () => window.matchMedia(REDUCED).matches, () => true);
  const paused = useSyncExternalStore(subscribeSeasonalPaused, isSeasonalPaused, () => false);
  // The date on screen follows the real one, but waits for the old effect to fade out first when the two look different.
  const [shownKey, setShownKey] = useState(dateKey);
  const leaving = !!shownKey && !!dateKey && themeFor(shownKey).effect !== themeFor(dateKey).effect;
  useEffect(() => {
    if (shownKey === dateKey) return;
    const timer = window.setTimeout(() => setShownKey(dateKey), leaving ? FADE_OUT_MS : 0);
    return () => window.clearTimeout(timer);
  }, [shownKey, dateKey, leaving]);
  if (!shownKey || reducedMotion || paused) return null;
  const theme = themeFor(shownKey);
  if (!theme.effect) return null;
  const effect = EFFECTS[theme.effect];

  return (
    <div
      key={theme.effect} // a new effect is a new element, so it fades in from nothing
      className={leaving ? "bft-season bft-season--leaving" : "bft-season"}
      aria-hidden="true"
      data-seasonal-layer=""
      data-effect={theme.effect}
      data-occasion={theme.occasion ?? ""}
      data-season={theme.season}
    >
      {(["left", "right"] as const).map((side, sideIndex) => (
        <div key={side} className={`bft-season__edge bft-season__edge--${side}`}>
          {PLACES[side].map((place, index) => {
            // The two sides start at different points of the list, so they do not mirror each other.
            const piece = effect.pieces[(index + sideIndex * 2) % effect.pieces.length];
            const style = {
              "--x": place.x,
              "--y": place.y,
              "--size-small": `${place.size}px`,
              "--size-wide": `${place.wide}px`,
              "--duration": `${place.duration}s`,
              "--delay": `${place.delay}s`,
              "--sway": `${place.sway}px`,
              "--sway-duration": `${place.swayDuration}s`,
              "--twinkle": `${place.twinkle}s`,
              color: piece.color,
            } as CSSProperties;
            return (
              <span key={index} className="bft-season__item" data-motion={piece.motion ?? effect.motion} style={style}>
                <span>
                  <Shape name={piece.shape} />
                </span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
