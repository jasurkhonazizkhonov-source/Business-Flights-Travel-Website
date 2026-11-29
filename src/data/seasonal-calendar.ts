// The calendar behind the seasonal and holiday decoration. DATA ONLY: to add an occasion, move its days or switch it off, edit this file (maintenance notes:
// docs/SEASONAL_EFFECTS.md). Dates are RULES, so nothing has to be edited or deployed when a new year begins. The logic is src/lib/seasonal/calendar.ts;
// what each effect looks like is src/components/seasonal/effects.tsx.

export const SEASONAL_CONFIG: {
  /** Switches the whole decoration off (a server can also do it at run time with SEASONAL_EFFECTS=off). */
  enabled: boolean;
  /**
   * Whose calendar decides what day it is. null = each visitor's own date (what their device shows), which is also how the flight form's calendar works.
   * An IANA name such as "America/Los_Angeles" would show every visitor the occasion of that zone's date instead.
   */
  timeZone: string | null;
} = {
  enabled: true,
  timeZone: null,
};

export type EffectId =
  | "petals"
  | "sunlight"
  | "leaves"
  | "snow"
  | "sparkles"
  | "hearts"
  | "shamrocks"
  | "eggs"
  | "earth"
  | "blossoms"
  | "patriotic"
  | "paper-planes"
  | "halloween"
  | "harvest"
  | "festive";

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6; // Sunday = 0

export type DateRule =
  | { type: "fixed"; month: number; day: number }
  | { type: "nthWeekday"; month: number; weekday: Weekday; nth: number }
  | { type: "lastWeekday"; month: number; weekday: Weekday }
  | { type: "easter" }
  | { type: "daysAfter"; of: string; days: number }
  /** The day on which a season begins: the date, where the visitor is, of that year's equinox or solstice (computed, src/lib/seasonal/astronomy.ts). */
  | { type: "seasonStart"; season: SeasonId };

export interface Occasion {
  id: string;
  name: string;
  /** "federal" = a US federal holiday; "cultural" and "observance" are widely marked days that are NOT federal holidays; "marker" = a season's first day. */
  kind: "federal" | "cultural" | "observance" | "marker";
  rule: DateRule;
  /** A "major" occasion wins over a "special" one on the same day. Both win over the season. */
  tier: "major" | "special";
  /**
   * What is shown: an effect; "calm" = no decoration at all (days of remembrance); "season" = nothing of its own, the season simply continues
   * (listed so that the choice is on record).
   */
  treatment: EffectId | "calm" | "season";
  /** The treatment starts this many days before the date and ends this many days after it. */
  daysBefore: number;
  daysAfter: number;
  /** false switches this one entry off. */
  enabled?: boolean;
}

