import "server-only";
import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import { z } from "zod";
import type { CoachProvider } from "@/lib/types";
import { coachFor } from "./ai-choice";
import { serverConfig } from "./config";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

type JsonSchema = Record<string, unknown>;

const TIMEOUT_MS = 30_000;
/** An hour of talking takes longer to read, but the browser and the load balancer wait two minutes at most. */
const timeoutFor = (turns: ChatTurn[]) => Math.min(100_000, TIMEOUT_MS + turns.reduce((sum, t) => sum + t.content.length, 0));
let bedrock: AnthropicBedrock | null = null;

/** Thinking counts toward Gemini's output limit, so it gets room of its own on top of the answer. */
const GEMINI_THINKING_ROOM = 4096;

interface GeminiReply {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  promptFeedback?: { blockReason?: string };
}

/** generateContent and not the Interactions API, which keeps conversations on Google's side. */
async function callGemini(system: string, turns: ChatTurn[], maxTokens: number, schema?: JsonSchema): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${serverConfig.geminiModel()}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": serverConfig.geminiKey() ?? "", "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: turns.map((turn) => ({ role: turn.role === "assistant" ? "model" : "user", parts: [{ text: turn.content }] })),
      generationConfig: {
        maxOutputTokens: maxTokens + GEMINI_THINKING_ROOM,
        thinkingConfig: { thinkingLevel: "low" },
        ...(schema ? { responseMimeType: "application/json", responseJsonSchema: schema } : {}),
      },
    }),
    signal: AbortSignal.timeout(timeoutFor(turns)),
  });
  if (!res.ok) {
    const problem = (await res.json().catch(() => null)) as { error?: { status?: string; message?: string } } | null;
    throw new Error(`Gemini responded ${res.status} ${problem?.error?.status ?? ""} ${problem?.error?.message ?? ""}`.trim());
  }
  const json = (await res.json()) as GeminiReply;
  const answer = json.candidates?.[0];
  if (answer?.finishReason !== "STOP") throw new Error(`stopped with ${answer?.finishReason ?? json.promptFeedback?.blockReason ?? "no answer"}`);
  return (answer.content?.parts ?? []).map((part) => (part.thought ? "" : (part.text ?? ""))).join("").trim();
}

async function callAws(system: string, turns: ChatTurn[], maxTokens: number, schema?: JsonSchema): Promise<string> {
  bedrock ??= new AnthropicBedrock({ awsRegion: serverConfig.awsAiRegion()!, timeout: TIMEOUT_MS, maxRetries: 1 });
  const model = serverConfig.awsAiModel();
  const res = await bedrock.messages.create({
    model,
    max_tokens: maxTokens,
    system,
    messages: turns,
    output_config: {
      ...(model.includes("haiku-4-5") ? {} : { effort: "low" as const }),
      ...(schema ? { format: { type: "json_schema" as const, schema } } : {}),
    },
  });
  if (res.stop_reason !== "end_turn") throw new Error(`stopped with ${res.stop_reason}`);
  return res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

async function callOpenAI(system: string, turns: ChatTurn[], maxTokens: number): Promise<string> {
  const model = serverConfig.openaiModel();
  const body: Record<string, unknown> = {
    model,
    messages: [{ role: "system", content: system }, ...turns],
    max_completion_tokens: /^(gpt-5|o\d)/.test(model) ? Math.max(maxTokens * 4, 2000) : maxTokens,
  };
  if (/^(gpt-5|o\d)/.test(model)) body.reasoning_effort = "low";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${serverConfig.openaiKey()}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutFor(turns)),
  });
  if (!res.ok) throw new Error(`OpenAI responded ${res.status}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return json.choices?.[0]?.message?.content?.trim() ?? "";
}

async function callAnthropic(system: string, turns: ChatTurn[], maxTokens: number): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": serverConfig.anthropicKey() ?? "",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({ model: serverConfig.anthropicModel(), max_tokens: maxTokens, system, messages: turns }),
    signal: AbortSignal.timeout(timeoutFor(turns)),
  });
  if (!res.ok) throw new Error(`Anthropic responded ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (json.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("\n")
    .trim();
}

async function call(provider: CoachProvider, system: string, turns: ChatTurn[], maxTokens: number, schema?: JsonSchema): Promise<string | null> {
  if (provider === "builtin") return null;
  if (provider === "gemini") return callGemini(system, turns, maxTokens, schema);
  if (provider === "aws") return callAws(system, turns, maxTokens, schema);
  const full = schema ? `${system}\n\nReturn ONLY JSON that matches this JSON Schema:\n${JSON.stringify(schema)}` : system;
  return provider === "openai" ? callOpenAI(full, turns, maxTokens) : callAnthropic(full, turns, maxTokens);
}

/**
 * The only way out to an AI. It looks up whether this person said yes, every time, so no caller can
 * forget to. Null when they didn't, when no AI is set up or when it failed: every caller keeps a built-in answer.
 */
async function ask<T>(userId: string, read: (provider: CoachProvider) => Promise<T | null>): Promise<T | null> {
  let provider: CoachProvider | null = null;
  try {
    provider = await coachFor(userId);
    return await read(provider);
  } catch (error) {
    console.error(`[ai] ${provider ? `${provider} call` : "permission check"} failed: ${error instanceof Error ? error.message.slice(0, 300) : "unknown"}`);
    return null;
  }
}

export function askModel(userId: string, system: string, turns: ChatTurn[], maxTokens: number): Promise<string | null> {
  return ask(userId, async (provider) => (await call(provider, system, turns, maxTokens)) || null);
}

export function askJson<T>(userId: string, system: string, turns: ChatTurn[], maxTokens: number, schema: z.ZodType<T>): Promise<T | null> {
  return ask(userId, async (provider) => {
    const json = z.toJSONSchema(schema) as JsonSchema;
    delete json.$schema;
    const text = await call(provider, system, turns, maxTokens, json);
    return text ? schema.parse(JSON.parse(text.replace(/^```(?:json)?|```$/gm, "").trim())) : null;
  });
}
