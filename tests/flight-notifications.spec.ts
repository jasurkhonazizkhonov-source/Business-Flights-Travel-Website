import { test, expect } from "@playwright/test";
import { createFlightNotifier, type NotificationKind } from "../src/lib/flight-notifier";
import { createNotificationLedger, versionKey } from "../src/lib/notification-ledger";
import { buildFlightRequestNotificationEmail, type FlightRequestNotificationInput } from "../src/lib/email/flight-request-notification";

// When the team is e-mailed about a flight request: once per version, not lost when the CRM's first answer was lost, never for an ordinary repeat, and during an outage
// only if switched on. No mail server is involved: sending is a stand-in that records what would be sent.

function setup(options: { outage?: boolean; sendResult?: () => boolean | Promise<boolean>; outagePerHour?: number; now?: () => number } = {}) {
  const ledger = createNotificationLedger({ outagePerHour: options.outagePerHour, now: options.now });
  const sent: Array<NotificationKind | "new"> = [];
  const deferred: Array<Promise<unknown>> = [];
  const notifier = (version = "v1") =>
    createFlightNotifier({
      ledger,
      version,
      send: async (kind) => {
        const ok = await (options.sendResult ?? (() => true))();
        if (ok) sent.push(kind ?? "new");
        return ok;
      },
      defer: async (task) => {
        await task();
      },
      outageEmailEnabled: options.outage ?? false,
    });
  return { ledger, sent, deferred, notifier };
}

