import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { askJson, askModel } from "@/lib/server/ai";
import { coachProvider } from "@/lib/server/config";

const schema = z.object({ reply: z.string() });
const answers = (body: unknown, status = 200) => vi.fn<typeof fetch>(async () => Response.json(body, { status }));
const said = (text: string, finishReason = "STOP") => ({ candidates: [{ finishReason, content: { parts: [{ text: "hmm", thought: true }, { text }] } }] });

describe("Gemini", () => {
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

  it("is used before AWS, and AWS still answers without a key", () => {
    expect(coachProvider()).toBe("gemini");
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(coachProvider()).toBe("aws");
  });

  it("sends the chat, asks for JSON and leaves out the thinking", async () => {
    const fetch = answers(said('{"reply":"Start with the gym."}'));
    vi.stubGlobal("fetch", fetch);
    const turns = [{ role: "user" as const, content: "Hi" }, { role: "assistant" as const, content: "Hello" }, { role: "user" as const, content: "What first?" }];
    expect(await askJson("Be brief.", turns, 500, schema)).toEqual({ reply: "Start with the gym." });
    const [url, init] = fetch.mock.calls[0]!;
    const body = JSON.parse(String(init!.body));
    expect(String(url)).not.toContain("test-key");
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["user", "model", "user"]);
    expect(body.systemInstruction.parts[0].text).toBe("Be brief.");
    expect(body.generationConfig.responseJsonSchema.properties.reply.type).toBe("string");
  });

  it("falls back to the built-in answer when it is blocked, cut off or down", async () => {
    for (const fetch of [answers({ promptFeedback: { blockReason: "SAFETY" } }), answers(said("Half an ans", "MAX_TOKENS")), answers({ error: { status: "RESOURCE_EXHAUSTED", message: "Quota" } }, 429)]) {
      vi.stubGlobal("fetch", fetch);
      expect(await askModel("Be brief.", [{ role: "user", content: "Hi" }], 100)).toBeNull();
    }
  });
});
