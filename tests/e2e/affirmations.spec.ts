import { expect, test } from "@playwright/test";

test("write an affirmation, tap it up and down, and keep the count", async ({ page, context }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await page.waitForURL("**/today");
  await page.getByRole("link", { name: /^Affirmations/ }).click();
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
