"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { BellRing, CalendarClock, Check, ChevronDown, Loader2, Lock, Plus, RefreshCw, Shuffle, Sunrise, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { PageHeader, SectionTitle } from "@/components/app/bits";
import { DayCounter } from "@/components/app/day-counter";
import { Journal } from "@/components/app/journal";
import { Notes } from "@/components/app/notes";
import { TaskStatusIcon } from "@/components/app/status";
import { completeTodo, postponeTodo } from "@/components/app/check-ins";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TODO_REMINDER_OPTIONS } from "@/lib/catalog";
import { api, errorMessage } from "@/lib/client/api";
import { useChallenges, useMe, useTodos } from "@/lib/client/hooks";
import { haptic, isNative } from "@/lib/client/native";
import { clockLabel, dateKey, dayLabel, nextDateKey, timeKey, useNow, whenLabel } from "@/lib/client/plan";
import { formatMinutes, minutesToTimeInput, plural, timeInputToMinutes } from "@/lib/format";
import type { Priority } from "@/lib/planner";
import { parseQuickTodo } from "@/lib/quick-todo";
import type { TodoView } from "@/lib/types";

const PRIORITIES: { value: Priority; label: string; dot: string }[] = [
  { value: 1, label: "High", dot: "bg-danger" },
  { value: 2, label: "Medium", dot: "bg-warning" },
  { value: 3, label: "Low", dot: "bg-muted-foreground" },
];
const DURATIONS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240];
const SELECT = "h-10 w-full rounded-lg border border-input bg-input/30 px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

const durationLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`);

function PriorityPicker({ value, onChange }: { value: Priority; onChange: (p: Priority) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Priority">
      {PRIORITIES.map((p) => (
        <button
          key={p.value}
          type="button"
          aria-pressed={value === p.value}
          onClick={() => onChange(p.value)}
          className={cn(
            "flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-medium ring-1",
            value === p.value ? "bg-primary/15 ring-primary/50" : "text-muted-foreground ring-border hover:bg-muted",
          )}
        >
          <span className={cn("size-2 rounded-full", p.dot)} /> {p.label}
        </button>
      ))}
    </div>
  );
}

function DurationSelect({ id, value, onChange }: { id: string; value: number; onChange: (m: number) => void }) {
  const options = DURATIONS.includes(value) ? DURATIONS : [...DURATIONS, value].sort((a, b) => a - b);
  return (
    <select id={id} className={SELECT} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {options.map((m) => (
        <option key={m} value={m}>{durationLabel(m)}</option>
      ))}
    </select>
  );
}

function AddTodo({ today, onAdded }: { today: string; onAdded: () => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [priority, setPriority] = useState<Priority | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [remind, setRemind] = useState(10);
  const [fixed, setFixed] = useState(false);
  const [details, setDetails] = useState(false);
  const [busy, setBusy] = useState(false);

  // What you type fills the details; anything set by hand wins.
  const parsed = parseQuickTodo(text);
  const picked = {
    priority: priority ?? parsed.priority ?? 2,
    durationMinutes: duration ?? parsed.durationMinutes ?? 30,
    date: date ?? (parsed.tomorrow ? nextDateKey(today) : today),
    startMinutes: time !== null ? timeInputToMinutes(time) : parsed.startMinutes,
  };

  const add = async () => {
    if (text.trim() === "" || busy) return;
    setBusy(true);
    try {
      const { startMinutes, ...rest } = picked;
      const res = await api<{ todo: TodoView; moved: number }>("/api/todos", {
        body: { ...rest, title: parsed.title, remindMinutes: remind, ...(startMinutes === null ? {} : { startMinutes, fixed }) },
      });
      void haptic("light");
      if (res.moved > 0) toast.success("Added", { description: `${plural(res.moved, "lower priority to-do")} moved to make room.` });
      setText("");
      setPriority(null);
      setDuration(null);
      setDate(null);
      setTime(null);
      setFixed(false);
      await onAdded();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <div className="flex gap-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 120))}
          placeholder="Call mom at 3pm for 20 min"
          aria-label="What do you need to do?"
          className="h-11"
        />
        <Button type="submit" className="h-11 px-4" disabled={busy || text.trim() === ""}>
          {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add
        </Button>
      </div>
      <PriorityPicker value={picked.priority} onChange={setPriority} />
      <button
        type="button"
        className="flex w-full items-center justify-between text-left text-sm text-muted-foreground"
        aria-expanded={details}
        onClick={() => setDetails(!details)}
      >
        <span data-testid="todo-preview">
          {dayLabel(picked.date, today)}, {picked.startMinutes === null ? "next free time" : formatMinutes(picked.startMinutes)} · {durationLabel(picked.durationMinutes)}
        </span>
        <ChevronDown className={cn("size-4 transition-transform", details && "rotate-180")} />
      </button>
      {details && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="todo-date">Day</Label>
            <Input id="todo-date" type="date" min={today} value={picked.date} onChange={(e) => setDate(e.target.value || null)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="todo-time">Time (empty = find one)</Label>
            <Input
              id="todo-time"
              type="time"
              value={time ?? (parsed.startMinutes === null ? "" : minutesToTimeInput(parsed.startMinutes))}
              onChange={(e) => setTime(e.target.value)}
              className="h-10"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="todo-duration">How long</Label>
            <DurationSelect id="todo-duration" value={picked.durationMinutes} onChange={setDuration} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="todo-remind">Reminder</Label>
            <select id="todo-remind" className={SELECT} value={remind} onChange={(e) => setRemind(Number(e.target.value))}>
              {TODO_REMINDER_OPTIONS.map((m) => (
                <option key={m} value={m}>{m === 0 ? "Off" : `${m} min before`}</option>
              ))}
            </select>
          </div>
          {picked.startMinutes !== null && (
            <div className="col-span-2 flex items-center justify-between gap-3">
              <Label htmlFor="todo-fixed">It&apos;s an appointment. Never move it</Label>
              <Switch id="todo-fixed" checked={fixed} onCheckedChange={setFixed} />
            </div>
          )}
        </div>
      )}
    </form>
  );
}

function TodoRow({ todo, timezone, now, onMove }: { todo: TodoView; timezone: string; now: number; onMove: () => void }) {
  const [busy, setBusy] = useState(false);
  const done = todo.status === "done";
  const start = Date.parse(todo.scheduledAt);
  const overdue = !done && start + todo.durationMinutes * 60_000 <= now;
  const priority = PRIORITIES.find((p) => p.value === todo.priority)!;
  return (
    <li
      className={cn("flex items-center gap-3 rounded-xl bg-card px-3 py-2.5 ring-1 ring-border", overdue && "bg-warning/5 ring-warning/40")}
      data-testid="todo"
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={todo.title}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          void haptic(done ? "light" : "success");
          await completeTodo(todo, !done);
          setBusy(false);
        }}
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full border-2",
          done ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50 hover:border-primary",
        )}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : done && <Check className="size-4" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn("text-sm font-medium break-words", done && "text-muted-foreground line-through")}>{todo.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <span className={cn("size-2 rounded-full", priority.dot)} aria-hidden="true" />
          <span>{priority.label}</span>
          <span>· {overdue ? `was ${whenLabel(todo.scheduledAt, timezone, now)}` : `${clockLabel(start, timezone)} – ${clockLabel(start + todo.durationMinutes * 60_000, timezone)}`}</span>
          {overdue && <span>· {durationLabel(todo.durationMinutes)}</span>}
          {todo.fixed && <Lock className="size-3" aria-label="Fixed time" />}
          {todo.postponedCount > 0 && <span>· moved {plural(todo.postponedCount, "time")}</span>}
        </p>
      </div>
      {!done && (
        <Button variant="secondary" className="h-9 px-3" onClick={onMove} aria-label={`Can't do ${todo.title} now`}>
          Can&apos;t now
        </Button>
      )}
    </li>
  );
}

