"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Lock, Plus, RefreshCw, Settings, Share2 } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { cn } from "cn";
import { PageHeader, SectionTitle } from "@/components/app/bits";
import { DayOneQuote, RANK_ICONS, Scoreboard } from "@/components/app/score";
import { ShareWinButton } from "@/components/app/win-card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/client/api";
import { useMe, useProfile } from "@/lib/client/hooks";
import { openExternal } from "@/lib/client/native";
import { canShareLink, shareLink } from "@/lib/client/share";
import { plural } from "@/lib/format";
import { RANKS, THEMES, hasPerk, rankFor, type ThemeId } from "@/lib/reputation";
import type { ProfileView, WinView } from "@/lib/types";

type Save = (path: string, body: object) => Promise<boolean>;

export function ProfileScreen() {
  const { data, error, mutate: refresh } = useProfile();

  const save: Save = async (path, body) => {
    try {
      await refresh(await api<ProfileView>(path, { method: "PATCH", body }), { revalidate: false });
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  };

  const header = (
    <PageHeader
      title="You vs. you"
      subtitle="The only one you have to beat is you."
      action={
        <Button asChild variant="secondary" size="sm">
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </Button>
      }
    />
  );

  if (!data) {
    return (
      <div>
        {header}
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Couldn&apos;t load your profile</AlertTitle>
            <AlertDescription className="flex items-center justify-between gap-3">
              {errorMessage(error)}
              <Button size="sm" variant="secondary" onClick={() => refresh()}>
                <RefreshCw /> Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <Skeleton className="h-96 w-full rounded-3xl" />
        )}
      </div>
    );
  }

  return (
    <div>
      {header}
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-6">
        <div className="space-y-7">
          <div className="space-y-3">
            <Scoreboard score={data.score} you="You" oldYou="Old you" showNext />
            {data.practice && (
              <p className="text-sm text-muted-foreground">
                <Badge variant="outline" className="mr-1.5 border-primary/40 text-primary">Practice</Badge>
                This score comes from sample money, so only you can see it. Others see goals with a real deposit.
              </p>
            )}
          </div>
          <Wins profile={data} save={save} />
        </div>
        <div className="space-y-7">
          <PublicPage profile={data} save={save} />
          <Ladder profile={data} />
          {hasPerk(data.score, "themes") && <Themes profile={data} save={save} />}
        </div>
      </div>
    </div>
  );
}

