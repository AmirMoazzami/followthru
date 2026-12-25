"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Loader2, Lock, Sparkles, Trash2, Unlock } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { PaymentDrawer } from "@/components/app/payment-drawer";
import { PageHeader } from "@/components/app/bits";
import { api, errorMessage } from "@/lib/client/api";
import { useMe, useProfile } from "@/lib/client/hooks";
import { EXTRA_LIFELINES, EXTRA_LIFELINE_MIN_DAYS, hasPerk } from "@/lib/reputation";
import { localTimezone } from "@/lib/client/native";
import {
  CATEGORIES,
  CHARITIES,
  DEFAULT_CHARITY_ID,
  DEFAULT_COACH_DUE_MINUTES,
  DEFAULT_FORFEIT_PCT,
  DEFAULT_FORFEIT_STEPS,
  DURATION_OPTIONS,
  FORFEIT_PCT_OPTIONS,
  FORFEIT_STEP_OPTIONS,
  LATE_PENALTY_OPTIONS,
  LIFELINE_OPTIONS,
  MAX_STAKE_CENTS,
  MAX_TASKS,
  MIN_STAKE_CENTS,
  PLATFORM_FEE_PERCENT,
  REMINDER_OPTIONS,
  STAKE_OPTIONS_CENTS,
  TEMPLATES,
  type CategoryId,
} from "@/lib/catalog";
import { forfeitRule, type ForfeitPlan } from "@/lib/forfeit";
import { formatMinutes, formatMoney, minutesToTimeInput, plural, timeInputToMinutes } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";

interface DraftTask {
  title: string;
  dueMinutes: number;
  daysMask: number;
  remindMinutes: number;
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const STEP_LABELS = ["Goal", "Tasks", "Rules", "Deposit", "Review"];

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={
        selected
          ? "rounded-full bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground"
          : "rounded-full bg-muted px-3.5 py-2 text-sm font-medium text-foreground ring-1 ring-border hover:ring-primary/40"
      }
    >
      {children}
    </button>
  );
}

/** One of a few choices that need a sentence each. */
function Choice({ selected, onClick, title, children }: { selected: boolean; onClick: () => void; title: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={
        selected
          ? "w-full rounded-xl bg-primary/10 p-3 text-left ring-2 ring-primary"
          : "w-full rounded-xl bg-card p-3 text-left ring-1 ring-border hover:ring-primary/40"
      }
    >
      <span className="flex items-center gap-2 font-medium">{title}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{children}</span>
    </button>
  );
}

