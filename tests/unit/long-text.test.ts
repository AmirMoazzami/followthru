import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LONG_TEXT } from "@/lib/catalog";
import { createDemoUser } from "@/lib/server/auth";
import { shorten } from "@/lib/server/coach-chat";
import { LONG_BODY, readJson } from "@/lib/server/http";
import { createJournalEntry, journalSchema, listJournal } from "@/lib/server/journal";
import { describeMemories, memoryInput, recall, remember } from "@/lib/server/memories";
import { rateLimit } from "@/lib/server/rate-limit";

const zone = "America/Los_Angeles";
const long = (last: string) => `${"I talked about my day.\n".repeat(4000)}${last}`;
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });

describe("an hour of talking", () => {
  it("is saved in the journal down to the last word", async () => {
    const user = await createDemoUser(zone);
    const input = await readJson(post({ body: long("The end."), mood: null }), journalSchema, LONG_BODY);
    await createJournalEntry(user, input);
    expect((await listJournal(user.id))[0].body).toBe(long("The end."));
  });

  it("is turned down with a reason instead of being cut", async () => {
    const tooLong = "word ".repeat(LONG_TEXT / 5) + "more";
    await expect(readJson(post({ body: tooLong, mood: null }), journalSchema, LONG_BODY)).rejects.toThrow("Split it in two");
    expect(memoryInput.safeParse({ body: tooLong }).success).toBe(false);
    await expect(readJson(post({ body: long("") }), z.object({ body: z.string() }))).rejects.toThrow("too large");
  });

  it("shows the coach the part of a long note that was asked about", async () => {
    const user = await createDemoUser(zone);
    await remember(user, "note", long("The garage code is 4412."));
    const asked = describeMemories(await recall(user.id, "What's the garage code?"), "What's the garage code?");
    expect(asked).toContain("4412");
    expect(asked.length).toBeLessThan(1200);
    expect(describeMemories(await recall(user.id))).not.toContain("4412");
  });

  it("gives the coach the beginning and the end of a long day", () => {
    expect(shorten("short", 6000)).toBe("short");
    const seen = shorten(`Slept badly. ${long("Tomorrow I start at six.")}`, 6000);
    expect(seen).toMatch(/^Slept badly\./);
    expect(seen).toMatch(/Tomorrow I start at six\.$/);
    expect(seen.length).toBeLessThan(6100);
  });
});

describe("the daily limit on talking", () => {
  it("counts seconds, not recordings", async () => {
    const key = `test:${crypto.randomUUID()}`;
    for (let i = 0; i < 90; i++) await rateLimit(key, 100, 60, "Enough", 1);
    await rateLimit(key, 100, 60, "Enough", 10);
    await expect(rateLimit(key, 100, 60, "Enough", 1)).rejects.toThrow("Enough");
  });
});
