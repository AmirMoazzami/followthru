import { expect, test } from "@playwright/test";

test("focus on something, say what got in the way, and get warned about it next time", async ({ page }) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await page.getByRole("link", { name: "Start focus time" }).click();
  await page.getByLabel("What are you working on?").fill("Study biology");
  await page.getByRole("button", { name: "45 min" }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByTestId("focus-clock")).toHaveText(/^4[45]:\d\d$/);

  await page.getByRole("button", { name: "I got distracted" }).click();
  await page.getByRole("button", { name: "Instagram", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Instagram. Noted." })).toBeVisible();
  await page.getByRole("button", { name: "10 min", exact: true }).click();
  await expect(page.getByRole("button", { name: "10 min", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Back to it" }).click();
  await expect(page.getByText("Pulled away 1 time: Instagram")).toBeVisible();

  // It keeps running wherever you go.
  await page.goto("/today");
  await expect(page.getByTestId("focus-clock")).toBeVisible();
  await page.getByRole("link", { name: /Study biology/ }).click();
  await page.getByRole("button", { name: "I'm done" }).click();
  await expect(page.getByTestId("focus-result")).toContainText("Instagram got you.");

  const item = page.getByTestId("no-go").filter({ hasText: "Instagram" });
  await expect(item).toContainText("1 time in 30 days · 10 min lost");
  await item.getByRole("button", { name: "Make a plan for Instagram" }).click();
  await item.getByLabel("Your plan for Instagram").fill("Log out before I start");
  await item.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Before you start, put these away")).toBeVisible();
  await expect(page.getByTestId("stay-clear")).toContainText("Log out before I start");

  await page.getByLabel("Add to your no-go list").fill("late-night TV");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("no-go").filter({ hasText: "Late-night TV" })).toBeVisible();
  await page.goto("/today");
  await expect(page.getByText("Stay clear of these today")).toBeVisible();
  await expect(page.getByTestId("stay-clear")).toContainText("Instagram");

  await page.goto("/plan?tab=notes");
  await page.getByRole("button", { name: "Take Instagram off the list" }).click();
  await expect(page.getByTestId("no-go")).toHaveCount(1);
});

test("anyone can count affirmations without an account", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) calls.push(r.url());
  });
  await page.goto("/affirm");
  await page.getByLabel("Your affirmation").fill("I finish what I start.");
  await page.getByRole("button", { name: "10", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  const count = page.getByTestId("affirmation-count");
  const tap = page.getByRole("button", { name: "Count one more: I finish what I start." });
  for (let i = 0; i < 10; i++) await tap.click();
  await expect(page.getByText("10 today. You did it.")).toBeVisible();
  await page.getByRole("button", { name: "Take one back" }).click();
  await expect(count).toHaveText("9");
  await page.reload();
  await expect(count).toHaveText("9");
  expect(calls).toEqual([]);

  await page.getByRole("button", { name: "New" }).click();
  await page.getByRole("button", { name: "I am in charge of my time." }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(count).toHaveText("0");
  await page.getByRole("button", { name: /I finish what I start\./ }).click();
  await expect(count).toHaveText("9");
  await page.goto("/");
  await expect(page.getByRole("link", { name: /No account needed/ })).toHaveAttribute("href", "/affirm");
});
