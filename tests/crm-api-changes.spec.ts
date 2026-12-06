import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { startStubCrm, type StubCrm } from "./support/stub-crm";
import { standaloneBuildPresent, startStandalone, type StandaloneServer } from "./support/standalone-server";
import { postFlightInquiry, putFlightInquiry } from "../src/lib/crm-api/client";
import { createRequestSigner } from "../src/lib/crm-api/visitor-context";

// A visitor CHANGES a flight request whose first answer was lost: the same submission key, different details. The website asks the CRM to change the request it may
// already hold (PUT .../flight-inquiries/{key}) instead of refusing or creating a second one. Everything here runs against the local stand-in CRM on loopback.

const KEY = "sentinel-api-key-" + "0123456789abcdef".repeat(3);
const INGEST = "sentinel-ingest-" + "fedcba9876543210".repeat(3);
const COMPANY = "test-company";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const futureDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const JFK = { iata: "JFK", city: "New York", country: "United States", name: "John F. Kennedy International Airport" };
const CDG = { iata: "CDG", city: "Paris", country: "France", name: "Paris Charles de Gaulle Airport" };
const body = (adults: number) => ({ firstName: "Zelda", lastName: "Quillfeather", phone: "+14155552671", email: "zelda.q@example.org", tripType: "ONE_WAY", departureAirportIata: "JFK", arrivalAirportIata: "CDG", departureDate: futureDate(30), cabinClass: "BUSINESS", adults, children: 0, infants: 0, datesFlexible: false });

