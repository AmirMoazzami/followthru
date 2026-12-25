import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { LONG_TEXT } from "@/lib/catalog";
import { plural, timeInputToMinutes } from "@/lib/format";
import { readTalk, type TalkAction } from "@/lib/talk";
import type { TalkResult, TodoView } from "@/lib/types";
import { askJson } from "./ai";
import { coachFor } from "./ai-choice";
import { builtinMemories, crisisReply } from "./coach";
import { saidDistractions } from "@/lib/distractions";
import { local, type Person } from "./day-settings";
import { sql, transaction } from "./db";
import { logSaid, noGoList, undoSlips } from "./focus";
import { HttpError } from "./http";
import { newId } from "./ids";
import { createJournalEntry } from "./journal";
import { describeMemories, recall, remember, updateMemory } from "./memories";
import { rateLimit } from "./rate-limit";
import { createTodo, createTodoSchema, deleteTodo, listTodos, postponeTodo, replanTodos, updateTodo } from "./todos";

export const talkSchema = z.object({
  text: z.string().trim().min(1, "Say or type something first").max(LONG_TEXT, "That's too long for one go. Split it in two."),
  mode: z.enum(["now", "evening"]).default("now"),
  mood: z.number().int().min(1).max(5).nullable().default(null),
});

const UNDO_MINUTES = 15;
const priority = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const ref = z.string();
const answerSchema = z.object({
  reply: z.string(),
  actions: z.array(
    z.union([
      z.object({ type: z.literal("add"), title: z.string(), date: z.string(), time: z.string().nullable(), minutes: z.number(), priority, appointment: z.boolean() }),
      z.object({ type: z.literal("move"), ref, date: z.string().nullable(), time: z.string().nullable() }),
      z.object({ type: z.literal("change"), ref, title: z.string().nullable(), minutes: z.number().nullable(), priority: priority.nullable() }),
      z.object({ type: z.literal("done"), ref }),
      z.object({ type: z.literal("drop"), ref }),
      z.object({ type: z.literal("remember"), kind: z.enum(["note", "fact", "struggle"]), text: z.string() }),
      z.object({ type: z.literal("better"), ref }),
      z.object({ type: z.literal("distracted"), by: z.string(), minutes: z.number().nullable() }),
      z.object({ type: z.literal("replan") }),
    ]),
  ),
});

const RULES = `You run the day planner and memory inside FollowThru. The person talks or types freely, often from speech-to-text. Turn it into actions, and write a short reply.

Actions:
- add: a new to-do. title: a few words, starting with a verb. date: YYYY-MM-DD. time: HH:MM in 24 hours only when they gave one, otherwise null and the planner finds the best free time. minutes: how long they said, or your realistic estimate from 5 to 240. priority: 1 for what they call most important, urgent, or what has serious consequences today, 3 for nice to have, otherwise 2. appointment: true only when other people or a booking fix the time.
- move: an existing to-do to a new day or time. date and time both null means the next free time later on.
- change: rename a to-do, or set how long it takes or its priority. Null leaves a field as it is.
- done: they finished it. drop: they no longer want it.
- remember: kind note for anything they ask you to note or remember, fact for lasting facts about their life that help planning, struggle for a physical or mental difficulty or bad habit they mention. Write text as one short sentence in second person.
- better: a remembered struggle (ref like m3) they say is over.
- distracted: something that already pulled them off their work or goals. by: the thing itself in 1 to 3 words, like Instagram, using the no-go list's own word when it's the same thing. minutes: how long, only if they said. Use this instead of remember for distractions.
- replan: they want the rest of today laid out again.

Rules:
- Only use refs from the lists below. If what they mean isn't on the list, say so in the reply and take no action for it.
- Don't add a to-do that is already on the list. Don't remember what is already remembered.
- What already happened is not a to-do. Wishes and complaints are not to-dos unless they say they want to do something about them.
- When they ask a question, answer it from the plan and the memory. If it isn't there, say you don't have it.
- The reply is one or two short sentences, warm and plain. Don't list the changes and don't state times you picked, because the app shows both.
- If they mention self-harm or suicide, take no actions and point them with care to local emergency services or a crisis line (in the US, call or text 988).`;

type Ref = { ref: string; todo: TodoView };

/** Past midnight, "tomorrow" still means the day after you sleep. */
function spokenDays(now: Date, zone: string) {
  const { date, minutes } = local(now, zone);
  const base = DateTime.fromISO(date);
  const today = minutes < 4 * 60 ? base.minus({ days: 1 }) : base;
  return { today: today.toISODate()!, tomorrow: today.plus({ days: 1 }).toISODate()! };
}

