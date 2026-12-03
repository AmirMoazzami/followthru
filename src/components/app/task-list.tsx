"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/api";
import { haptic } from "@/lib/client/native";
import type { ChallengeView, TodayTaskView } from "@/lib/types";
import { TaskStatusIcon, taskSubtitle } from "./status";

export function TaskRow({
  task,
  timezone,
  onCheckIn,
}: {
  task: TodayTaskView;
  timezone: string;
  onCheckIn: () => void;
}) {
  const finished = task.status === "done" || task.status === "late";
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl border border-border/70 bg-background/40 px-3 py-2.5",
        task.status === "overdue" && "border-warning/40 bg-warning/5",
        task.status === "missed" && "border-danger/30 bg-danger/5",
      )}
    >
      <TaskStatusIcon status={task.status} />
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-sm font-medium", finished && "text-muted-foreground")}>{task.title}</p>
        <p className="truncate text-xs text-muted-foreground">{taskSubtitle(task, timezone)}</p>
      </div>
      {task.canCheckIn &&
        (task.kind === "coach" ? (
          <Button asChild variant="secondary" className="h-9 px-3">
            <Link href="/coach?checkin=1">Check in</Link>
          </Button>
        ) : (
          <Button className="h-9 px-3" onClick={onCheckIn}>
            Check in
          </Button>
        ))}
    </li>
  );
}

export function TaskList({ challenge, onChanged }: { challenge: ChallengeView; onChanged: (c: ChallengeView) => void }) {
  const [active, setActive] = useState<TodayTaskView | null>(null);
  const [shown, setShown] = useState<TodayTaskView | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const tasks = challenge.today?.tasks ?? [];

  const open = (task: TodayTaskView) => {
    setShown(task);
    setActive(task);
    void haptic("light");
  };

  const submit = async () => {
    if (!active) return;
    setBusy(true);
    try {
      const res = await api<{ result: { status: "done" | "late"; message: string }; challenge: ChallengeView }>(
        `/api/challenges/${challenge.id}/checkin`,
        { body: { taskId: active.id, note: note.trim() || undefined } },
      );
      void haptic("success");
      toast.success(res.result.status === "done" ? "Checked in on time" : "Checked in late", {
        description: res.result.message,
      });
      setActive(null);
      setNote("");
      onChanged(res.challenge);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (tasks.length === 0) return null;

  return (
    <>
      <ul className="space-y-2" aria-label="Today's tasks">
        {tasks.map((task) => (
          <TaskRow key={task.id} task={task} timezone={challenge.timezone} onCheckIn={() => open(task)} />
        ))}
      </ul>
      <Drawer open={active !== null} onOpenChange={(value) => !value && setActive(null)}>
        <DrawerContent>
          <div className="mx-auto w-full max-w-md pb-safe">
            <DrawerHeader>
              <DrawerTitle className="text-xl font-semibold">Did you do it?</DrawerTitle>
              <DrawerDescription>
                {shown?.title}
                {shown && (shown.status === "overdue" ? ": checking in now avoids a strike" : `, due ${shown.dueLabel}`)}
              </DrawerDescription>
            </DrawerHeader>
            <div className="space-y-3 px-4">
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 280))}
                placeholder="Add a note for your coach (optional)"
                className="min-h-20 resize-none"
              />
              <p className="flex items-start gap-2 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                Only check in if you really did it. Faking a check-in only cheats you.
              </p>
            </div>
            <DrawerFooter>
              <Button size="xl" onClick={submit} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Check />}
                Yes, I did it
              </Button>
              <DrawerClose asChild>
                <Button variant="ghost" className="h-11">
                  Not yet
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
