import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { singleLine } from "../src/lib/single-line";
import { foldForSearch } from "../src/lib/search-fold";
import { createFlightRequestSchema, type FlightRequestInput } from "../src/lib/validations/flight-request";
import { contactMessageSchema } from "../src/lib/validations/contact";
import { buildFlightRequestNotificationEmail } from "../src/lib/email/flight-request-notification";

// Pure (no server, no browser): what the server does to the one-line fields of a request sent straight to it, and how airport search compares text.

const NOW = new Date(Date.UTC(2026, 10, 15, 12));
const airport = (iata: string) => ({ iata, city: "City", name: "Airport", country: "Country" });
const request = (overrides: Partial<FlightRequestInput> = {}): FlightRequestInput => ({
  tripType: "ONE_WAY",
  segments: [{ from: airport("JFK"), to: airport("CDG"), departureDate: "2026-12-10" }],
  cabinClass: "BUSINESS",
  adults: 1,
  children: 0,
  infants: 0,
  firstName: "Jane",
  lastName: "Traveller",
  email: "jane@example.com",
  phone: "+14155709267",
  ...overrides,
});
const schema = createFlightRequestSchema(() => NOW);

// A name that tries to write rows of its own into the staff e-mail, with every kind of break plus a right-to-left override.
const FORGED = "Eve\r\nIP Address: 203.0.113.9\n\nSubmitted: yesterday\u2028x\u2029y\u0000z\u202Egnp.exe";

test("one-line fields lose line breaks, control characters and bidirectional overrides", () => {
  expect(singleLine("a\r\nb\tc\u0000d\u2028e\u2029f\u202Eg\u2066h")).toBe("a b c d e f g h");
  // Kept: ordinary text in any script, double spaces, the joiners some scripts need and the plain direction marks.
  for (const kept of ["Anne-Marie  O'Neil", "Zoë Müller", "محمد", "क\u200Dष", "می\u200Cخواهم", "a\u200Eb\u200Fc", "👩\u200D✈️"]) expect(singleLine(kept)).toBe(kept);
});

test("flight request: names and preferred airline are one line, in the stored data and in the e-mail", () => {
  const parsed = schema.parse(request({ firstName: FORGED, lastName: "Smith\nJones", preferredAirline: "Air\r\nFrance" }));
  for (const value of [parsed.firstName, parsed.lastName, parsed.preferredAirline!]) expect(value).not.toMatch(/[\r\n\u0000\u2028\u2029\u202E]/);
  expect(parsed.lastName).toBe("Smith Jones");
  expect(parsed.preferredAirline).toBe("Air France");
  const mail = buildFlightRequestNotificationEmail({ ...parsed, phoneE164: "+14155709267", flexibleDates: false, submittedAt: NOW });
  // No line of the plain-text part starts with the forged rows.
  expect(mail.text.split("\n").filter((line) => /^(IP Address|Submitted): (203|yesterday)/.test(line))).toEqual([]);
});

test("a name made only of such characters is a missing name; notes keep their line breaks", () => {
  const empty = schema.safeParse(request({ firstName: "\r\n\u0000\u202E" }));
  expect(empty.success).toBe(false);
  expect(empty.error!.issues.map((i) => i.path.join("."))).toContain("firstName");
  expect(schema.parse(request({ notes: "Window seat\nVegetarian meal" })).notes).toBe("Window seat\nVegetarian meal");
});

test("contact form: names are one line; the message keeps its line breaks", () => {
  const parsed = contactMessageSchema.parse({ firstName: "Eve\nSubmitted: now", lastName: "\u202Ekcin", email: "eve@example.com", phone: "+14155709267", subject: contactSubject(), message: "First line\nsecond line" });
  expect(parsed.firstName).toBe("Eve Submitted: now");
  expect(parsed.lastName).toBe("kcin");
  expect(parsed.message).toBe("First line\nsecond line");
});

function contactSubject() {
  return contactMessageSchema.shape.subject.options[0];
}

test("airport search compares without accents, and every major city can be typed on a plain keyboard", () => {
  expect(foldForSearch("São Paulo")).toBe("sao paulo");
  expect(foldForSearch("İstanbul Łódź Tromsø Straße")).toBe("istanbul lodz tromso strasse");
  const rows = JSON.parse(readFileSync(path.join(__dirname, "..", "src", "data", "airports.json"), "utf8")) as string[][];
  const finds = (typed: string, iata: string) => {
    const needle = foldForSearch(typed);
    const row = rows.find((r) => r[0] === iata)!;
    return foldForSearch(row[2]).includes(needle) || foldForSearch(row[1]).includes(needle);
  };
  for (const [typed, iata] of [["sao paulo", "GRU"], ["dusseldorf", "DUS"], ["malaga", "AGP"], ["reykjavik", "KEF"], ["zürich", "ZRH"], ["montreal", "YUL"], ["istanbul", "IST"]]) {
    expect(finds(typed, iata), `${typed} -> ${iata}`).toBe(true);
  }
});
