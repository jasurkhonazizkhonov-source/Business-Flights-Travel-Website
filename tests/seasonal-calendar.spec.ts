import { test, expect } from "@playwright/test";
import { OCCASIONS, SEASONAL_CONFIG, SEASONS, type Occasion } from "../src/data/seasonal-calendar";
import { addDays, dateOfRule, easterSunday, resolveTheme, seasonOf, seasonStart, todayFor, weekdayOf } from "../src/lib/seasonal/calendar";
import { seasonInstant } from "../src/lib/seasonal/astronomy";
import { seasonalEffectsEnabled } from "../src/lib/seasonal/enabled";
import { formatIsoDate, localToday, parseIsoDate } from "../src/lib/flight-date-window";

// Pure (no server, no browser): which day each occasion falls on, and which decoration every date gets.

const date = (iso: string) => parseIsoDate(iso)!;
// A season begins on the visitor's own date of the equinox or solstice, so these tests name the zone: New York unless they say otherwise.
const ZONE = "America/New_York";
const theme = (iso: string, zone = ZONE) => resolveTheme(date(iso), OCCASIONS, zone);
const dayOf = (id: string, year: number, zone = ZONE) => formatIsoDate(dateOfRule(OCCASIONS.find((o) => o.id === id)!.rule, year, OCCASIONS, zone));

test("Easter matches published dates, including the earliest and latest it can be", () => {
  const known = ["1818-03-22", "2000-04-23", "2008-03-23", "2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16", "2029-04-01", "2030-04-21", "2031-04-13", "2038-04-25", "2285-03-22"];
  for (const iso of known) expect(formatIsoDate(easterSunday(Number(iso.slice(0, 4))))).toBe(iso);
  for (let year = 1900; year <= 2300; year++) {
    const easter = easterSunday(year);
    expect(weekdayOf(easter), String(year)).toBe(0);
    const iso = formatIsoDate(easter).slice(5);
    expect(iso >= "03-22" && iso <= "04-25", `${year} ${iso}`).toBe(true);
  }
});

test("floating holidays fall on the right dates", () => {
  const table: Record<string, string[]> = {
    // 2026, 2027, 2028, 2029, 2030
    "mlk-day": ["2026-01-19", "2027-01-18", "2028-01-17", "2029-01-15", "2030-01-21"],
    "presidents-day": ["2026-02-16", "2027-02-15", "2028-02-21", "2029-02-19", "2030-02-18"],
    "mothers-day": ["2026-05-10", "2027-05-09", "2028-05-14", "2029-05-13", "2030-05-12"],
    "memorial-day": ["2026-05-25", "2027-05-31", "2028-05-29", "2029-05-28", "2030-05-27"],
    "fathers-day": ["2026-06-21", "2027-06-20", "2028-06-18", "2029-06-17", "2030-06-16"],
    "labor-day": ["2026-09-07", "2027-09-06", "2028-09-04", "2029-09-03", "2030-09-02"],
    "columbus-day": ["2026-10-12", "2027-10-11", "2028-10-09", "2029-10-08", "2030-10-14"],
    thanksgiving: ["2026-11-26", "2027-11-25", "2028-11-23", "2029-11-22", "2030-11-28"],
    "black-friday": ["2026-11-27", "2027-11-26", "2028-11-24", "2029-11-23", "2030-11-29"],
  };
  for (const [id, dates] of Object.entries(table)) dates.forEach((iso, i) => expect(dayOf(id, 2026 + i), `${id} ${2026 + i}`).toBe(iso));
});

