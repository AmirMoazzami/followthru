import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { askJson, askModel } from "@/lib/server/ai";
import { chooseAi, coachFor } from "@/lib/server/ai-choice";
import { createDemoUser, getAuth, createSession, userView } from "@/lib/server/auth";
import { suggestPlan } from "@/lib/server/coach";
import { giveFeedback, giveWarning, handleCoachMessage } from "@/lib/server/coach-chat";
import { coachProvider } from "@/lib/server/config";
import { talk, talkSchema } from "@/lib/server/talk";
import { PATCH } from "@/app/api/me/route";

const schema = z.object({ reply: z.string() });
const answers = (body: unknown, status = 200) => vi.fn<typeof fetch>(async () => Response.json(body, { status }));
const said = (text: string, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { parts: [{ text: "hmm", thought: true }, { text }] } }] });

const someone = async (choice?: "gemini" | "none") => {
  const user = await createDemoUser("America/Los_Angeles");
  if (choice) await chooseAi(user.id, choice);
  return user;
};

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("AWS_AI_REGION", "us-west-2");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("asking before anything goes to an AI", () => {
  it("sends nothing until they say yes, from any part of the app, and stops when they change their mind", async () => {
    const fetch = answers(said("{}"));
    vi.stubGlobal("fetch", fetch);
    const user = await someone();
    const everything = async () => {
      await handleCoachMessage(user, "I'm so tired today", false);
      await talk(user, talkSchema.parse({ text: "Call the bank tomorrow at 10", mode: "evening" }));
      await suggestPlan(user.id, { goal: "Run a 10k", why: "", category: "fitness" });
      await giveFeedback(user);
      await giveWarning(user);
    };
    await everything();
    await chooseAi(user.id, "none");
    await everything();
    expect(fetch).not.toHaveBeenCalled();

    await chooseAi(user.id, "gemini");
    await everything();
    expect(fetch).toHaveBeenCalledTimes(5);

    await chooseAi(user.id, "none");
    await everything();
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("only takes a yes for the company that was named, and asks again when it changes", async () => {
    const user = await someone();
    await expect(chooseAi(user.id, "openai")).rejects.toThrow("different AI");
    expect(await coachFor(user.id)).toBe("builtin");

    const { token } = await createSession(user.id, "app");
    const patch = (body: object) =>
      PATCH(new Request("http://localhost/api/me", { method: "PATCH", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({}) });
    const state = async () => userView((await getAuth(new Request("http://localhost", { headers: { authorization: `Bearer ${token}` } })))!.user).ai;
    expect(await state()).toBe("ask");
    expect((await (await patch({ aiChoice: "gemini" })).json()).user.ai).toBe("on");
    // The phone sends its time zone on its own; that must not touch the answer.
    expect((await (await patch({ timezone: "Europe/Paris" })).json()).user).toMatchObject({ ai: "on", timezone: "Europe/Paris" });
    expect([await state(), await coachFor(user.id)]).toEqual(["on", "gemini"]);

    vi.stubEnv("GEMINI_API_KEY", "");
    expect([await state(), await coachFor(user.id)]).toEqual(["ask", "builtin"]);
    vi.stubEnv("AWS_AI_REGION", "");
    expect(await state()).toBe("unavailable");
    await chooseAi(user.id, "none");
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    expect(await state()).toBe("off");
  });
});

describe("Gemini", () => {
  it("is used before AWS, and AWS still answers without a key", () => {
    expect(coachProvider()).toBe("gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(coachProvider()).toBe("aws");
  });

  it("sends the chat, asks for JSON and leaves out the thinking", async () => {
    const fetch = answers(said('{"reply":"Start with the gym."}'));
    vi.stubGlobal("fetch", fetch);
    const turns = [{ role: "user" as const, content: "Hi" }, { role: "assistant" as const, content: "Hello" }, { role: "user" as const, content: "What first?" }];
    expect(await askJson((await someone("gemini")).id, "Be brief.", turns, 500, schema)).toEqual({ reply: "Start with the gym." });
    const [url, init] = fetch.mock.calls[0]!;
    const body = JSON.parse(String(init!.body));
    expect(String(url)).not.toContain("test-key");
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["user", "model", "user"]);
    expect(body.systemInstruction.parts[0].text).toBe("Be brief.");
    expect(body.generationConfig.responseJsonSchema.properties.reply.type).toBe("string");
  });

  it("falls back to the built-in answer when it is blocked, cut off or down", async () => {
    const { id } = await someone("gemini");
    for (const fetch of [answers({ promptFeedback: { blockReason: "SAFETY" } }), answers(said("Half an ans", "MAX_TOKENS")), answers({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota" } }, 429)]) {
      vi.stubGlobal("fetch", fetch);
      expect(await askModel(id, "Be brief.", [{ role: "user", content: "Hi" }], 100)).toBeNull();
    }
  });
});
