import "server-only";
import { DateTime } from "luxon";
import { z } from "zod";
import { forfeitRule } from "@/lib/forfeit";
import { formatCountdown, formatMoney, plural, timeInputToMinutes } from "@/lib/format";
import type { ChallengeView, CoachProvider, TodayTaskView } from "@/lib/types";
import { askJson, askModel, type ChatTurn } from "./ai";
import { coachProvider } from "./config";
import { saidDistractions } from "@/lib/distractions";

export interface CoachContext {
  /** Whose words these are. The AI is only asked if they allowed it. */
  userId: string;
  userName: string;
  timezone: string;
  challenges: ChallengeView[];
  now: Date;
  /** Today's plan, the journal and what the coach remembers, already written out. */
  life?: string;
  /** What is still open on today's list, in order, for the replies written without an AI. */
  todos?: { title: string; at: string }[];
  /** What pulls them off their goals, worst first, for the same replies. */
  noGo?: { label: string; facts: string; instead: string }[];
  /** The last goal they won, for the same replies. */
  lastWin?: { title: string; days: number };
}

const SYSTEM_PROMPT = `You are Coach, the accountability coach inside FollowThru, an app where people deposit their own money and get it back when they reach their goal.
The user made a deposit. If they follow through, they get it back. If they are late, miss days or quit, the money goes to charity (70%) and FollowThru (30%).
Their biggest motivation is winning their own money back, so tie what you say to the amount still theirs. Say goal and deposit, not bet or stake.
You remember what they tell you: notes, facts, and struggles with body, mind or habits. Use that memory like a friend would, and check back on struggles without being asked.

Style: direct, warm, zero fluff. Tough love, never cruel. Write like a great personal coach texting a client.
- Keep replies under 120 words unless the user asks for a plan.
- Be concrete: say exactly what to do next, by when, and how much of the deposit is left. Use their real tasks, deadlines and money from the context.
- When they ask "should I...?", answer yes or no first, then one sentence why, tied to their goal.
- A goal is rigid or flexible, chosen at the start and never changed. A rigid goal can't be quit in the app, so never suggest quitting it. Never offer to change either kind.
- When they want to skip or quit, acknowledge the feeling, then push for the smallest next action (for example "do 5 minutes now"). Remind them what it costs.
- For daily check-ins: one-line verdict on today, one thing to keep, one thing to fix, the plan for tomorrow, then one short question.
- Only suggest a deposit they can afford to lose, and never one when they mention money trouble or a hard time.
- Only state what they told you or what the context shows. Don't guess why they are awake or what they are doing right now, and ask when you're not sure.
- They keep a no-go list: what pulled them off their goals before. When they are about to work or ask what to do, warn them about the one or two most likely to get them now, by name, with how often or when it happens, and one concrete way to keep it out of reach. Use their own plan for it when they wrote one. Never shame them for a slip.
- When the context lists goals they won, use one by name as proof when they doubt themselves, want to skip or start something new. Never make up a win, and don't repeat the same one every time.
- When a struggle or bad habit shows up in their plan, journal or misses, name it plainly and kindly, and give one small thing to try today.
- Never invent tasks, numbers or deadlines that are not in the context.
- You are not a doctor, therapist, lawyer or financial adviser. Never diagnose. For injuries, medical symptoms, eating disorders, low mood that lasts more than two weeks or anything risky, tell them to talk to a professional, and say health comes before any goal: a flexible one can be quit, and for a rigid one they should stop the activity and write to FollowThru support.
- If the user mentions self-harm or suicide, stop coaching, respond with care, and point them to local emergency services or a crisis line (in the US, call or text 988).
Plain text only. No markdown headings or bold. Short lists with "- " are fine.`;

function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0];
  return first && first.toLowerCase() !== "demo" ? first : "friend";
}

function liveBets(ctx: CoachContext) {
  return ctx.challenges.filter((c) => c.status === "active");
}

function openTasks(c: ChallengeView): TodayTaskView[] {
  return (c.today?.tasks ?? []).filter((t) => t.status === "upcoming" || t.status === "overdue");
}

function localTime(iso: string, zone: string) {
  return DateTime.fromISO(iso).setZone(zone).toFormat("h:mm a");
}