test("every entry has a unique name, a real date every year, and a sensible window", () => {
  expect(new Set(OCCASIONS.map((o) => o.id)).size).toBe(OCCASIONS.length);
  for (const o of OCCASIONS) {
    expect(o.daysBefore, o.id).toBeGreaterThanOrEqual(0);
    expect(o.daysAfter, o.id).toBeGreaterThanOrEqual(0);
    expect(o.daysBefore + o.daysAfter, o.id).toBeLessThanOrEqual(10);
    for (let year = 2026; year <= 2060; year++) expect(parseIsoDate(formatIsoDate(dateOfRule(o.rule, year))), `${o.id} ${year}`).not.toBeNull();
  }
  // The days the brief for this feature names are all on record.
  for (const id of ["new-years-day", "mlk-day", "valentines-day", "presidents-day", "st-patricks-day", "easter", "earth-day", "mothers-day", "memorial-day", "fathers-day", "juneteenth", "independence-day", "labor-day", "halloween", "veterans-day", "thanksgiving", "black-friday", "christmas-eve", "christmas-day", "new-years-eve"]) {
    expect(OCCASIONS.some((o) => o.id === id), id).toBe(true);
  }
  // The eleven US federal holidays, and nothing else, are called federal.
  expect(OCCASIONS.filter((o) => o.kind === "federal").map((o) => o.id).sort()).toEqual(
    ["christmas-day", "columbus-day", "independence-day", "juneteenth", "labor-day", "memorial-day", "mlk-day", "new-years-day", "presidents-day", "thanksgiving", "veterans-day"],
  );
});

test("the computed equinoxes and solstices agree with published times to within five minutes", () => {
  // UTC, March equinox, June solstice, September equinox, December solstice (US Naval Observatory tables)
  const published: Record<number, [string, string, string, string]> = {
    2024: ["2024-03-20T03:06Z", "2024-06-20T20:51Z", "2024-09-22T12:44Z", "2024-12-21T09:21Z"],
    2025: ["2025-03-20T09:01Z", "2025-06-21T02:42Z", "2025-09-22T18:19Z", "2025-12-21T15:03Z"],
    2026: ["2026-03-20T14:46Z", "2026-06-21T08:24Z", "2026-09-23T00:05Z", "2026-12-21T20:50Z"],
    2027: ["2027-03-20T20:25Z", "2027-06-21T14:11Z", "2027-09-23T06:02Z", "2027-12-22T02:42Z"],
    2028: ["2028-03-20T02:17Z", "2028-06-20T20:02Z", "2028-09-22T11:45Z", "2028-12-21T08:20Z"],
  };
  for (const [year, times] of Object.entries(published)) {
    times.forEach((time, event) => {
      const minutes = Math.abs(seasonInstant(Number(year), event as 0 | 1 | 2 | 3).getTime() - Date.parse(time)) / 60_000;
      expect(minutes, `${year} event ${event}: ${seasonInstant(Number(year), event as 0 | 1 | 2 | 3).toISOString()} against ${time}`).toBeLessThanOrEqual(5);
    });
  }
});

test("the first day of a season is the visitor's own date of that moment", () => {
  const winter2027 = (zone: string) => formatIsoDate(seasonStart("winter", 2027, zone)); // 02:42 UTC on 22 December
  expect(winter2027("America/Los_Angeles")).toBe("2027-12-21");
  expect(winter2027("America/New_York")).toBe("2027-12-21");
  expect(winter2027("Europe/London")).toBe("2027-12-22");
  expect(winter2027("Asia/Tokyo")).toBe("2027-12-22");
  const spring2028 = (zone: string) => formatIsoDate(seasonStart("spring", 2028, zone)); // 02:17 UTC on 20 March
  expect(spring2028("Pacific/Honolulu")).toBe("2028-03-19");
  expect(spring2028("America/New_York")).toBe("2028-03-19");
  expect(spring2028("Europe/London")).toBe("2028-03-20");
  // The dates differ between years, as the real ones do, with nothing to edit.
  expect([2025, 2026, 2027, 2028].map((y) => dayOf("first-day-of-autumn", y))).toEqual(["2025-09-22", "2026-09-22", "2027-09-23", "2028-09-22"]);
  expect([2026, 2027, 2028].map((y) => dayOf("first-day-of-spring", y))).toEqual(["2026-03-20", "2027-03-20", "2028-03-19"]);
});

