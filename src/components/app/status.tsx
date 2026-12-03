import { CheckCircle2, Circle, Clock, MinusCircle, XCircle } from "lucide-react";
import { cn } from "cn";
import { formatMoney } from "@/lib/format";
import type { TaskStatus, TodayTaskView } from "@/lib/types";

export function TaskStatusIcon({ status, className }: { status: TaskStatus; className?: string }) {
  const base = cn("size-5 shrink-0", className);
  switch (status) {
    case "done":
      return <CheckCircle2 className={cn(base, "text-success")} aria-label="Done" />;
    case "late":
      return <CheckCircle2 className={cn(base, "text-warning")} aria-label="Done late" />;
    case "overdue":
      return <Clock className={cn(base, "text-warning")} aria-label="Overdue" />;
    case "missed":
      return <XCircle className={cn(base, "text-danger")} aria-label="Missed" />;
    case "excused":
      return <MinusCircle className={cn(base, "text-muted-foreground")} aria-label="Excused" />;
    default:
      return <Circle className={cn(base, "text-muted-foreground")} aria-label="Not done yet" />;
  }
}

function clock(iso: string | null, timezone: string) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(iso));
}

export function taskSubtitle(task: TodayTaskView, timezone: string): string {
  switch (task.status) {
    case "done":
      return `Done at ${clock(task.checkedInAt, timezone)}`;
    case "late":
      return task.penaltyCents > 0 ? `Late: ${formatMoney(task.penaltyCents)} lost, no strike` : "Done late, no strike";
    case "overdue":
      return task.penaltyCents > 0
        ? `Overdue: ${formatMoney(task.penaltyCents)} lost. Check in before midnight`
        : "Overdue: check in before midnight";
    case "missed":
      return "Missed: strike";
    case "excused":
      return "Excused today";
    default:
      return `Due ${task.dueLabel}`;
  }
}

export const DAY_STATE_STYLES: Record<string, string> = {
  perfect: "bg-success/20 text-success ring-1 ring-success/30",
  late: "bg-warning/15 text-warning ring-1 ring-warning/30",
  missed: "bg-danger/15 text-danger ring-1 ring-danger/30",
  today: "bg-primary/15 text-primary ring-2 ring-primary",
  upcoming: "bg-muted/60 text-muted-foreground",
  rest: "bg-transparent text-muted-foreground/60 ring-1 ring-border",
  excused: "bg-muted/40 text-muted-foreground",
};
