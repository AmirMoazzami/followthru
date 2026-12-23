import "server-only";
import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import { z } from "zod";
import { coachProvider, serverConfig } from "./config";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

type JsonSchema = Record<string, unknown>;

const TIMEOUT_MS = 30_000;
let bedrock: AnthropicBedrock | null = null;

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
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Anthropic responded ${res.status}`);
  const json = (await res.json()) as { content?: { type: string; text?: string }[] };
  return (json.content ?? [])
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("\n")
    .trim();
}

async function call(system: string, turns: ChatTurn[], maxTokens: number, schema?: JsonSchema): Promise<string | null> {
  const provider = coachProvider();
  if (provider === "builtin") return null;
  if (provider === "aws") return callAws(system, turns, maxTokens, schema);
  const full = schema ? `${system}\n\nReturn ONLY JSON that matches this JSON Schema:\n${JSON.stringify(schema)}` : system;
  return provider === "openai" ? callOpenAI(full, turns, maxTokens) : callAnthropic(full, turns, maxTokens);
}

function logFailure(error: unknown) {
  console.error(`[ai] ${coachProvider()} call failed: ${error instanceof Error ? error.message.slice(0, 300) : "unknown"}`);
}

/** Null when no AI is set up or the call failed, so every caller keeps a built-in answer. */
export async function askModel(system: string, turns: ChatTurn[], maxTokens: number): Promise<string | null> {
  try {
    return (await call(system, turns, maxTokens)) || null;
  } catch (error) {
    logFailure(error);
    return null;
  }
}

export async function askJson<T>(system: string, turns: ChatTurn[], maxTokens: number, schema: z.ZodType<T>): Promise<T | null> {
  try {
    const json = z.toJSONSchema(schema) as JsonSchema;
    delete json.$schema;
    const text = await call(system, turns, maxTokens, json);
    return text ? schema.parse(JSON.parse(text.replace(/^```(?:json)?|```$/gm, "").trim())) : null;
  } catch (error) {
    logFailure(error);
    return null;
  }
}
