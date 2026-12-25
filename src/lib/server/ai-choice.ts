import "server-only";
import { z } from "zod";
import type { AiState, CoachProvider } from "@/lib/types";
import { coachProvider } from "./config";
import { sql } from "./db";
import { HttpError } from "./http";

/** The provider that was named when they said yes, so a yes never carries over to another company. */
export const aiChoiceSchema = z.enum(["gemini", "aws", "openai", "anthropic", "none"]);

/** Who may answer this person: the AI they said yes to, or the built-in answers. */
export async function coachFor(userId: string): Promise<CoachProvider> {
  const provider = coachProvider();
  if (provider === "builtin") return provider;
  const [row] = await sql<{ ai_choice: string | null }>("select ai_choice from users where id = $1", [userId]);
  return row?.ai_choice === provider ? provider : "builtin";
}

export function aiState(choice: string | null): AiState {
  const provider = coachProvider();
  if (provider === "builtin") return "unavailable";
  if (choice === provider) return "on";
  return choice === "none" ? "off" : "ask";
}

export async function chooseAi(userId: string, choice: z.infer<typeof aiChoiceSchema>): Promise<void> {
  if (choice !== "none" && choice !== coachProvider()) {
    throw new HttpError(409, "The coach runs on a different AI now. Reload to see which one.");
  }
  await sql("update users set ai_choice = $2, ai_choice_at = now() where id = $1", [userId, choice]);
}
