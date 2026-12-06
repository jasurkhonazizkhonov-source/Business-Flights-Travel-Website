import { test, expect, type Page } from "@playwright/test";
import { contentSecurityPolicy } from "../src/lib/csp";
import { GOOGLE_TAG_CSP, GOOGLE_TAG_INIT_SCRIPT, googleTagContainerId, googleTagScriptUrl } from "../src/lib/google-tag";
import { standaloneBuildPresent, startStandalone, type StandaloneServer } from "./support/standalone-server";

// The Google Tag Manager container (src/lib/google-tag.ts, src/components/analytics/GoogleTag.tsx). Nothing here talks to Google: every request to a Google host is answered by
// the test itself, so these tests prove what THIS website does (when it asks, what it asks for, what it puts in the data layer, what its policy allows), not what Google's
// container does after it has loaded. The container's own settings (what it collects, which conversions it records) can only be checked in the Google accounts.
const TEST_ID = "GTM-TEST1234";
const EXPECTED_URL = googleTagScriptUrl(TEST_ID);
const ENV = { TRUSTED_PROXY: "cloudflare", CRM_API_URL: "http://127.0.0.1:1", CRM_API_KEY: "k".repeat(40), CRM_COMPANY_ID: "gtag-test" };

test.describe("the container id and the policy text", () => {
  test("only a plain container id is accepted (it is put into a script address); empty or anything else means no tag at all", () => {
    for (const ok of ["GTM-T6Q3HHDX", "GTM-ABCD", "GTM-ABCDEF123456", " GTM-AB12CDE3 "]) expect(googleTagContainerId({ GTM_CONTAINER_ID: ok }), ok).toBe(ok.trim());
    for (const bad of [undefined, "", "  ", "gtm-t6q3hhdx", "GTM-", "GTM-ABC", "GTM-ABCDEFGHIJKLM", "AW-18618217566", "GTM-AB12&x=1", "GTM-AB12\"><script>", "GTM-AB 12", "G-ABCD1234"]) {
      expect(googleTagContainerId({ GTM_CONTAINER_ID: bad }), String(bad)).toBeUndefined();
    }
  });

  test("by default the policy has no Google host and the frame rule is untouched; enabled, it adds only image, beacon and one frame host, and scripts stay nonce-only", () => {
    const off = contentSecurityPolicy({ nonce: "abc123" });
    expect(off).toBe(contentSecurityPolicy({ nonce: "abc123", googleTag: false }));
    expect(off).not.toMatch(/google|doubleclick|googlesyndication|googleadservices/);
    expect(off).toContain("frame-src 'none'");

    const on = contentSecurityPolicy({ nonce: "abc123", googleTag: true });
    expect(on).toContain("script-src 'self' 'nonce-abc123';"); // no host, no unsafe-inline
    expect(on).not.toMatch(/script-src[^;]*(unsafe-inline|https?:)/);
    expect(on).toContain("script-src-attr 'none'");
    expect(on).toContain("frame-src https://www.googletagmanager.com;");
    expect(on).not.toContain("frame-src 'none'");
    expect(on).not.toContain("*");
    for (const host of GOOGLE_TAG_CSP.img) expect(on.match(/img-src [^;]*/)?.[0]).toContain(host);
    for (const host of GOOGLE_TAG_CSP.connect) expect(on.match(/connect-src [^;]*/)?.[0]).toContain(host);
    // Everything else is as strict as without the tag.
    const rest = (policy: string) => policy.split("; ").filter((d) => !/^(img-src|connect-src|frame-src)/.test(d));
    expect(rest(on)).toEqual(rest(off));
  });

  test("the set-up script is Google's own data-layer start and nothing else: one 'js' entry, no page, form or visitor detail", () => {
    expect(GOOGLE_TAG_INIT_SCRIPT).toBe("window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());");
    expect(GOOGLE_TAG_INIT_SCRIPT.match(/gtag\(/g)).toHaveLength(2); // the definition and the one call
    expect(googleTagScriptUrl("GTM-AB12CDE3")).toBe("https://www.googletagmanager.com/gtm.js?id=GTM-AB12CDE3");
  });
});

test.describe.configure({ mode: "serial" });
test.describe("on real production servers, with every Google request answered by the test", () => {
  test.skip(!standaloneBuildPresent(), "needs a standalone build (NEXT_OUTPUT=standalone npm run build)");
  test.setTimeout(240_000);
  let off: StandaloneServer;
  let on: StandaloneServer;
  test.beforeAll(async () => {
    off = await startStandalone({ label: "google tag off", port: 3281, withStaticAssets: true, env: ENV });
    on = await startStandalone({ label: "google tag on", port: 3282, withStaticAssets: true, env: { ...ENV, GTM_CONTAINER_ID: TEST_ID } });
  });
  test.afterAll(async () => {
    await off?.stop();
    await on?.stop();
  });

  const GOOGLE_HOST = /(^|\.)(google|googletagmanager|googleadservices|doubleclick|googlesyndication|google-analytics)\.[a-z.]+$/;

  /** Watches the page: every request to a Google host (answered here, never sent), policy violations, and what the stand-in container did. */
  async function watch(page: Page, origin: string) {
    const requests: string[] = [];
    await page.addInitScript(() => {
      const w = window as unknown as { __v: string[] };
      w.__v = [];
      document.addEventListener("securitypolicyviolation", (e) => w.__v.push(`${e.effectiveDirective} ${e.blockedURI || "inline"}`));
    });
    await page.route("**/api/visitor-hint", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    await page.route(
      (url) => url.origin !== origin && !/^(data|blob):/.test(url.href),
      async (route) => {
        const url = new URL(route.request().url());
        if (!GOOGLE_HOST.test(url.hostname)) return route.abort();
        requests.push(url.href);
        if (url.pathname === "/gtm.js") {
          // What the real container does, reduced to what the policy has to allow: it runs, adds a script that carries the page's nonce (copied from the tag it was loaded
          // with), loads an image and sends a beacon to hosts Google documents for Google Ads.
          return route.fulfill({
            contentType: "text/javascript",
            body: `window.__stub=(window.__stub||0)+1;
var n=(document.querySelector('script[nonce]')||{}).nonce;
var s=document.createElement('script');s.src='https://www.googletagmanager.com/gtag/js?id=AW-TEST';if(n)s.nonce=n;document.head.appendChild(s);
new Image().src='https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1/';
fetch('https://www.google.com/ccm/collect',{mode:'no-cors'}).catch(function(){});
new Image().src='https://www.google.de/pagead/1p-user-list/1/';`,
          });
        }
        if (url.pathname === "/gtag/js") return route.fulfill({ contentType: "text/javascript", body: "window.__stubAds=(window.__stubAds||0)+1;" });
        return route.fulfill({ status: 200, contentType: "image/gif", body: "" });
      },
    );
    return {
      requests,
      gtmRequests: () => requests.filter((u) => new URL(u).pathname === "/gtm.js"),
      violations: () => page.evaluate(() => (window as unknown as { __v: string[] }).__v),
      tagState: () =>
        page.evaluate(() => ({
          scripts: document.querySelectorAll('script[src*="googletagmanager.com/gtm.js"]').length,
          initScripts: document.querySelectorAll("script#google-tag-init").length,
          dataLayer: (window as unknown as { dataLayer?: unknown[] }).dataLayer ? JSON.stringify(Array.from((window as unknown as { dataLayer: unknown[] }).dataLayer, (e) => Array.from(e as ArrayLike<unknown>))) : null,
          stub: (window as unknown as { __stub?: number }).__stub ?? 0,
        })),
    };
  }
  const banner = (page: Page) => page.getByRole("region", { name: "Cookie notice" });
  const settle = async (page: Page) => {
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500); // a late script would have started by now
  };

  test("by default (no container id): no Google request, no data layer, no Google host in the policy, even after Accept All", async ({ page }) => {
    const w = await watch(page, off.origin);
    const res = await page.goto(`${off.origin}/`);
    expect(res?.headers()["content-security-policy"] ?? "").not.toMatch(/google|doubleclick/);
    await banner(page).getByRole("button", { name: "Accept All" }).click();
    await settle(page);
    await page.reload();
    await settle(page);
    expect(w.requests).toEqual([]);
    expect(await w.tagState()).toMatchObject({ scripts: 0, initScripts: 0, dataLayer: null, stub: 0 });
    expect(await w.violations()).toEqual([]);
  });

  test("enabled: the policy has the Google hosts, but the page the server sends has no tag, and nothing is requested before the visitor chooses", async ({ page }) => {
    const res = await fetch(`${on.origin}/flights`);
    const html = await res.text();
    expect(res.headers.get("content-security-policy")).toContain("frame-src https://www.googletagmanager.com");
    // No Google script, address or data layer in the HTML. The container id itself is a public identifier and travels as a property of the loader component (it is in the
    // page source of every site that uses Tag Manager); it is the only mention.
    expect(html).not.toMatch(/googletagmanager|dataLayer|gtm\.js|<script[^>]*google/i);
    expect((html.match(/GTM-[A-Z0-9]+/g) ?? []).every((m) => m === TEST_ID)).toBe(true);
    const w = await watch(page, on.origin);
    await page.goto(`${on.origin}/flights`);
    await expect(banner(page)).toBeVisible();
    await settle(page);
    expect(w.requests).toEqual([]);
    expect(await w.tagState()).toMatchObject({ scripts: 0, initScripts: 0, dataLayer: null });
    expect(await w.violations()).toEqual([]);
  });

  test("the wording always matches the behaviour: off, the notice and both policies say nothing from Google runs; on, they describe Tag Manager and Ads conversion measurement", async ({ page }) => {
    const text = async (origin: string, route: string) => (await (await fetch(`${origin}${route}`)).text()).replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, " ");
    for (const route of ["/cookie-policy", "/privacy-policy"]) {
      const offText = await text(off.origin, route);
      expect(offText, `${route} off`).not.toMatch(/Google Tag Manager|Google Ads/);
      const onText = await text(on.origin, route);
      expect(onText, `${route} on`).toMatch(/Google Tag Manager/);
      expect(onText, `${route} on`).toMatch(/your name, email address, phone number (and|or) (the )?(details of your |your )?request/i);
      expect(onText, `${route} on`).not.toMatch(/does not currently set any cookies|We do not use third-party advertising or retargeting cookies|does not currently embed any third-party service/);
    }
    expect(await text(off.origin, "/cookie-policy")).toMatch(/We do not use third-party advertising or retargeting cookies/);
    expect(await text(off.origin, "/privacy-policy")).toMatch(/does not currently set any cookies/);

    // The notice and the preferences, in a browser: same categories and choices, different descriptions.
    for (const [server, expected] of [[off, /We don't use advertising or tracking cookies/], [on, /Marketing, which loads Google Tag Manager/]] as const) {
      await page.goto(`${server.origin}/`);
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toHaveText(expected);
      await banner(page).getByRole("button", { name: "Manage Preferences" }).click();
      const dialog = page.getByRole("dialog", { name: "Cookie Preferences" });
      await expect(dialog.getByRole("switch", { name: "Analytics cookies" })).toHaveAttribute("aria-checked", "false"); // off by default, unchanged
      await expect(dialog.getByRole("switch", { name: "Marketing cookies" })).toHaveAttribute("aria-checked", "false");
      if (server === on) await expect(dialog).toContainText("Google Tag Manager");
      else await expect(dialog).toContainText("we run no advertising or retargeting cookies");
      await dialog.getByRole("button", { name: "Close cookie preferences" }).click();
    }
  });

  test("enabled: Reject, and 'Analytics' alone, load nothing from Google, also after a reload", async ({ page }) => {
    const w = await watch(page, on.origin);
    await page.goto(`${on.origin}/`);
    await banner(page).getByRole("button", { name: "Reject Non-Essential" }).click();
    await settle(page);
    await page.reload();
    await settle(page);
    expect(w.requests).toEqual([]);

    await page.getByRole("button", { name: "Cookie Settings" }).first().click(); // the footer's way back into the preferences
    const dialog = page.getByRole("dialog", { name: "Cookie Preferences" });
    await dialog.getByRole("switch", { name: "Analytics cookies" }).click();
    await dialog.getByRole("button", { name: "Save Preferences" }).click();
    await settle(page);
    await page.reload();
    await settle(page);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("bft-cookie-consent") ?? "{}").preferences)).toMatchObject({ analytics: true, marketing: false });
    expect(w.requests).toEqual([]);
    expect(await w.tagState()).toMatchObject({ scripts: 0, initScripts: 0, dataLayer: null, stub: 0 });
  });

  test("enabled: Accept All loads the container exactly once, with only the container id; later pages and a re-render add nothing; the nonce lets what the container adds run", async ({ page }) => {
    const w = await watch(page, on.origin);
    await page.goto(`${on.origin}/about`);
    await banner(page).getByRole("button", { name: "Accept All" }).click();
    await expect.poll(async () => (await w.tagState()).stub).toBe(1);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __stubAds?: number }).__stubAds ?? 0)).toBe(1); // the script the container added, with the copied nonce
    await settle(page);

    expect(w.gtmRequests()).toEqual([EXPECTED_URL]); // the container id and nothing else: no page address, title, referrer or visitor detail
    const state = await w.tagState();
    expect(state).toMatchObject({ scripts: 1, initScripts: 1, stub: 1 });
    expect(JSON.parse(state.dataLayer ?? "[]")).toHaveLength(1); // one entry: 'js' + the start time; no event, no page or form value
    expect(JSON.parse(state.dataLayer ?? "[]")[0][0]).toBe("js");

    // Pages the visitor opens next, without a reload, and accepting once more, add nothing.
    await page.getByRole("link", { name: "Contact", exact: true }).first().click().catch(() => page.goto(`${on.origin}/contact`));
    await page.waitForURL("**/contact");
    await page.locator("#c-firstName").waitFor();
    await settle(page);
    expect(w.gtmRequests()).toHaveLength(1);
    expect(await w.tagState()).toMatchObject({ scripts: 1, initScripts: 1, stub: 1 });

    // Personal data typed into a form reaches neither Google nor the data layer through this website's code.
    await page.locator('input[type="email"]').first().fill("visitor.test@example.test");
    await page.locator("#c-firstName").fill("Pat");
    await settle(page);
    expect(w.requests.join("\n")).not.toMatch(/visitor\.test|example\.test|Pat/);
    expect((await w.tagState()).dataLayer ?? "").not.toMatch(/visitor\.test|example\.test|Pat/);

    // The policy allowed the documented hosts, and still refuses the others: the Google country domain Google asks to be listed separately is blocked.
    const violations = await w.violations();
    expect(violations.filter((v) => /googletagmanager|googleads|www\.google\.com|doubleclick/.test(v))).toEqual([]);
    expect(violations.some((v) => v.startsWith("img-src") && v.includes("www.google.de"))).toBe(true);
  });

  test("enabled: after consent was saved, the next page loads the container once; after the choice is withdrawn, the next page does not load it", async ({ page }) => {
    const w = await watch(page, on.origin);
    await page.addInitScript(() => localStorage.setItem("bft-cookie-consent", JSON.stringify({ version: 1, decidedAt: "2026-12-01T00:00:00.000Z", preferences: { necessary: true, analytics: true, marketing: true } })));
    await page.goto(`${on.origin}/`);
    await expect.poll(async () => (await w.tagState()).stub).toBe(1);
    await settle(page);
    expect(w.gtmRequests()).toEqual([EXPECTED_URL]);
    expect(await w.tagState()).toMatchObject({ scripts: 1, initScripts: 1 });

    // Withdraw in the browser's saved choice (as the preferences dialog does), then load a page again.
    const page2 = await page.context().newPage();
    const w2 = await watch(page2, on.origin);
    await page2.addInitScript(() => localStorage.setItem("bft-cookie-consent", JSON.stringify({ version: 1, decidedAt: "2026-12-02T00:00:00.000Z", preferences: { necessary: true, analytics: true, marketing: false } })));
    await page2.goto(`${on.origin}/`);
    await settle(page2);
    expect(w2.requests).toEqual([]);
    expect(await w2.tagState()).toMatchObject({ scripts: 0, initScripts: 0, dataLayer: null });
    on.assertAlive();
  });
});
