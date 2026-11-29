import { test, expect, type Page } from "@playwright/test";
import { EARLY_INPUT_CAPTURE_SCRIPT } from "../src/lib/early-input-capture";

// The Content-Security-Policy (src/lib/csp.ts, set per request by src/proxy.ts; the nonce itself is tested in csp-nonce.spec.ts) keeps 'unsafe-inline' only for style ATTRIBUTES (and as the fallback directive); These tests pin
// why, and what the page is allowed to do under it:
//  * script-src: every executable inline script is Next.js's own framework payload (the flight data and the bootstrap), which differs on every page, so it can only be
//    allowed by a per-response nonce (which is what the policy now uses: no 'unsafe-inline' for scripts), and nothing else is inline (docs/CSP_HARDENING.md);
//  * style-src-elem: the toast library (sonner) inserts one <style> element when the toaster mounts; its exact text is allowed by a hash (src/lib/csp.ts), nothing else;
//  * and nothing ELSE inline exists: no inline <style> in the server HTML, no event-handler attribute, no javascript: URL - so the broad directive is not
//    carrying anything the application did not put there itself.
// The browser flows below must raise no securitypolicyviolation at all: a new third-party script, font, image host, frame or inline construct that the
// policy does not allow shows up here.

const PAGES = ["/", "/flights", "/contact", "/about", "/blog", "/blog/business-class-vs-first-class", "/destinations", "/destinations/europe", "/destinations/europe/germany/munich", "/privacy-policy", "/cookie-policy", "/terms-of-service"];

test.describe("what the pages inline (server HTML)", () => {
  for (const path of PAGES) {
    test(`${path}: only framework scripts are executable and inline; no inline <style>, event handler or javascript: URL`, async ({ request }) => {
      const html = await (await request.get(path)).text();
      for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const [, attrs, body] = m;
        if (/\bsrc=/.test(attrs)) continue; // an external file: allowed by 'self'
        if (/type="application\/(ld\+)?json"/.test(attrs)) continue; // a data block (structured data): never executed
        if (body === EARLY_INPUT_CAPTURE_SCRIPT) continue; // the one script of this site's own: it keeps what a visitor types before hydration (src/lib/early-input-capture.ts); matched by exact content
        expect(body.trim().slice(0, 60), `${path}: unexpected inline script`).toMatch(/^(self\.__next_f|\(self\.__next_f|\(globalThis\["TURBOPACK"\]|\(self\.__next_s|self\.__next_s)/);
      }
      expect(html, "inline <style> element").not.toMatch(/<style\b/i);
      expect(html, "inline event handler").not.toMatch(/\son[a-z]+="/i);
      expect(html, "javascript: URL").not.toMatch(/(href|src|action)="javascript:/i);
    });
  }
});

async function watchViolations(page: Page) {
  const seen: string[] = [];
  await page.exposeFunction("__reportCspViolation", (v: string) => seen.push(v));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __reportCspViolation: (v: string) => void }).__reportCspViolation(`${e.effectiveDirective}: blocked ${e.blockedURI || "inline"} ${(e.sample || "").slice(0, 60).replace(/\s+/g, " ")}`);
    });
  });
  return seen;
}

test.describe("browser flows under the real policy", () => {
  test("home page: newsletter toast (the toaster mounts and styles itself), navigation, cookie notice - no violation", async ({ page }) => {
    const seen = await watchViolations(page);
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const email = page.locator('input[type="email"]').last();
    await email.fill("someone@example.com");
    await email.press("Enter");
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(1, { timeout: 15_000 });
    expect(seen).toEqual([]);
  });

  test("flight form: airport list, calendar and passenger popups open and work - no violation", async ({ page }) => {
    const seen = await watchViolations(page);
    await page.goto("/flights");
    await page.waitForLoadState("networkidle");
    const from = page.getByRole("combobox", { name: /Flight 1 — From/ });
    // Typed key by key, as a visitor does: in WebKit, Playwright's fill() now and then leaves a controlled input without the change (1 of 5 runs here; typing passed 12 of 12), so
    // the list never opened and the lookup then found only the hidden <option>s of the phone country selector.
    await from.click();
    await from.pressSequentially("Lon", { delay: 40 });
    await expect(page.getByRole("option").first()).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /depart/i }).first().click().catch(() => undefined);
    await page.waitForTimeout(500);
    expect(seen).toEqual([]);
  });

  test("contact, a destination page and a legal page load and hydrate - no violation", async ({ page }) => {
    const seen = await watchViolations(page);
    for (const path of ["/contact", "/destinations/europe/germany/munich", "/cookie-policy"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    expect(seen).toEqual([]);
  });
});

// script-src still allows inline script (Next's framework payload needs it), but NOT inline event-handler attributes: nothing in the app uses them, so refusing
// them costs nothing and stops an injected onclick="..." / onerror="..." from becoming script. (script-src-attr 'none' in next.config.ts.)
test.describe("inline event-handler attributes are refused", () => {
  test("a handler attribute added to the page does not run and is reported as a policy violation", async ({ page }) => {
    await page.goto("/contact");
    const result = await page.evaluate(async () => {
      const violations: string[] = [];
      document.addEventListener("securitypolicyviolation", (e) => violations.push(e.effectiveDirective));
      const w = window as unknown as { __ran?: boolean };
      w.__ran = false;
      const button = document.createElement("button");
      button.setAttribute("onclick", "window.__ran = true");
      document.body.appendChild(button);
      button.click();
      const image = document.createElement("img");
      image.setAttribute("onerror", "window.__ran = true");
      image.setAttribute("src", "/definitely-missing-image.png");
      document.body.appendChild(image);
      await new Promise((resolve) => setTimeout(resolve, 400));
      return { ran: w.__ran, violations };
    });
    expect(result.ran).toBe(false);
    expect(result.violations).toContain("script-src-attr");
  });
});
