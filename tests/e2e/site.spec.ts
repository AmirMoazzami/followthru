import { expect, test } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, so every run of a test gets its own.
test.beforeEach(({ context }, { testId, repeatEachIndex }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `${testId}-${repeatEachIndex}` }));

test("the site explains the rules without an account, and the app has a menu that fits the screen", async ({ page, isMobile }) => {
  await page.goto("/");
  await page.getByText("Can I win more than I deposited?").click();
  await expect(page.getByText("The most you can get back is what you put in.")).toBeVisible();
  await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("heading", { name: "Getting it back" })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "Sign in" }).click();
  await page.getByTestId("demo-sign-in").click();
  await page.waitForURL("**/today", { timeout: 20_000 });

  // The side menu on a computer, the tabs on a phone. Never both.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(1);
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Focus time" })).toHaveCount(isMobile ? 0 : 1);
  await menu.getByRole("link", { name: "Calendar" }).click();
  await expect(page.getByRole("heading", { name: "Calendar" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
