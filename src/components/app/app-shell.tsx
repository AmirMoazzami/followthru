"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import { mutate } from "swr";
import { Bell, CalendarDays, Home, ListTodo, MessageCircle, Plus, Settings, Sparkles, Timer, Trophy, Watch } from "lucide-react";
import { cn } from "cn";
import { AiPermission } from "@/components/app/ai-permission";
import { act, refreshDay, useCheckInPrompts } from "@/components/app/check-ins";
import { beginDay } from "@/components/app/day-card";
import { TalkButton } from "@/components/app/talk";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Logo } from "@/components/brand";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { useChallenges, useCheckIns, useConfig, useDay, useFocus, useMe, useNotifications, useTodos } from "@/lib/client/hooks";
import { bootstrapNativeShell, isNative, listenToPhone, localTimezone, openMusic, registerPush, scheduleAlarms } from "@/lib/client/native";

const NAV = [
  { href: "/today", label: "Today", icon: Home },
  { href: "/plan", label: "Plan", icon: ListTodo },
  { href: "/new", label: "New goal", icon: Plus, primary: true },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/coach", label: "Coach", icon: MessageCircle },
];

/** The side menu on big screens has room for everything, not just the five tabs. */
const SIDE = [
  { href: "/today", label: "Today", icon: Home },
  { href: "/plan", label: "Plan", icon: ListTodo },
  { href: "/focus", label: "Focus time", icon: Timer },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/coach", label: "Coach", icon: MessageCircle },
  { href: "/affirmations", label: "Affirmations", icon: Sparkles },
  { href: "/profile", label: "Profile", icon: Trophy },
  { href: "/watch", label: "Watch", icon: Watch },
  { href: "/settings", label: "Settings", icon: Settings },
];

const isAt = (pathname: string, href: string) => pathname === href || (href !== "/today" && pathname.startsWith(href));

function SideMenu({ pathname }: { pathname: string }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 overflow-y-auto border-r border-border/60 px-4 py-5 lg:flex">
      <Link href="/today" aria-label="FollowThru home" className="px-2">
        <Logo />
      </Link>
      <Button asChild className="h-11">
        <Link href="/new">
          <Plus /> New goal
        </Link>
      </Button>
      <nav aria-label="Main">
        <ul className="space-y-1">
          {SIDE.map(({ href, label, icon: Icon }) => {
            const active = isAt(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                    active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  <Icon className="size-4.5" /> {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}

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
  const { data: day } = useDay();
  const { data: asks } = useCheckIns();
  const { data: focus } = useFocus();
  const { data: config } = useConfig();
  const booted = useRef(false);

  useEffect(() => {
    if (!signedIn || booted.current) return;
    booted.current = true;
    void bootstrapNativeShell(() => router.back());
    if (isNative()) void registerPush();
  }, [signedIn, router]);

  const live = data?.live;
  const todos = plan?.todos;
  // Any change to the plan or a goal changes what there is to ask.
  useEffect(() => {
    if (live && todos && day) void mutate("/api/day/check-ins");
  }, [live, todos, day]);
  const checkIns = asks?.checkIns;
  const pushEnabled = config?.pushEnabled ?? false;
  useEffect(() => {
    if (checkIns && todos && day && focus && isNative()) void scheduleAlarms({ checkIns, todos, day, focus: focus.session, pushEnabled });
  }, [checkIns, todos, day, focus, pushEnabled]);
  useCheckInPrompts(checkIns);

  const music = useRef("");
  useEffect(() => {
    music.current = day?.settings.wakeMusicUrl ?? "";
  }, [day]);
  useEffect(() => {
    if (!signedIn) return;
    return listenToPhone({
      onOpen: (path) => router.push(path),
      onWake: () => {
        router.push("/today");
        void beginDay().then(() => {
          if (music.current) openMusic(music.current);
        });
      },
      onAct: (action, about) => {
        router.push("/today");
        void act(about, action);
      },
      onCalendar: (code, state) => {
        api("/api/connect/google/finish", { body: { code, state } })
          .then(() => toast.success("Google Calendar connected"))
          .catch((error: unknown) => toast.error(errorMessage(error)))
          .finally(() => void mutate("/api/connect/google"));
      },
    });
  }, [signedIn, router]);
}

const CHECK_EVERY_MS = 60_000;

/** While the app is open it asks the server once a minute whether the day still holds up. */
function useDayCheck(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await api<{ rebuilt: object | null; warned: boolean; checkedIn: boolean; feedback: boolean; calendar: boolean }>(
          "/api/day/check",
          { method: "POST" },
        );
        if (res.rebuilt || res.calendar) void refreshDay();
        if (res.warned || res.checkedIn || res.feedback) void mutate("/api/coach");
        if (res.rebuilt || res.warned || res.checkedIn || res.feedback) void mutate("/api/notifications");
      } catch {
        // offline or busy: the next minute tries again
      }
    };
    void check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [signedIn]);
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data, error } = useMe();
  const { data: inbox } = useNotifications();
  const signedIn = Boolean(data?.user);
  useNativeIntegration(signedIn);
  useDayCheck(signedIn);

  useEffect(() => {
    if (!data && error instanceof ApiError && error.status === 401) router.replace("/");
  }, [data, error, router]);

  // On the page itself, so menus and dialogs outside this frame follow it too.
  const theme = data?.theme;
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [theme]);

  const timezone = data?.user.timezone;
  useEffect(() => {
    if (!timezone) return;
    const local = localTimezone();
    if (local !== timezone) void api("/api/me", { method: "PATCH", body: { timezone: local } }).catch(() => undefined);
  }, [timezone]);

  return (
    <div className="min-h-dvh bg-glow lg:flex">
      <AiPermission />
      <SideMenu pathname={pathname} />
      <div className="mx-auto flex min-h-dvh w-full max-w-lg min-w-0 flex-col md:max-w-2xl lg:max-w-none lg:flex-1">
        <header className="sticky top-0 z-30 border-b border-border/60 bg-background/80 pt-safe backdrop-blur-xl">
          <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between px-4 lg:justify-end lg:px-8">
            <Link href="/today" aria-label="FollowThru home" className="lg:hidden">
              <Logo size="sm" />
            </Link>
            <div className="flex items-center gap-1">
              {signedIn && <TalkButton />}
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
              <Link href="/profile" aria-label="Your profile" className="rounded-full">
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

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-32 lg:px-8 lg:pt-8 lg:pb-16">{data ? children : <ShellSkeleton />}</main>

        <nav
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-background/90 pb-safe backdrop-blur-xl lg:hidden"
          aria-label="Main"
        >
          <ul className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-2">
            {NAV.map(({ href, label, icon: Icon, primary }) => {
              const active = isAt(pathname, href);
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
                      <span className="-mt-5 flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-[0_8px_30px_color-mix(in_srgb,var(--primary)_35%,transparent)]">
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
      <div className="mx-auto min-h-dvh w-full max-w-lg px-4 pt-19 md:max-w-2xl lg:max-w-6xl lg:pl-68">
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