test("the seasons follow each other all year, each changing on its marker day, in several zones and for decades", () => {
  const before = { spring: "winter", summer: "spring", autumn: "summer", winter: "autumn" } as const;
  for (const zone of ["Pacific/Honolulu", "America/Los_Angeles", "America/New_York", "UTC", "Asia/Tokyo", "Pacific/Kiritimati"]) {
    for (let year = 2025; year <= 2060; year++) {
      const starts = (["spring", "summer", "autumn", "winter"] as const).map((season) => ({ season, start: seasonStart(season, year, zone) }));
      for (const { season, start } of starts) {
        expect(seasonOf(start, zone), `${zone} ${year} ${season} first day`).toBe(season);
        expect(seasonOf(addDays(start, -1), zone), `${zone} ${year} day before ${season}`).toBe(before[season]);
        // never far from the usual date
        const usual = { spring: [3, 20], summer: [6, 21], autumn: [9, 22], winter: [12, 21] }[season];
        expect(start.month, `${zone} ${year} ${season}`).toBe(usual[0]);
        expect(Math.abs(start.day - usual[1]), `${zone} ${year} ${season} ${formatIsoDate(start)}`).toBeLessThanOrEqual(2);
      }
      expect(seasonOf({ year, month: 1, day: 1 }, zone)).toBe("winter");
      expect(seasonOf({ year, month: 12, day: 31 }, zone)).toBe("winter");
    }
  }
  expect(Object.keys(SEASONS)).toEqual(["spring", "summer", "autumn", "winter"]);
});

test("each occasion is shown inside its window and the season returns on both sides of it", () => {
  const cases: Array<[string, string | null, string | null]> = [
    // date, effect, occasion (New York dates; spring 20 March, summer 21 June, autumn 23 September, winter 21 December in 2027)
    ["2027-01-01", "sparkles", "new-years-day"], ["2027-01-02", "sparkles", "new-years-day"], ["2027-01-03", "snow", null],
    ["2027-01-18", null, "mlk-day"], ["2027-01-19", "snow", null],
    ["2027-02-11", "snow", null], ["2027-02-12", "hearts", "valentines-day"], ["2027-02-14", "hearts", "valentines-day"], ["2027-02-15", "snow", null],
    ["2027-03-15", "snow", null], ["2027-03-16", "shamrocks", "st-patricks-day"], ["2027-03-17", "shamrocks", "st-patricks-day"], ["2027-03-18", "snow", null],
    ["2027-03-19", "snow", null], ["2027-03-20", "petals", null],
    ["2027-03-25", "petals", null], ["2027-03-26", "eggs", "easter"], ["2027-03-28", "eggs", "easter"], ["2027-03-29", "petals", null],
    ["2027-04-22", "earth", "earth-day"], ["2027-04-23", "petals", null], ["2027-05-05", "petals", null],
    ["2027-05-08", "blossoms", "mothers-day"], ["2027-05-09", "blossoms", "mothers-day"], ["2027-05-10", "petals", null],
    ["2027-05-31", null, "memorial-day"], ["2027-06-01", "petals", null],
    ["2027-06-19", "petals", null], ["2027-06-20", "petals", null], ["2027-06-21", "sunlight", null],
    ["2027-07-01", "sunlight", null], ["2027-07-02", "patriotic", "independence-day"], ["2027-07-05", "patriotic", "independence-day"], ["2027-07-06", "sunlight", null],
    ["2027-08-19", "paper-planes", "aviation-day"], ["2027-09-06", "sunlight", null], ["2027-09-22", "sunlight", null], ["2027-09-23", "leaves", null],
    ["2027-10-27", "leaves", null], ["2027-10-28", "halloween", "halloween"], ["2027-10-31", "halloween", "halloween"], ["2027-11-01", "leaves", null],
    ["2027-11-11", null, "veterans-day"], ["2027-11-12", "leaves", null],
    ["2027-11-21", "leaves", null], ["2027-11-22", "harvest", "thanksgiving"], ["2027-11-25", "harvest", "thanksgiving"], ["2027-11-26", "leaves", null],
    ["2027-12-01", "leaves", null], ["2027-12-17", "leaves", null], ["2027-12-18", "festive", "christmas-day"], ["2027-12-24", "festive", "christmas-eve"], ["2027-12-25", "festive", "christmas-day"], ["2027-12-26", "festive", "christmas-day"], ["2027-12-27", "snow", null],
    ["2027-12-29", "snow", null], ["2027-12-30", "sparkles", "new-years-eve"], ["2027-12-31", "sparkles", "new-years-eve"], ["2028-01-01", "sparkles", "new-years-day"],
    ["2028-02-29", "snow", null], ["2028-03-01", "snow", null], ["2028-03-18", "snow", null], ["2028-03-19", "petals", null],
  ];
  for (const [iso, effect, occasion] of cases) expect({ iso, effect: theme(iso).effect, occasion: theme(iso).occasion }).toEqual({ iso, effect, occasion });
});

