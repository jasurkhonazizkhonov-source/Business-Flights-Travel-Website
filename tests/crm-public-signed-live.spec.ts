import { test, expect } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { signRequestV2, VISITOR_CONTEXT_HEADER, VISITOR_SIGNATURE_HEADER, type SignedContextPayload } from "../src/lib/crm-api/visitor-context";

// OPT-IN: signing of the contact form and the newsletter against a REAL, NON-PRODUCTION Compass Tools CRM (same variables as crm-signed-live.spec.ts). It proves the
// CRM refuses unsigned, altered, replayed, stale, misaddressed and wrong-secret requests on the two public routes too, and that a repeated contact message is one
// message. It creates a few records (names PUBLIC-CHECK, @example.test addresses). It never prints a key, a secret, a signature or a body.
const url = process.env.CRM_CONTRACT_URL?.trim().replace(/\/+$/, "");
const secret = process.env.CRM_CONTRACT_SECRET?.trim();
const companyId = process.env.CRM_CONTRACT_COMPANY_ID?.trim();
const configured = !!url && !!secret && !!companyId;
const CONTACT = "/api/public/contact-inquiry";
const SUBSCRIBE = "/api/public/subscribe";

let counter = 0;
const unique = () => `${Date.now()}-${++counter}`;
const contactBody = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ companyId, firstName: "Public", lastName: "PUBLIC-CHECK", email: `public-check-${unique()}@example.test`, phone: "+14155550134", subject: "GENERAL_INQUIRY", message: "A signed test message.", ...over });
const subscribeBody = () => JSON.stringify({ companyId, email: `public-news-${unique()}@example.test`, source: "website" });

function sign(path: string, body: string, over: { ts?: number; secret?: string; company?: string; path?: string } = {}) {
  const payload: SignedContextPayload = { v: 2, ts: over.ts ?? Math.floor(Date.now() / 1000), nonce: randomBytes(16).toString("base64url"), ip: `203.0.113.${20 + (counter % 200)}` };
  const s = signRequestV2({ secret: over.secret ?? secret!, method: "POST", path: over.path ?? path, companyId: over.company ?? companyId!, body, payload });
  return { [VISITOR_CONTEXT_HEADER]: s.context, [VISITOR_SIGNATURE_HEADER]: s.signature };
}
async function post(path: string, body: string, headers: Record<string, string>) {
  const res = await fetch(`${url}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body, redirect: "error" });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; duplicate?: boolean };
  return { status: res.status, ok: json.ok, duplicate: json.duplicate };
}

test.describe.configure({ mode: "serial" });
test.describe("contact form and newsletter signing against a real CRM (opt-in)", () => {
  test.skip(!configured, "set CRM_CONTRACT_URL, CRM_CONTRACT_SECRET and CRM_CONTRACT_COMPANY_ID to run this against a non-production CRM");

  test("refuses a non-loopback target unless it is confirmed as a non-production CRM", () => {
    expect(["127.0.0.1", "localhost", "::1", "[::1]"].includes(new URL(url!).hostname) || process.env.CRM_CONTRACT_ALLOW_REMOTE === "staging").toBe(true);
  });

  for (const [name, path, body] of [["contact form", CONTACT, () => contactBody()], ["newsletter", SUBSCRIBE, subscribeBody]] as const) {
    test(`${name}: a signed request is accepted; unsigned, altered, replayed, stale, misaddressed and wrong-secret requests are refused`, async () => {
      const good = body();
      const headers = sign(path, good);
      expect((await post(path, good, headers)).status).toBeLessThan(300);
      expect((await post(path, good, headers)).status, "replay").toBe(401);
      expect((await post(path, body(), {})).status, "unsigned").toBe(401);
      const original = body();
      const altered = original.replace("@example.test", "@example.org");
      expect(altered).not.toBe(original);
      expect((await post(path, altered, sign(path, original))).status, "body altered after signing").toBe(401);
      for (const [why, over] of [["wrong secret", { secret: "x".repeat(40) }], ["stale", { ts: Math.floor(Date.now() / 1000) - 600 }], ["future", { ts: Math.floor(Date.now() / 1000) + 600 }], ["another company", { company: "someone-else" }], ["signed for the other route", { path: path === CONTACT ? SUBSCRIBE : CONTACT }]] as const) {
        const b = body();
        expect((await post(path, b, sign(path, b, over))).status, why).toBe(401);
      }
    });
  }

  test("contact form: the same submission sent again is one message; the same key with a different message is refused", async () => {
    const submissionId = randomUUID();
    const first = contactBody({ submissionId });
    expect((await post(CONTACT, first, sign(CONTACT, first))).status).toBeLessThan(300);
    const again = await post(CONTACT, first, sign(CONTACT, first));
    expect(again.status).toBeLessThan(300);
    expect(again.duplicate).toBe(true);
    const changed = first.replace("A signed test message.", "A different message.");
    expect((await post(CONTACT, changed, sign(CONTACT, changed))).status).toBe(409);
  });
});
