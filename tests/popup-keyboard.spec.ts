import { test, expect, type Page } from "@playwright/test";

// The flight form's pop-ups (airport list, calendars, travellers) and the header menus with a keyboard. They used to stay open over the following fields after focus had moved on, the eight
// airport suggestions were eight extra Tab stops, and choosing a day or pressing Escape inside a calendar dropped focus to the top of the page. Nothing is sent.

async function openFlightForm(page: Page) {
  await page.route("**/api/visitor-hint", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.goto("/flights");
  const reject = page.getByRole("button", { name: /Reject Non-Essential/i });
  await reject.click({ timeout: 10_000 }).catch(() => undefined);
  await page.locator(".PhoneInput").first().waitFor({ timeout: 30_000 }); // hydrated
  return page.locator("form:has(#phone)");
}

test("airport list: one Tab goes to the next field and the list closes; the arrow keys and Enter still choose", async ({ page }) => {
  const form = await openFlightForm(page);
  const from = form.getByRole("combobox").nth(0);
  const to = form.getByRole("combobox").nth(1);
  const list = page.locator(`[id="${await from.getAttribute("aria-controls")}"]`);
  await from.click();
  await from.fill("lond");
  await expect(list).not.toHaveAttribute("inert", "");
  // More suggestions than fit: the one the arrow keys reach is scrolled into view.
  await expect(list.getByRole("option")).toHaveCount(8);
  await page.keyboard.press("ArrowUp"); // from nothing highlighted to the last one
  await expect(list.getByRole("option").last()).toBeInViewport({ ratio: 0.9 });
  await page.keyboard.press("Tab");
  await expect(to).toBeFocused();
  await expect(list).toHaveAttribute("inert", "");

  await from.fill("");
  await from.focus();
  await from.fill("lhr");
  await expect(list.getByRole("option").first()).toContainText("LHR"); // the new results have replaced the old ones
  await expect(list).not.toHaveAttribute("inert", "");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(from).toHaveValue("London (LHR)");
  await expect(list).toHaveAttribute("inert", "");
});

test("airport list: arrow keys and Enter never choose from the suggestions of earlier text", async ({ page }) => {
  const form = await openFlightForm(page);
  const from = form.getByRole("combobox").nth(0);
  await from.click();
  await from.fill("london");
  await expect(page.getByRole("option").first()).toContainText("London");
  // New text, and at once the arrow and Enter: the London suggestions are still on screen at this moment.
  await from.fill("tokyo");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(from).not.toHaveValue(/London/);
  await expect(page.getByRole("option").first()).toContainText("Tokyo");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(from).toHaveValue(/Tokyo/);
});

test("travellers: pressing a counter to its limit keeps keyboard focus on it, and pressing on does nothing", async ({ page }) => {
  const form = await openFlightForm(page);
  const trigger = form.getByRole("button", { name: /Travelers & Cabin/ });
  await trigger.click();
  const more = form.getByRole("button", { name: "Increase Adults" });
  const less = form.getByRole("button", { name: "Decrease Adults" });
  await more.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("Enter");
  await expect(trigger).toContainText("9 Travelers");
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute("aria-disabled", "true");
  await less.focus();
  for (let i = 0; i < 10; i++) await page.keyboard.press("Enter");
  await expect(trigger).toContainText("1 Traveler \u00b7");
  await expect(less).toBeFocused();
  await expect(less).toHaveAttribute("aria-disabled", "true");
});

test.describe("calendar", () => {
  const parts = (page: Page) => {
    const wrapper = page.locator('[id="field-segments.0.departureDate"]');
    return { trigger: wrapper.locator("button[aria-haspopup=dialog]"), dialog: wrapper.getByRole("dialog", { includeHidden: true }) };
  };
  async function open(page: Page) {
    const { trigger, dialog } = parts(page);
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).not.toHaveAttribute("inert", "");
    const day = dialog.locator(".rdp-day_button:not([disabled])").first();
    await expect(day).toBeVisible();
    await day.focus();
    return { trigger, dialog, day };
  }

  test("Escape from a day closes it and returns focus to the date button", async ({ page }) => {
    await openFlightForm(page);
    const { trigger, dialog } = await open(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveAttribute("inert", "");
    await expect(trigger).toBeFocused();
  });

  test("choosing a day with the keyboard keeps focus on the date button", async ({ page }) => {
    await openFlightForm(page);
    const { trigger, dialog } = await open(page);
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveAttribute("inert", "");
    await expect(trigger).not.toContainText("Select date");
    await expect(trigger).toBeFocused();
  });

  test("it closes when focus moves to another field", async ({ page }) => {
    const form = await openFlightForm(page);
    const { dialog } = await open(page);
    await form.locator("#firstName").focus();
    await expect(dialog).toHaveAttribute("inert", "");
    await expect(form.locator("#firstName")).toBeFocused();
  });

  test("moving between its own controls keeps it open", async ({ page }) => {
    await openFlightForm(page);
    const { dialog, day } = await open(page);
    await dialog.locator("button.rdp-button_next").click();
    await expect(dialog).not.toHaveAttribute("inert", "");
    await dialog.locator(".rdp-day_button:not([disabled])").nth(3).focus();
    await expect(dialog).not.toHaveAttribute("inert", "");
    await expect(day).toBeAttached();
  });
});

test.describe("travellers and cabin", () => {
  const parts = (page: Page) => {
    const trigger = page.locator("form:has(#phone)").getByRole("button", { name: /Travelers & Cabin/ });
    const dialog = page.locator("form:has(#phone)").getByRole("dialog", { name: "Travelers & Cabin", includeHidden: true });
    return { trigger, dialog };
  };

  test("Escape and Done return focus to its button; moving to another field closes it", async ({ page }) => {
    const form = await openFlightForm(page);
    const { trigger, dialog } = parts(page);
    for (const finish of ["escape", "done"] as const) {
      await trigger.click();
      await expect(dialog).not.toHaveAttribute("inert", "");
      const done = dialog.getByRole("button", { name: "Done" });
      await done.focus();
      if (finish === "escape") await page.keyboard.press("Escape");
      else await page.keyboard.press("Enter");
      await expect(dialog).toHaveAttribute("inert", "");
      await expect(trigger).toBeFocused();
    }
    await trigger.click();
    await dialog.getByRole("button", { name: "Done" }).focus();
    await form.locator("#firstName").focus();
    await expect(dialog).toHaveAttribute("inert", "");
    await expect(form.locator("#firstName")).toBeFocused();
  });
});

test.describe("header menus", () => {
  async function openPage(page: Page) {
    await page.goto("/about");
    await page.getByRole("button", { name: /Reject Non-Essential/i }).click({ timeout: 10_000 }).catch(() => undefined);
    await page.waitForLoadState("networkidle");
  }

  test.describe("destinations menu (wide screens)", () => {
    test.skip(({ viewport }) => !viewport || viewport.width < 1024, "the destinations menu is a wide-screen control");
    const parts = (page: Page) => {
      const header = page.locator("header");
      return { button: header.getByRole("button", { name: "Destinations" }), menu: header.getByRole("menu", { name: "Popular destinations", includeHidden: true }) };
    };
    async function open(page: Page) {
      await openPage(page);
      const { button, menu } = parts(page);
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(menu).not.toHaveAttribute("inert", "");
      const city = menu.locator("a[href^='/destinations/']").first();
      await city.focus();
      return { button, menu, city };
    }

    test("Escape from a link closes it and returns focus to its button", async ({ page }) => {
      const { button, menu } = await open(page);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveAttribute("inert", "");
      await expect(button).toBeFocused();
    });

    test("it closes when focus moves on to the page", async ({ page }) => {
      const { menu } = await open(page);
      await page.locator("footer a[href='/contact']").first().focus();
      await expect(menu).toHaveAttribute("inert", "");
    });

    test("choosing a destination with the keyboard closes it over the new page", async ({ page }) => {
      const { menu, city } = await open(page);
      const href = await city.getAttribute("href");
      await page.keyboard.press("Enter");
      await page.waitForURL(`**${href}`);
      await expect(menu).toHaveAttribute("inert", "");
    });
  });

  test.describe("mobile menu", () => {
    test.skip(({ viewport }) => !viewport || viewport.width >= 1024, "the menu button is a narrow-screen control");

    test("Escape returns focus to the menu button; focus moving on to the page closes the menu", async ({ page }) => {
      await openPage(page);
      const toggle = page.locator("header button[aria-expanded]").last();
      const nav = page.getByRole("navigation", { name: "Mobile" });
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(nav).toBeVisible();
      await nav.locator("a[href='/contact']").focus();
      await page.keyboard.press("Escape");
      await expect(nav).toHaveCount(0);
      await expect(toggle).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(nav).toBeVisible();
      await page.locator("footer a[href='/contact']").first().focus();
      await expect(nav).toHaveCount(0);
    });
  });
});
