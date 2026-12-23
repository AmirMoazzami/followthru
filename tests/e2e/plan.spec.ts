import { expect, test } from "@playwright/test";

// A zone where it is about 11 AM now, so today always has free time left to plan.
const shift = 11 - new Date().getUTCHours();
test.use({ timezoneId: `Etc/GMT${shift >= 0 ? "-" : "+"}${Math.abs(shift)}` });

test("plan the day, move what doesn't fit, finish the rest and write it down", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Plan", exact: true }).click();

  // Next keeps the previous screen mounted but hidden, so look at the visible one.
  const counter = page.getByTestId("day-counter").filter({ visible: true });
  const box = page.getByLabel("What do you need to do?");
  const today = page.getByRole("list", { name: "Today", exact: true });
  await expect(counter).toContainText("Nothing planned yet");

  await box.fill("Write report for 60 min urgent");
  await expect(page.getByTestId("todo-preview")).toHaveText("Today, next free time · 1 h");
  await expect(page.getByRole("button", { name: "High" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(today.getByText("Write report", { exact: true })).toBeVisible();

  await box.fill("Tidy desk 30 min whenever");
  await box.press("Enter");
  await expect(today.getByTestId("todo")).toHaveCount(2);
  await expect(counter).toContainText("2 left today");

  await page.getByRole("button", { name: "Can't do Write report now" }).click();
  await page.getByRole("button", { name: "Next free time" }).click();
  await expect(page.getByText(/^Moved to Today at/)).toBeVisible();
  await expect(today.getByTestId("todo").filter({ hasText: "Write report" })).toContainText("moved 1 time");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("checkbox", { name: "Tidy desk" }).click();
  await expect(page.getByRole("list", { name: "Done today" })).toContainText("Tidy desk");
  await expect(counter).toContainText("1/2");

  await page.getByRole("button", { name: "Can't do Write report now" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tomorrow" }).click();
  await expect(page.getByRole("list", { name: "Tomorrow" })).toContainText("Write report");
  await expect(counter).toContainText("All done for today");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("tab", { name: "Journal" }).click();
  await page.getByRole("button", { name: "Good" }).click();
  await page.getByLabel("Journal entry").fill("Desk is clean. Report moved to tomorrow.");
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByRole("article")).toContainText("Desk is clean.");

  await page.reload();
  await page.getByRole("tab", { name: "Journal" }).click();
  await expect(page.getByRole("article")).toContainText("Desk is clean.");
  await page.goto("/today");
  await expect(counter).toContainText("All done for today");
});

test("reminds before a to-do starts and moves it from the reminder", async ({ page }) => {
  await page.clock.install({ time: new Date() });
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await page.getByLabel("What do you need to do?").fill("Call the bank at 2pm");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("todo")).toContainText("2:00 PM");
  await expect(page.getByText("Call the bank at 2:00 PM")).toHaveCount(0);

  const at = await page.evaluate(() => new Date().setHours(13, 52, 0, 0));
  await page.clock.setFixedTime(at);
  await page.clock.runFor(16_000);
  await expect(page.getByText("Call the bank at 2:00 PM")).toBeVisible();
  await page.getByRole("button", { name: "Can't now" }).last().click();
  await expect(page.getByTestId("todo")).toContainText("2:30 PM – 3:00 PM");
});

test("asks if I'm on it, snoozes, and asks again if I'm ready to continue", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await page.getByLabel("What do you need to do?").fill("Sort the mail 30 min");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByTestId("todo")).toContainText("Sort the mail");
  await page.goto("/today");
  await page.getByRole("button", { name: "Start my day" }).click();
  const day = page.getByRole("region", { name: "Your day" });
  // The next free time can be up to five minutes away.
  await page.clock.install({ time: Date.now() + 6 * 60_000 });
  await page.reload();
  await expect(day).toContainText("Are you on it?");
  await day.getByRole("button", { name: "Snooze 15 min" }).click();
  await expect(page.getByText(/Snoozed. I'll check back at/)).toBeVisible();
  await page.clock.setFixedTime(Date.now() + 25 * 60_000);
  await page.reload();
  await expect(day).toContainText("Ready to continue your day?");
  await day.getByRole("button", { name: "I'm ready" }).click();
  await expect(page.getByText(/You're on: Sort the mail until/)).toBeVisible();
});
