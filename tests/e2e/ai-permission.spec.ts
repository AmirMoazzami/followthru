import { expect, test } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, so every run of a test gets its own.
test.beforeEach(({ context }, { testId, repeatEachIndex }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `${testId}-${repeatEachIndex}` }));

// The test server has no AI key, so the answers about it are filled in here. What the server does with them is in tests/unit/ai.test.ts.
test("asks before anything goes to Google's AI, and the answer can be changed", async ({ page }) => {
  let ai = "ask";
  const sent: string[] = [];
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), coachProvider: "gemini" } });
  });
  await page.route("**/api/me", async (route) => {
    const choice = route.request().method() === "PATCH" ? route.request().postDataJSON().aiChoice : undefined;
    if (choice) {
      sent.push(choice);
      ai = choice === "none" ? "off" : "on";
      return route.fulfill({ json: {} });
    }
    const response = await route.fetch();
    const body = await response.json();
    return route.fulfill({ response, json: { ...body, user: { ...body.user, ai } } });
  });

  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  const screen = page.getByRole("dialog", { name: "Can Google's AI read what you write here?" });
  await expect(screen).toBeVisible();
  await expect(screen).toContainText("Google Gemini");
  await expect(screen).toContainText("Your journal, mood and notes");

  // Neither a stray key nor a click beside it counts as an answer.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await expect(screen).toBeVisible();
  expect(sent).toEqual([]);

  await screen.getByRole("button", { name: "Don't allow" }).click();
  await expect(screen).toBeHidden();
  await page.goto("/coach");
  await page.getByRole("button", { name: "Turn on the AI coach" }).click();
  await screen.getByRole("button", { name: "Close" }).click();
  await expect(screen).toBeHidden();
  expect(sent).toEqual(["none"]);

  await page.goto("/settings");
  const toggle = page.getByRole("switch", { name: "Use Google Gemini" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await screen.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(sent).toEqual(["none", "gemini", "none"]);
});
