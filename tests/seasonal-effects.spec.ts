import { test, expect, type Page } from "@playwright/test";

// The seasonal and holiday decoration in a real browser against the running site: which effect a date shows, that it stays out of everything's way (text,
// forms, buttons, pointer, keyboard, screen readers, layout), that it can be stopped, and that it is absent when the visitor asks for reduced motion.
// The browser's date is set per test; nothing on the site is switched for it. The dates and rules themselves are pinned in seasonal-calendar.spec.ts.

const EFFECT_DATES: Array<[string, string]> = [
  ["petals", "2027-04-10"], ["sunlight", "2027-07-20"], ["leaves", "2027-10-15"], ["snow", "2027-01-25"], ["sparkles", "2027-01-01"],
  ["hearts", "2027-02-14"], ["shamrocks", "2027-03-17"], ["eggs", "2027-03-28"], ["earth", "2027-04-22"], ["blossoms", "2027-05-09"],
  ["patriotic", "2027-07-04"], ["paper-planes", "2027-08-19"], ["halloween", "2027-10-31"], ["harvest", "2027-11-25"], ["festive", "2027-12-24"],
];

const layer = (page: Page) => page.locator("[data-seasonal-layer]");
const toggle = (page: Page) => page.locator("footer").getByRole("button", { name: /seasonal effects/i });

async function open(page: Page, path: string, day: string) {
  await page.clock.setFixedTime(new Date(`${day}T12:00:00`)); // only the date: timers keep running
  await page.route("**/api/visitor-hint", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.goto(path);
}

/** The decoration's code has arrived (its stylesheet is in the page), whether or not it shows anything. */
const decorationLoaded = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => rule.cssText.includes(".bft-season")); } catch { return false; } })), { timeout: 20_000 })
    .toBe(true);

function watchProblems(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  return problems;
}

test.describe("which decoration a date shows", () => {
  for (const [effect, day] of EFFECT_DATES) {
    test(`${day}: ${effect}`, async ({ page }) => {
      const problems = watchProblems(page);
      await open(page, "/about", day);
      await expect(layer(page)).toHaveAttribute("data-effect", effect, { timeout: 20_000 });
      await expect(layer(page)).toHaveCount(1);
      await expect(layer(page)).toHaveAttribute("aria-hidden", "true");
      const state = await layer(page).evaluate((el) => ({
        position: getComputedStyle(el).position,
        pointer: getComputedStyle(el).pointerEvents,
        z: Number(getComputedStyle(el).zIndex),
        items: [...el.querySelectorAll(".bft-season__item")].filter((item) => getComputedStyle(item).display !== "none").length,
        focusable: el.querySelectorAll("a, button, input, select, textarea, [tabindex]").length,
        animations: el.getAnimations({ subtree: true }).length,
        // only transform and opacity may move: anything else would make the browser lay the page out again on every frame
        animated: [...new Set(el.getAnimations({ subtree: true }).flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k))))].filter((k) => !["offset", "computedOffset", "easing", "composite"].includes(k)).sort(),
        width: window.innerWidth,
      }));
      expect(state.position).toBe("fixed");
      expect(state.pointer).toBe("none");
      expect(state.z).toBeLessThan(30);
      expect(state.items, "four a side on a desktop, two on a small tablet, one on a phone").toBe(state.width >= 1024 ? 8 : state.width >= 640 ? 4 : 2);
      expect(state.focusable).toBe(0);
      expect(state.animations).toBeGreaterThan(0);
      expect(state.animated).toEqual(["opacity", "transform"].filter((k) => state.animated.includes(k)));
      expect(problems).toEqual([]);
    });
  }

  for (const [name, day] of [["Martin Luther King Jr. Day", "2027-01-18"], ["Memorial Day", "2027-05-31"], ["Veterans Day", "2027-11-11"]]) {
    test(`${day} (${name}): nothing is shown`, async ({ page }) => {
      await open(page, "/about", day);
      await decorationLoaded(page);
      await expect(layer(page)).toHaveCount(0);
    });
  }

  test("a production build ignores the development preview parameter", async ({ page }) => {
    await open(page, "/about?season-preview=hearts", "2027-10-15");
    await expect(layer(page)).toHaveAttribute("data-effect", "leaves", { timeout: 20_000 });
  });

  test("a page left open over midnight moves on when it is looked at again", async ({ page }) => {
    await open(page, "/about", "2027-10-31");
    await expect(layer(page)).toHaveAttribute("data-effect", "halloween", { timeout: 20_000 });
    await page.clock.setFixedTime(new Date("2027-11-01T00:05:00"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    // First the old effect fades away (still one element), then the new one is there.
    await expect(layer(page)).toHaveClass(/bft-season--leaving/);
    await expect(layer(page)).toHaveCount(1);
    await expect(layer(page)).toHaveAttribute("data-effect", "leaves", { timeout: 5_000 });
    await expect(layer(page)).not.toHaveClass(/bft-season--leaving/);
    await expect(layer(page)).toHaveCount(1);
  });
});