test.describe("which flight requests the team is e-mailed about", () => {
  test("a new request: once; an ordinary repeat: nothing more", async () => {
    const { notifier, sent } = setup();
    await notifier().accepted("created", false);
    await notifier().accepted("duplicate", false);
    await notifier().accepted("created", false);
    expect(sent).toEqual(["new"]);
  });

  test("a duplicate with no history of a lost answer sends nothing (an old repeat, or after a restart)", async () => {
    const { notifier, sent } = setup();
    await notifier().accepted("duplicate", false);
    expect(sent).toEqual([]);
  });

  test("the lost first answer: the automatic retry's 'duplicate' sends the e-mail, once", async () => {
    const { notifier, sent } = setup();
    await notifier().accepted("duplicate", true);
    await notifier().accepted("duplicate", true);
    expect(sent).toEqual(["new"]);
  });

  test("every attempt unanswered, then the visitor sends again: the 'duplicate' sends the e-mail, once; another version is unaffected", async () => {
    const { notifier, sent } = setup();
    await notifier("v1").unavailable(true);
    await notifier("v2").accepted("duplicate", false);
    expect(sent).toEqual([]);
    await notifier("v1").accepted("duplicate", false);
    await notifier("v1").accepted("duplicate", false);
    expect(sent).toEqual(["new"]);
  });

  test("a refusal that stored nothing (limited, not available) does not make a later duplicate send", async () => {
    const { notifier, sent } = setup();
    await notifier().unavailable(false);
    await notifier().accepted("duplicate", false);
    expect(sent).toEqual([]);
  });

  test("two requests for the same version at the same moment: one e-mail", async () => {
    const { notifier, sent } = setup({ sendResult: () => new Promise((r) => setTimeout(() => r(true), 20)) });
    await Promise.all([notifier().accepted("created", false), notifier().accepted("duplicate", true), notifier().accepted("duplicate", true)]);
    expect(sent).toEqual(["new"]);
  });

  test("a send that fails (or throws) can be tried again by a later repeat", async () => {
    let calls = 0;
    const { notifier, sent } = setup({
      sendResult: () => {
        calls++;
        if (calls === 1) return false;
        if (calls === 2) throw new Error("smtp down");
        return true;
      },
    });
    await notifier().accepted("duplicate", true);
    await notifier().accepted("duplicate", true);
    await notifier().accepted("duplicate", true);
    await notifier().accepted("duplicate", true);
    expect(calls).toBe(3);
    expect(sent).toEqual(["new"]);
  });

  test("an accepted change: one e-mail per version, saying which kind; a repeat of it only if its answer was lost", async () => {
    const { notifier, sent } = setup();
    await notifier("v2").changed("updated", false);
    await notifier("v2").changed("unchanged", false);
    await notifier("v3").changed("noted", false);
    await notifier("v4").changed("unchanged", false);
    expect(sent).toEqual(["updated", "noted"]);
    await notifier("v5").changed("unchanged", true);
    expect(sent).toEqual(["updated", "noted", "changed"]);
  });

  test("outage e-mail off (the default): nothing is sent and the visitor is told nothing about e-mail", async () => {
    const { notifier, sent } = setup();
    expect(await notifier().unavailable(true)).toBe(false);
    expect(sent).toEqual([]);
  });

  test("outage e-mail on: once per version, marked unconfirmed; the visitor may be told only when it was accepted", async () => {
    const { notifier, sent } = setup({ outage: true });
    expect(await notifier().unavailable(true)).toBe(true);
    expect(await notifier().unavailable(true)).toBe(true);
    expect(sent).toEqual(["unconfirmed"]);
    // The CRM comes back and holds it after all: the ordinary notification confirms it.
    await notifier().accepted("duplicate", false);
    expect(sent).toEqual(["unconfirmed", "new"]);

    const failing = setup({ outage: true, sendResult: () => false });
    expect(await failing.notifier().unavailable(true)).toBe(false);
    expect(failing.sent).toEqual([]);
  });

  test("outage e-mails are capped per hour and the cap frees up an hour later", async () => {
    let t = 1_000_000;
    const { notifier, sent } = setup({ outage: true, outagePerHour: 3, now: () => t });
    const results: boolean[] = [];
    for (let i = 0; i < 5; i++) results.push(await notifier(`x${i}`).unavailable(true));
    expect(results).toEqual([true, true, true, false, false]);
    expect(sent).toHaveLength(3);
    t += 60 * 60 * 1000 + 1;
    expect(await notifier("later").unavailable(true)).toBe(true);
  });

  test("the memory is a hash only, bounded in size and age", async () => {
    let t = 0;
    const ledger = createNotificationLedger({ maxEntries: 3, now: () => t });
    expect(versionKey("key-1", '{"email":"someone@example.org"}')).toMatch(/^[0-9a-f]{64}$/);
    expect(versionKey("key-1", "a")).not.toBe(versionKey("key-1", "b"));
    expect(versionKey("key-1", "a")).not.toBe(versionKey("key-2", "a"));
    for (const k of ["a", "b", "c", "d", "e"]) ledger.claimNotification(k);
    expect(ledger.size()).toBeLessThanOrEqual(3);
    expect(ledger.claimNotification("e")).toBe(false);
    t = 25 * 60 * 60 * 1000;
    expect(ledger.claimNotification("e")).toBe(true);
  });

  test("the e-mails say plainly what they are", () => {
    const input: FlightRequestNotificationInput = {
      firstName: "Zelda", lastName: "Q", email: "z@example.org", phoneE164: "+14155552671", tripType: "ONE_WAY", cabinClass: "BUSINESS", adults: 1, children: 0, infants: 0, flexibleDates: false,
      segments: [{ from: { iata: "JFK", city: "New York", country: "United States", name: "JFK" }, to: { iata: "CDG", city: "Paris", country: "France", name: "CDG" }, departureDate: "2027-03-01" }],
      submittedAt: new Date("2026-11-29T12:00:00Z"),
    };
    const plain = buildFlightRequestNotificationEmail(input);
    expect(plain.subject).toMatch(/^New Flight Request — JFK → CDG/);
    expect(plain.html).not.toContain("NOT CONFIRMED");
    for (const [kind, title, phrase] of [
      ["updated", "Changed Flight Request", "now shows these details"],
      ["noted", "Changed Flight Request", "was NOT changed"],
      ["changed", "Changed Flight Request", "Check the CRM lead and its notes"],
      ["unconfirmed", "NOT CONFIRMED IN CRM — Flight Request", "may NOT be in the CRM"],
    ] as const) {
      const mail = buildFlightRequestNotificationEmail({ ...input, kind });
      expect(mail.subject.startsWith(`${title} — JFK → CDG`), mail.subject).toBe(true);
      for (const body of [mail.html, mail.text]) expect(body, kind).toContain(phrase);
    }
  });
});