async function understand(user: Person, input: z.infer<typeof talkSchema>, refs: Ref[], now: Date) {
  const days = spokenDays(now, user.timezone);
  const [memories, noGo] = await Promise.all([recall(user.id, input.text), noGoList(user, now)]);
  const at = DateTime.fromJSDate(now, { zone: user.timezone });
  const when = (t: TodoView) => DateTime.fromISO(t.scheduledAt, { zone: user.timezone }).toFormat("yyyy-MM-dd HH:mm");
  const system = `${RULES}

Now it is ${at.toFormat("cccc yyyy-MM-dd HH:mm")}. "Today" is ${days.today}, "tomorrow" is ${days.tomorrow}.
Coming days: ${Array.from({ length: 8 }, (_, i) => DateTime.fromISO(days.today).plus({ days: i }).toFormat("cccc yyyy-MM-dd")).join(", ")}.
${input.mode === "evening" ? `This is their evening journal. What they say they need to do is for ${days.tomorrow} unless they name another day.` : ""}

To-dos:
${refs.map(({ ref: r, todo }) => `${r}: ${todo.title}, ${when(todo)}, ${todo.durationMinutes} min, priority ${todo.priority}`).join("\n") || "None."}

Memory:
${describeMemories(memories, input.text)}

No-go list (what pulls them off their goals): ${noGo.slice(0, 20).map((n) => n.label).join(", ") || "empty"}.`;
  const answer = await askJson(user.id, system, [{ role: "user", content: input.text }], Math.min(16_000, 4000 + Math.round(input.text.length / 5)), answerSchema);
  if (answer) return { ...answer, days, memories, ai: true };
  const actions: TalkAction[] = readTalk(input.text, { mode: input.mode, ...days, todos: refs.map(({ ref: r, todo }) => ({ ref: r, title: todo.title })) });
  actions.push(...builtinMemories(input.text).map((m) => ({ type: "remember" as const, kind: m.kind, text: m.text })));
  actions.push(...saidDistractions(input.text).map((d) => ({ type: "distracted" as const, ...d })));
  return { reply: "", actions, days, memories, ai: false };
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

/** Turns what someone said into changes to their plan and memory. Everything it did can be undone for 15 minutes. */
export async function talk(user: Person & { name: string }, input: z.infer<typeof talkSchema>, now = new Date()): Promise<TalkResult> {
  await rateLimit(`talk:${user.id}`, (await coachFor(user.id)) === "builtin" ? 500 : 100, 86_400, "That's a lot of talking for one day. Add the rest by hand on the Plan screen.");
  if (input.mode === "evening") await createJournalEntry(user, { body: input.text, mood: input.mood }, now);
  const crisis = crisisReply(input.text, user.name);
  if (crisis) return { reply: crisis, changes: [], undoId: null };
  const open = (await listTodos(user, now)).filter((t) => t.status === "open");
  const refs = open.map((todo, i) => ({ ref: `t${i + 1}`, todo }));
  const { reply, actions, days, memories, ai } = await understand(user, input, refs, now);
  const before = await sql("select * from todos where user_id = $1 and status = 'open'", [user.id]);

  const realToday = local(now, user.timezone).date;
  const changes: string[] = [];
  const createdMemories: string[] = [];
  const resolvedMemories: string[] = [];
  const createdSlips: string[] = [];
  const label = (t: TodoView) => {
    const at = DateTime.fromISO(t.scheduledAt, { zone: user.timezone });
    const date = at.toISODate();
    const day = date === days.today ? "today" : date === days.tomorrow ? "tomorrow" : at.toFormat("ccc, LLL d");
    return `${t.title}: ${day} at ${at.toFormat("h:mm a")}`;
  };
  const byRef = (r: string) => refs.find((x) => x.ref === r)?.todo;
  const added: string[] = [];

  const run = async (a: TalkAction) => {
    if (a.type === "remember") {
      const saved = await remember(user, a.kind, a.text, now);
      if (saved) {
        createdMemories.push(saved.id);
        changes.push(a.kind === "struggle" ? `I'll check back on this: ${saved.body}` : `Remembered: ${saved.body}`);
      }
      return;
    }
    if (a.type === "better") {
      const hit = memories.find((m) => m.ref === a.ref);
      if (hit) {
        await updateMemory(user.id, hit.memory.id, { resolved: true });
        resolvedMemories.push(hit.memory.id);
        changes.push(`Glad that's better: ${hit.memory.body}`);
      }
      return;
    }
    if (a.type === "distracted") {
      for (const slip of await logSaid(user, [a], now)) {
        createdSlips.push(slip.id);
        changes.push(`On your no-go list: ${slip.label}`);
      }
      return;
    }
    if (a.type === "replan") {
      const { moved } = await replanTodos(user, now);
      changes.push(moved === 0 ? "Your day already fits" : `Day laid out again, ${plural(moved, "to-do")} moved`);
      return;
    }
    if (a.type === "add") {
      const startMinutes = a.time === null ? null : timeInputToMinutes(a.time.padStart(5, "0"));
      const parsed = createTodoSchema.parse({
        title: a.title.slice(0, 120),
        priority: a.priority,
        durationMinutes: clamp(a.minutes, 5, 480),
        date: a.date < realToday ? realToday : a.date,
        ...(startMinutes === null ? {} : { startMinutes, fixed: a.appointment }),
      });
      added.push((await createTodo(user, parsed, now)).todo.id);
      return;
    }
    const todo = byRef(a.ref);
    if (!todo) return;
    if (a.type === "done") {
      await updateTodo(user, todo.id, { done: true }, now);
      changes.push(`Done: ${todo.title}`);
    } else if (a.type === "drop") {
      await deleteTodo(user, todo.id);
      changes.push(`Removed: ${todo.title}`);
    } else if (a.type === "change") {
      const next = await updateTodo(user, todo.id, {
        ...(a.title ? { title: a.title.slice(0, 120) } : {}),
        ...(a.minutes ? { durationMinutes: clamp(a.minutes, 5, 480) } : {}),
        ...(a.priority ? { priority: a.priority } : {}),
      }, now);
      changes.push(`Changed: ${label(next)}, ${next.durationMinutes} min`);
    } else {
      const minutes = a.time === null ? null : timeInputToMinutes(a.time.padStart(5, "0"));
      const current = DateTime.fromISO(todo.scheduledAt, { zone: user.timezone });
      if (minutes === null && a.date !== null && a.date > current.toISODate()!) {
        // A new day without a time: let the planner find the slot on that day.
        const { todo: copy } = await createTodo(user, createTodoSchema.parse({
          title: todo.title, priority: todo.priority, durationMinutes: todo.durationMinutes, remindMinutes: todo.remindMinutes, date: a.date,
        }), now);
        const next = await updateTodo(user, todo.id, slotOf(copy, user.timezone), now);
        await deleteTodo(user, copy.id);
        changes.push(`Moved ${label(next)}`);
      } else if (minutes === null) {
        changes.push(`Moved ${label((await postponeTodo(user, todo.id, "later", now)).todo)}`);
      } else {
        const next = await updateTodo(user, todo.id, { date: a.date ?? current.toISODate()!, startMinutes: minutes }, now);
        changes.push(`Moved ${label(next)}`);
      }
    }
  };

  // Set times first, then the rest by importance, so the best free time goes to what matters most.
  const order = (a: TalkAction) => (a.type !== "add" ? 0 : a.time !== null ? 1 : 1 + a.priority);
  for (const action of [...(actions as TalkAction[])].sort((a, b) => order(a) - order(b))) {
    try {
      await run(action);
    } catch (error) {
      if (!(error instanceof HttpError) && !(error instanceof z.ZodError)) throw error;
      const what = action.type === "add" ? action.title : "ref" in action ? (byRef(action.ref)?.title ?? "One change") : "One change";
      changes.push(`Couldn't do "${what}": ${error instanceof HttpError ? error.message : "I didn't catch the day or time."}`);
    }
  }
  const after = await listTodos(user, now);
  const placed = added.map((id) => after.find((t) => t.id === id)).filter((t) => t !== undefined);
  changes.unshift(...placed.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)).map(label));

  let undoId: string | null = null;
  if (changes.length > 0) {
    undoId = newId("und");
    await sql("delete from talk_undo where user_id = $1", [user.id]);
    await sql(
      "insert into talk_undo (id, user_id, before, created_todos, created_memories, resolved_memories, created_slips, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8)",
      [undoId, user.id, JSON.stringify(before), JSON.stringify(added), JSON.stringify(createdMemories), JSON.stringify(resolvedMemories), JSON.stringify(createdSlips), now],
    );
  }
  const fallback =
    input.mode === "evening"
      ? added.length > 0
        ? "Saved. Tomorrow is planned."
        : "Saved to your journal."
      : changes.length > 0
        ? "Done."
        : "I didn't catch anything to change. Try \"call the bank tomorrow at 10\" or \"remember the garage code is 4412\".";
  return { reply: ai ? reply : fallback, changes, undoId };
}