// Each visitor's OWN date decides (the flight form's calendar works the same way): one instant, different places, different answers.
test.describe("the visitor's own date", () => {
  for (const { timezoneId, instant, effect, local } of [
    // 05:00 UTC on 1 November 2027
    { timezoneId: "America/Los_Angeles", instant: "2027-11-01T05:00:00Z", effect: "halloween", local: "31 Oct, 22:00" },
    { timezoneId: "Pacific/Honolulu", instant: "2027-11-01T05:00:00Z", effect: "halloween", local: "31 Oct, 19:00" },
    { timezoneId: "America/New_York", instant: "2027-11-01T05:00:00Z", effect: "leaves", local: "1 Nov, 01:00" },
    { timezoneId: "Asia/Tokyo", instant: "2027-11-01T05:00:00Z", effect: "leaves", local: "1 Nov, 14:00" },
    // The New Year decoration runs to the end of the visitor's own 2 January: already over in New York, still on in Chicago.
    { timezoneId: "America/New_York", instant: "2027-01-03T05:30:00Z", effect: "snow", local: "3 Jan, 00:30" },
    { timezoneId: "America/Chicago", instant: "2027-01-03T05:30:00Z", effect: "sparkles", local: "2 Jan, 23:30" },
    // Independence Day weekend starts on 2 July local time
    { timezoneId: "America/Denver", instant: "2027-07-02T05:30:00Z", effect: "sunlight", local: "1 Jul, 23:30" },
    { timezoneId: "America/New_York", instant: "2027-07-02T05:30:00Z", effect: "patriotic", local: "2 Jul, 01:30" },
    { timezoneId: "Australia/Sydney", instant: "2027-12-31T14:30:00Z", effect: "sparkles", local: "1 Jan, 01:30" },
    // The 2027 September equinox is 06:02 UTC on the 23rd: still the evening of the 22nd in Los Angeles, where autumn therefore begins on the 22nd.
    { timezoneId: "America/Los_Angeles", instant: "2027-09-22T12:00:00Z", effect: "leaves", local: "22 Sep, 05:00" },
    { timezoneId: "Europe/London", instant: "2027-09-22T12:00:00Z", effect: "sunlight", local: "22 Sep, 13:00" },
  ]) {
    test(`${timezoneId}, ${local} local: ${effect}`, async ({ browser, baseURL, viewport }) => {
      const context = await browser.newContext({ baseURL, viewport, timezoneId });
      const page = await context.newPage();
      await page.clock.setFixedTime(new Date(instant));
      await page.goto("/about");
      await expect(layer(page)).toHaveAttribute("data-effect", effect, { timeout: 20_000 });
      await context.close();
    });
  }

  for (const { name, start, effects, timezoneId } of [
    { name: "into 1 November", start: "2027-10-31T23:50:00-07:00", effects: ["halloween", "leaves"], timezoneId: "America/Los_Angeles" },
    { name: "into New Year's Eve", start: "2027-12-29T23:50:00-05:00", effects: ["snow", "sparkles"], timezoneId: "America/New_York" },
    { name: "through the night the clocks go back", start: "2027-11-06T23:50:00-07:00", effects: ["leaves", "leaves"], timezoneId: "America/Los_Angeles" },
    { name: "into the first day of summer", start: "2027-06-20T23:50:00-04:00", effects: ["petals", "sunlight"], timezoneId: "America/New_York" },
  ]) {
    test(`a page left open ${name} changes by itself, without being touched`, async ({ browser, baseURL, viewport }) => {
      const context = await browser.newContext({ baseURL, viewport, timezoneId });
      const page = await context.newPage();
      await page.clock.install({ time: new Date(start) });
      await page.goto("/about");
      await expect
        .poll(async () => {
          await page.clock.runFor(1000);
          return layer(page).count();
        }, { timeout: 30_000 })
        .toBe(1);
      await expect(layer(page)).toHaveAttribute("data-effect", effects[0]);
      await page.clock.fastForward("30:00");
      await page.clock.runFor(3000); // the old effect fades out before the new one arrives
      await expect(layer(page)).toHaveAttribute("data-effect", effects[1]);
      await expect(layer(page)).toHaveCount(1);
      await context.close();
    });
  }
});