function MoveForm({ todo, timezone, now, onClose, onChanged }: { todo: TodoView; timezone: string; now: number; onClose: () => void; onChanged: () => Promise<unknown> }) {
  const start = Date.parse(todo.scheduledAt);
  const [date, setDate] = useState(() => dateKey(Math.max(start, now), timezone));
  const [time, setTime] = useState(() => timeKey(start, timezone));
  const [priority, setPriority] = useState(todo.priority);
  const [duration, setDuration] = useState(todo.durationMinutes);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<boolean>) => {
    setBusy(true);
    if (await action()) onClose();
    setBusy(false);
  };
  const send = (init: { method: string; body?: unknown }) => async () => {
    try {
      await api(`/api/todos/${todo.id}`, init);
      await onChanged();
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };
  const startMinutes = timeInputToMinutes(time);
  const moved = date !== dateKey(start, timezone) || time !== timeKey(start, timezone);

  return (
    <div className="space-y-5 overflow-y-auto px-4 pb-6">
      <div className="grid grid-cols-2 gap-2">
        <Button size="xl" disabled={busy} onClick={() => run(() => postponeTodo(todo, "later"))}>
          <CalendarClock /> Next free time
        </Button>
        <Button size="xl" variant="secondary" disabled={busy} onClick={() => run(() => postponeTodo(todo, "tomorrow"))}>
          <Sunrise /> Tomorrow
        </Button>
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(send({ method: "PATCH", body: { priority, durationMinutes: duration, ...(moved && startMinutes !== null ? { date, startMinutes } : {}) } }));
        }}
      >
        <p className="text-sm font-medium">Or change it yourself</p>
        <div className="grid grid-cols-2 gap-2">
          <Input type="date" aria-label="New day" min={dateKey(now, timezone)} value={date} onChange={(e) => setDate(e.target.value)} className="h-10" required />
          <Input type="time" aria-label="New time" value={time} onChange={(e) => setTime(e.target.value)} className="h-10" required />
        </div>
        <div className="flex items-center gap-3">
          <Label htmlFor="move-duration" className="shrink-0">How long</Label>
          <DurationSelect id="move-duration" value={duration} onChange={setDuration} />
        </div>
        <PriorityPicker value={priority} onChange={setPriority} />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" className="h-11 text-danger" disabled={busy} onClick={() => run(send({ method: "DELETE" }))}>
            <Trash2 /> Delete
          </Button>
          <Button type="submit" variant="secondary" className="h-11 flex-1" disabled={busy}>
            Save changes
          </Button>
        </div>
      </form>
    </div>
  );
}

function BrowserReminders() {
  const [permission, setPermission] = useState(() =>
    typeof Notification === "undefined" || isNative() ? "unavailable" : Notification.permission,
  );
  if (permission !== "default") return null;
  return (
    <button
      type="button"
      onClick={async () => setPermission(await Notification.requestPermission())}
      className="flex w-full items-center gap-3 rounded-2xl bg-primary/10 px-4 py-3 text-left text-sm ring-1 ring-primary/25"
    >
      <BellRing className="size-5 shrink-0 text-primary" />
      <span>
        <span className="block font-medium">Turn on browser reminders</span>
        <span className="block text-xs text-muted-foreground">They show while FollowThru is open in a tab.</span>
      </span>
    </button>
  );
}

