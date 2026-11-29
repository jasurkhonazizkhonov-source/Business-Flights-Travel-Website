import { test, expect, type Locator, type Page } from "@playwright/test";

// Every refusal of the flight form has to be visible where it happened. It used not to be for the optional preferences (budget, preferred airline, notes - inside a
// collapsed section) or for a multi-city trip whose later flight ended up before an earlier one: the server refused with "Please check the highlighted fields" and
// nothing on screen was highlighted. And airport search has to find a city typed without its accents. A real browser against the running site; nothing is sent.

async function openFlightForm(page: Page) {
  await page.route("**/api/visitor-hint", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.goto("/flights");
  const reject = page.getByRole("button", { name: /Reject Non-Essential/i });
  await reject.click({ timeout: 10_000 }).catch(() => undefined);
  await page.locator(".PhoneInput").first().waitFor({ timeout: 30_000 }); // hydrated
  return page.locator("form:has(#phone)");
}

/** Counts Server Action POSTs (the request a real submission makes). */
function watchSubmissions(page: Page) {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) seen.push(request.url());
  });
  return seen;
}

const submit = (form: Locator) => form.locator("button[type=submit]").click();

async function chooseAirport(page: Page, index: number, code: string) {
  const field = page.locator("form:has(#phone)").getByRole("combobox").nth(index);
  await field.click();
  await field.fill(code);
  await page.getByRole("option").filter({ hasText: code }).first().click();
}

/** Picks a day of the shown month (or of the next one) in the calendar of flight `leg`. */
async function chooseDate(page: Page, leg: number, day: number, nextMonth = false) {
  const wrapper = page.locator(`[id="field-segments.${leg}.departureDate"]`);
  await wrapper.locator("button[aria-haspopup=dialog]").click();
  const dialog = wrapper.getByRole("dialog");
  await expect(dialog.locator(".rdp-day_button").first()).toBeAttached();
  if (nextMonth) await dialog.locator("button.rdp-button_next").click();
  await dialog.locator(".rdp-day_button:not([disabled])", { hasText: new RegExp(`^${day}$`) }).first().click();
}

test.describe("optional preferences: a refused value is shown, even with the section closed", () => {
  for (const { field, value, message } of [
    { field: "budget", value: "5000000", message: "no more than 1,000,000" },
    { field: "budget", value: "0", message: "above 0" },
    { field: "budget", value: "-250", message: "above 0" },
    { field: "preferredAirline", value: "A".repeat(121), message: "120 characters or fewer (currently 121)" },
    { field: "notes", value: "n".repeat(2001), message: "2,000 characters or fewer (currently 2,001)" },
  ]) {
    test(`${field} = ${value.length > 20 ? `${value.length} characters` : value}: the section opens, the field says why, nothing is sent`, async ({ page }) => {
      const submissions = watchSubmissions(page);
      const form = await openFlightForm(page);
      await form.getByRole("button", { name: /Add preferences/ }).click();
      await form.locator(`#${field}`).fill(value);
      await form.getByRole("button", { name: "Hide additional preferences" }).click();
      await expect(form.locator(`#${field}`)).toHaveCount(0);
      await submit(form);
      await expect(form.locator(`#${field}-error`)).toContainText(message);
      await expect(form.locator(`#${field}`)).toHaveAttribute("aria-invalid", "true");
      await expect(form.locator(`#${field}`)).toHaveAttribute("aria-describedby", `${field}-error`);
      await expect(form.locator(`#${field}`)).toHaveValue(value); // nothing is cut off or cleared
      expect(submissions).toHaveLength(0);
    });
  }

  test("when the budget is the only problem, focus and the viewport go to the amount (not to the currency list)", async ({ page }) => {
    const submissions = watchSubmissions(page);
    const form = await openFlightForm(page);
    await form.getByRole("button", { name: "One Way", exact: true }).click();
    await chooseAirport(page, 0, "JFK");
    await chooseAirport(page, 1, "CDG");
    await chooseDate(page, 0, 12, true);
    await form.locator("#firstName").fill("Jane");
    await form.locator("#lastName").fill("Traveller");
    await form.locator("#email").fill("jane@example.com");
    await page.locator("#phone").fill("+1 415 570 9267");
    await form.getByRole("button", { name: /Add preferences/ }).click();
    await form.locator("#budget").fill("2000000");
    await form.getByRole("button", { name: "Hide additional preferences" }).click();
    await submit(form);
    await expect(form.locator("#budget")).toBeFocused();
    await expect(form.locator("#budget")).toBeInViewport({ ratio: 1 });
    await expect(form.locator("#budget-error")).toBeVisible();
    expect(submissions).toHaveLength(0);
  });

  test("an acceptable budget and notes at exactly the limit raise no error", async ({ page }) => {
    const form = await openFlightForm(page);
    await form.getByRole("button", { name: /Add preferences/ }).click();
    await form.locator("#budget").fill("1000000");
    await form.locator("#preferredAirline").fill("A".repeat(120));
    await form.locator("#notes").fill("n".repeat(2000));
    await submit(form);
    await expect(form.locator("#firstName-error")).toBeVisible(); // the submit was processed
    for (const field of ["budget", "preferredAirline", "notes"]) await expect(form.locator(`#${field}-error`)).toHaveCount(0);
  });
});

test("multi-city: moving an earlier flight past a later one is reported on the later flight, and nothing is sent", async ({ page }) => {
  const submissions = watchSubmissions(page);
  const form = await openFlightForm(page);
  await form.getByRole("button", { name: "Multi-City", exact: true }).click();
  await chooseDate(page, 0, 5, true);
  await chooseDate(page, 1, 10); // opens on the first flight's month
  await chooseDate(page, 0, 20); // now after the second flight
  await submit(form);
  const second = page.locator('[id="field-segments.1.departureDate"]');
  await expect(second).toContainText("This flight can't depart before the previous one.");
  await expect(page.locator('[id="field-segments.0.departureDate"]')).not.toContainText("can't depart");
  expect(submissions).toHaveLength(0);
});

test.describe("airport search ignores accents", () => {
  for (const { typed, code } of [
    { typed: "sao paulo", code: "GRU" },
    { typed: "São Paulo", code: "GRU" },
    { typed: "dusseldorf", code: "DUS" },
    { typed: "malaga", code: "AGP" },
    { typed: "reykjavik", code: "KEF" },
    { typed: "Zürich", code: "ZRH" },
  ]) {
    test(`typing "${typed}" offers ${code}`, async ({ page }) => {
      const form = await openFlightForm(page);
      const from = form.getByRole("combobox").first();
      await from.click();
      await from.fill(typed);
      await expect(page.getByRole("option").filter({ hasText: code }).first()).toBeVisible({ timeout: 15_000 });
    });
  }
});