test.describe("it stays out of the way", () => {
  // The widest set of pieces cannot leave its strip (each strip clips), so it is the strips that must not reach any text or control.
  // A photograph as wide as the window is a backdrop, like a section's colour: pieces may pass over its edge. Every other picture, all text and every control count.
  for (const path of ["/", "/flights", "/contact", "/about", "/how-it-works", "/business-class", "/destinations", "/destinations/europe", "/destinations/europe/france/paris", "/destinations/europe/albania/tirana", "/blog", "/blog/business-class-vs-first-class", "/privacy-policy", "/this-page-does-not-exist"]) {
    test(`${path}: no text, picture or control lies under either edge strip`, async ({ page }) => {
      await open(page, path, "2027-10-15");
      await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
      const covered = await page.evaluate(async () => {
        const strips = [...document.querySelectorAll(".bft-season__edge")].map((e) => e.getBoundingClientRect());
        const found = new Set<string>();
        const above = (el: Element) => !!el.closest("[data-seasonal-layer], header, aside[aria-label='Call us'], [aria-label='Cookie notice']"); // drawn over the decoration
        const hidden = (el: Element) => {
          if (el.closest("[inert], [aria-hidden='true'].hidden, .sr-only")) return true;
          const style = getComputedStyle(el);
          return style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0;
        };
        // Only the part of it that can be seen: text cut off by a card (truncated names) ends where the card cuts it.
        const check = (rect: DOMRect, element: Element, label: string) => {
          let { left, right } = rect;
          for (let box: Element | null = element; box && box !== document.body; box = box.parentElement) {
            if (getComputedStyle(box).overflowX === "visible") continue;
            const clip = box.getBoundingClientRect();
            left = Math.max(left, clip.left);
            right = Math.min(right, clip.right);
          }
          if (right - left < 2 || rect.height < 2 || rect.bottom <= 0 || rect.top >= window.innerHeight) return;
          for (const s of strips) if (Math.min(right, s.right) - Math.max(left, s.left) > 1) found.add(label);
        };
        const step = Math.max(200, Math.floor(window.innerHeight * 0.8));
        for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
          window.scrollTo(0, y);
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement!;
            if (!node.textContent!.trim() || parent.closest("script, style, noscript") || above(parent) || hidden(parent)) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) check(rect, parent, `text "${node.textContent!.trim().slice(0, 40)}"`);
          }
          for (const el of document.querySelectorAll("a, button, input, select, textarea, [role='button'], img:not([alt=''])")) {
            if (above(el) || hidden(el) || (el.tagName === "IMG" && el.getBoundingClientRect().width >= window.innerWidth * 0.98)) continue;
            check(el.getBoundingClientRect(), el, `${el.tagName} ${(el.getAttribute("aria-label") || el.getAttribute("alt") || el.textContent || el.id || "").trim().slice(0, 40)}`);
          }
        }
        return [...found];
      });
      expect(covered).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  test("clicks go through it, and Tab never lands in it", async ({ page }) => {
    await open(page, "/flights", "2027-10-15");
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    const through = await page.evaluate(() => {
      const item = [...document.querySelectorAll(".bft-season__item")].find((i) => { const r = i.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight && getComputedStyle(i).display !== "none"; });
      if (!item) return true; // none in view at this instant
      const r = item.getBoundingClientRect();
      return !document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("[data-seasonal-layer]");
    });
    expect(through).toBe(true);
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("[data-seasonal-layer]"))).toBe(false);
    }
  });

  test("its arrival moves nothing on the page", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "layout-shift entries are reported by Chromium only");
    await page.addInitScript(() => {
      (window as unknown as { __shifts: number[] }).__shifts = [];
      new PerformanceObserver((list) => { for (const e of list.getEntries()) (window as unknown as { __shifts: number[] }).__shifts.push(e.startTime); }).observe({ type: "layout-shift", buffered: true });
    });
    await open(page, "/about", "2027-10-15");
    const before = await page.evaluate(() => performance.now());
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    await page.waitForTimeout(2500);
    const arrived = await page.evaluate((from) => (window as unknown as { __shifts: number[] }).__shifts.filter((t) => t > Math.max(from, 1500)).length, before);
    expect(arrived).toBe(0);
  });

  test("moving between pages keeps exactly one decoration", async ({ page }) => {
    await open(page, "/about", "2027-10-15");
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    for (const path of ["/privacy-policy", "/contact", "/blog", "/about"]) {
      await page.locator(`footer a[href='${path}']`).first().click();
      await page.waitForURL(`**${path}`);
      await expect(layer(page)).toHaveCount(1);
      await expect(page.locator(".bft-season__item")).toHaveCount(8);
    }
  });

  test("it is not printed", async ({ page }) => {
    await open(page, "/about", "2027-10-15");
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    await page.emulateMedia({ media: "print" });
    await expect(layer(page)).toBeHidden();
  });
});

