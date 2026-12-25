import { expect, test, type Page } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, so every run of a test gets its own.
test.beforeEach(({ context }, { testId, repeatEachIndex }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `${testId}-${repeatEachIndex}` }));
// The browser's own beeping microphone.
test.use({ permissions: ["microphone"], launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

/** Stands in for the server that turns sound into text: it answers "One.", "Two." and so on. */
async function hear(page: Page) {
  const words = ["One.", "Two.", "Three.", "Four.", "Five.", "Six.", "Seven.", "Eight.", "Nine.", "Ten.", "Eleven.", "Twelve."];
  const server = { heard: [] as string[], sizes: [] as number[], down: false, dropped: 0 };
  await page.route("**/api/config", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), voiceEnabled: true } });
  });
  await page.route("**/api/transcribe?*", async (route) => {
    if (server.down) {
      server.dropped++;
      return route.abort("internetdisconnected");
    }
    server.sizes.push(route.request().postDataBuffer()?.length ?? 0);
    server.heard.push(words[server.heard.length]);
    await route.fulfill({ json: { text: server.heard.at(-1) } });
  });
  return server;
}

async function openJournal(page: Page) {
  await page.clock.install();
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.goto("/plan?tab=journal");
  // The development badge of Next.js covers the menu on a phone.
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
}

/** Less than a part each time: the recorder hears real sound, so every part needs some to pass. */
async function talkFor(page: Page, minutes: number) {
  for (let left = minutes * 60; left > 0; left -= 30) {
    await page.waitForTimeout(400);
    await page.clock.runFor(30_000);
  }
}

test("talk for longer than five minutes, change screens, and keep every word in order", async ({ page }) => {
  const server = await hear(page);
  await openJournal(page);
  const entry = page.getByRole("textbox", { name: "Journal entry" });
  const everything = () => ["Before.", ...server.heard].join(" ");
  await entry.fill("Before.");
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Stop / })).toBeVisible();
  // The words show up while they are still talking.
  await talkFor(page, 1.5);
  await expect(entry).toHaveValue(/^Before\. One\./);
  // The connection is gone for a while in the middle.
  server.down = true;
  const before = server.heard.length;
  await talkFor(page, 1.5);
  await expect.poll(() => server.dropped).toBeGreaterThan(0);
  expect(server.heard.length).toBe(before);
  server.down = false;
  await talkFor(page, 3);
  await expect(page.getByRole("button", { name: /^Stop 6:/ })).toBeVisible();
  expect(server.heard.length).toBeGreaterThanOrEqual(4);
  await expect.poll(async () => (await entry.inputValue()) === everything()).toBe(true);

  // Switching tabs ends it, because nothing there shows that the microphone is on. The rest is still written down.
  let sofar = server.heard.length;
  await page.waitForTimeout(500);
  await page.getByRole("tab", { name: "To-dos" }).click();
  // The button looks four times a second whether it can still be seen.
  await page.waitForTimeout(1000);
  await expect.poll(() => server.heard.length).toBeGreaterThan(sofar);
  await page.getByRole("tab", { name: "Journal" }).click();
  await expect(page.getByRole("button", { name: "Talk", exact: true })).toBeVisible();
  await expect.poll(async () => (await entry.inputValue()) === everything()).toBe(true);

  // So does going to another screen.
  sofar = server.heard.length;
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Stop / })).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByRole("link", { name: "Calendar" }).first().click();
  await expect(page).toHaveURL(/\/calendar$/);
  await expect.poll(() => server.heard.length).toBeGreaterThan(sofar);
  await page.getByRole("link", { name: "Plan", exact: true }).first().click();
  await page.getByRole("tab", { name: "Journal" }).click();
  await expect.poll(async () => (await entry.inputValue()) === everything()).toBe(true);
  for (const size of server.sizes) expect(size).toBeGreaterThan(8000);

  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByRole("article").filter({ hasText: everything() })).toBeVisible();
  await expect(entry).toHaveValue("");
});

test("without a connection the recording waits until it can be sent", async ({ page }) => {
  const server = await hear(page);
  await openJournal(page);
  const entry = page.getByRole("textbox", { name: "Journal entry" });
  await page.getByRole("button", { name: "Talk", exact: true }).click();
  await talkFor(page, 1.5);
  await expect(entry).toHaveValue(/^One\./);
  // However much there is already, the button to stop stays in view.
  await expect(page.getByRole("button", { name: /^Stop / })).toBeInViewport();
  server.down = true;
  await talkFor(page, 1);
  const before = server.heard.length;
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: /^Stop / }).click();
  await expect(page.getByRole("button", { name: "Writing it down…" })).toBeVisible();
  // The tries are seconds apart, and each has to fail before the next one is planned.
  await expect(async () => {
    await page.clock.runFor(3_000);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 300 });
  }).toPass();
  await expect(page.getByText("Your recording is still here.")).toBeVisible();
  expect(server.heard.length).toBe(before);
  server.down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Talk", exact: true })).toBeVisible();
  expect(server.heard.length).toBeGreaterThan(before);
  await expect(entry).toHaveValue(server.heard.join(" "));
});

test("an entry of an hour is saved whole and starts folded", async ({ page }) => {
  await hear(page);
  await openJournal(page);
  const hour = `${"I went for a run and then I thought about work. ".repeat(1900)}The very last words.`;
  await page.getByRole("textbox", { name: "Journal entry" }).fill(hour);
  await page.getByRole("button", { name: "Save entry" }).click();
  const saved = page.getByRole("article");
  await expect(saved).toContainText("I went for a run");
  await expect(saved).not.toContainText("The very last words.");
  await saved.getByRole("button", { name: "Show all" }).click();
  await expect(saved).toContainText("The very last words.");
});