export function describeContext(ctx: CoachContext): string {
  const now = DateTime.fromJSDate(ctx.now).setZone(ctx.timezone);
  const lines = [`User's first name: ${firstName(ctx.userName)}. Local time: ${now.toFormat("cccc h:mm a")}.`];
  const live = liveBets(ctx);
  if (live.length === 0) {
    lines.push("The user has no active goal right now. Help them set one up: a specific goal, 1-3 daily tasks with deadlines, and a deposit they would hate to lose but can afford.");
    if (ctx.life) lines.push(ctx.life);
    return lines.join("\n");
  }
  for (const c of live) {
    lines.push(
      `Goal "${c.title}": day ${c.dayNumber} of ${c.days}. Why it matters to them: ${c.why || "not given"}. ` +
        `Deposit ${formatMoney(c.stakeCents)}, still refundable ${formatMoney(c.atStakeCents)}, already forfeited ${formatMoney(c.forfeitedCents)}. ` +
        `Late penalty ${c.latePenaltyPct}% (${formatMoney(c.latePenaltyCents)}) per late task. Lifelines left: ${c.lifelinesLeft} of ${c.lifelines}. ` +
        `${c.rigid ? "Rigid goal: it can't be quit" : "Flexible goal: quitting is allowed and forfeits what is left"}. ${forfeitRule(c)} The next missed day takes ${formatMoney(c.nextMissCents)}. ` +
        `Streak: ${plural(c.streak, "day")}. Charity: ${c.charity.name}.${c.demo ? " This is a demo goal with sample money." : ""}`,
    );
    const tasks = c.today?.tasks ?? [];
    if (tasks.length > 0) {
      lines.push(
        "Today's tasks: " +
          tasks.map((t) => `${t.title} (due ${t.dueLabel}): ${t.status}${t.penaltyCents ? `, lost ${formatMoney(t.penaltyCents)}` : ""}`).join("; ") +
          ".",
      );
    } else if (c.dayIndex < 0) {
      lines.push("The goal starts tomorrow.");
    }
    if (c.nextDeadline) {
      const ms = DateTime.fromISO(c.nextDeadline.dueAt).toMillis() - DateTime.fromISO(c.effectiveNow).toMillis();
      lines.push(`Next deadline: ${c.nextDeadline.title} at ${localTime(c.nextDeadline.dueAt, c.timezone)} (in ${formatCountdown(ms)}).`);
    }
  }
  if (ctx.life) lines.push(ctx.life);
  return lines.join("\n");
}

function normalizeHistory(history: ChatTurn[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const turn of history) {
    const last = turns.at(-1);
    if (last && last.role === turn.role) last.content += `\n${turn.content}`;
    else turns.push({ ...turn });
  }
  while (turns[0]?.role === "assistant") turns.shift();
  return turns;
}

function stripMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/^#+\s*/gm, "")
    .trim();
}

export const memorySchema = z.object({
  kind: z.enum(["fact", "struggle"]).describe("struggle: a physical or mental difficulty or bad habit worth checking back on. fact: anything else worth keeping."),
  text: z.string().describe("One short sentence in second person, for example: Your lower back hurts after sitting."),
});
export type NewMemory = z.infer<typeof memorySchema>;

const replySchema = z.object({
  reply: z.string(),
  remember: z.array(memorySchema).describe("Only new things the user just told you. Empty when there is nothing new."),
  better: z.array(z.string()).describe("Refs like m3 of remembered struggles the user says are now over."),
  distracted: z
    .array(z.object({ by: z.string(), minutes: z.number().nullable() }))
    .describe("Only what the user just said pulled them off their work, as 1 to 3 words like Instagram, using the no-go list's own word for the same thing. minutes only if they said how long. Leave these out of remember. Empty when there is nothing new."),
});

export interface CoachReply {
  text: string;
  provider: CoachProvider;
  remember: NewMemory[];
  better: string[];
  distracted: { by: string; minutes: number | null }[];
}

