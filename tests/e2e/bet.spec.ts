import { expect, test } from "@playwright/test";

test("make a demo deposit, miss a deadline, check in, ask the coach, then quit", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Follow through." })).toBeVisible();
  await page.getByTestId("demo-sign-in").click();

  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Deposit and start" }).click();

  await page.getByLabel("Your goal").fill("Run every morning");
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("textbox", { name: "Task 1", exact: true }).fill("Run 3 km");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /^Flexible/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /^All at once/ }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByRole("checkbox", { name: "I understand the terms" }).click();
  await page.getByTestId("place-bet").click();
  await page.getByRole("button", { name: "Make my demo deposit" }).click();

  await expect(page.getByRole("heading", { name: "Run every morning" })).toBeVisible();
  await expect(page.getByText("In progress")).toBeVisible();
  await expect(page.getByText("$100").first()).toBeVisible();

  await page.getByRole("button", { name: "Skip past next deadline" }).click();
  await expect(page.getByText("Overdue")).toBeVisible();
  await page.getByRole("button", { name: "Check in" }).click();
  await page.getByRole("button", { name: "Yes, I did it" }).click();
  await expect(page.getByText("Late: $5 lost, no strike")).toBeVisible();
  await expect(page.getByText("$3.50 charity, $1.50 FollowThru")).toBeVisible();

  await page.getByRole("link", { name: "Coach", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Coach" })).toBeVisible();
  await page.getByRole("button", { name: "What should I do today?" }).click();
  await expect(page.getByText(/Here's your list|Everything for today is done/)).toBeVisible();

  await page.getByRole("link", { name: "Calendar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Calendar" })).toBeVisible();

  await page.goto("/today");
  await page.getByRole("link", { name: "Run every morning" }).click();
  await page.getByRole("button", { name: "Quit this goal" }).click();
  await page.getByRole("button", { name: "I still want to quit" }).click();
  await page.getByLabel("Type QUIT to confirm").fill("QUIT");
  await page.getByRole("button", { name: /Quit and donate/ }).click();
  await expect(page.getByText("You quit this goal.")).toBeVisible();
  await expect(page.getByText(/went to American Cancer Society/).first()).toBeVisible();
});

test("a rigid goal takes the deposit in steps, warns first, and can't be quit", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  // The landing page has a link with the same name.
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Deposit and start" }).click();
  await page.getByLabel("Your goal").fill("Write a book");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("textbox", { name: "Task 1", exact: true }).fill("Write 500 words");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("group", { name: "Lifelines" }).getByRole("button", { name: "None" }).click();
  await page.getByRole("button", { name: /^Rigid/ }).click();
  await expect(page.getByText("It can never be changed later.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /^In steps/ }).click();
  await page.getByRole("button", { name: "3 steps" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByText("Rigid: no way out")).toBeVisible();
  await page.getByRole("checkbox", { name: "I understand the terms" }).click();
  await expect(page.getByTestId("place-bet")).toBeDisabled();
  await page.getByRole("checkbox", { name: "I understand there is no way out" }).click();
  await page.getByTestId("place-bet").click();
  await page.getByRole("button", { name: "Make my demo deposit" }).click();

  await expect(page.getByRole("heading", { name: "Write a book" })).toBeVisible();
  await expect(page.getByText(/Your next missed day takes \$33/)).toBeVisible();
  await expect(page.getByText("so it can't be quit or changed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Quit this goal" })).toHaveCount(0);
});