export function NewBetWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: me } = useMe();
  const preset = TEMPLATES.find((t) => t.id === params.get("template"));

  const [step, setStep] = useState(preset ? 1 : 0);
  const [title, setTitle] = useState(preset?.title ?? "");
  const [why, setWhy] = useState(preset?.why ?? "");
  const [category, setCategory] = useState<CategoryId>(preset?.category ?? "fitness");
  const [tasks, setTasks] = useState<DraftTask[]>(
    preset
      ? preset.tasks.map((t) => ({ title: t.title, dueMinutes: t.dueMinutes, daysMask: 127, remindMinutes: 30 }))
      : [{ title: "", dueMinutes: 19 * 60, daysMask: 127, remindMinutes: 30 }],
  );
  const [coachOn, setCoachOn] = useState(true);
  const [coachDue] = useState(DEFAULT_COACH_DUE_MINUTES);
  const [days, setDays] = useState(30);
  const [customDays, setCustomDays] = useState("");
  const [startOption, setStartOption] = useState<"today" | "tomorrow">("tomorrow");
  const [latePenalty, setLatePenalty] = useState(5);
  const [pickedLifelines, setLifelines] = useState(1);
  const [stakeCents, setStakeCents] = useState(10_000);
  const [customStake, setCustomStake] = useState("");
  const [charityId, setCharityId] = useState(DEFAULT_CHARITY_ID);
  const [rigid, setRigid] = useState(false);
  const [forfeitPlan, setForfeitPlan] = useState<ForfeitPlan>("steps");
  const [forfeitSteps, setForfeitSteps] = useState(DEFAULT_FORFEIT_STEPS);
  const [forfeitPct, setForfeitPct] = useState(DEFAULT_FORFEIT_PCT);
  const [agreed, setAgreed] = useState(false);
  const [noWayOut, setNoWayOut] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<ChallengeView | null>(null);
  const [paying, setPaying] = useState(false);

  const charity = CHARITIES.find((c) => c.id === charityId) ?? CHARITIES[0];
  const penaltyCents = Math.round((stakeCents * latePenalty) / 100);
  const platformCut = Math.round((stakeCents * PLATFORM_FEE_PERCENT) / 100);

  // The 4th lifeline is earned, and only fits a longer goal.
  const { data: profile } = useProfile();
  const earnedLifeline = profile !== undefined && hasPerk(profile.score, "lifeline");
  const lifelineOptions = earnedLifeline && days >= EXTRA_LIFELINE_MIN_DAYS ? [...LIFELINE_OPTIONS, EXTRA_LIFELINES] : LIFELINE_OPTIONS;
  const lifelines = Math.min(pickedLifelines, Math.max(...lifelineOptions));

  const rule = forfeitRule({ stakeCents, lifelines, forfeitPlan, forfeitSteps, forfeitPct });

  const applyTemplate = (id: string) => {
    const template = TEMPLATES.find((t) => t.id === id);
    if (!template) return;
    setTitle(template.title);
    setWhy(template.why);
    setCategory(template.category);
    setTasks(template.tasks.map((t) => ({ title: t.title, dueMinutes: t.dueMinutes, daysMask: 127, remindMinutes: 30 })));
  };

  const askCoach = async () => {
    if (title.trim().length < 3) {
      toast.error("Name your goal first, then your coach can build the plan.");
      return;
    }
    setPlanning(true);
    try {
      const plan = await api<{ tasks: { title: string; dueMinutes: number }[]; tip: string; provider: string }>(
        "/api/coach/plan",
        { body: { goal: title.trim(), why: why.trim(), category } },
      );
      setTasks(plan.tasks.map((t) => ({ title: t.title, dueMinutes: t.dueMinutes, daysMask: 127, remindMinutes: 30 })));
      toast.success(plan.provider === "builtin" ? "Plan ready" : "Your coach built this plan", { description: plan.tip });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPlanning(false);
    }
  };

  const validTasks = tasks.every((t) => t.title.trim().length >= 2 && t.daysMask > 0);

  const next = () => {
    if (step === 0 && title.trim().length < 3) return toast.error("Give your goal at least a few words.");
    if (step === 1 && !validTasks) return toast.error("Every task needs a name and at least one day.");
    if (step === 3 && (stakeCents < MIN_STAKE_CENTS || stakeCents > MAX_STAKE_CENTS)) {
      return toast.error(`Deposit between ${formatMoney(MIN_STAKE_CENTS)} and ${formatMoney(MAX_STAKE_CENTS)}.`);
    }
    setStep((s) => Math.min(s + 1, 4));
  };

  const create = async () => {
    if (!agreed || (rigid && !noWayOut)) return;
    setCreating(true);
    try {
      const res = await api<{ challenge: ChallengeView }>("/api/challenges", {
        body: {
          title: title.trim(),
          why: why.trim(),
          category,
          tasks: tasks.map((t) => ({ ...t, title: t.title.trim() })),
          coachCheckIn: coachOn,
          coachDueMinutes: coachDue,
          days,
          startOption,
          stakeCents,
          latePenaltyPct: latePenalty,
          lifelines,
          rigid,
          forfeitPlan,
          forfeitSteps,
          forfeitPct,
          charityId,
          timezone: localTimezone(),
        },
      });
      setCreated(res.challenge);
      setPaying(true);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const summary = useMemo(
    () => [
      ["Goal", title || "—"],
      ["Length", plural(days, "day")],
      ["Starts", startOption === "today" ? "Today" : "Tomorrow"],
      ["Deposit", formatMoney(stakeCents)],
      ["Late penalty", latePenalty === 0 ? "Off" : `${latePenalty}% (${formatMoney(penaltyCents)}) per late task`],
      ["Lifelines", lifelines === 0 ? "None" : `${plural(lifelines, "missed day")} free`],
      ["Kind of goal", rigid ? "Rigid: no way out" : "Flexible: you can opt out"],
      ["If you miss days", rule],
      [rigid ? "If you lose it all" : "If you lose it all or quit", `${formatMoney(stakeCents - platformCut)} to ${charity.name}, ${formatMoney(platformCut)} to FollowThru`],
    ],
    [title, days, startOption, stakeCents, latePenalty, penaltyCents, lifelines, rigid, rule, platformCut, charity.name],
  );

  return (
    <div className="lg:mx-auto lg:max-w-2xl">
      <PageHeader title="New goal" subtitle={`Step ${step + 1} of ${STEP_LABELS.length}: ${STEP_LABELS[step]}`} />
      <div className="mb-6 flex gap-1.5" aria-hidden="true">
        {STEP_LABELS.map((label, i) => (
          <div key={label} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-primary" : "bg-muted"}`} />
        ))}
      </div>

      {step === 0 && (
        <div className="space-y-5">
          <div>
            <Label className="mb-2 block text-sm text-muted-foreground">Start from a goal</Label>
            <div className="flex flex-wrap gap-2">
              {TEMPLATES.map((t) => (
                <Chip key={t.id} selected={title === t.title} onClick={() => applyTemplate(t.id)}>
                  {t.title}
                </Chip>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="goal">Your goal</Label>
            <Input
              id="goal"
              value={title}
              maxLength={80}
              placeholder="Run every morning"
              className="h-12 text-base"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="why">Why it matters</Label>
            <Textarea
              id="why"
              value={why}
              maxLength={300}
              placeholder="The reason you'll remember on the day you want to quit."
              className="min-h-20 resize-none"
              onChange={(e) => setWhy(e.target.value)}
            />
          </div>
          <div>
            <Label className="mb-2 block">Category</Label>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <Chip key={c.id} selected={category === c.id} onClick={() => setCategory(c.id)}>
                  {c.label}
                </Chip>
              ))}
            </div>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Daily tasks, each with a deadline.</p>
            <Button size="sm" variant="secondary" onClick={askCoach} disabled={planning}>
              {planning ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Build with my coach
            </Button>
          </div>
          {tasks.map((task, index) => (
            <div key={index} className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border">
              <div className="flex items-center gap-2">
                <Input
                  aria-label={`Task ${index + 1}`}
                  value={task.title}
                  maxLength={60}
                  placeholder="Run 3 km"
                  className="h-11"
                  onChange={(e) =>
                    setTasks((list) => list.map((t, i) => (i === index ? { ...t, title: e.target.value } : t)))
                  }
                />
                {tasks.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove task"
                    onClick={() => setTasks((list) => list.filter((_, i) => i !== index))}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Due</span>
                  <Input
                    type="time"
                    aria-label={`Deadline for task ${index + 1}`}
                    value={minutesToTimeInput(task.dueMinutes)}
                    className="h-10 w-32"
                    onChange={(e) => {
                      const minutes = timeInputToMinutes(e.target.value);
                      if (minutes === null) return;
                      setTasks((list) => list.map((t, i) => (i === index ? { ...t, dueMinutes: minutes } : t)));
                    }}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Alarm</span>
                  <select
                    aria-label={`Reminder for task ${index + 1}`}
                    value={task.remindMinutes}
                    className="h-10 rounded-lg bg-muted px-2 text-sm ring-1 ring-border"
                    onChange={(e) =>
                      setTasks((list) =>
                        list.map((t, i) => (i === index ? { ...t, remindMinutes: Number(e.target.value) } : t)),
                      )
                    }
                  >
                    {REMINDER_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m === 0 ? "None" : `${m} min before`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex gap-1.5" role="group" aria-label="Days of the week">
                {WEEKDAYS.map((day, dayIndex) => {
                  const on = (task.daysMask & (1 << dayIndex)) !== 0;
                  return (
                    <button
                      key={dayIndex}
                      type="button"
                      aria-pressed={on}
                      aria-label={["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][dayIndex]}
                      onClick={() =>
                        setTasks((list) =>
                          list.map((t, i) => {
                            if (i !== index) return t;
                            const next = t.daysMask ^ (1 << dayIndex);
                            return { ...t, daysMask: next === 0 ? t.daysMask : next };
                          }),
                        )
                      }
                      className={
                        on
                          ? "size-9 rounded-full bg-primary text-sm font-semibold text-primary-foreground"
                          : "size-9 rounded-full bg-muted text-sm text-muted-foreground ring-1 ring-border"
                      }
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {tasks.length < MAX_TASKS && (
            <Button
              variant="secondary"
              className="h-11 w-full"
              onClick={() => setTasks((list) => [...list, { title: "", dueMinutes: 21 * 60, daysMask: 127, remindMinutes: 30 }])}
            >
              Add another task
            </Button>
          )}
          <div className="flex items-center justify-between rounded-2xl bg-card p-4 ring-1 ring-border">
            <div>
              <p className="text-sm font-medium">Daily coach check-in</p>
              <p className="text-xs text-muted-foreground">Part of the goal. Due {formatMinutes(coachDue)} every day.</p>
            </div>
            <Switch checked={coachOn} onCheckedChange={setCoachOn} aria-label="Daily coach check-in" />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-6">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">How long</legend>
            <div className="flex flex-wrap gap-2">
              {DURATION_OPTIONS.map((d) => (
                <Chip key={d} selected={days === d && customDays === ""} onClick={() => { setDays(d); setCustomDays(""); }}>
                  {plural(d, "day")}
                </Chip>
              ))}
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
              Custom
              <Input
                inputMode="numeric"
                value={customDays}
                placeholder="45"
                className="h-10 w-24"
                onChange={(e) => {
                  const value = e.target.value.replace(/\D/g, "").slice(0, 3);
                  setCustomDays(value);
                  const n = Number(value);
                  if (n >= 3 && n <= 180) setDays(n);
                }}
              />
              days
            </label>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Starts</legend>
            <div className="flex gap-2">
              <Chip selected={startOption === "tomorrow"} onClick={() => setStartOption("tomorrow")}>Tomorrow</Chip>
              <Chip selected={startOption === "today"} onClick={() => setStartOption("today")}>Today</Chip>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Deadlines that already passed today are excused, so starting today never punishes you for this morning.
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Late penalty, per task</legend>
            <div className="flex flex-wrap gap-2">
              {LATE_PENALTY_OPTIONS.map((p) => (
                <Chip key={p} selected={latePenalty === p} onClick={() => setLatePenalty(p)}>
                  {p === 0 ? "None" : `${p}%`}
                </Chip>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Forfeited the minute a deadline passes. Check in before midnight and it stays a penalty, not a strike.
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Lifelines</legend>
            <div className="flex gap-2">
              {lifelineOptions.map((n) => (
                <Chip key={n} selected={lifelines === n} onClick={() => setLifelines(n)}>
                  {n === 0 ? "None" : n}
                </Chip>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Missed days that cost nothing. After that, every miss takes from your deposit the way you choose next.
              {earnedLifeline && days < EXTRA_LIFELINE_MIN_DAYS && ` You earned a 4th one for goals of ${EXTRA_LIFELINE_MIN_DAYS} days or more.`}
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Can you opt out?</legend>
            <div className="space-y-2">
              <Choice selected={!rigid} onClick={() => setRigid(false)} title={<><Unlock className="size-4" /> Flexible</>}>
                You can quit any time. Whatever is left of your deposit goes to charity.
              </Choice>
              <Choice selected={rigid} onClick={() => setRigid(true)} title={<><Lock className="size-4" /> Rigid</>}>
                No quitting. Once your deposit is in, the goal runs until it&apos;s finished or the money is gone.
              </Choice>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">You choose this once. It can never be changed later.</p>
          </fieldset>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Your deposit</legend>
            <div className="flex flex-wrap gap-2">
              {STAKE_OPTIONS_CENTS.map((cents) => (
                <Chip key={cents} selected={stakeCents === cents && customStake === ""} onClick={() => { setStakeCents(cents); setCustomStake(""); }}>
                  {formatMoney(cents)}
                </Chip>
              ))}
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
              Custom $
              <Input
                inputMode="decimal"
                value={customStake}
                placeholder="75"
                className="h-10 w-28"
                onChange={(e) => {
                  const value = e.target.value.replace(/[^\d.]/g, "").slice(0, 7);
                  setCustomStake(value);
                  const cents = Math.round(Number(value) * 100);
                  if (cents >= MIN_STAKE_CENTS && cents <= MAX_STAKE_CENTS) setStakeCents(cents);
                }}
              />
            </label>
            <p className="mt-2 text-xs text-muted-foreground">
              Pick an amount that would genuinely annoy you to lose. {formatMoney(MIN_STAKE_CENTS)} to{" "}
              {formatMoney(MAX_STAKE_CENTS)}.
            </p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">When you miss days, take it</legend>
            <div className="space-y-2">
              <Choice selected={forfeitPlan === "all"} onClick={() => setForfeitPlan("all")} title="All at once">
                Run out of lifelines and the next missed day takes everything and ends the goal.
              </Choice>
              <Choice selected={forfeitPlan === "steps"} onClick={() => setForfeitPlan("steps")} title="In steps, with warnings">
                Each missed day takes one step and warns you what the next one takes. The last step ends the goal.
              </Choice>
              <Choice selected={forfeitPlan === "daily"} onClick={() => setForfeitPlan("daily")} title="A share every missed day">
                Every missed day takes the same share, and the goal goes on.
              </Choice>
            </div>
            {forfeitPlan === "steps" && (
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Number of steps">
                {FORFEIT_STEP_OPTIONS.map((n) => (
                  <Chip key={n} selected={forfeitSteps === n} onClick={() => setForfeitSteps(n)}>{n} steps</Chip>
                ))}
              </div>
            )}
            {forfeitPlan === "daily" && (
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Share for each missed day">
                {FORFEIT_PCT_OPTIONS.map((n) => (
                  <Chip key={n} selected={forfeitPct === n} onClick={() => setForfeitPct(n)}>{n}%</Chip>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground">{rule} Money that was taken never comes back.</p>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">If you don&apos;t follow through, it goes to</legend>
            <div className="space-y-2">
              {CHARITIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={charityId === c.id}
                  onClick={() => setCharityId(c.id)}
                  className={
                    charityId === c.id
                      ? "w-full rounded-xl bg-primary/10 p-3 text-left ring-2 ring-primary"
                      : "w-full rounded-xl bg-card p-3 text-left ring-1 ring-border hover:ring-primary/40"
                  }
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{c.name}</span>
                    {c.id === DEFAULT_CHARITY_ID && <Badge variant="outline">Default</Badge>}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{c.cause}: {c.blurb}</span>
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <dl className="divide-y divide-border overflow-hidden rounded-2xl bg-card ring-1 ring-border">
            {summary.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-3">
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd className="text-right text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
          <ul className="space-y-1 rounded-2xl bg-card p-4 text-sm ring-1 ring-border">
            {tasks.map((t, i) => (
              <li key={i}>
                {t.title || "Untitled"} <span className="text-muted-foreground">by {formatMinutes(t.dueMinutes)}</span>
              </li>
            ))}
            {coachOn && (
              <li>
                Check in with your coach <span className="text-muted-foreground">by {formatMinutes(coachDue)}</span>
              </li>
            )}
          </ul>
          <label className="flex items-start gap-3 rounded-2xl bg-warning/10 p-4 text-sm ring-1 ring-warning/30">
            <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" aria-label="I understand the terms" />
            <span>
              I understand: follow through and my {formatMoney(stakeCents)} comes back
              {me?.user.paymentsLive ? " to my card" : " (demo: no real charge)"}. What I lose to missed
              days{rigid ? " and late penalties" : ", late penalties or quitting"} is gone for good: {100 - PLATFORM_FEE_PERCENT}% to {charity.name}, {PLATFORM_FEE_PERCENT}% to
              FollowThru.
            </span>
          </label>
          {rigid && (
            <label className="flex items-start gap-3 rounded-2xl bg-danger/10 p-4 text-sm ring-1 ring-danger/30">
              <Checkbox checked={noWayOut} onCheckedChange={(v) => setNoWayOut(v === true)} className="mt-0.5" aria-label="I understand there is no way out" />
              <span>This goal is rigid. I can&apos;t quit it, pause it or change it after I make the deposit.</span>
            </label>
          )}
        </div>
      )}

      <div className="mt-8 flex gap-3">
        {step > 0 && (
          <Button variant="secondary" size="xl" onClick={() => setStep((s) => s - 1)} disabled={creating}>
            <ArrowLeft /> Back
          </Button>
        )}
        {step < 4 ? (
          <Button size="xl" className="flex-1" onClick={next}>
            Continue <ArrowRight />
          </Button>
        ) : (
          <Button size="xl" className="flex-1" disabled={!agreed || (rigid && !noWayOut) || creating} onClick={create} data-testid="place-bet">
            {creating && <Loader2 className="animate-spin" />}
            Deposit {formatMoney(stakeCents)}
          </Button>
        )}
      </div>

      <PaymentDrawer
        challenge={created}
        open={paying}
        onOpenChange={(open) => {
          setPaying(open);
          if (!open && created) {
            toast("Your goal is saved", { description: "Make the deposit from Today whenever you're ready." });
            router.push("/today");
          }
        }}
        onPaid={(challenge) => {
          setPaying(false);
          toast.success("Deposit received. Good luck.");
          router.push(`/goals/${challenge.id}`);
        }}
      />
    </div>
  );
}
