import { expect, test, type Page } from "@playwright/test";

/** Holds the first history request until the coach has replied, as on a cold server. */
async function holdFirstHistoryLoad(page: Page) {
  let release = () => {};
  const replied = new Promise<void>((resolve) => (release = resolve));
  let held = false;
  await page.route("**/api/coach", async (route) => {
    if (route.request().method() === "POST") {
      const response = await route.fetch();
      await route.fulfill({ response });
      release();
      return;
    }
    if (!held) {
      held = true;
      await replied;
    }
    await route.continue();
  });
}

test("a message sent before the coach history loads still shows, with its reply and the history", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();

  await holdFirstHistoryLoad(page);
  const log = page.locator("[aria-live=polite]").filter({ hasText: /./ });

  await page.goto("/coach");
  await page.getByRole("button", { name: "How am I doing?" }).click();
  await expect(log.getByText("How am I doing?")).toBeVisible();
  await expect(log.getByText(/No active goal yet/)).toHaveCount(1);

  // Reload with a history on the server: the early message must not hide it.
  await page.unroute("**/api/coach");
  await holdFirstHistoryLoad(page);
  await page.reload();
  await page.getByRole("button", { name: "What should I do today?" }).click();
  await expect(log.getByText("What should I do today?")).toBeVisible();
  await expect(log.getByText("How am I doing?")).toBeVisible();
  await expect(log.getByText(/No active goal yet/)).toHaveCount(2);
});