test.describe("stopping it", () => {
  test("the footer control pauses and resumes it, across pages; a reload starts afresh and nothing is stored", async ({ page, context }) => {
    await open(page, "/about", "2027-10-15");
    await page.getByRole("button", { name: /Reject Non-Essential/i }).click({ timeout: 20_000 });
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    const stored = () => page.evaluate(() => JSON.stringify([Object.keys(localStorage), Object.keys(sessionStorage), document.cookie]));
    const before = await stored();
    await toggle(page).click();
    await expect(toggle(page)).toHaveText("Resume seasonal effects");
    await expect(layer(page)).toHaveCount(0);
    await page.locator("footer a[href='/contact']").first().click();
    await page.waitForURL("**/contact");
    await expect(layer(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveText("Resume seasonal effects");
    await toggle(page).focus();
    await page.keyboard.press("Enter"); // the keyboard works too
    await expect(layer(page)).toHaveCount(1);
    await toggle(page).click();
    expect(await stored()).toBe(before);
    expect(await context.cookies()).toEqual([]);
    await page.reload();
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(toggle(page)).toHaveText("Pause seasonal effects");
  });

  test("reduced motion: no decoration, none of its code, and no control for it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/about", "2027-12-24");
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(6000); // longer than the longest wait before it would load
    await expect(layer(page)).toHaveCount(0);
    expect(await page.evaluate(() => [...document.styleSheets].some((sheet) => { try { return [...sheet.cssRules].some((rule) => rule.cssText.includes(".bft-season__item")); } catch { return false; } }))).toBe(false);
    await expect(toggle(page)).toBeHidden();
  });

  test("changing the motion preference while the page is open takes effect at once", async ({ page }) => {
    await open(page, "/about", "2027-10-15");
    await expect(layer(page)).toHaveCount(1, { timeout: 20_000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(layer(page)).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(layer(page)).toHaveCount(1);
  });
});