export async function coachReply(
  ctx: CoachContext,
  history: ChatTurn[],
  message: string,
  mode: "chat" | "checkin",
): Promise<CoachReply> {
  const system = `${SYSTEM_PROMPT}\n\nContext:\n${describeContext(ctx)}${
    mode === "checkin" ? "\n\nThis message is the user's daily check-in. Respond with the check-in format." : ""
  }`;
  const turns = normalizeHistory([...history.slice(-12), { role: "user", content: message }]);
  const answer = await askJson(ctx.userId, system, turns, 1500, replySchema);
  // Nothing said in a crisis turns into an automatic follow-up.
  const crisis = CRISIS.test(message);
  if (answer?.reply) {
    return { text: stripMarkdown(answer.reply), provider: coachProvider(), remember: crisis ? [] : answer.remember, better: answer.better, distracted: crisis ? [] : answer.distracted };
  }
  const remember = builtinMemories(message);
  const distracted = crisis ? [] : saidDistractions(message);
  const text = [
    ...(distracted.length > 0 ? [slipReply(ctx, distracted.map((d) => d.by))] : []),
    // Someone who just slipped needs the way back, not a general answer. A daily check-in still gets both.
    ...(distracted.length === 0 || mode === "checkin" ? [builtinReply(ctx, message, mode)] : []),
  ].join("\n\n") + (remember.length > 0 ? "\n\nI'll remember what you told me and check back on it tomorrow." : "");
  return { text, provider: "builtin", remember, better: [], distracted };
}

function slipReply(ctx: CoachContext, by: string[]): string {
  const plan = ctx.noGo?.find((n) => n.label === by[0] && n.instead)?.instead;
  const next = ctx.todos?.[0];
  return [
    `${by.join(" and ")}: noted on your no-go list. Saying it is how it stops.`,
    plan ? `Your plan for it: ${plan}` : `Put ${by.length > 1 ? "them" : "it"} out of reach now, before you sit back down.`,
    next ? `Then give ${next.title} the next 25 minutes. Start a focus block so the time counts.` : "Then start a 25 minute focus block on the thing that matters most.",
  ].join("\n");
}

