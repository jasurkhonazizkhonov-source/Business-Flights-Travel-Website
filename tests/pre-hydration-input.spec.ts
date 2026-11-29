import { test, expect, type Page } from "@playwright/test";

// What a visitor types (or a browser autofills) into a form BEFORE React has hydrated it must still be there afterwards. It used not to be: the fields are controlled by
// useState("") and hydration wrote that empty value back into the input (found on the production build with no throttling at all; on a phone the window lasts seconds).
// The script in src/lib/early-input-capture.ts records the edits and each form takes its own fields back (useAdoptEarlyInputs).
//
// To make the window deterministic these tests hold every JavaScript chunk back for a while, type with real keystrokes the moment the form exists, check that hydration
// has NOT happened yet, release the chunks, and check what the visitor sees afterwards. Real keystrokes, not fill(): fill() is what autofill looks like, and one case below
// uses it on purpose for that.

// Every JavaScript chunk is held until the test itself releases it (a gate, not a timer: with a fixed delay, typing on a loaded machine could outlast it and hydration then happened in
// the middle of the test). Returns the release function; every test releases before it waits for hydration.
async function holdChunks(page: Page): Promise<() => void> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/chunks/*.js", async (route) => {
    await gate;
    await route.continue().catch(() => undefined);
  });
  return release;
}
const hydrated = (page: Page, formSelector: string) =>
  page.evaluate((selector) => {
    const form = document.querySelector(selector) as unknown as Record<string, unknown> | null;
    const key = form && Object.keys(form).find((k) => k.startsWith("__reactProps$"));
    return !!key && typeof (form![key] as { onSubmit?: unknown }).onSubmit === "function";
  }, formSelector);
async function waitHydrated(page: Page, formSelector: string) {
  await expect.poll(() => hydrated(page, formSelector), { timeout: 30000 }).toBe(true);
}

test.describe("text entered before hydration survives it", () => {
  test.setTimeout(90_000);

  test("contact form: names, email, subject and message typed before hydration are still there after it, and are what gets validated", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/contact", { waitUntil: "commit" });
    await page.waitForSelector("#c-firstName", { state: "attached" });
    expect(await hydrated(page, "form:has(#c-firstName)"), "the test is only meaningful before hydration").toBe(false);
    await page.locator("#c-firstName").click();
    await page.keyboard.type("Dana", { delay: 15 });
    await page.locator("#c-lastName").click();
    await page.keyboard.type("Visitor", { delay: 15 });
    await page.locator("#c-email").click();
    await page.keyboard.type("dana.visitor@example.org", { delay: 5 });
    await page.locator("#c-subject").selectOption({ index: 1 });
    await page.locator("#c-message").click();
    await page.keyboard.type("A message typed before the page was ready.", { delay: 5 });
    expect(await hydrated(page, "form:has(#c-firstName)"), "still not hydrated while the visitor was typing").toBe(false);

    release();
    await waitHydrated(page, "form:has(#c-firstName)");
    await expect(page.locator("#c-firstName")).toHaveValue("Dana");
    await expect(page.locator("#c-lastName")).toHaveValue("Visitor");
    await expect(page.locator("#c-email")).toHaveValue("dana.visitor@example.org");
    await expect(page.locator("#c-message")).toHaveValue("A message typed before the page was ready.");
    await expect(page.locator("#c-subject")).not.toHaveValue("");

    // The values are in the form's state, not just on screen: submitting reports only what is really missing (the phone), never the fields typed early.
    await page.locator("form:has(#c-firstName) button[type=submit]").click();
    await expect(page.locator("#c-phone-error")).toBeVisible({ timeout: 20000 });
    await expect(page.locator("#c-firstName-error")).toHaveCount(0);
    await expect(page.locator("#c-lastName-error")).toHaveCount(0);
    await expect(page.locator("#c-email-error")).toHaveCount(0);
    await expect(page.locator("#c-message-error")).toHaveCount(0);
  });

  // A number without "+" and the country code cannot be taken back without guessing the country. It used to vanish without a word.
  for (const { path, form, prefix, label } of [
    { path: "/contact", form: "form:has(#c-firstName)", prefix: "c-", label: "contact form" },
    { path: "/flights", form: "form:has(#firstName)", prefix: "", label: "flight form" },
  ]) {
    test(`${label}: a national-format phone number typed before hydration is asked for again, not silently dropped`, async ({ page }) => {
      const release = await holdChunks(page);
      await page.goto(path, { waitUntil: "commit" });
      await page.waitForSelector(`#${prefix}phone`, { state: "attached" });
      expect(await hydrated(page, form)).toBe(false);
      await page.locator(`#${prefix}phone`).click();
      await page.keyboard.type("07700 900123", { delay: 10 });
      release();
      await waitHydrated(page, form);
      await expect(page.locator(`#${prefix}phone-error`)).toHaveText("Please enter your phone number again, starting with + and the country code, or choose your country first.");
      await expect(page.locator(`#${prefix}phone`)).not.toHaveValue(/900123/);
    });
  }

  test("a browser autofill before hydration (the same input events as fill) is kept too", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/contact", { waitUntil: "commit" });
    await page.waitForSelector("#c-email", { state: "attached" });
    expect(await hydrated(page, "form:has(#c-firstName)")).toBe(false);
    await page.locator("#c-firstName").fill("Auto");
    await page.locator("#c-email").fill("auto.fill@example.org");
    release();
    await waitHydrated(page, "form:has(#c-firstName)");
    await expect(page.locator("#c-firstName")).toHaveValue("Auto");
    await expect(page.locator("#c-email")).toHaveValue("auto.fill@example.org");
  });

  test("flight request form: names and email typed before hydration survive it", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/flights", { waitUntil: "commit" });
    await page.waitForSelector("#firstName", { state: "attached" });
    expect(await hydrated(page, "form:has(#firstName)")).toBe(false);
    await page.locator("#firstName").click();
    await page.keyboard.type("Sam", { delay: 15 });
    await page.locator("#lastName").click();
    await page.keyboard.type("Traveller", { delay: 15 });
    await page.locator("#email").click();
    await page.keyboard.type("sam.traveller@example.org", { delay: 5 });
    release();
    await waitHydrated(page, "form:has(#firstName)");
    await expect(page.locator("#firstName")).toHaveValue("Sam");
    await expect(page.locator("#lastName")).toHaveValue("Traveller");
    await expect(page.locator("#email")).toHaveValue("sam.traveller@example.org");
  });

  test("newsletter form: an address typed before hydration survives it", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/", { waitUntil: "commit" });
    const field = page.locator("input[type=email][id$='-email']").last();
    await field.waitFor({ state: "attached" });
    const id = await field.getAttribute("id");
    expect(await hydrated(page, `form:has(#${id})`)).toBe(false);
    await field.scrollIntoViewIfNeeded();
    await field.click();
    await page.keyboard.type("news.reader@example.org", { delay: 5 });
    release();
    await waitHydrated(page, `form:has(#${id})`);
    await expect(field).toHaveValue("news.reader@example.org");
  });

  test("typing AFTER hydration is untouched, and a form mounted later does not receive stale text", async ({ page }) => {
    await page.goto("/contact");
    await waitHydrated(page, "form:has(#c-firstName)");
    await page.locator("#c-firstName").fill("");
    await page.locator("#c-firstName").click();
    await page.keyboard.type("After", { delay: 10 });
    await expect(page.locator("#c-firstName")).toHaveValue("After");
    // The early script is closed for that field once its form has hydrated: nothing typed now is remembered for a later mount.
    const remembered = await page.evaluate(() => (window as unknown as { __bftEarlyInputs?: Record<string, string> }).__bftEarlyInputs?.["c-firstName"]);
    expect(remembered).toBeUndefined();
  });
});

test.describe("what the early script keeps", () => {
  test.setTimeout(90_000);

  test("only the fields a form takes back are recorded, and nothing is left behind after hydration", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/contact", { waitUntil: "commit" });
    await page.waitForSelector("#c-firstName", { state: "attached" });
    expect(await hydrated(page, "form:has(#c-firstName)")).toBe(false);
    // A marked field, and three that no form takes back: the hidden honeypot, an unmarked field and a password field (even a marked one is never copied).
    await page.evaluate(() => {
      const extra = document.createElement("input");
      extra.id = "probe-unmarked";
      const secret = document.createElement("input");
      secret.id = "probe-password";
      secret.type = "password";
      secret.setAttribute("data-early-input", "true");
      document.body.append(extra, secret);
      for (const [id, value] of [["c-firstName", "Kept"], ["c-website", "honeypot-text"], ["probe-unmarked", "unmarked-text"], ["probe-password", "password-text"]]) {
        const field = document.getElementById(id) as HTMLInputElement;
        field.value = value;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    const recorded = await page.evaluate(() => ({ ...(window as unknown as { __bftEarlyInputs: Record<string, string> }).__bftEarlyInputs }));
    expect(recorded).toEqual({ "c-firstName": "Kept" });
    release();
    await waitHydrated(page, "form:has(#c-firstName)");
    await expect(page.locator("#c-firstName")).toHaveValue("Kept");
    // Taken back, so no longer held; and typing afterwards is not recorded.
    await page.locator("#c-lastName").fill("Later");
    await expect.poll(() => page.evaluate(() => Object.keys((window as unknown as { __bftEarlyInputs: Record<string, string> }).__bftEarlyInputs))).toEqual([]);
  });

  test("a reload starts empty: nothing typed is stored anywhere that outlives the page", async ({ page }) => {
    await page.goto("/contact");
    await waitHydrated(page, "form:has(#c-firstName)");
    await page.locator("#c-firstName").fill("Ephemeral");
    await page.locator("#c-email").fill("ephemeral@example.org");
    const stores = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]));
    expect(stores).not.toMatch(/Ephemeral|ephemeral@/);
    await page.reload();
    await waitHydrated(page, "form:has(#c-firstName)");
    await expect(page.locator("#c-firstName")).toHaveValue("");
    await expect(page.locator("#c-email")).toHaveValue("");
  });
});

test.describe("several forms, and a form that mounts again", () => {
  test.setTimeout(90_000);

  test("two forms on one page each get back only their own text", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/flights", { waitUntil: "commit" });
    const news = page.locator("input[type=email][id$='-email']").last();
    await news.waitFor({ state: "attached" });
    await page.waitForSelector("#email", { state: "attached" });
    expect(await hydrated(page, "form:has(#firstName)")).toBe(false);
    await page.locator("#email").click();
    await page.keyboard.type("flight.form@example.org", { delay: 5 });
    await news.scrollIntoViewIfNeeded();
    await news.click();
    await page.keyboard.type("footer.news@example.org", { delay: 5 });
    release();
    await waitHydrated(page, "form:has(#firstName)");
    await waitHydrated(page, `form:has(#${await news.getAttribute("id")})`);
    await expect(page.locator("#email")).toHaveValue("flight.form@example.org");
    await expect(news).toHaveValue("footer.news@example.org");
    await expect(page.locator("#firstName")).toHaveValue("");
  });

  test("leaving the page and coming back by in-site links shows an empty form: the early text is never replayed into a new mount", async ({ page }) => {
    const release = await holdChunks(page);
    await page.goto("/contact", { waitUntil: "commit" });
    await page.waitForSelector("#c-firstName", { state: "attached" });
    expect(await hydrated(page, "form:has(#c-firstName)")).toBe(false);
    await page.locator("#c-firstName").click();
    await page.keyboard.type("Once", { delay: 15 });
    release();
    await waitHydrated(page, "form:has(#c-firstName)");
    await expect(page.locator("#c-firstName")).toHaveValue("Once");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.locator("footer a[href='/privacy-policy']").first().click();
    await page.waitForURL("**/privacy-policy");
    await page.locator("footer a[href='/contact']").first().click();
    await page.waitForURL("**/contact");
    await waitHydrated(page, "form:has(#c-firstName)");
    await expect(page.locator("#c-firstName")).toHaveValue("");
  });
});
