import { test, expect, type Page } from "@playwright/test";
import { createFlightNotifier } from "../src/lib/flight-notifier";
import { createNotificationLedger } from "../src/lib/notification-ledger";
import { standaloneBuildPresent, startStandalone, type StandaloneServer } from "./support/standalone-server";
import { startStubCrm, type StubCrm } from "./support/stub-crm";

// The one advertising event of the website: `flight_request_submitted`, pushed into the Tag Manager data layer when the server confirms a flight request FOR THE FIRST TIME
// (src/lib/flight-notifier.ts decides, src/components/flight-form/FlightRequestForm.tsx pushes, src/lib/google-tag-events.ts builds it). Nothing here talks to Google: every
// request to a Google host is answered by the test, so this proves what the WEBSITE does (when the event is pushed and what it contains), not what a Google account does with it.
const KEY = "sentinel-api-key-" + "0123456789abcdef".repeat(3);
const COMPANY = "test-company";
const TEST_ID = "GTM-TEST1234";

// -------------------------------------------------------------------------------------------------------------------------------------------------------------------
test.describe("what counts as a first confirmation (the notifier's rules)", () => {
  const make = (version: string, ledger = createNotificationLedger()) => {
    const sent: string[] = [];
    const notifier = createFlightNotifier({ ledger, version, send: async (kind) => (sent.push(kind ?? "new"), true), defer: (task) => task().then(() => undefined), outageEmailEnabled: false });
    return { notifier, ledger, sent };
  };

  test("a new request is a first confirmation, once; the same version again is not", async () => {
    const { notifier } = make("v1");
    expect(await notifier.accepted("created", false)).toBe(true);
    expect(await notifier.accepted("created", false)).toBe(false);
  });

  test("a repeat the CRM answered 'duplicate' is NOT one, unless an earlier answer was lost; then it is, once", async () => {
    expect(await make("a").notifier.accepted("duplicate", false)).toBe(false);
    const lost = make("b");
    expect(await lost.notifier.accepted("duplicate", true)).toBe(true);
    expect(await lost.notifier.accepted("duplicate", true)).toBe(false);
    const ledger = createNotificationLedger();
    ledger.markUnanswered("c"); // an earlier call of this version got no usable answer
    expect(await make("c", ledger).notifier.accepted("duplicate", false)).toBe(true);
  });

  test("a change the CRM applied or noted is one, once; 'unchanged' only if its answer had been lost", async () => {
    expect(await make("u").notifier.changed("updated", false)).toBe(true);
    expect(await make("n").notifier.changed("noted", false)).toBe(true);
    const again = make("u2");
    expect(await again.notifier.changed("updated", false)).toBe(true);
    expect(await again.notifier.changed("updated", false)).toBe(false);
    expect(await make("x").notifier.changed("unchanged", false)).toBe(false);
    expect(await make("y").notifier.changed("unchanged", true)).toBe(true);
  });

  test("a failed e-mail that is tried again cannot make a second first confirmation; versions are independent", async () => {
    const ledger = createNotificationLedger();
    let fail = true;
    const notifier = createFlightNotifier({ ledger, version: "f", send: async () => !fail, defer: (task) => task().then(() => undefined), outageEmailEnabled: false });
    expect(await notifier.accepted("created", false)).toBe(true);
    fail = false;
    expect(await notifier.accepted("duplicate", true)).toBe(false); // the e-mail claim was given back and is tried again, the confirmation is not
    expect(await make("g", ledger).notifier.accepted("created", false)).toBe(true); // another version
  });
});

