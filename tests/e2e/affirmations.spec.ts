import { expect, test, type Page } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, so every run of a test gets its own.
test.beforeEach(({ context }, { testId, repeatEachIndex }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `${testId}-${repeatEachIndex}` }));

const TODAYS_LIST = "**/api/affirmations?date=*";
const COUNT = "**/api/affirmations/*/count";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await page.waitForURL("**/today");
}

async function write(page: Page, body: string) {
  await page.getByLabel("Your affirmation").fill(body);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: `Count one more: ${body}` })).toBeVisible();
}

/** Every number the counter shows from the next page load on, so one that is wrong only for a moment is caught too. */
async function watchCounter(page: Page) {
  await page.addInitScript(() => {
    const shown: string[] = [];
    Object.assign(window, { shown });
    new MutationObserver(() => {
      const now = document.querySelector("[data-testid=affirmation-count]")?.textContent;
      if (now && now !== shown.at(-1)) shown.push(now);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { shown: string[] }).shown);
}

test("write an affirmation, tap it up and down, and keep the count", async ({ page, context }) => {
  await signIn(page);
  // The card on Today. On a computer the side menu has a link called Affirmations as well.
  await page.getByRole("main").getByRole("link", { name: /^Affirmations/ }).click();
  await page.getByLabel("Your affirmation").fill("I finish what I start.");
  await page.getByRole("button", { name: "10", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();

  const count = page.getByTestId("affirmation-count");
  const tap = page.getByRole("button", { name: "Count one more: I finish what I start." });
  await expect(count).toHaveText("0");
  await expect(page.getByRole("button", { name: "Take one back" })).toBeDisabled();
  for (let i = 0; i < 9; i++) await tap.click();
  await page.getByRole("button", { name: "Take one back" }).click();
  await expect(count).toHaveText("8");
  await page.waitForResponse((r) => r.url().endsWith("/count") && r.ok());
  await expect(count).toHaveText("8");

  // Offline taps stay on the device and are sent later, also after a restart.
  await context.route("**/count", (route) => route.abort());
  await tap.click();
  await tap.click();
  await expect(page.getByText("10 today. You did it.")).toBeVisible();
  await page.reload();
  await expect(count).toHaveText("10");
  await context.unroute("**/count");
  const sent = page.waitForResponse((r) => r.url().endsWith("/count") && r.ok());
  await page.reload();
  await sent;
  await expect(count).toHaveText("10");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(count).toHaveText("10");
  await page.goto("/today");
  await expect(page.getByRole("link", { name: /I finish what I start/ })).toContainText("10/10");
});

test("the list loads when taps from last time are sent while it is on its way", async ({ page }) => {
  await signIn(page);
  await page.goto("/affirmations");
  await write(page, "I finish what I start.");
  await page.route(COUNT, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/count"));
  await page.getByRole("button", { name: "Count one more" }).click();
  await failed;
  await page.unroute(COUNT);

  const shown = await watchCounter(page);
  await page.route(TODAYS_LIST, async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    await route.continue();
  });
  const sent = page.waitForResponse((r) => r.url().endsWith("/count") && r.ok());
  await page.reload();
  await sent;
  const count = page.getByTestId("affirmation-count");
  await expect(count).toHaveText("1");
  expect(await shown()).toEqual(["1"]);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(count).toHaveText("1");
});

test("taps the server has counted are never shown twice while its answer is late or lost", async ({ page }) => {
  await signIn(page);
  await page.goto("/affirmations");
  await write(page, "I finish what I start.");
  const count = page.getByTestId("affirmation-count");
  const tap = page.getByRole("button", { name: "Count one more: I finish what I start." });

  // Counted, but the answer is lost.
  await page.route(COUNT, async (route) => {
    await route.fetch();
    await route.abort();
  });
  const lost = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/count"));
  await tap.click();
  await tap.click();
  const request = await lost;
  await expect(count).toHaveText("2");

  // Another device counts before this one tries again.
  const other = await page.request.post(request.url(), { data: { date: request.postDataJSON().date, delta: 3, batch: "another-device" } });
  expect(other.ok()).toBe(true);

  // Opened again: sent once more, and this time the answer is late.
  const shown = await watchCounter(page);
  await page.unroute(COUNT);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(COUNT, async (route) => {
    await answered;
    await route.continue();
  });
  const again = page.waitForRequest((r) => r.url().endsWith("/count"));
  await page.reload();
  await again;
  await expect(count).toHaveText("5");

  // Nothing waits for that answer: not a new affirmation, and not more taps.
  await page.getByRole("button", { name: "New" }).click();
  await write(page, "I keep my promises.");
  await expect(count).toHaveText("0");
  await page.getByRole("button", { name: /^I finish what I start/ }).click();
  await tap.click();
  await expect(count).toHaveText("6");
  const sent = page.waitForResponse((r) => r.url().endsWith("/count") && r.request().postDataJSON().delta === 1 && r.ok());
  answer();
  await sent;
  await expect(count).toHaveText("6");
  expect(await shown()).toEqual(["5", "0", "5", "6"]);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(count).toHaveText("6");
});