export const OCCASIONS: Occasion[] = [
  { id: "new-years-day", name: "New Year's Day", kind: "federal", rule: { type: "fixed", month: 1, day: 1 }, tier: "major", treatment: "sparkles", daysBefore: 0, daysAfter: 1 },
  { id: "mlk-day", name: "Martin Luther King Jr. Day", kind: "federal", rule: { type: "nthWeekday", month: 1, weekday: 1, nth: 3 }, tier: "major", treatment: "calm", daysBefore: 0, daysAfter: 0 },
  { id: "groundhog-day", name: "Groundhog Day", kind: "cultural", rule: { type: "fixed", month: 2, day: 2 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "valentines-day", name: "Valentine's Day", kind: "cultural", rule: { type: "fixed", month: 2, day: 14 }, tier: "major", treatment: "hearts", daysBefore: 2, daysAfter: 0 },
  { id: "presidents-day", name: "Washington's Birthday (Presidents' Day)", kind: "federal", rule: { type: "nthWeekday", month: 2, weekday: 1, nth: 3 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "st-patricks-day", name: "St. Patrick's Day", kind: "cultural", rule: { type: "fixed", month: 3, day: 17 }, tier: "major", treatment: "shamrocks", daysBefore: 1, daysAfter: 0 },
  { id: "first-day-of-spring", name: "First day of spring (March equinox)", kind: "marker", rule: { type: "seasonStart", season: "spring" }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "easter", name: "Easter Sunday", kind: "cultural", rule: { type: "easter" }, tier: "major", treatment: "eggs", daysBefore: 2, daysAfter: 0 },
  { id: "earth-day", name: "Earth Day", kind: "observance", rule: { type: "fixed", month: 4, day: 22 }, tier: "special", treatment: "earth", daysBefore: 0, daysAfter: 0 },
  { id: "cinco-de-mayo", name: "Cinco de Mayo", kind: "cultural", rule: { type: "fixed", month: 5, day: 5 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "mothers-day", name: "Mother's Day", kind: "cultural", rule: { type: "nthWeekday", month: 5, weekday: 0, nth: 2 }, tier: "major", treatment: "blossoms", daysBefore: 1, daysAfter: 0 },
  { id: "memorial-day", name: "Memorial Day", kind: "federal", rule: { type: "lastWeekday", month: 5, weekday: 1 }, tier: "major", treatment: "calm", daysBefore: 0, daysAfter: 0 },
  { id: "juneteenth", name: "Juneteenth National Independence Day", kind: "federal", rule: { type: "fixed", month: 6, day: 19 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "fathers-day", name: "Father's Day", kind: "cultural", rule: { type: "nthWeekday", month: 6, weekday: 0, nth: 3 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "first-day-of-summer", name: "First day of summer (June solstice)", kind: "marker", rule: { type: "seasonStart", season: "summer" }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "independence-day", name: "Independence Day", kind: "federal", rule: { type: "fixed", month: 7, day: 4 }, tier: "major", treatment: "patriotic", daysBefore: 2, daysAfter: 1 },
  { id: "aviation-day", name: "National Aviation Day", kind: "observance", rule: { type: "fixed", month: 8, day: 19 }, tier: "special", treatment: "paper-planes", daysBefore: 0, daysAfter: 0 },
  { id: "labor-day", name: "Labor Day", kind: "federal", rule: { type: "nthWeekday", month: 9, weekday: 1, nth: 1 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "first-day-of-autumn", name: "First day of autumn (September equinox)", kind: "marker", rule: { type: "seasonStart", season: "autumn" }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "columbus-day", name: "Columbus Day / Indigenous Peoples' Day", kind: "federal", rule: { type: "nthWeekday", month: 10, weekday: 1, nth: 2 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "halloween", name: "Halloween", kind: "cultural", rule: { type: "fixed", month: 10, day: 31 }, tier: "major", treatment: "halloween", daysBefore: 3, daysAfter: 0 },
  { id: "veterans-day", name: "Veterans Day", kind: "federal", rule: { type: "fixed", month: 11, day: 11 }, tier: "major", treatment: "calm", daysBefore: 0, daysAfter: 0 },
  { id: "thanksgiving", name: "Thanksgiving Day", kind: "federal", rule: { type: "nthWeekday", month: 11, weekday: 4, nth: 4 }, tier: "major", treatment: "harvest", daysBefore: 3, daysAfter: 0 },
  { id: "black-friday", name: "Black Friday", kind: "observance", rule: { type: "daysAfter", of: "thanksgiving", days: 1 }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "first-day-of-winter", name: "First day of winter (December solstice)", kind: "marker", rule: { type: "seasonStart", season: "winter" }, tier: "special", treatment: "season", daysBefore: 0, daysAfter: 0 },
  { id: "christmas-eve", name: "Christmas Eve", kind: "cultural", rule: { type: "fixed", month: 12, day: 24 }, tier: "major", treatment: "festive", daysBefore: 0, daysAfter: 0 },
  { id: "christmas-day", name: "Christmas Day", kind: "federal", rule: { type: "fixed", month: 12, day: 25 }, tier: "major", treatment: "festive", daysBefore: 7, daysAfter: 1 },
  { id: "new-years-eve", name: "New Year's Eve", kind: "cultural", rule: { type: "fixed", month: 12, day: 31 }, tier: "major", treatment: "sparkles", daysBefore: 1, daysAfter: 0 },
];

export type SeasonId = "spring" | "summer" | "autumn" | "winter";

/**
 * Astronomical seasons of the northern hemisphere, as the United States marks them: each begins on the day of its equinox or solstice, which moves a little from
 * year to year and, for the same moment, can be a different date in different time zones. `startsAt`: 0 = March equinox ... 3 = December solstice.
 */
export const SEASONS: Record<SeasonId, { name: string; startsAt: 0 | 1 | 2 | 3; effect: EffectId | null }> = {
  spring: { name: "Spring", startsAt: 0, effect: "petals" },
  summer: { name: "Summer", startsAt: 1, effect: "sunlight" },
  autumn: { name: "Autumn", startsAt: 2, effect: "leaves" },
  winter: { name: "Winter", startsAt: 3, effect: "snow" },
};
