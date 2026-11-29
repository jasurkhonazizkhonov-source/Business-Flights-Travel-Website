import { SEASONAL_CONFIG } from "@/data/seasonal-calendar";

/**
 * Server side: whether pages carry the seasonal decoration and its footer control at all. Off when the calendar file says so, or at run time with
 * SEASONAL_EFFECTS=off (a restart, no rebuild). Nothing else on the site depends on it.
 */
export function seasonalEffectsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return SEASONAL_CONFIG.enabled && env.SEASONAL_EFFECTS?.trim().toLowerCase() !== "off";
}
