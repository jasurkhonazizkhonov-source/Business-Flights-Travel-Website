"use client";

import { useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";
import { isSeasonalPaused, subscribeSeasonalPaused, toggleSeasonalPaused } from "@/lib/seasonal/pause";

const never = () => () => undefined;

// The footer's way to stop the moving decoration (anything that moves by itself for more than a few seconds needs one). It takes its place from the first paint
// and becomes visible once it can work, so nothing shifts; with reduced motion there is no decoration and so no control.
export function SeasonalEffectsToggle({ className }: { className?: string }) {
  const ready = useSyncExternalStore(never, () => true, () => false);
  const paused = useSyncExternalStore(subscribeSeasonalPaused, isSeasonalPaused, () => false);
  return (
    <button type="button" onClick={toggleSeasonalPaused} className={cn(className, "motion-reduce:hidden", !ready && "invisible")}>
      {paused ? "Resume seasonal effects" : "Pause seasonal effects"}
    </button>
  );
}
