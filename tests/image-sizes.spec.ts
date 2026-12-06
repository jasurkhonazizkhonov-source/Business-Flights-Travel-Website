import { test, expect } from "@playwright/test";

// The `sizes` hint of a photograph tells the browser how wide it will be drawn, and so which source it downloads. Past 1280 px the page column stops growing, so a hint
// in `vw` keeps growing while the photograph does not: large screens then download far more than they show. This pins both directions, on the real layout: no source is
// narrower than the pixels it is drawn at (up to the 1400 px the originals offer), and none is more than one size step larger than needed.
// The image bytes are replaced by a placeholder: only the browser's CHOICE of source is examined, so no external image host is needed.

const STEPS = [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
const SCREENS = [
  { width: 1280, height: 800, scale: 1 },
  { width: 1920, height: 1080, scale: 1 },
  { width: 2560, height: 1440, scale: 1 },
  { width: 1440, height: 900, scale: 2 },
];
const PAGES = ["/", "/about", "/how-it-works", "/blog", "/blog/business-class-airport-lounge-guide", "/destinations", "/destinations/europe/france/paris"];

test.describe("photographs ask for a source that fits the size they are drawn at", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "Desktop Chrome", "sets its own screen sizes, so once is enough");
  });

  for (const screen of SCREENS) {
    test(`at ${screen.width}px, ${screen.scale}x`, async ({ browser }) => {
      test.setTimeout(90_000);
      const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, deviceScaleFactor: screen.scale, reducedMotion: "reduce" });
      await context.route("**/_next/image**", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"/>' }));
      const page = await context.newPage();
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "load" });
        // Lazy photographs pick a source only when they come near the screen.
        await page.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((img) => img.setAttribute("loading", "eager")));
        await expect.poll(() => page.evaluate(() => [...document.images].filter((i) => i.srcset && !i.currentSrc).length), { message: path }).toBe(0);
        const photos = await page.evaluate(() =>
          [...document.images]
            .filter((img) => img.currentSrc.includes("images.unsplash.com"))
            .map((img) => ({
              alt: img.alt || "(decorative)",
              sizes: img.sizes,
              chosen: Number(new URL(img.currentSrc, location.href).searchParams.get("w")),
              // The frame, not the image box: a hover zoom or an entrance animation must not change the measurement.
              // (Card photographs sit in a <picture>, which has no box of its own: the frame is around it.)
              drawn: ((img.closest("picture") ?? img).parentElement as HTMLElement).offsetWidth,
            }))
            .filter((p) => p.drawn > 0),
        );
        expect(photos.length, path).toBeGreaterThan(0);
        for (const photo of photos) {
          const needed = photo.drawn * screen.scale;
          const label = `${path} "${photo.alt}" drawn ${photo.drawn}px, chose ${photo.chosen}, sizes ${photo.sizes}`;
          expect(photo.chosen, `too small: ${label}`).toBeGreaterThanOrEqual(Math.min(needed, 1400) - 1);
          // The smallest offered step that covers the need, then at most one more (room for the hover zoom).
          const fits = STEPS.findIndex((step) => step >= needed);
          expect(photo.chosen, `much larger than shown: ${label}`).toBeLessThanOrEqual(STEPS[Math.min(fits + 1, STEPS.length - 1)]);
        }
      }
      await context.close();
    });
  }
});
