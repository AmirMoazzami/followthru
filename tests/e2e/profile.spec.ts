import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// Demo accounts are limited to 10 an hour per address, so every run of a test gets its own.
test.beforeEach(({ context }, { testId, repeatEachIndex }) => context.setExtraHTTPHeaders({ "x-forwarded-for": `${testId}-${repeatEachIndex}` }));

const isPng = (bytes: Uint8Array | number[]) => [...bytes.slice(1, 4)].map((b) => String.fromCharCode(b)).join("") === "PNG";
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** A demo goal of three days that ends with everything done, without clicking through the whole setup. */
async function winGoal(page: Page) {
  await page.evaluate(async () => {
    const send = async (path: string, body: object) => {
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
      return res.json();
    };
    const { challenge } = await send("/api/challenges", {
      title: "Run every morning", why: "I want to keep up with my kids.", category: "fitness", tasks: [{ title: "Run 3 km", dueMinutes: 1430 }],
      coachCheckIn: false, days: 3, startOption: "tomorrow", stakeCents: 12300, latePenaltyPct: 5, lifelines: 1, charityId: "american-cancer-society",
    });
    await send(`/api/challenges/${challenge.id}/pay`, {});
    for (let day = 0; day < 3; day++) {
      await send("/api/demo/time-travel", { challengeId: challenge.id, to: "next_day" });
      await send(`/api/challenges/${challenge.id}/checkin`, { taskId: challenge.tasks[0].id });
    }
    await send("/api/demo/time-travel", { challengeId: challenge.id, to: "end" });
  });
}

test("win a goal, share the card, turn the public page on, and off again", async ({ page, browser, isMobile }) => {
  // Stands in for the phone's share sheet, which a test can't tap.
  await page.addInitScript((phone) => {
    const shared: { name: string; type: string; head: number[] }[] = [];
    Object.assign(window, { shared });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: phone ? () => true : undefined });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async ({ files }: { files: File[] }) => {
        for (const f of files) shared.push({ name: f.name, type: f.type, head: [...new Uint8Array(await f.arrayBuffer()).slice(0, 4)] });
      },
    });
  }, isMobile);

  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await page.getByRole("link", { name: "Your profile" }).click();
  await expect(page.getByTestId("rank")).toHaveText("Starter");
  await expect(page.getByText("Win your first goal to become a Contender.")).toBeVisible();

  await winGoal(page);
  await page.reload();
  await expect(page.getByTestId("score")).toHaveText("1:0");
  await expect(page.getByTestId("rank")).toHaveText("Contender");
  await expect(page.getByText("3 of 3", { exact: true })).toBeVisible();
  await expect(page.getByText("27 more kept days to Word Keeper.")).toBeVisible();
  await expect(page.getByText("so only you can see it")).toBeVisible();
  await expect(page.getByRole("group", { name: "Color theme" })).toHaveCount(0);
  expect(await fits(page)).toBe(true);

  const win = page.getByTestId("win");
  await expect(win).toContainText("I want to keep up with my kids.");
  // Practice goals can't go on the public page.
  await expect(win.getByRole("switch")).toHaveCount(0);
  await win.getByRole("button", { name: "Share the card" }).click();
  await expect(page.getByTestId("win-card")).toHaveAttribute("alt", /I told you so\. “I want to keep up with my kids\.” You, day 1\./);
  const share = page.getByRole("button", { name: "Share", exact: true });
  if (isMobile) {
    await share.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: { name: string; type: string; head: number[] }[] }).shared)).toHaveLength(1);
    const [file] = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; head: number[] }[] }).shared);
    expect(file).toMatchObject({ name: "i-told-you-so.png", type: "image/png" });
    expect(isPng(file.head)).toBe(true);
  } else {
    // No share sheet on this computer, so the picture is saved instead.
    const download = page.waitForEvent("download");
    await share.click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("i-told-you-so.png");
    expect(isPng(await readFile(await file.path()))).toBe(true);
  }
  await page.keyboard.press("Escape");

  const toggle = page.getByRole("switch", { name: "Public page" });
  await expect(toggle).toBeDisabled();
  await page.getByLabel("Name on your page").fill("Sam");
  await toggle.click();
  await expect(page.getByText("Your page is on").first()).toBeVisible();
  const link = await page.getByTestId("public-link").innerText();
  expect(link).toMatch(/\/p\/[\w-]{12}$/);

  // Someone else, not signed in.
  const stranger = await (await browser.newContext(isMobile ? { viewport: { width: 375, height: 812 } } : {})).newPage();
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { name: "Sam", exact: true })).toBeVisible();
  await expect(stranger.getByTestId("rank")).toHaveText("Starter");
  await expect(stranger.getByTestId("score")).toHaveText("0:0");
  await expect(stranger.getByText("No wins yet.")).toBeVisible();
  await expect(stranger.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  const html = await (await stranger.request.get(link)).text();
  for (const secret of ["Run every morning", "keep up with my kids", "demo.followthru", "stakeCents"]) expect(html).not.toContain(secret);
  // Only in what people see: Next.js numbers the parts of a page "$123" in its own code.
  expect(await stranger.locator("body").innerText()).not.toContain("$");
  expect(await fits(stranger)).toBe(true);

  await toggle.click();
  await expect(page.getByText("Your page is off", { exact: true })).toBeVisible();
  await expect(page.getByTestId("public-link")).toHaveCount(0);
  await stranger.goto(link);
  await expect(stranger.getByRole("heading", { name: "This page isn't public" })).toBeVisible();
  await expect(stranger.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  expect(await (await stranger.request.get(link)).text()).not.toContain("Sam");
  await stranger.context().close();
});

test("a finished goal says I told you so, a lost one doesn't", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("demo-sign-in").click();
  await expect(page.getByRole("heading", { name: "No active goal." })).toBeVisible();
  await winGoal(page);
  await page.goto("/profile");
  await page.getByTestId("win").getByRole("link", { name: "Run every morning" }).click();
  const told = page.getByRole("region", { name: "I told you so." });
  await expect(told).toContainText("I want to keep up with my kids.");
  await expect(told).toContainText("You, day 1");
  await expect(told.getByRole("button", { name: "Share the card" })).toBeVisible();

  const lost = await page.evaluate(async () => {
    const send = async (path: string, body: object) =>
      (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const { challenge } = await send("/api/challenges", {
      title: "Read every day", why: "Less scrolling.", category: "learning", tasks: [{ title: "Read 20 pages", dueMinutes: 1320 }],
      days: 7, startOption: "tomorrow", stakeCents: 2500, latePenaltyPct: 0, lifelines: 0, charityId: "american-cancer-society",
    });
    await send(`/api/challenges/${challenge.id}/pay`, {});
    await send(`/api/challenges/${challenge.id}/quit`, { confirm: "QUIT" });
    return challenge.id as string;
  });
  await page.goto(`/goals/${lost}`);
  await expect(page.getByText("it counts as a comeback")).toBeVisible();
  await expect(page.getByRole("heading", { name: "I told you so." })).toHaveCount(0);
  await page.goto("/profile");
  await expect(page.getByTestId("score")).toHaveText("1:1");
});
