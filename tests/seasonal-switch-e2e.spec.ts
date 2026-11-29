import { test, expect } from "@playwright/test";
import { standaloneBuildPresent, startStandalone, type StandaloneServer } from "./support/standalone-server";

// The run-time switch on a real production server: SEASONAL_EFFECTS=off removes the decoration and its footer control, and nothing else.

test.describe.configure({ mode: "serial" });
test.describe("SEASONAL_EFFECTS", () => {
  test.skip(!standaloneBuildPresent(), "needs a standalone build (NEXT_OUTPUT=standalone npm run build)");
  test.setTimeout(180_000);
  let on: StandaloneServer;
  let off: StandaloneServer;
  test.beforeAll(async () => {
    on = await startStandalone({ label: "seasonal on", port: 3279, withStaticAssets: true, env: {} });
    off = await startStandalone({ label: "seasonal off", port: 3280, withStaticAssets: true, env: { SEASONAL_EFFECTS: "off" } });
  });
  test.afterAll(async () => {
    await on?.stop();
    await off?.stop();
  });

  test("off: no control in the footer; the rest of the page is the same", async () => {
    const [a, b] = await Promise.all([on, off].map((s) => fetch(`${s.origin}/about`).then((r) => r.text())));
    expect(a).toContain("Pause seasonal effects");
    expect(b).not.toContain("seasonal effects");
    const text = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ").replace(/Pause seasonal effects/g, "").replace(/\s+/g, " ").trim();
    expect(text(b)).toBe(text(a));
  });

  test("off: the decoration never appears; on: it does", async ({ page }) => {
    for (const [server, count] of [[off, 0], [on, 1]] as const) {
      server.assertAlive();
      await page.clock.setFixedTime(new Date("2027-10-15T12:00:00"));
      await page.goto(`${server.origin}/about`);
      await page.waitForLoadState("networkidle");
      if (count === 0) await page.waitForTimeout(6000);
      await expect(page.locator("[data-seasonal-layer]")).toHaveCount(count, { timeout: 20_000 });
    }
  });

  test("the server-rendered page carries no decoration markup (nothing for a search engine to see)", async () => {
    const html = await fetch(`${on.origin}/`).then((r) => r.text());
    expect(html).not.toMatch(/data-seasonal-layer|bft-season/);
  });
});