function Todos() {
  const { data: me } = useMe();
  const { data, error, mutate } = useTodos();
  const { data: bets } = useChallenges();
  const now = useNow();
  const [active, setActive] = useState<TodoView | null>(null);
  const [open, setOpen] = useState(false);
  const [replanning, setReplanning] = useState(false);
  const timezone = me?.user.timezone ?? "UTC";
  const today = dateKey(now, timezone);

  const todos = data?.todos ?? [];
  const pending = todos.filter((t) => t.status === "open");
  const done = todos.filter((t) => t.status === "done");
  const dayOf = (t: TodoView) => {
    const key = dateKey(Date.parse(t.scheduledAt), timezone);
    return key < today ? today : key;
  };
  const days = [...new Set(pending.map(dayOf))].sort();
  const betTasks = (bets?.live ?? [])
    .filter((c) => c.status === "active")
    .flatMap((c) => (c.today?.tasks ?? []).map((task) => ({ bet: c, task })));

  const replan = async () => {
    setReplanning(true);
    try {
      const res = await api<{ moved: number; rolledOver: number }>("/api/todos/replan", { method: "POST" });
      toast.success(res.moved === 0 ? "Your plan already fits" : "Day replanned, highest priority first", {
        description: res.rolledOver > 0 ? `${plural(res.rolledOver, "to-do")} moved to a later day.` : undefined,
      });
      await mutate();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setReplanning(false);
    }
  };

  return (
    <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:items-start lg:gap-6 lg:space-y-0">
      <div className="space-y-6 lg:sticky lg:top-20">
        <AddTodo today={today} onAdded={() => mutate()} />
        {pending.length > 0 && <BrowserReminders />}
      </div>

      <div className="space-y-6">

      {!data && !error && <Skeleton className="h-40 w-full rounded-2xl" />}
      {!data && error && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load your to-dos</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-3">
            {errorMessage(error)}
            <Button size="sm" variant="secondary" onClick={() => mutate()}><RefreshCw /> Retry</Button>
          </AlertDescription>
        </Alert>
      )}

      {(betTasks.length > 0 || days.includes(today)) && (
        <section>
          <SectionTitle
            action={
              days.includes(today) && (
                <Button size="sm" variant="ghost" onClick={replan} disabled={replanning}>
                  {replanning ? <Loader2 className="animate-spin" /> : <Shuffle />} Replan my day
                </Button>
              )
            }
          >
            Today
          </SectionTitle>
          <ul className="space-y-2" aria-label="Today">
            {betTasks.map(({ bet, task }) => (
              <li key={task.id}>
                <Link href={`/goals/${bet.id}`} className="flex items-center gap-3 rounded-xl bg-primary/5 px-3 py-2.5 ring-1 ring-primary/25">
                  <TaskStatusIcon status={task.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{task.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">Goal deadline {task.dueLabel} · {bet.title}</span>
                  </span>
                </Link>
              </li>
            ))}
            {pending.filter((t) => dayOf(t) === today).map((t) => (
              <TodoRow key={t.id} todo={t} timezone={timezone} now={now} onMove={() => { setActive(t); setOpen(true); }} />
            ))}
          </ul>
        </section>
      )}

      {days.filter((d) => d !== today).map((day) => (
        <section key={day}>
          <SectionTitle>{dayLabel(day, today)}</SectionTitle>
          <ul className="space-y-2" aria-label={dayLabel(day, today)}>
            {pending.filter((t) => dayOf(t) === day).map((t) => (
              <TodoRow key={t.id} todo={t} timezone={timezone} now={now} onMove={() => { setActive(t); setOpen(true); }} />
            ))}
          </ul>
        </section>
      ))}

      {done.length > 0 && (
        <section>
          <SectionTitle>Done today</SectionTitle>
          <ul className="space-y-2" aria-label="Done today">
            {done.map((t) => (
              <TodoRow key={t.id} todo={t} timezone={timezone} now={now} onMove={() => undefined} />
            ))}
          </ul>
        </section>
      )}
      {data && pending.length + done.length + betTasks.length === 0 && (
        <p className="hidden rounded-2xl p-10 text-center text-sm text-muted-foreground ring-1 ring-border lg:block">
          Nothing planned yet. Type your first to-do on the left and it gets a time.
        </p>
      )}
      </div>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-md pb-safe">
            <DrawerHeader>
              <DrawerTitle className="text-xl font-semibold">Can&apos;t do it now?</DrawerTitle>
              <DrawerDescription>{active && `${active.title}, ${whenLabel(active.scheduledAt, timezone, now)}`}</DrawerDescription>
            </DrawerHeader>
            {active && (
              <MoveForm key={`${active.id}${active.scheduledAt}`} todo={active} timezone={timezone} now={now} onClose={() => setOpen(false)} onChanged={() => mutate()} />
            )}
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

const TABS = ["todos", "journal", "notes"];

export function PlanScreen() {
  const wanted = useSearchParams().get("tab") ?? "";
  return (
    <div className="space-y-5">
      <PageHeader title="Plan" subtitle="What you need to do, and room to move it." />
      <DayCounter />
      <Tabs key={wanted} defaultValue={TABS.includes(wanted) ? wanted : "todos"} className="gap-5">
        <TabsList className="h-11! w-full">
          <TabsTrigger value="todos">To-dos</TabsTrigger>
          <TabsTrigger value="journal">Journal</TabsTrigger>
          <TabsTrigger value="notes">Notes</TabsTrigger>
        </TabsList>
        {/* Both stay mounted so a half-written entry or to-do survives switching tabs. */}
        <TabsContent value="todos" forceMount className="data-[state=inactive]:hidden">
          <Todos />
        </TabsContent>
        <TabsContent value="journal" forceMount className="data-[state=inactive]:hidden">
          <Journal />
        </TabsContent>
        <TabsContent value="notes" forceMount className="data-[state=inactive]:hidden">
          <Notes />
        </TabsContent>
      </Tabs>
    </div>
  );
}
