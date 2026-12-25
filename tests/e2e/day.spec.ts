import { expect, test } from "@playwright/test";

// A zone where it is about 11 AM now, so today always has free time left to plan.
const shift = 11 - new Date().getUTCHours();
test.use({ timezoneId: `Etc/GMT${shift >= 0 ? "-" : "+"}${Math.abs(shift)}` });

test("plan tomorrow from the journal, change it by telling the app, undo, and start the day", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();

  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await page.getByRole("tab", { name: "Journal" }).click();
  await page.getByLabel("Journal entry").fill("Slow day. Tomorrow I need to finish the report for 90 min urgent and buy milk. My back hurts.");
  await page.getByRole("button", { name: "Save and plan tomorrow" }).click();
  const planned = page.getByTestId("talk-result").filter({ visible: true });
  await expect(planned).toContainText("Finish the report: tomorrow at 8:00 AM");
  await expect(planned).toContainText("Buy milk: tomorrow at 9:30 AM");
  await expect(page.getByRole("article")).toContainText("Slow day.");

  await page.getByRole("tab", { name: "Notes" }).click();
  await expect(page.getByText("Your coach checks back on")).toBeVisible();
  await page.getByRole("button", { name: "It's better" }).click();
  await expect(page.getByTestId("memory")).toHaveCount(0);

  await page.getByRole("button", { name: "Tell FollowThru" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("What should change?").fill("Move the report to tomorrow at 4pm. Remember that the garage code is 4412.");
  await drawer.getByRole("button", { name: "Do it" }).click();
  await expect(drawer.getByTestId("talk-result")).toContainText("Finish the report: tomorrow at 4:00 PM");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(page.getByTestId("memory")).toContainText("The garage code is 4412");

  await page.getByRole("button", { name: "Tell FollowThru" }).click();
  await drawer.getByLabel("What should change?").fill("Cancel buy milk");
  await drawer.getByRole("button", { name: "Do it" }).click();
  await expect(drawer.getByTestId("talk-result")).toContainText("Removed: Buy milk");
  await drawer.getByRole("button", { name: "Undo" }).click();
  await expect(drawer.getByTestId("talk-result")).toHaveCount(0);
  await drawer.getByLabel("What should change?").fill("Call the bank for 20 min");
  await drawer.getByRole("button", { name: "Do it" }).click();
  await expect(drawer.getByTestId("talk-result")).toContainText("Call the bank: today at");
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await page.getByRole("tab", { name: "To-dos" }).click();
  await expect(page.getByRole("list", { name: "Tomorrow" })).toContainText("Buy milk");

  // Next's dev badge covers the Today tab on small screens.
  await page.getByRole("link", { name: "FollowThru home" }).click();
  await page.getByRole("button", { name: "Start my day" }).click();
  await expect(page.getByText("First up: Call the bank")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start my day" })).toHaveCount(0);

  await page.getByRole("link", { name: "Coach", exact: true }).click();
  await page.getByRole("button", { name: "Give me feedback on today" }).click();
  await expect(page.getByText("0 of 1 done today")).toBeVisible();
});

test("set the hours of the day and the morning music", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.goto("/settings");
  await page.getByLabel("Morning music").fill("https://example.com/playlist");
  const music = page.locator("form").filter({ has: page.getByLabel("Morning music") });
  await music.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Paste a link from Spotify, Apple Music or YouTube")).toBeVisible();
  await page.getByLabel("Morning music").fill("https://open.spotify.com/playlist/abc");
  await music.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Your music opens when you start your day")).toBeVisible();
  await page.getByLabel("Wake up").fill("06:30");
  await page.getByLabel("Wake up").blur();
  await page.getByLabel("Do Not Disturb").selectOption("high");
  await expect(page.getByLabel("Do Not Disturb")).toHaveValue("high");
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByLabel("Wake up")).toHaveValue("06:30");
  await expect(page.getByLabel("Morning music")).toHaveValue("https://open.spotify.com/playlist/abc");
  await expect(page.getByLabel("Do Not Disturb")).toHaveValue("high");
  await expect(page.getByText("Not set up on this server yet.")).toBeVisible();
});