test.describe("the client's change operation (putFlightInquiry)", () => {
  let crm: StubCrm;
  let older: StubCrm;
  test.beforeAll(async () => {
    crm = await startStubCrm({ apiKey: KEY, companyId: COMPANY, ingestSecret: INGEST, updates: true });
    older = await startStubCrm({ apiKey: KEY, companyId: COMPANY, ingestSecret: INGEST });
  });
  test.afterAll(async () => {
    await crm.close();
    await older.close();
  });
  test.beforeEach(() => {
    crm.reset();
    older.reset();
  });
  const options = (stub: StubCrm, key: string, payload: unknown) => ({ config: { baseUrl: stub.url, apiKey: KEY, companyId: COMPANY }, body: payload, idempotencyKey: key, sign: createRequestSigner(undefined, INGEST), sleep: async () => {}, timeoutMs: 2_000 });
  const first = async (stub: StubCrm, key: string) => expect((await postFlightInquiry(options(stub, key, body(1)))).status).toBe("created");
  const known = [sha(JSON.stringify(body(1)))];

  test("a change is signed as a PUT of that key, names the versions sent before, and is applied", async () => {
    const key = randomUUID();
    await first(crm, key);
    const outcome = await putFlightInquiry({ ...options(crm, key, body(2)), knownVersions: known });
    expect(outcome).toMatchObject({ status: "changed", outcome: "updated", attempts: 1 });
    const sent = crm.requests.at(-1)!;
    expect([sent.method, sent.path]).toEqual(["PUT", `/api/v1/website/flight-inquiries/${key}`]);
    expect(sent.headers["if-match"]).toBe(`"${known[0]}"`);
    expect(sent.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(sent.visitor?.state).toBe("verified");
    expect(crm.leadCount()).toBe(1);
  });

  test("a lead somebody is working on is only noted; a repeat is 'unchanged'; a version the CRM does not know is refused", async () => {
    const key = randomUUID();
    await first(crm, key);
    crm.markWorked(key);
    expect(await putFlightInquiry({ ...options(crm, key, body(2)), knownVersions: known })).toMatchObject({ status: "changed", outcome: "noted" });
    expect(await putFlightInquiry({ ...options(crm, key, body(2)), knownVersions: known })).toMatchObject({ status: "changed", outcome: "unchanged" });
    expect(await putFlightInquiry({ ...options(crm, key, body(3)), knownVersions: known })).toEqual({ status: "refused", httpStatus: 409, attempts: 1 });
    expect(crm.versionCount(key)).toBe(2);
  });

  test("an older CRM without the operation refuses it; nothing is retried", async () => {
    const key = randomUUID();
    await first(older, key);
    expect(await putFlightInquiry({ ...options(older, key, body(2)), knownVersions: known })).toEqual({ status: "refused", httpStatus: 405, attempts: 1 });
  });

  test("a lost reply is retried and answered 'unchanged', saying an answer was lost; a CRM that is down is unavailable", async () => {
    const key = randomUUID();
    await first(crm, key);
    crm.script("drop-after-store");
    expect(await putFlightInquiry({ ...options(crm, key, body(2)), knownVersions: known })).toMatchObject({ status: "changed", outcome: "unchanged", attempts: 2, earlierOutcomeUnknown: true });
    crm.script({ status: 503 }, { count: 3 });
    expect(await putFlightInquiry({ ...options(crm, key, body(4)), knownVersions: known })).toEqual({ status: "unavailable", httpStatus: 503, attempts: 3, outcomeUnknown: false });
  });
});

test.describe("the flight form's server action when a request is changed (production build)", () => {
  test.skip(!standaloneBuildPresent(), "needs a standalone build (NEXT_OUTPUT=standalone npm run build)");
  test.setTimeout(120_000);
  test.describe.configure({ mode: "serial" });
  // Each call is a request of its own (the server sends an identical request under the key it first went under: src/lib/submission-keys.ts).
  let requestNumber = 0;
  const input = (over: Record<string, unknown> = {}) => ({
    tripType: "ONE_WAY", segments: [{ from: JFK, to: CDG, departureDate: futureDate(30) }], cabinClass: "BUSINESS", adults: 1, children: 0, infants: 0, dateFlexibilityDays: 0, notes: `changes case ${++requestNumber}`,
    firstName: "Zelda", lastName: "Quillfeather", email: "zelda.q@example.org", phone: "+14155552671", website: "", renderedAt: Date.now() - 10_000, submissionId: randomUUID(), ...over,
  });
  let crm: StubCrm;
  let server: StandaloneServer;
  let ids: Record<string, string>;
  let ip = 10;
  test.beforeAll(async () => {
    crm = await startStubCrm({ apiKey: KEY, companyId: COMPANY, ingestSecret: INGEST, updates: true });
    server = await startStandalone({ label: "request changes e2e", port: 3290, env: { TRUSTED_PROXY: "cloudflare", CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_COMPANY_ID: COMPANY, LEAD_INGEST_SECRET: INGEST } });
    const manifest = JSON.parse(readFileSync(path.join(server.layout, ".next", "server", "server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName: string }> };
    ids = Object.fromEntries(Object.entries(manifest.node).map(([id, v]) => [v.exportedName, id]));
  });
  test.afterAll(async () => {
    await server?.stop();
    await crm?.close();
  });
  test.beforeEach(() => {
    server.assertAlive();
    crm.reset();
  });
  async function submit(value: unknown, from = `198.51.100.${ip++}`): Promise<string> {
    const res = await fetch(`${server.origin}/`, { method: "POST", headers: { "Next-Action": ids.submitFlightRequest, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", "CF-Connecting-IP": from }, body: JSON.stringify([value]) });
    expect(res.status).toBe(200);
    return res.text();
  }
  /** The CRM stores the request but none of the three answers arrives: the visitor sees an error. */
  async function lostFirstSend(value: ReturnType<typeof input>, from?: string) {
    crm.script("drop-after-store", { count: 3 });
    expect(await submit(value, from)).toMatch(/"ok":false/);
    expect(crm.leadCount()).toBe(1);
  }

  test("changed after a lost answer: the same request is updated, the visitor is told, and there is still one request", async () => {
    const one = input();
    await lostFirstSend(one);
    const text = await submit({ ...one, adults: 3, earlierAttempts: [one] });
    expect(text).toMatch(/"ok":true/);
    expect(text).toContain('"change":"updated"');
    expect(crm.requests.slice(-2).map((r) => [r.method, r.status])).toEqual([["POST", 409], ["PUT", 200]]);
    expect(crm.leadCount()).toBe(1);
    expect(crm.versionCount(one.submissionId)).toBe(2);
    // Changing it again: the form now sends both versions, and the latest is among them.
    const two = { ...one, adults: 3 };
    const again = await submit({ ...two, adults: 4, earlierAttempts: [one, two] });
    expect(again).toContain('"change":"updated"');
    expect(crm.versionCount(one.submissionId)).toBe(3);
  });

  test("a request somebody is working on: the visitor is told the change was passed on", async () => {
    const one = input();
    await lostFirstSend(one);
    crm.markWorked(one.submissionId);
    const text = await submit({ ...one, cabinClass: "FIRST", earlierAttempts: [one] });
    expect(text).toContain('"change":"noted"');
  });

  test("without the earlier version, with a made-up one, or with rubbish, nothing is changed and the visitor is asked to reload", async () => {
    const one = input();
    await lostFirstSend(one);
    for (const [name, earlierAttempts] of [
      ["none", undefined],
      ["not a list", "x"],
      ["rubbish", [{ x: 1 }, null, 7]],
      ["a version never sent", [{ ...one, adults: 9 }]],
      ["only the new version itself", [{ ...one, adults: 3 }]],
    ] as const) {
      const text = await submit({ ...one, adults: 3, earlierAttempts });
      expect(text, name).toMatch(/"ok":false/);
      expect(text, name).toContain("We've already received a request from this page");
    }
    expect(crm.versionCount(one.submissionId)).toBe(1);
    expect(crm.requests.filter((r) => r.method === "PUT")).toHaveLength(1); // only "a version never sent" reached the CRM as a change, and was refused
  });

  test("after a reload (a new key) the same request is recognised: after a lost answer, after a change, and a different one is a new request", async () => {
    const one = input();
    const home = "198.51.100.200";
    await lostFirstSend(one, home);
    const reloaded = { ...one, submissionId: randomUUID() };
    expect(await submit(reloaded, home)).toMatch(/"ok":true/);
    expect(crm.requests.at(-1)!.headers["idempotency-key"]).toBe(one.submissionId);
    expect(crm.requests.at(-1)!.status).toBe(200);
    expect(crm.leadCount()).toBe(1);
    // Changed on the reloaded page: the same visitor's new form is tied to the first key, so the change updates the same lead.
    expect(await submit({ ...reloaded, adults: 3, earlierAttempts: [reloaded] }, home)).toContain('"change":"updated"');
    expect(crm.leadCount()).toBe(1);
    // Reloaded again and the changed request sent once more: already the CRM's latest version, so a plain success.
    const again = await submit({ ...one, adults: 3, submissionId: randomUUID() }, home);
    expect(again).toMatch(/"ok":true/);
    expect(again).not.toContain('"change"');
    expect(crm.leadCount()).toBe(1);
    // Going back to the version from before the change after another reload is a request of its own, never silently dropped.
    expect(await submit({ ...one, submissionId: randomUUID() }, home)).toMatch(/"ok":true/);
    expect(crm.leadCount()).toBe(2);
    // Anything different is a new request.
    expect(await submit({ ...one, cabinClass: "FIRST", submissionId: randomUUID() }, home)).toMatch(/"ok":true/);
    expect(crm.leadCount()).toBe(3);
  });

  test("somebody else sending the identical request is told it is received, and cannot change the first sender's request", async () => {
    const one = input();
    await lostFirstSend(one, "198.51.100.201");
    const stranger = "203.0.113.77";
    const theirs = { ...one, submissionId: randomUUID() };
    expect(await submit(theirs, stranger)).toMatch(/"ok":true/);
    expect(crm.leadCount()).toBe(1);
    expect(await submit({ ...theirs, phone: "+14155552672", earlierAttempts: [theirs] }, stranger)).toMatch(/"ok":true/);
    expect(crm.versionCount(one.submissionId), "the first sender's request is as it was").toBe(1);
    expect(crm.leadCount(), "their changed request is one of its own").toBe(2);
    expect(crm.requests.filter((r) => r.method === "PUT")).toHaveLength(0);
  });

  test("the CRM down while changing: the ordinary error, nothing lost, and the next try succeeds", async () => {
    const one = input();
    await lostFirstSend(one);
    crm.script({ status: 503 }, { count: 3, path: `/api/v1/website/flight-inquiries/${one.submissionId}` });
    const down = await submit({ ...one, adults: 2, earlierAttempts: [one] });
    expect(down).toMatch(/something went wrong while submitting your request/);
    expect(down).not.toContain("by email"); // the outage e-mail is off
    expect(await submit({ ...one, adults: 2, earlierAttempts: [one] })).toContain('"change":"updated"');
  });
});
