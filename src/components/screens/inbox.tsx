"use client";

import Link from "next/link";
import { useEffect } from "react";
import { BellOff, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app/bits";
import { api, errorMessage } from "@/lib/client/api";
import { useNotifications } from "@/lib/client/hooks";

export function InboxScreen() {
  const { data, error, isLoading, mutate } = useNotifications();

  useEffect(() => {
    if (!data?.unread) return;
    const timer = setTimeout(() => {
      void api("/api/notifications", { body: {} }).then(() => mutate());
    }, 1200);
    return () => clearTimeout(timer);
  }, [data?.unread, mutate]);

  return (
    <div className="space-y-4 lg:mx-auto lg:max-w-2xl">
      <PageHeader
        title="Inbox"
        subtitle={data?.unread ? `${data.unread} unread` : "Deadlines, missed days, penalties and payouts."}
        action={
          data && data.unread > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void api("/api/notifications", { body: {} }).then(() => mutate());
              }}
            >
              Mark all read
            </Button>
          ) : undefined
        }
      />

      {isLoading && (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-20 w-full rounded-2xl" />
        </div>
      )}
      {error && !data && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t load notifications</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-3">
            {errorMessage(error)}
            <Button size="sm" variant="secondary" onClick={() => mutate()}><RefreshCw /> Retry</Button>
          </AlertDescription>
        </Alert>
      )}

      {data && data.notifications.length === 0 && (
        <div className="rounded-2xl bg-card p-8 text-center ring-1 ring-border">
          <BellOff className="mx-auto size-8 text-muted-foreground" />
          <p className="mt-3 font-medium">Nothing yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Penalties, strikes, reminders and results land here, and on your phone when notifications are on.
          </p>
        </div>
      )}

      <ul className="space-y-2">
        {data?.notifications.map((note) => {
          const inner = (
            <div className={`rounded-2xl px-4 py-3 ring-1 ${note.read ? "bg-card/60 ring-border" : "bg-card ring-primary/30"}`}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-medium">{note.title}</p>
                <time className="shrink-0 text-xs text-muted-foreground" dateTime={note.createdAt}>
                  {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(note.createdAt))}
                </time>
              </div>
              <p className="mt-0.5 text-sm text-muted-foreground">{note.body}</p>
            </div>
          );
          return (
            <li key={note.id}>
              {note.challengeId ? (
                <Link href={`/goals/${note.challengeId}`}>{inner}</Link>
              ) : note.kind.startsWith("todo_") || note.kind === "day_rebuilt" ? (
                <Link href="/plan">{inner}</Link>
              ) : note.kind === "coach_warning" ? (
                <Link href="/focus">{inner}</Link>
              ) : note.kind.startsWith("coach_") ? (
                <Link href="/coach">{inner}</Link>
              ) : (
                inner
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
