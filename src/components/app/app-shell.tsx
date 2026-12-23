"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Bell, CalendarDays, Home, ListTodo, MessageCircle, Plus } from "lucide-react";
import { cn } from "cn";
import { useTodoReminders } from "@/components/app/todo-reminders";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "@/components/brand";
import { ApiError, api } from "@/lib/client/api";
import { useChallenges, useMe, useNotifications, useTodos } from "@/lib/client/hooks";
import { bootstrapNativeShell, isNative, localTimezone, registerPush, scheduleAlarms } from "@/lib/client/native";

const NAV = [
  { href: "/today", label: "Today", icon: Home },
  { href: "/plan", label: "Plan", icon: ListTodo },
  { href: "/new", label: "New goal", icon: Plus, primary: true },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/coach", label: "Coach", icon: MessageCircle },
];

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .map((p) => p[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "FT"
  );
}

function useNativeIntegration(signedIn: boolean) {
  const router = useRouter();
  const { data } = useChallenges();
  const { data: plan } = useTodos();
  const booted = useRef(false);

  useEffect(() => {
    if (!signedIn || booted.current) return;
    booted.current = true;
    void bootstrapNativeShell(() => router.back());
    if (isNative()) void registerPush();
  }, [signedIn, router]);

  const live = data?.live;
  const todos = plan?.todos;
  useEffect(() => {
    if (live && isNative()) void scheduleAlarms(live, todos ?? []);
  }, [live, todos]);
  useTodoReminders(todos);
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error } = useMe();
  const { data: inbox } = useNotifications();
  const signedIn = Boolean(data?.user);
  useNativeIntegration(signedIn);

  useEffect(() => {
    if (!data && error instanceof ApiError && error.status === 401) router.replace("/");
  }, [data, error, router]);

  const timezone = data?.user.timezone;
  useEffect(() => {
    if (!timezone) return;
    const local = localTimezone();
    if (local !== timezone) void api("/api/me", { method: "PATCH", body: { timezone: local } }).catch(() => undefined);
  }, [timezone]);

  return (
    <div className="min-h-dvh bg-glow">
      <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col lg:border-x lg:border-border/60">
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 pt-safe backdrop-blur-xl">
          <div className="flex h-14 items-center justify-between px-4">
            <Link href="/today" aria-label="FollowThru home">
              <Logo size="sm" />
            </Link>
            <div className="flex items-center gap-1">
              <Link
                href="/inbox"
                className="relative inline-flex size-10 items-center justify-center rounded-full hover:bg-muted"
                aria-label={inbox?.unread ? `Notifications, ${inbox.unread} unread` : "Notifications"}
              >
                <Bell className="size-5" />
                {Boolean(inbox?.unread) && (
                  <span className="absolute top-1.5 right-1.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
                    {inbox!.unread > 9 ? "9+" : inbox!.unread}
                  </span>
                )}
              </Link>
              <Link href="/settings" aria-label="Your profile" className="rounded-full">
                {data ? (
                  <Avatar className="size-8">
                    {data.user.avatarUrl && <AvatarImage src={data.user.avatarUrl} alt="" referrerPolicy="no-referrer" />}
                    <AvatarFallback className="bg-secondary text-xs">{initials(data.user.name)}</AvatarFallback>
                  </Avatar>
                ) : (
                  <Skeleton className="size-8 rounded-full" />
                )}
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 pt-5 pb-32">{data ? children : <ShellSkeleton />}</main>

        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-background/90 pb-safe backdrop-blur-xl"
          aria-label="Main"
        >
          <ul className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-2">
            {NAV.map(({ href, label, icon: Icon, primary }) => {
              const active = pathname === href || (href !== "/today" && pathname.startsWith(href));
              return (
                <li key={href} className="flex justify-center">
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex flex-col items-center gap-0.5 text-[11px] font-medium transition-colors",
                      active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {primary ? (
                      <span className="-mt-5 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-[0_8px_30px_rgb(198_241_53/0.35)]">
                        <Icon className="size-6" />
                      </span>
                    ) : (
                      <Icon className="size-5" />
                    )}
                    <span className={primary ? "sr-only" : undefined}>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}

/** Shown until the shell itself can render, laid out like it so nothing jumps. */
export function ShellFallback() {
  return (
    <div className="min-h-dvh bg-glow">
      <div className="mx-auto min-h-dvh w-full max-w-lg px-4 pt-19 lg:border-x lg:border-border/60">
        <ShellSkeleton />
      </div>
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-64 w-full rounded-2xl" />
      <Skeleton className="h-24 w-full rounded-2xl" />
    </div>
  );
}
