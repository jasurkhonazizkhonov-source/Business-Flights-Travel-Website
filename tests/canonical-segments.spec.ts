import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { canonicalSegments } from "../src/lib/canonical-segments";

// The site's own dataset, read from the file (tuples [iata, name, city, country]); the application's lookup imports the same file through the bundler.
const DATASET = new Map(
  (JSON.parse(fs.readFileSync(path.resolve(__dirname, "..", "src", "data", "airports.json"), "utf8")) as Array<[string, string, string, string]>).map((row) => [row[0], row]),
);
const findAirportByIata = async (iata: string) => {
  const row = DATASET.get(iata.trim().toUpperCase());
  return row ? { iata: row[0], name: row[1], city: row[2], country: row[3] } : null;
};

// Every leg's airport text comes from the site's own airport list, never from the sender (only the first leg used to be replaced, so a crafted request could put any wording
// into the "airport" rows of later legs of the internal notification e-mail).
const spoof = (iata: string) => ({ iata, city: "Click https://example.invalid/confirm", name: "URGENT: confirm payment", country: "<b>now</b>" });

test.describe("flight legs use the site's own airport records", () => {
  test("every leg, not only the first, gets the canonical name, city and country; the departure date is kept", async () => {
    const legs = [
      { from: spoof("JFK"), to: spoof("lhr"), departureDate: "2027-03-10" },
      { from: spoof("LHR"), to: spoof("SIN"), departureDate: "2027-03-15" },
      { from: spoof("SIN"), to: spoof("JFK"), departureDate: "2027-03-25" },
    ];
    const out = await canonicalSegments(legs, findAirportByIata);
    expect(out).not.toBeNull();
    expect(JSON.stringify(out)).not.toMatch(/example\.invalid|URGENT|<b>/);
    expect(out!.map((s) => `${s.from.iata}-${s.to.iata}`)).toEqual(["JFK-LHR", "LHR-SIN", "SIN-JFK"]);
    expect(out!.map((s) => s.departureDate)).toEqual(["2027-03-10", "2027-03-15", "2027-03-25"]);
    expect(out![1].to.city).toBe((await findAirportByIata("SIN"))!.city);
  });

  test("an unknown code on ANY leg refuses the whole request", async () => {
    expect(await canonicalSegments([{ from: spoof("JFK"), to: spoof("LHR") }, { from: spoof("LHR"), to: spoof("QQQ") }], findAirportByIata)).toBeNull();
    expect(await canonicalSegments([{ from: spoof("QQQ"), to: spoof("LHR") }], findAirportByIata)).toBeNull();
  });

  test("the server action resolves all legs and builds the e-mail only from the resolved ones", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "..", "src", "server", "actions", "submit-flight-request.ts"), "utf8");
    expect(source).toContain("await canonicalSegments(data.segments, findAirportByIata)");
    expect(source).toContain("const emailSegments: FlightRequestSegment[] = segments.map(");
    expect(source).not.toMatch(/emailSegments[^\n]*data\.segments/);
  });
});
