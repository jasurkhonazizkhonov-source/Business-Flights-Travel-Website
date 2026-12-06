import { test, expect } from "@playwright/test";

// Phones download card photographs at quality 55 (about a fifth smaller, no visible difference at that size); every other screen at 75. Only the browser's CHOICE of
// source is examined: the image bytes are replaced by a placeholder, so no external image host is needed.

const PAGES = ["/", "/destinations", "/destinations/europe/france/paris", "/blog"];
const CASES = [
  { name: "a phone", width: 390, height: 844, scale: 3, quality: "55" },
  { name: "the widest phone", width: 639, height: 900, scale: 2, quality: "55" },
  { name: "a tablet", width: 640, height: 960, scale: 2, quality: "75" },
  { name: "a desktop", width: 1440, height: 900, scale: 1, quality: "75" },
];

test.describe("card photographs ask for the quality that fits the screen", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "Desktop Chrome", "sets its own screen sizes, so once is enough");
  });

  for (const screen of CASES) {
    test(`${screen.name} (${screen.width}px): quality ${screen.quality}`, async ({ browser }) => {
      test.setTimeout(90_000);
      const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: screen.scale, reducedMotion: "reduce" });
      await context.route("**/_next/image**", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>' }));
      const page = await context.newPage();
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "load" });
        await page.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((img) => img.setAttribute("loading", "eager")));
        await expect.poll(() => page.evaluate(() => [...document.images].filter((i) => i.srcset && !i.currentSrc).length), { message: path }).toBe(0);
        const cards = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLImageElement>("a[href^='/destinations/'] picture img, a[href^='/blog/'] picture img")].map((img) => ({
            alt: img.alt,
            quality: new URL(img.currentSrc, location.href).searchParams.get("q"),
            filled: getComputedStyle(img).position === "absolute" && img.clientWidth > 0,
          })),
        );
        expect(cards.length, path).toBeGreaterThan(0);
        for (const card of cards) expect(card, `${path} "${card.alt}"`).toMatchObject({ quality: screen.quality, filled: true });
      }
      await context.close();
    });
  }

  test("the first destination photographs are fetched early, and no photograph is fetched twice on a phone", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
    const requested: string[] = [];
    await context.route("**/_next/image**", (route) => {
      const url = new URL(route.request().url());
      requested.push(`${url.searchParams.get("url")}`);
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>' });
    });
    const page = await context.newPage();
    await page.goto("/destinations", { waitUntil: "load" });
    await page.waitForTimeout(1500);
    const first = await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>("picture img")].slice(0, 4).map((i) => [i.getAttribute("loading"), i.getAttribute("fetchpriority")]));
    expect(first).toEqual(Array.from({ length: 4 }, () => ["eager", "high"]));
    expect(new Set(requested).size, "each photograph once, at one quality").toBe(requested.length);
    await context.close();
  });
});
