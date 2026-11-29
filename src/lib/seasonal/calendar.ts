// Which decoration a calendar date gets. Pure: no clock, no browser, no framework, so every date can be tested (tests/seasonal-calendar.spec.ts).
// Arithmetic is on calendar dates (year, month, day); times of day, time-zone offsets and daylight saving never enter it. A moment becomes a date in one
// place, todayFor(): for "today", and for the moment of an equinox or solstice, so that a season begins on the visitor's own date of it.

import { localToday, type CalendarDate } from "@/lib/flight-date-window";
import { OCCASIONS, SEASONAL_CONFIG, SEASONS, type DateRule, type EffectId, type Occasion, type SeasonId, type Weekday } from "@/data/seasonal-calendar";
import { seasonInstant } from "@/lib/seasonal/astronomy";

const DAY_MS = 86_400_000;

/** Days since 1 January 1970 of a calendar date (UTC is used only as a fixed ruler for counting days). */
const dayNumber = ({ year, month, day }: CalendarDate) => Math.round(Date.UTC(year, month - 1, day) / DAY_MS);

export function addDays(date: CalendarDate, days: number): CalendarDate {
  const moved = new Date((dayNumber(date) + days) * DAY_MS);
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

export const weekdayOf = (date: CalendarDate): Weekday => new Date(dayNumber(date) * DAY_MS).getUTCDay() as Weekday;

/** Easter Sunday of the Gregorian calendar (the Meeus / Jones / Butcher computus). */
export function easterSunday(year: number): CalendarDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return { year, month: Math.floor(n / 31), day: (n % 31) + 1 };
}

/** The first day of a season in `year`: the date, in the zone (null = this machine's own), of that year's equinox or solstice. */
export function seasonStart(season: SeasonId, year: number, timeZone: string | null = SEASONAL_CONFIG.timeZone): CalendarDate {
  return todayFor(seasonInstant(year, SEASONS[season].startsAt), timeZone);
}

/** The date a rule names in `year`. The zone matters only to rules about the seasons. */
export function dateOfRule(rule: DateRule, year: number, calendar: Occasion[] = OCCASIONS, timeZone: string | null = SEASONAL_CONFIG.timeZone): CalendarDate {
  switch (rule.type) {
    case "fixed":
      return { year, month: rule.month, day: rule.day };
    case "nthWeekday": {
      const first = { year, month: rule.month, day: 1 };
      const offset = (rule.weekday - weekdayOf(first) + 7) % 7;
      return { year, month: rule.month, day: 1 + offset + (rule.nth - 1) * 7 };
    }
    case "lastWeekday": {
      const next = rule.month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: rule.month + 1, day: 1 };
      const last = addDays(next, -1);
      return addDays(last, -((weekdayOf(last) - rule.weekday + 7) % 7));
    }
    case "easter":
      return easterSunday(year);
    case "daysAfter": {
      const base = calendar.find((o) => o.id === rule.of);
      if (!base || base.rule.type === "daysAfter") throw new Error(`seasonal calendar: "${rule.of}" is not an occasion with a date of its own`);
      return addDays(dateOfRule(base.rule, year, calendar, timeZone), rule.days);
    }
    case "seasonStart":
      return seasonStart(rule.season, year, timeZone);
  }
}

/** The season a date is in: the latest one of its year that has begun by then; before the March equinox it is still the winter that began last December. */
export function seasonOf(date: CalendarDate, timeZone: string | null = SEASONAL_CONFIG.timeZone): SeasonId {
  const today = dayNumber(date);
  for (const season of ["winter", "autumn", "summer", "spring"] as const) {
    if (today >= dayNumber(seasonStart(season, date.year, timeZone))) return season;
  }
  return "winter";
}

export interface SeasonalTheme {
  /** null = nothing is shown. */
  effect: EffectId | null;
  /** The occasion that decided, or null when the season did. */
  occasion: string | null;
  season: SeasonId;
}

/**
 * Priority: a major occasion, then a special one, then the season. Never two at once. Between occasions of the same tier the one whose own date is nearest
 * wins, and after that the one listed first. Occasions whose treatment is "season" never compete.
 */
export function resolveTheme(date: CalendarDate, calendar: Occasion[] = OCCASIONS, timeZone: string | null = SEASONAL_CONFIG.timeZone): SeasonalTheme {
  const season = seasonOf(date, timeZone);
  const today = dayNumber(date);
  let best: { occasion: Occasion; tier: number; distance: number } | null = null;
  for (const occasion of calendar) {
    if (occasion.enabled === false || occasion.treatment === "season") continue;
    // The year before and after as well: a window can reach across New Year.
    for (const year of [date.year - 1, date.year, date.year + 1]) {
      const since = today - dayNumber(dateOfRule(occasion.rule, year, calendar, timeZone));
      if (since < -occasion.daysBefore || since > occasion.daysAfter) continue;
      const candidate = { occasion, tier: occasion.tier === "major" ? 0 : 1, distance: Math.abs(since) };
      if (!best || candidate.tier < best.tier || (candidate.tier === best.tier && candidate.distance < best.distance)) best = candidate;
    }
  }
  if (!best) return { effect: SEASONS[season].effect, occasion: null, season };
  const { treatment, id } = best.occasion;
  return { effect: treatment === "calm" || treatment === "season" ? null : treatment, occasion: id, season };
}

/** Today's calendar date: the visitor's own (timeZone null), or the date it is in the named zone. An unknown zone name falls back to the visitor's date. */
export function todayFor(now: Date, timeZone: string | null): CalendarDate {
  if (!timeZone) return localToday(now);
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return { year: part("year"), month: part("month"), day: part("day") };
  } catch {
    return localToday(now);
  }
}
