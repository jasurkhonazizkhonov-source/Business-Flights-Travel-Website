import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { standaloneBuildPresent, startStandalone, type StandaloneServer } from "./support/standalone-server";

// OPT-IN: a request changed after a lost answer, end to end against a REAL, NON-PRODUCTION Compass Tools CRM that has the change operation (same variables as
// crm-signed-live.spec.ts). A small local relay sits between the website and the CRM and can lose the CRM's answers AFTER the CRM has done the work.
// It creates a few leads (names CHANGE-CHECK, @example.test addresses) and prints their submission keys so they can be found in the CRM's database.
const url = process.env.CRM_CONTRACT_URL?.trim().replace(/\/+$/, "");
const key = process.env.CRM_CONTRACT_KEY?.trim();
const secret = process.env.CRM_CONTRACT_SECRET?.trim();
const companyId = process.env.CRM_CONTRACT_COMPANY_ID?.trim();
const configured = !!url && !!key && !!secret && !!companyId;

const futureDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const JFK = { iata: "JFK", city: "New York", country: "United States", name: "John F. Kennedy International Airport" };
const CDG = { iata: "CDG", city: "Paris", country: "France", name: "Paris Charles de Gaulle Airport" };

test.describe.configure({ mode: "serial" });
test.describe("changing a request against a real CRM (opt-in)", () => {
  test.skip(!configured || !standaloneBuildPresent(), "needs CRM_CONTRACT_URL/KEY/SECRET/COMPANY_ID for a non-production CRM and a standalone build");
  test.setTimeout(180_000);

  let relay: http.Server;
  let loseAnswers = 0;
  const seen: Array<{ method: string; path: string; status: number }> = [];
  let server: StandaloneServer;
  let action = "";

  test.beforeAll(async () => {
    test.setTimeout(150_000);
    expect(["127.0.0.1", "localhost"].includes(new URL(url!).hostname) || process.env.CRM_CONTRACT_ALLOW_REMOTE === "staging").toBe(true);
    relay = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", async () => {
        const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "connection", "content-length"].includes(k))) as Record<string, string>;
        const answer = await fetch(`${url}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: "manual" });
        const text = await answer.text();
        seen.push({ method: req.method ?? "", path: req.url ?? "", status: answer.status });
        if (loseAnswers > 0) {
          loseAnswers -= 1;
          return void req.socket.destroy();
        }
        res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/json" });
        res.end(text);
      });
    });
    await new Promise<void>((resolve) => relay.listen(3293, "127.0.0.1", resolve));
    server = await startStandalone({ label: "change live", port: 3292, env: { TRUSTED_PROXY: "cloudflare", CRM_API_URL: "http://127.0.0.1:3293", CRM_API_KEY: key!, LEAD_INGEST_SECRET: secret!, CRM_COMPANY_ID: companyId! } });
    const manifest = JSON.parse(readFileSync(path.join(server.layout, ".next", "server", "server-reference-manifest.json"), "utf8")) as { node: Record<string, { exportedName: string }> };
    action = Object.entries(manifest.node).find(([, v]) => v.exportedName === "submitFlightRequest")![0];
  });
  test.afterAll(async () => {
    await server?.stop();
    relay?.closeAllConnections();
    relay?.close();
  });

  let ip = 140;
  async function submit(value: unknown, from = `203.0.113.${ip++}`) {
    const res = await fetch(`${server.origin}/`, { method: "POST", headers: { "Next-Action": action, "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", "CF-Connecting-IP": from }, body: JSON.stringify([value]) });
    expect(res.status).toBe(200);
    return res.text();
  }

  test("a reloaded page (a new submission key) sending the same request is answered by the real CRM as one lead, also after a change", async () => {
    const first = {
      tripType: "ONE_WAY", segments: [{ from: JFK, to: CDG, departureDate: futureDate(50) }], cabinClass: "BUSINESS", adults: 1, children: 0, infants: 0, dateFlexibilityDays: 1,
      firstName: "Reload", lastName: "RELOAD-CHECK", email: `reload-check-${Date.now()}@example.test`, phone: "+14155550136", website: "", renderedAt: Date.now() - 10_000, submissionId: randomUUID(),
    };
    // The CRM stores it; no answer gets back.
    loseAnswers = 3;
    seen.length = 0;
    const home = "203.0.113.139";
    expect(await submit(first, home)).toMatch(/"ok":false/);
    seen.length = 0;
    const reloaded = { ...first, submissionId: randomUUID() };
    expect(await submit(reloaded, home)).toMatch(/"ok":true/);
    expect(seen.map((s) => [s.method, s.status])).toEqual([["POST", 200]]); // the CRM answers "duplicate"
    expect(await submit({ ...reloaded, adults: 2, earlierAttempts: [reloaded] }, home)).toContain('"change":"updated"');
    // Reloaded once more, the changed request again: already the CRM's latest version.
    seen.length = 0;
    expect(await submit({ ...first, adults: 2, submissionId: randomUUID() }, home)).toMatch(/"ok":true/);
    expect(seen.map((s) => [s.method, s.status])).toEqual([["POST", 409], ["PUT", 200]]);
    console.log(`[change-live] reload check key ${first.submissionId}`);
  });

  test("every answer to the first send is lost; the changed resend updates that one lead; sending it again changes nothing", async () => {
    const submissionId = randomUUID();
    const first = {
      tripType: "ONE_WAY", segments: [{ from: JFK, to: CDG, departureDate: futureDate(40) }], cabinClass: "BUSINESS", adults: 1, children: 0, infants: 0, dateFlexibilityDays: 1,
      firstName: "Change", lastName: "CHANGE-CHECK", email: `change-check-${Date.now()}@example.test`, phone: "+14155550135", website: "", renderedAt: Date.now() - 10_000, submissionId,
    };
    loseAnswers = 3;
    seen.length = 0;
    expect(await submit(first)).toMatch(/"ok":false/);
    expect(seen.map((s) => [s.method, s.status])).toEqual([["POST", 201], ["POST", 200], ["POST", 200]]);

    seen.length = 0;
    const changed = { ...first, adults: 3, cabinClass: "FIRST" };
    const text = await submit({ ...changed, earlierAttempts: [first] });
    expect(text).toMatch(/"ok":true/);
    expect(text).toContain('"change":"updated"');
    expect(seen.map((s) => [s.method, s.status])).toEqual([["POST", 409], ["PUT", 200]]);

    seen.length = 0;
    const again = await submit({ ...changed, earlierAttempts: [first] });
    expect(again).toMatch(/"ok":true/);
    expect(seen.map((s) => [s.method, s.status])).toEqual([["POST", 409], ["PUT", 200]]);

    seen.length = 0;
    const blind = await submit({ ...changed, adults: 5 });
    expect(blind, "without the earlier versions nothing is changed").toContain("We've already received a request from this page");
    expect(server.logs()).not.toContain(key!);
    expect(server.logs()).not.toContain(secret!);
    console.log(`[change-live] submission key ${submissionId}`);
  });
});