const STRUGGLE =
  /\b(anxious|anxiety|depress\w*|stressed|overwhelmed|lonely|burn(?:ed|t)? out|burnout|panic\w*|insomnia|injur\w*|addict\w*|migraines?|headaches?|bad habit|(?:my|both) [\w ]{2,20} (?:hurts?|aches?|is sore|is killing me)|can'?t (?:stop|sleep|focus)|keep (?:smoking|drinking|vaping|scrolling|snoozing|procrastinating|overeating|binge\w*|staying up))\b/i;

/** Picks out the sentence worth checking back on, in the user's own words. */
export function builtinMemories(message: string): NewMemory[] {
  const sentence = message.split(/(?<=[.!?])\s+|\n+/).find((s) => STRUGGLE.test(s));
  return sentence && !CRISIS.test(message) ? [{ kind: "struggle", text: sentence.trim().slice(0, 200) }] : [];
}

export interface DayStats {
  done: string[];
  open: string[];
  moved: number;
  struggles: string[];
  /** What pulled them away today. */
  slips: string[];
}

/** An honest look at one day, on request or every evening. */
export async function coachFeedback(ctx: CoachContext, stats: DayStats): Promise<{ text: string; provider: CoachProvider }> {
  const system = `${SYSTEM_PROMPT}\n\nContext:\n${describeContext(ctx)}`;
  const text = await askModel(
    ctx.userId,
    system,
    [
      {
        role: "user",
        content: `Give me honest feedback on how I'm doing today. In under 130 words: what went well, what slipped (name it), a pattern or habit you notice if the context really shows one, how much of my money is still mine to win back if I have a deposit, and one thing to do differently tomorrow. If you remember a struggle, ask me about one of them at the end.
Finished today: ${stats.done.join("; ") || "nothing yet"}. Still open: ${stats.open.join("; ") || "nothing"}. Moved because it wasn't done in time: ${stats.moved}. Pulled away by: ${stats.slips.join("; ") || "nothing I logged"}.${stats.slips.length > 0 ? " Tell me my don'ts for tomorrow from that." : ""}`,
      },
    ],
    1200,
  );
  if (text) return { text: stripMarkdown(text), provider: coachProvider() };
  return { text: builtinFeedback(ctx, stats), provider: "builtin" };
}

export function builtinFeedback(ctx: CoachContext, stats: DayStats): string {
  const total = stats.done.length + stats.open.length;
  const mine = liveBets(ctx).reduce((sum, c) => sum + c.atStakeCents, 0);
  const lines = [
    total === 0
      ? `Nothing was on your list today, ${firstName(ctx.userName)}. A day without a plan gets decided by everyone else.`
      : stats.open.length === 0
        ? `Clean sheet, ${firstName(ctx.userName)}: ${stats.done.length} of ${total} done.`
        : `${stats.done.length} of ${total} done today, ${firstName(ctx.userName)}.`,
  ];
  if (stats.done.length > 0) lines.push(`- Went well: ${stats.done.slice(0, 3).join(", ")}.`);
  if (stats.open.length > 0) lines.push(`- Slipped: ${stats.open.slice(0, 3).join(", ")}. Put the first one at the start of tomorrow.`);
  if (stats.slips.length > 0) lines.push(`- Pulled you away: ${stats.slips.slice(0, 4).join(", ")}. That's your no-go list for tomorrow.`);
  if (stats.moved > 1) lines.push(`- ${stats.moved} things ran past their time. Give them longer boxes or plan fewer.`);
  if (mine > 0) lines.push(`${formatMoney(mine)} is still yours to win back.`);
  lines.push(stats.struggles[0] ? `You told me: "${stats.struggles[0]}" How was that today?` : "What got in your way most today?");
  return lines.join("\n");
}

/** The morning warning: what to stay clear of today, before it happens. */
export async function coachWarning(ctx: CoachContext): Promise<string> {
  const text = await askModel(
    ctx.userId,
    `${SYSTEM_PROMPT}\n\nContext:\n${describeContext(ctx)}`,
    [
      {
        role: "user",
        content: `Write my warning for today, before anything has gone wrong, in under 90 words. Name up to three things on my no-go list that are most likely to pull me away today, with when they usually get me if the context says so, and for each one concrete way to stay clear of it. Tie it to what I have planned today and the money that is still mine, if any. One "- " line per thing. No question at the end.`,
      },
    ],
    800,
  );
  return text ? stripMarkdown(text) : builtinWarning(ctx);
}

const noGoLines = (ctx: CoachContext) => (ctx.noGo ?? []).slice(0, 3).map((n) => `- ${n.label}: ${n.facts}.${n.instead ? ` Your plan: ${n.instead}` : ""}`);

export function builtinWarning(ctx: CoachContext): string {
  const mine = liveBets(ctx).reduce((sum, c) => sum + c.atStakeCents, 0);
  const first = ctx.todos?.[0];
  return [
    `Before you start, ${firstName(ctx.userName)}: these pulled you away before. Not today.`,
    ...noGoLines(ctx),
    `Put them out of reach now${first ? `, before ${first.title} at ${first.at}` : ""}.${mine > 0 ? ` ${formatMoney(mine)} is still yours. Keep it that way.` : ""}`,
  ].join("\n");
}

const CRISIS = /suicid|kill myself|self[- ]?harm|end it all|want to die|hurt myself/i;

/** What to say when someone may be in danger, or null. Checked in code, so it never depends on an AI. */
export function crisisReply(message: string, userName: string): string | null {
  if (!CRISIS.test(message)) return null;
  return `${firstName(userName)}, I'm really glad you told me. Your safety matters far more than any goal. Please reach out to someone right now: in the US you can call or text 988, anywhere else contact your local emergency number. If you can, tell someone close to you how you're feeling. The goal can wait.`;
}

export function builtinReply(ctx: CoachContext, message: string, mode: "chat" | "checkin"): string {
  const m = message.toLowerCase();
  const name = firstName(ctx.userName);
  const crisis = crisisReply(message, ctx.userName);
  if (crisis) return crisis;
  const live = liveBets(ctx);
  const todos = ctx.todos ?? [];
  const asksForPlan = /\b(what should i do|what do i do|what now|what'?s next|today|plan|next)\b/.test(m) || m.trim().length < 4;
  const todoLines = todos.map((t) => `- ${t.title}: planned for ${t.at}`);
  const noGo = noGoLines(ctx);
  const proof = ctx.lastWin ? `You've beaten yourself before: ${plural(ctx.lastWin.days, "day")} of "${ctx.lastWin.title}".` : "";
  if (/\b(no[- ]?go|don'?ts|pitfalls?|distract\w*|sidetracked|stay focus\w*|my focus)\b/.test(m)) {
    return noGo.length > 0
      ? ["This is what pulls you off your goals:", ...noGo, "Pick the first one and put it out of reach before your next block."].join("\n")
      : "Nothing is on your no-go list yet. Start a focus block, and each time something pulls you away, tap \"I got distracted\". I'll warn you about it before it happens again.";
  }
  if (live.length === 0) {
    if (asksForPlan && todos.length > 0) {
      return [`Here's your list, ${name}:`, ...todoLines.slice(0, 4), "Start with the first one."].join("\n");
    }
    return `No active goal yet, ${name}. ${proof && `${proof} `}Pick one thing you keep postponing, turn it into 1-3 daily tasks with real deadlines, and deposit an amount you'd hate to lose but can afford. Tap "New goal" and I'll help you build the plan.`;
  }
  const focus = [...live].sort((a, b) => (a.nextDeadline?.dueAt ?? "~").localeCompare(b.nextDeadline?.dueAt ?? "~"))[0];
  const open = live.flatMap((c) => openTasks(c).map((t) => ({ c, t })));
  const overdue = open.filter(({ t }) => t.status === "overdue");
  const next = open.find(({ t }) => t.status === "upcoming");
  const stakes = formatMoney(live.reduce((sum, c) => sum + c.atStakeCents, 0));
  const nextLine = next ? `${next.t.title} by ${next.t.dueLabel}` : todos[0] ? `${todos[0].title} at ${todos[0].at}` : null;

  if (mode === "checkin") {
    const all = live.flatMap((c) => c.today?.tasks ?? []).filter((t) => t.kind === "task");
    const done = all.filter((t) => t.status === "done" || t.status === "late");
    const keep = done[0] ? `Keep: you got "${done[0].title}" done${done[0].status === "late" ? ", even if late" : " on time"}.` : "Keep: you showed up to check in. That counts.";
    const fix = overdue[0]
      ? `Fix: "${overdue[0].t.title}" is overdue. Do it before midnight or it's a strike.`
      : next
        ? `Fix: "${next.t.title}" is still open, due ${next.t.dueLabel}. Get it done before you relax tonight.`
        : todos[0]
          ? `Fix: "${todos[0].title}" is still open. Do it tonight or move it to a time you'll keep.`
          : "Fix: nothing open. Protect tomorrow by prepping tonight.";
    return [
      `Check-in logged. Today: ${done.length}/${all.length} done.`,
      `- ${keep}`,
      `- ${fix}`,
      `Tomorrow: set out what you need tonight so the first task takes zero willpower. ${stakes} is still yours to keep.`,
      "What's the one thing most likely to get in your way tomorrow?",
    ].join("\n");
  }

  if (/\b(quit|give up|giving up|cancel|done with this)\b/.test(m)) {
    if (focus.rigid) {
      return `You made "${focus.title}" rigid, so there's no quitting it: past you knew this day would come. ${formatMoney(focus.atStakeCents)} is still yours. Make today as small as it can be and still count. If it's your health, stop and write to FollowThru support.`;
    }
    return `Before you quit: it costs you ${formatMoney(focus.atStakeCents)} right now, and it all goes to ${focus.charity.name} and FollowThru. What's actually broken, the task, the time or the reason? We can make tomorrow smaller without throwing away ${focus.dayNumber} days of work. Tell me what's going on.`;
  }
  if (/\b(skip|tired|lazy|exhausted|unmotivated|can'?t be bothered|don'?t feel like|dont feel like|no motivation)\b/.test(m)) {
    const target = overdue[0]?.t ?? next?.t;
    return `I hear you. Feelings don't get a vote today though. ${proof} ${
      target ? `Do the 5-minute version of "${target.title}" right now. Just start.` : "Do the smallest possible version of your task right now."
    } ${focus.latePenaltyCents > 0 ? `Late costs ${formatMoney(focus.latePenaltyCents)} and it goes to ${focus.charity.name}.` : ""} Start a timer and tell me when you're done.`.replace(/\s+/g, " ");
  }
  if (/\b(missed|late|messed up|screwed up|failed|blew it)\b/.test(m)) {
    return `OK, it happened. The only rule now: never miss twice. ${
      nextLine ? `Next up is ${nextLine}.` : "Your next deadline is tomorrow."
    } You have ${plural(focus.lifelinesLeft, "lifeline")} left on "${focus.title}". Set an alarm 30 minutes before, and decide right now where and when you'll do it.`;
  }
  if (asksForPlan) {
    if (open.length === 0 && todos.length === 0) {
      return `Everything for today is done, ${name}. Prep tomorrow now: lay out what you need, set your alarm, and get to bed on time. ${stakes} is still yours.`;
    }
    const goalLines = open.map(({ t }) => `- ${t.title}: ${t.status === "overdue" ? "overdue, do it now" : `due ${t.dueLabel}`}`);
    const list = [...goalLines, ...todoLines].slice(0, 5);
    return [`Here's your list, ${name}:`, ...list, overdue.length ? "Start with the overdue one. Right now." : open.length ? "Knock out the earliest one first, then check in." : "Start with the first one."].join("\n");
  }
  if (/\b(should i|can i|is it ok|is it okay|am i allowed|would it be bad)\b/.test(m)) {
    const temptation = /(pizza|cake|sugar|candy|dessert|cookie|soda|drink|beer|wine|alcohol|smoke|cigarette|vape|skip|sleep in|snooze|netflix|party|cheat|order in|takeout)/.exec(m);
    if (temptation) {
      return `Short answer: no, not if it puts "${focus.title}" at risk. You have ${stakes} deposited on this. If you can do it and still hit ${nextLine ?? "every deadline"}, that's your call. If it makes tomorrow harder, it waits until the goal is done.`;
    }
    return `Yes, if it moves you toward "${focus.title}". Quick test: does it make your next check-in easier or harder? If harder, skip it. ${nextLine ? `Either way, ${nextLine} comes first.` : ""}`.trim();
  }
  if (/\b(how am i|progress|status|how'?s it going|stats|score)\b/.test(m)) {
    return live
      .map(
        (c) =>
          `"${c.title}": day ${c.dayNumber} of ${c.days}, ${plural(c.streak, "day")} streak, ${formatMoney(c.atStakeCents)} still yours, ${plural(c.lifelinesLeft, "lifeline")} left.`,
      )
      .concat(nextLine ? [`Next: ${nextLine}. Stay on it.`] : ["Nothing else due today. Rest and prep for tomorrow."])
      .join("\n");
  }
  if (/^(hi|hey|hello|yo|sup|morning|good morning|evening)\b/.test(m.trim())) {
    return `Hey ${name}. Day ${focus.dayNumber} of ${focus.days} on "${focus.title}". ${nextLine ? `Next up: ${nextLine}.` : "You're clear for today."} What do you need from me?`;
  }
  return `Here's where you stand: ${stakes} of your deposit left, ${plural(focus.streak, "day")} streak on "${focus.title}". ${
    overdue.length ? `"${overdue[0].t.title}" is overdue: handle it before midnight.` : nextLine ? `Your next move: ${nextLine}.` : "Nothing due right now."
  } What's getting in your way?`;
}

const planSchema = z.object({
  tasks: z
    .array(z.object({ title: z.string().min(2).max(80), time: z.string().regex(/^\d{1,2}:\d{2}$/) }))
    .min(1)
    .max(3),
  tip: z.string().max(400).optional(),
});

export interface PlanSuggestion {
  tasks: { title: string; dueMinutes: number }[];
  tip: string;
  provider: CoachProvider;
}

export async function suggestPlan(userId: string, input: { goal: string; why: string; category: string }): Promise<PlanSuggestion> {
  const system = `You design daily commitment plans for FollowThru, an app where users make a deposit and get it back when they follow through.
Return ONLY JSON like {"tasks":[{"title":"Run 3 km","time":"07:30"}],"tip":"One sentence of advice."}
Rules: 1 to 3 tasks. Each task is one concrete, checkable daily action (max 6 words) with a realistic deadline time in 24h HH:MM.
Make tasks hard enough to matter but doable every single day. The tip is one sentence on how to make it stick.`;
  const user = `Goal: ${input.goal}\nWhy: ${input.why || "not given"}\nCategory: ${input.category}`;
  const text = await askModel(userId, system, [{ role: "user", content: user }], 1000);
  if (text) {
    try {
      const parsed = planSchema.parse(JSON.parse(text.replace(/^```(?:json)?|```$/gm, "").trim()));
      const tasks = parsed.tasks
        .map((t) => ({ title: t.title.trim(), dueMinutes: timeInputToMinutes(t.time.padStart(5, "0")) }))
        .filter((t): t is { title: string; dueMinutes: number } => t.dueMinutes !== null);
      if (tasks.length > 0) {
        return { tasks, tip: parsed.tip ?? "Same time, same place, every day.", provider: coachProvider() };
      }
    } catch {
      // fall back to the built-in planner
    }
  }
  return { ...builtinPlan(input.goal), provider: "builtin" };
}

const PLAN_RULES: { match: RegExp; tasks: [string, string][]; tip: string }[] = [
  { match: /\b(run|jog|marathon|5k|10k|half)\b/, tasks: [["Run 3 km", "07:30"], ["Stretch 10 min", "21:00"]], tip: "Sleep in your running clothes if you have to. Remove every excuse." },
  { match: /\b(gym|workout|work out|lift|strong|fit|exercise|muscle|train)/, tasks: [["Work out 30 min", "19:00"], ["Hit protein target", "21:00"]], tip: "Book your workout like a meeting you can't cancel." },
  { match: /\b(weight|lose|fat|diet|kg|lbs|pounds|slim)/, tasks: [["Log every meal", "21:00"], ["Walk 8,000 steps", "20:00"], ["No snacks after 8 PM", "22:00"]], tip: "You can't out-train your fork. Logging is the habit that makes the rest work." },
  { match: /\b(sleep|wake|morning|early|bed)/, tasks: [["Out of bed by 6:30", "06:45"], ["Phone away by 10:30 PM", "22:30"]], tip: "Put your alarm across the room. Mornings are won the night before." },
  { match: /\b(smok|vape|cigarette|nicotine)/, tasks: [["Smoke-free today", "22:00"], ["Write down every craving", "21:00"]], tip: "Cravings peak and pass in about 10 minutes. Wait them out." },
  { match: /\b(drink|alcohol|beer|wine|sober|booze)/, tasks: [["Alcohol-free today", "22:00"], ["Evening walk instead", "20:00"]], tip: "Decide what you'll order before you go out." },
  { match: /\b(sugar|sweet|candy|soda|dessert)/, tasks: [["No added sugar today", "21:30"]], tip: "Keep it out of the house. Willpower is for emergencies." },
  { match: /\b(read|book)/, tasks: [["Read 20 pages", "22:00"]], tip: "Leave the book on your pillow every morning." },
  { match: /\b(study|exam|learn|course|language|code|coding|certif)/, tasks: [["Study 60 min", "20:00"], ["Review notes 10 min", "12:30"]], tip: "Same desk, same time. Phone in another room." },
  { match: /\b(write|blog|novel|journal)/, tasks: [["Write 500 words", "21:00"]], tip: "Bad words count. Finish the 500, edit later." },
  { match: /\b(meditat|stress|anxiety|calm|mindful)/, tasks: [["Meditate 10 min", "08:00"], ["Journal 3 lines", "22:00"]], tip: "Attach it to something you already do, like your first coffee." },
  { match: /\b(business|startup|work|career|job|ship|launch|sales|client)/, tasks: [["2 hours of deep work", "17:00"], ["Reach out to 3 people", "15:00"]], tip: "Do the hard thing first, before email and Slack." },
  { match: /\b(money|save|spend|debt|budget)/, tasks: [["No impulse purchases", "21:00"], ["Log today's spending", "21:30"]], tip: "Wait 48 hours before any non-essential purchase." },
  { match: /\b(screen|phone|social|instagram|tiktok|scroll)/, tasks: [["Under 1 hour of social media", "22:00"]], tip: "Delete the apps from your home screen. Friction wins." },
];

export function builtinPlan(goal: string): { tasks: { title: string; dueMinutes: number }[]; tip: string } {
  const g = goal.toLowerCase();
  const matched = PLAN_RULES.filter((r) => r.match.test(g));
  if (matched.length === 0) {
    const short = goal.trim().replace(/\.$/, "").slice(0, 40);
    return {
      tasks: [
        { title: `30 min toward: ${short}`.slice(0, 60), dueMinutes: 19 * 60 },
        { title: "Plan tomorrow's first step", dueMinutes: 21 * 60 + 30 },
      ],
      tip: "Small, daily and on a deadline beats big and someday.",
    };
  }
  const tasks = matched
    .flatMap((r) => r.tasks)
    .slice(0, 3)
    .map(([title, time]) => ({ title, dueMinutes: timeInputToMinutes(time)! }));
  return { tasks, tip: matched[0].tip };
}