test("priority: a major occasion beats a special one on the same day; equal tiers go to the nearer date, then to the one listed first", () => {
  // 2000: Earth Day (special) fell inside Easter weekend (major).
  expect(theme("2000-04-22")).toMatchObject({ effect: "eggs", occasion: "easter" });
  // 10 June is still spring.
  const at = (id: string, day: number, tier: Occasion["tier"], treatment: Occasion["treatment"]): Occasion => ({ id, name: id, kind: "cultural", rule: { type: "fixed", month: 6, day }, tier, treatment, daysBefore: 3, daysAfter: 3 });
  expect(resolveTheme(date("2027-06-10"), [at("far", 12, "major", "hearts"), at("near", 11, "major", "eggs")]).occasion).toBe("near");
  expect(resolveTheme(date("2027-06-10"), [at("first", 11, "major", "hearts"), at("second", 9, "major", "eggs")]).occasion).toBe("first");
  expect(resolveTheme(date("2027-06-10"), [at("special", 10, "special", "hearts"), at("major", 13, "major", "eggs")]).occasion).toBe("major");
  expect(resolveTheme(date("2027-06-10"), [at("plain", 10, "major", "season")], ZONE)).toMatchObject({ effect: "petals", occasion: null });
  expect(resolveTheme(date("2027-06-10"), [{ ...at("off", 10, "major", "hearts"), enabled: false }], ZONE)).toMatchObject({ effect: "petals", occasion: null });
});

test("every day of ten years gets one answer; the only days without decoration are the three days of remembrance", () => {
  let day = date("2026-01-01");
  const calm = new Map<number, string[]>();
  while (day.year <= 2035) {
    const result = resolveTheme(day, OCCASIONS, ZONE);
    if (result.effect === null) calm.set(day.year, [...(calm.get(day.year) ?? []), result.occasion!]);
    day = addDays(day, 1);
  }
  for (let year = 2026; year <= 2035; year++) expect(calm.get(year), String(year)).toEqual(["mlk-day", "memorial-day", "veterans-day"]);
});

test("what day it is: the visitor's own date by default, or the date in a named zone, through daylight-saving changes and across New Year", () => {
  expect(SEASONAL_CONFIG.timeZone).toBeNull();
  const now = new Date();
  expect(todayFor(now, null)).toEqual(localToday(now));
  expect(todayFor(now, "Not/AZone")).toEqual(localToday(now));
  const inZone = (instant: string, zone: string) => formatIsoDate(todayFor(new Date(instant), zone));
  expect(inZone("2026-12-25T07:30:00Z", "America/Los_Angeles")).toBe("2026-12-24");
  expect(inZone("2026-12-25T07:30:00Z", "America/New_York")).toBe("2026-12-25");
  expect(inZone("2027-01-01T03:00:00Z", "America/New_York")).toBe("2026-12-31");
  expect(inZone("2027-01-01T03:00:00Z", "Asia/Tokyo")).toBe("2027-01-01");
  // The night the clocks go forward and the night they go back (US, 2026).
  expect(inZone("2026-03-08T07:59:59Z", "America/Los_Angeles")).toBe("2026-03-07");
  expect(inZone("2026-03-09T06:59:59Z", "America/Los_Angeles")).toBe("2026-03-08");
  expect(inZone("2026-11-01T06:59:59Z", "America/Los_Angeles")).toBe("2026-10-31");
  expect(inZone("2026-11-01T07:00:00Z", "America/Los_Angeles")).toBe("2026-11-01");
});

test("adding days never skips or repeats a date", () => {
  let day = date("2027-12-25");
  const seen = [formatIsoDate(day)];
  for (let i = 0; i < 800; i++) seen.push(formatIsoDate((day = addDays(day, 1))));
  expect(new Set(seen).size).toBe(801);
  expect(seen.slice().sort()).toEqual(seen);
});

test("the run-time switch: on unless it says off", () => {
  for (const [value, on] of [[undefined, true], ["", true], ["on", true], ["off", false], [" OFF ", false]] as const) expect(seasonalEffectsEnabled({ SEASONAL_EFFECTS: value }), String(value)).toBe(on);
});