function slotOf(todo: TodoView, zone: string) {
  const at = DateTime.fromISO(todo.scheduledAt, { zone });
  return { date: at.toISODate()!, startMinutes: at.hour * 60 + at.minute };
}

/** Puts the plan and memory back to how they were before the last thing said. The journal entry stays. */
export async function undoTalk(userId: string, id: string, now = new Date()): Promise<void> {
  await transaction(async (q) => {
    await q("select id from users where id = $1 for update", [userId]);
    const [row] = await q<{ before: { id: string }[]; created_todos: string[]; created_memories: string[]; resolved_memories: string[]; created_slips: string[] }>(
      "delete from talk_undo where id = $1 and user_id = $2 and created_at > $3 returning before, created_todos, created_memories, resolved_memories, created_slips",
      [id, userId, new Date(now.getTime() - UNDO_MINUTES * 60_000)],
    );
    if (!row) throw new HttpError(410, "It's too late to undo that.");
    await q("delete from todos where user_id = $1 and id = any($2::text[])", [userId, [...row.created_todos, ...row.before.map((t) => t.id)]]);
    await q("insert into todos select * from jsonb_populate_recordset(null::todos, $1::jsonb)", [JSON.stringify(row.before)]);
    await q("delete from memories where user_id = $1 and id = any($2::text[])", [userId, row.created_memories]);
    await q("update memories set resolved_at = null where user_id = $1 and id = any($2::text[])", [userId, row.resolved_memories]);
    await undoSlips(userId, row.created_slips, q);
  });
}
