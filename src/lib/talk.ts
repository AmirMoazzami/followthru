import type { Priority } from "./planner";
import { parseQuickTodo } from "./quick-todo";

export type TalkAction =
  | { type: "add"; title: string; date: string; time: string | null; minutes: number; priority: Priority; appointment: boolean }
  | { type: "move"; ref: string; date: string | null; time: string | null }
  | { type: "change"; ref: string; title: string | null; minutes: number | null; priority: Priority | null }
  | { type: "done"; ref: string }
  | { type: "drop"; ref: string }
  | { type: "remember"; kind: "note" | "fact" | "struggle"; text: string }
  | { type: "better"; ref: string }
  | { type: "distracted"; by: string; minutes: number | null }
  | { type: "replan" };

export interface TalkContext {
  /** Everything said at night about tomorrow, or a quick change right now. */
  mode: "now" | "evening";
  today: string;
  tomorrow: string;
  todos: { ref: string; title: string }[];
}

const NEED = /\b(?:i(?:'ll| will)?\s+)?(?:need to|have to|got to|gotta|must|should|want to|going to|plan to)\s+/i;
/** "My back hurts" or "I skipped lunch" is a story, not a to-do. */
const STORY = /^(?:i|i'm|i've|i was|my|it|it's|the|that|this|there|we|he|she|they|today|yesterday|last night)\b/i;
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter((w) => !["the", "and", "with", "for"].includes(w)) ?? []);

/** The to-do that shares the most words with what was said. */
export function findTodo(said: string, todos: TalkContext["todos"]): string | null {
  const spoken = words(said);
  let best: { ref: string; score: number } | null = null;
  for (const todo of todos) {
    const mine = words(todo.title);
    const score = [...mine].filter((w) => spoken.has(w)).length / Math.max(1, mine.size);
    if (score >= 0.5 && (!best || score > best.score)) best = { ref: todo.ref, score };
  }
  return best?.ref ?? null;
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const tidy = (s: string) => {
  const t = s.replace(/^(?:and|also|then|so|please|to)\s+/i, "").replace(/[\s,.!]+$/, "").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Understands plain requests without any AI, so talking to the app always does something sensible. */
export function readTalk(text: string, ctx: TalkContext): TalkAction[] {
  const actions: TalkAction[] = [];
  let planning = false;
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const said = sentence.trim().replace(/[.!?]+$/, "").replace(/^(?:and|also|then|so|please)\s+/i, "");
    if (said === "") continue;

    const note = /^(?:please\s+)?(?:remember(?: that)?|note(?: that)?|take a note:?|don'?t forget(?: that)?)[:\s]+(.+)$/i.exec(said);
    if (note) {
      actions.push({ type: "remember", kind: "note", text: tidy(note[1]) });
      continue;
    }
    if (/\b(?:replan|rebuild|reorganize|reorganise|rearrange)\b.*\b(?:day|schedule|calendar)\b/i.test(said)) {
      actions.push({ type: "replan" });
      continue;
    }
    const move = /^(?:move|push|postpone|reschedule|shift)\s+(.+?)\s+(?:to|until|till)\s+(.+)$/i.exec(said);
    const ref = findTodo(move?.[1] ?? said, ctx.todos);
    if (move && ref) {
      const when = parseQuickTodo(`x ${move[2]}`);
      actions.push({
        type: "move",
        ref,
        date: when.tomorrow ? ctx.tomorrow : when.startMinutes !== null ? ctx.today : null,
        time: when.startMinutes === null ? null : hhmm(when.startMinutes),
      });
      continue;
    }
    if (ref && /^(?:i(?:'m| am|'ve| have)?\s+)?(?:did|done|finished|completed)\b|\bis done$/i.test(said)) {
      actions.push({ type: "done", ref });
      continue;
    }
    if (ref && /^(?:cancel|delete|remove|drop|forget)\b/i.test(said)) {
      actions.push({ type: "drop", ref });
      continue;
    }

    // At night people tell a story, so only what they say they need to do becomes a to-do.
    const need = NEED.exec(said);
    if (need || /^tomorrow\b/i.test(said)) planning = true;
    else if (STORY.test(said) || (ctx.mode === "evening" && !planning)) continue;
    const list = need ? said.slice(need.index + need[0].length) : said.replace(/^tomorrow[,:\s]+/i, "");
    const day = /\btomorrow\b/i.test(said) || ctx.mode === "evening" ? ctx.tomorrow : ctx.today;
    for (const item of list.split(/\s*,\s*(?:and\s+(?:then\s+)?)?|\s+and\s+(?:then\s+)?/i)) {
      const parsed = parseQuickTodo(tidy(item.replace(NEED, "")));
      if (!/[a-z]{2}/i.test(parsed.title)) continue;
      actions.push({
        type: "add",
        title: parsed.title.slice(0, 120),
        date: day,
        time: parsed.startMinutes === null ? null : hhmm(parsed.startMinutes),
        minutes: parsed.durationMinutes ?? 30,
        priority: parsed.priority ?? 2,
        appointment: false,
      });
    }
  }
  return actions;
}
