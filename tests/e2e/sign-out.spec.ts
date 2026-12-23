import { expect, test } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, and the other tests use them all.
test.use({ extraHTTPHeaders: { "x-forwarded-for": "192.0.2.1" } });

test("signing out clears the account, so the next one starts fresh", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await page.getByLabel("What do you need to do?").fill("Private errand tomorrow at 9am");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("todo")).toContainText("Private errand");

  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByTestId("demo-sign-in")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await expect(page.getByLabel("What do you need to do?")).toBeVisible();
  await expect(page.getByText("Private errand")).toHaveCount(0);
});