function Wins({ profile, save }: { profile: ProfileView; save: Save }) {
  return (
    <section>
      <SectionTitle>I told you so</SectionTitle>
      {profile.wins.length === 0 ? (
        <div className="space-y-4 rounded-2xl bg-card p-5 ring-1 ring-border">
          <p className="text-sm text-muted-foreground">
            Finish a goal, and the reason you wrote on day 1 comes back here, signed by you. It makes a card you can share.
          </p>
          <Button asChild>
            <Link href="/new">
              <Plus /> New goal
            </Link>
          </Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {profile.wins.map((win) => (
            <Win key={win.id} win={win} save={save} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Win({ win, save }: { win: WinView; save: Save }) {
  const [busy, setBusy] = useState(false);
  const show = async (on: boolean) => {
    setBusy(true);
    if (await save(`/api/profile/wins/${win.id}`, { show: on })) toast(on ? "On your public page" : "Off your public page");
    setBusy(false);
  };
  return (
    <li className="space-y-4 rounded-2xl bg-card p-5 ring-1 ring-border" data-testid="win">
      <DayOneQuote why={win.why} title={win.title} />
      <div className="text-sm">
        <Link href={`/goals/${win.id}`} className="font-medium underline-offset-4 hover:underline">{win.title}</Link>
        <p className="text-muted-foreground">
          {plural(win.days, "day")} done · {win.onTime} of {win.due} promises kept on time{win.practice && " · practice"}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ShareWinButton win={win} />
        {!win.practice && (
          <Label className="gap-2 text-sm font-normal text-muted-foreground">
            On my public page
            <Switch checked={win.onProfile} disabled={busy} onCheckedChange={show} aria-label={`Show ${win.title} on my public page`} />
          </Label>
        )}
      </div>
    </li>
  );
}

function Ladder({ profile }: { profile: ProfileView }) {
  const current = rankFor(profile.score).id;
  const at = RANKS.findIndex((r) => r.id === current);
  return (
    <section>
      <SectionTitle>Ranks</SectionTitle>
      <ol className="divide-y divide-border rounded-2xl bg-card ring-1 ring-border">
        {RANKS.map((rank, i) => {
          const Icon = RANK_ICONS[rank.id];
          const open = i <= at;
          return (
            <li key={rank.id} aria-current={i === at ? "step" : undefined} className="flex items-start gap-3 px-4 py-3">
              <Icon className={cn("mt-0.5 size-5 shrink-0", open ? "text-primary" : "text-muted-foreground")} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{rank.name}</span>
                  <span className="text-xs text-muted-foreground">{i === at ? "You are here" : rank.needs}</span>
                </p>
                {rank.gives && (
                  <p className="mt-0.5 flex items-start gap-1.5 text-sm text-muted-foreground">
                    {open ? <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-label="Yours" /> : <Lock className="mt-0.5 size-3.5 shrink-0" aria-label="Locked" />}
                    {rank.gives}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">
        A kept day is a day in a goal you won on which you did everything on time. The size of your deposit never counts, and you never drop a rank.
      </p>
    </section>
  );
}

function Themes({ profile, save }: { profile: ProfileView; save: Save }) {
  const [busy, setBusy] = useState<ThemeId | null>(null);
  const pick = async (theme: ThemeId) => {
    setBusy(theme);
    if (await save("/api/profile", { theme })) await mutate("/api/me");
    setBusy(null);
  };
  return (
    <section>
      <SectionTitle>Your color</SectionTitle>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Color theme">
        {THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            aria-pressed={profile.theme === theme.id}
            disabled={busy !== null}
            onClick={() => pick(theme.id)}
            className="flex flex-col items-center gap-2 rounded-2xl bg-card py-3 text-xs font-medium ring-1 ring-border aria-pressed:ring-2 aria-pressed:ring-primary"
          >
            <span className="size-7 rounded-full" style={{ background: theme.color }} />
            {theme.name}
          </button>
        ))}
      </div>
    </section>
  );
}

function PublicPage({ profile, save }: { profile: ProfileView; save: Save }) {
  const { data: me } = useMe();
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const suggestion = me && me.user.provider !== "demo" ? me.user.name.split(/\s+/)[0] : "";
  const name = typed ?? (profile.name || suggestion);
  const url = profile.path && `${window.location.origin}${profile.path}`;

  const run = async (body: object, done: string) => {
    setBusy(true);
    if (await save("/api/profile", body)) {
      setTyped(null);
      toast.success(done);
    }
    setBusy(false);
  };
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy the link. Open the page and copy it from there.");
    }
  };

  return (
    <section>
      <SectionTitle>Public page</SectionTitle>
      <div className="space-y-4 rounded-2xl bg-card p-4 ring-1 ring-border">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">{profile.public ? "Your page is on" : "Your page is off"}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Anyone with the link sees the name below, your rank and your score. A goal shows up with its name, length and your day-1 reason only if you
              pick it. Your deposits, email, journal and notes never show.
            </p>
          </div>
          <Switch
            checked={profile.public}
            disabled={busy || (!profile.public && name.trim() === "")}
            aria-label="Public page"
            onCheckedChange={(on) => run(on ? { public: true, name: name.trim() } : { public: false }, on ? "Your page is on" : "Your page is off. The link stopped working.")}
          />
        </div>
        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void run({ name: name.trim() }, "Name saved");
          }}
        >
          <Label htmlFor="public-name">Name on your page</Label>
          <div className="flex gap-2">
            <Input id="public-name" dir="auto" className="h-11" maxLength={40} autoComplete="nickname" placeholder="First name or nickname" value={name} onChange={(e) => setTyped(e.target.value)} />
            {profile.public && typed !== null && typed.trim() !== profile.name && (
              <Button type="submit" className="h-11" disabled={busy || typed.trim() === ""}>
                {busy && <Loader2 className="animate-spin" />} Save
              </Button>
            )}
          </div>
        </form>
        {url && (
          <div className="space-y-3">
            <p className="rounded-xl bg-muted/50 px-3 py-2 font-mono text-xs break-all" data-testid="public-link">{url}</p>
            <div className="flex flex-wrap gap-2">
              {canShareLink() && (
                <Button size="sm" onClick={() => shareLink(url).catch((e: unknown) => toast.error(errorMessage(e)))}>
                  <Share2 /> Share link
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={copy}>
                <Copy /> Copy link
              </Button>
              <Button size="sm" variant="ghost" onClick={() => openExternal(url)}>
                <ExternalLink /> See it
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
