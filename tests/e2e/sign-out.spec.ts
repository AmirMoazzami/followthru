import { expect, test } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, so every run of a test gets its own.
test.beforeEach(({ context }, { testId, repeatEachIndex }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `${testId}-${repeatEachIndex}` }));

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

test("deleting the account takes typing DELETE, then it is gone", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const remove = page.getByRole("button", { name: "Delete for good" });
  await expect(remove).toBeDisabled();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await remove.click();
  await expect(page.getByTestId("demo-sign-in")).toBeVisible();
  await page.goto("/today");
  await expect(page.getByTestId("demo-sign-in")).toBeVisible();
});