// -------------------------------------------------------------------------------------------------------------------------------------------------------------------
test.describe.configure({ mode: "serial" });
test.describe("the event in a real browser, on real production servers, with every Google request answered by the test", () => {
  test.skip(!standaloneBuildPresent(), "needs a standalone build (NEXT_OUTPUT=standalone npm run build)");
  test.setTimeout(240_000);
  let crm: StubCrm;
  let on: StandaloneServer;
  let off: StandaloneServer;
  let nextIp = 40;
  test.beforeAll(async () => {
    crm = await startStubCrm({ apiKey: KEY, companyId: COMPANY, updates: true });
    const env = { TRUSTED_PROXY: "cloudflare", CRM_API_URL: crm.url, CRM_API_KEY: KEY, CRM_COMPANY_ID: COMPANY };
    on = await startStandalone({ label: "conversion on", port: 3283, withStaticAssets: true, env: { ...env, GTM_CONTAINER_ID: TEST_ID } });
    off = await startStandalone({ label: "conversion off", port: 3284, withStaticAssets: true, env });
  });
  test.beforeEach(() => {
    on.assertAlive();
    off.assertAlive();
    crm.reset();
    crm.clearScripts();
  });
  test.afterAll(async () => {
    await on?.stop();
    await off?.stop();
    await crm?.close();
  });

  const GOOGLE_HOST = /(^|\.)(google|googletagmanager|googleadservices|doubleclick|googlesyndication|google-analytics)\.[a-z.]+$/;
  const CONSENT = (marketing: boolean, analytics = false) => JSON.stringify({ version: 1, decidedAt: "2026-12-01T00:00:00.000Z", preferences: { necessary: true, analytics, marketing } });

  /** A visitor with their own trusted address (per-visitor rate limits never interfere), the stored cookie choice, and Google answered locally. */
  async function visitor(browser: import("@playwright/test").Browser, origin: string, consent?: string) {
    const context = await browser.newContext({ extraHTTPHeaders: { "CF-Connecting-IP": `198.51.100.${nextIp++}` } });
    const page = await context.newPage();
    const googleRequests: string[] = [];
    if (consent) await page.addInitScript((c) => localStorage.setItem("bft-cookie-consent", c), consent);
    await page.route("**/api/visitor-hint", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    await page.route(
      (url) => url.origin !== origin && !/^(data|blob):/.test(url.href),
      (route) => {
        const url = new URL(route.request().url());
        if (!GOOGLE_HOST.test(url.hostname)) return route.abort();
        googleRequests.push(url.href);
        return route.fulfill({ contentType: "text/javascript", body: "/* stand-in container */" });
      },
    );
    return { context, page, googleRequests };
  }

  /** Every entry of the data layer, as plain data. null when there is no data layer at all. */
  const layer = (page: Page) =>
    page.evaluate((): unknown[] | null => {
      const l = (window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer;
      return l ? Array.from(l, (e): unknown => (Array.isArray(e) || (e && typeof (e as ArrayLike<unknown>).length === "number" && !("event" in (e as object))) ? Array.from(e as ArrayLike<unknown>) : e)) : null;
    });
  const events = async (page: Page) => ((await layer(page)) ?? []).filter((e): e is { event: string; source: string; transaction_id: string } => !!e && typeof e === "object" && !Array.isArray(e) && "event" in e);

  async function open(page: Page, origin: string, route: string) {
    await page.goto(`${origin}${route}`);
    await page.waitForLoadState("networkidle");
  }
  // Every test sends a request of its own: the website remembers an identical request for 30 minutes (src/lib/submission-keys.ts, on purpose), and this process outlives the stub's reset.
  let unique = 0;
  async function fillIn(page: Page, lastName = `Case${++unique}`) {
    await page.getByRole("button", { name: "One Way", exact: true }).click();
    const from = page.getByPlaceholder("City or airport code").first();
    await from.click();
    await from.fill("JFK");
    await page.getByRole("option").filter({ hasText: "JFK" }).first().click();
    const to = page.getByPlaceholder("City or airport code").nth(1);
    await to.click();
    await to.fill("CDG");
    await page.getByRole("option").filter({ hasText: "CDG" }).first().click();
    await page.getByText("Select date").first().click();
    await page.getByRole("grid").first().locator("button:not([disabled])").last().click();
    const form = page.locator("form").first();
    await form.getByLabel("First Name", { exact: true }).fill("Convert");
    await form.getByLabel("Last Name", { exact: true }).fill(lastName);
    await form.getByLabel("Email Address", { exact: true }).fill("convert.flight@example.invalid");
    await page.locator("#phone").fill("+1 415 555 0132");
    await page.waitForTimeout(3000); // the form's anti-bot minimum fill time
  }
  const submit = (page: Page) => page.getByRole("button", { name: "Get a Free Flight Quote" }).click();
  const received = (page: Page) => page.getByText("Your Flight Request Has Been Received");
  const loaderReady = (page: Page) => expect.poll(() => page.evaluate(() => Array.isArray((window as unknown as { dataLayer?: unknown }).dataLayer)), { timeout: 30_000 }).toBe(true);

  for (const [route, source] of [["/", "home_hero"], ["/flights", "flights_page"]] as const) {
    test(`${source}: a confirmed request pushes exactly one event with only the event name, the place and a random id`, async ({ browser }) => {
      const { context, page } = await visitor(browser, on.origin, CONSENT(true));
      try {
        await open(page, on.origin, route);
        await loaderReady(page);
        expect(await events(page), "nothing is pushed by opening the page").toEqual([]);
        await fillIn(page);
        await submit(page);
        await expect(received(page)).toBeVisible({ timeout: 30_000 });
        const pushed = await events(page);
        expect(pushed).toHaveLength(1);
        expect(Object.keys(pushed[0]).sort()).toEqual(["event", "source", "transaction_id"]);
        expect(pushed[0]).toMatchObject({ event: "flight_request_submitted", source });
        expect(pushed[0].transaction_id).toMatch(/^[0-9a-f-]{32,36}$/);
        expect(crm.leadCount()).toBe(1);
        // The id is nobody's identifier: not the submission key, not the lead, and nothing personal is anywhere in the data layer or in a request to Google.
        const sentKeys = crm.requests.map((r) => r.headers["idempotency-key"]).filter(Boolean);
        expect(sentKeys).not.toContain(pushed[0].transaction_id);
        const everything = JSON.stringify(await layer(page)) + "\n" + (await page.evaluate(() => document.cookie));
        expect(everything).not.toMatch(/convert|tester|example\.invalid|415|CDG|JFK/i);
        expect(everything).not.toContain(sentKeys[0] ?? "no-key");
      } finally {
        await context.close();
      }
    });
  }

  test("each confirmation gets its own random id", async ({ browser }) => {
    const ids: string[] = [];
    for (const lastName of ["Alpha", "Beta"]) {
      const { context, page } = await visitor(browser, on.origin, CONSENT(true));
      try {
        await open(page, on.origin, "/flights");
        await loaderReady(page);
        await fillIn(page, lastName);
        await submit(page);
        await expect(received(page)).toBeVisible({ timeout: 30_000 });
        ids.push((await events(page))[0].transaction_id);
      } finally {
        await context.close();
      }
    }
    expect(new Set(ids).size).toBe(2);
  });

  test("no event without marketing consent (none, rejected, analytics only): the request still succeeds and there is no data layer", async ({ browser }) => {
    for (const consent of [undefined, CONSENT(false), CONSENT(false, true)]) {
      const { context, page, googleRequests } = await visitor(browser, on.origin, consent);
      try {
        await open(page, on.origin, "/flights");
        await fillIn(page);
        await submit(page);
        await expect(received(page)).toBeVisible({ timeout: 30_000 });
        expect(await layer(page)).toBeNull();
        expect(googleRequests).toEqual([]);
      } finally {
        await context.close();
      }
    }
  });

  test("with no container configured there is no event and no data layer, even with marketing consent", async ({ browser }) => {
    const { context, page, googleRequests } = await visitor(browser, off.origin, CONSENT(true));
    try {
      await open(page, off.origin, "/flights");
      await fillIn(page);
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 30_000 });
      expect(await layer(page)).toBeNull();
      expect(googleRequests).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("consent withdrawn before the request: the tag had loaded, but the confirmation is not sent", async ({ browser }) => {
    const { context, page } = await visitor(browser, on.origin, CONSENT(true));
    try {
      await open(page, on.origin, "/flights");
      await loaderReady(page);
      await page.getByRole("button", { name: "Cookie Settings" }).first().click();
      const dialog = page.getByRole("dialog", { name: "Cookie Preferences" });
      await dialog.getByRole("switch", { name: "Marketing cookies" }).click();
      await dialog.getByRole("button", { name: "Save Preferences" }).click();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("bft-cookie-consent") ?? "{}").preferences)).toMatchObject({ marketing: false });
      await fillIn(page);
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 30_000 });
      expect(await events(page)).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("nothing on opening the page, on a validation failure, on a server failure or on a dropped connection; a later success pushes one", async ({ browser }) => {
    const { context, page } = await visitor(browser, on.origin, CONSENT(true));
    try {
      await open(page, on.origin, "/flights");
      await loaderReady(page);
      await submit(page); // an empty form: validation fails
      await expect(page.locator('[role="alert"], [aria-invalid="true"]').first()).toBeVisible();
      expect(await events(page)).toEqual([]);
      await fillIn(page);
      crm.script({ status: 500, body: { ok: false } }, { count: 3, path: "/api/v1/website/flight-inquiries" });
      await submit(page);
      await expect(page.locator('form div.bg-red-50[role="alert"]')).toBeVisible({ timeout: 30_000 });
      expect(await events(page)).toEqual([]);
      await page.route("**/*", (route) => (route.request().method() === "POST" && "next-action" in route.request().headers() ? route.abort("connectionreset") : route.continue()));
      await submit(page);
      await expect(page.locator('form div.bg-red-50[role="alert"]')).toBeVisible({ timeout: 30_000 });
      expect(await events(page)).toEqual([]);
      await page.unroute("**/*");
      crm.clearScripts();
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 30_000 });
      expect(await events(page)).toHaveLength(1);
      expect(crm.leadCount()).toBe(1);
    } finally {
      await context.close();
    }
  });

  test("a double click sends one request and one event", async ({ browser }) => {
    const { context, page } = await visitor(browser, on.origin, CONSENT(true));
    try {
      await open(page, on.origin, "/flights");
      await loaderReady(page);
      await fillIn(page);
      await page.getByRole("button", { name: "Get a Free Flight Quote" }).dblclick();
      await expect(received(page)).toBeVisible({ timeout: 30_000 });
      expect(await events(page)).toHaveLength(1);
      expect(crm.leadCount()).toBe(1);
    } finally {
      await context.close();
    }
  });

  test("a request the visitor was already shown as received, sent again after a reload (the CRM answers 'duplicate'): no second event", async ({ browser }) => {
    const { context, page } = await visitor(browser, on.origin, CONSENT(true));
    try {
      await open(page, on.origin, "/flights");
      await loaderReady(page);
      await fillIn(page, "Repeated");
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 30_000 });
      expect(await events(page)).toHaveLength(1);

      await page.reload(); // the page, its form and its data layer start again
      await page.waitForLoadState("networkidle");
      await loaderReady(page);
      expect(await events(page), "a reload does not replay the event").toEqual([]);
      await fillIn(page, "Repeated");
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 30_000 });
      expect(crm.leadCount(), "the same request is the same lead").toBe(1);
      expect(await events(page), "an already confirmed request is not counted again").toEqual([]);
    } finally {
      await context.close();
    }
  });

  test("the CRM stored the request but its answer was lost on the way to the website: the retry's confirmation is the first one - exactly one event", async ({ browser }) => {
    const { context, page } = await visitor(browser, on.origin, CONSENT(true));
    try {
      await open(page, on.origin, "/flights");
      await loaderReady(page);
      await fillIn(page);
      crm.script("drop-after-store", { count: 1, path: "/api/v1/website/flight-inquiries" });
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 40_000 });
      expect(crm.leadCount()).toBe(1);
      expect(await events(page)).toHaveLength(1);
    } finally {
      await context.close();
    }
  });

  test("an edit sent after every earlier answer was lost is applied to the existing lead: the visitor's first confirmation, one event, one lead", async ({ browser }) => {
    const { context, page } = await visitor(browser, on.origin, CONSENT(true));
    try {
      await open(page, on.origin, "/flights");
      await loaderReady(page);
      await fillIn(page, "FirstVersion");
      crm.script("drop-after-store", { count: 3, path: "/api/v1/website/flight-inquiries" }); // every attempt of the first send stores it and loses the answer
      await submit(page);
      await expect(page.locator('form div.bg-red-50[role="alert"]')).toBeVisible({ timeout: 60_000 });
      expect(await events(page)).toEqual([]);
      expect(crm.leadCount()).toBe(1);
      crm.clearScripts();
      await page.locator("form").first().getByLabel("Last Name", { exact: true }).fill("SecondVersion");
      await submit(page);
      await expect(received(page)).toBeVisible({ timeout: 40_000 });
      expect(crm.leadCount(), "the edit changed the lead, it did not create another").toBe(1);
      expect(await events(page)).toHaveLength(1);
    } finally {
      await context.close();
    }
  });
});
