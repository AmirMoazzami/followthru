"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CalendarSync, Loader2, Unplug } from "lucide-react";
import { toast } from "sonner";
import { SectionTitle } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/client/api";
import { useCalendarConnection, useDay } from "@/lib/client/hooks";
import { askToQuiet, canQuietPhone, isNative, nativePlatform, openExternal, quietAllowed } from "@/lib/client/native";
import { minutesToTimeInput, timeInputToMinutes } from "@/lib/format";
import type { CalendarConnectionView, DaySettingsView, DayView } from "@/lib/types";

const SELECT = "h-10 rounded-lg border border-input bg-input/30 px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

export function DaySettings() {
  const { data, mutate } = useDay();
  const [music, setMusic] = useState<string | null>(null);
  const [allowed, setAllowed] = useState(true);
  const quiet = data?.settings.quietPhone ?? "off";

  useEffect(() => {
    if (!canQuietPhone()) return;
    const check = () => void quietAllowed().then(setAllowed).catch(() => undefined);
    check();
    // The permission is given in the phone's settings, so look again on the way back.
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [quiet]);

  if (!data) return null;
  const { settings } = data;
  const save = async (change: Partial<DaySettingsView>) => {
    try {
      await mutate(api<DayView>("/api/day", { method: "PATCH", body: change }), {
        optimisticData: { ...data, settings: { ...settings, ...change } },
        rollbackOnError: true,
        revalidate: false,
      });
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };
  const time = (id: string, label: string, value: number, key: "wakeMinutes" | "sleepMinutes" | "eveningMinutes") => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        key={value}
        type="time"
        defaultValue={minutesToTimeInput(value)}
        className="h-10"
        onBlur={(e) => {
          const minutes = timeInputToMinutes(e.target.value);
          if (minutes !== null && minutes !== value) void save({ [key]: minutes });
        }}
      />
    </div>
  );
  const link = music ?? settings.wakeMusicUrl;

  return (
    <section>
      <SectionTitle>Your day</SectionTitle>
      <div className="space-y-5 rounded-2xl bg-card p-4 ring-1 ring-border">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
          {time("day-wake", "Wake up", settings.wakeMinutes, "wakeMinutes")}
          {time("day-evening", "Plan tomorrow", settings.eveningMinutes, "eveningMinutes")}
          {time("day-sleep", "Wind down", settings.sleepMinutes, "sleepMinutes")}
        </div>

        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="day-check-ins" className="block">
            <span className="block text-sm font-medium">Check that I&apos;m on it</span>
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">Asks when something is due to start. Snooze it and it asks again when you&apos;re ready to continue.</span>
          </Label>
          <Switch id="day-check-ins" checked={settings.checkIns} onCheckedChange={(checkIns) => void save({ checkIns })} />
        </div>

        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="day-replan" className="block">
            <span className="block text-sm font-medium">Rearrange my day when I miss something</span>
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">15 minutes after a to-do&apos;s time is up without a &quot;done&quot;, what&apos;s left is fitted in before you wind down, goals and high priority first. The notification lets you keep your times.</span>
          </Label>
          <Switch id="day-replan" checked={settings.autoReplan} onCheckedChange={(autoReplan) => void save({ autoReplan })} />
        </div>

        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="day-alarm" className="block">
            <span className="block text-sm font-medium">Wake-up alarm</span>
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              {!isNative()
                ? "Rings in the phone app until you start your day."
                : nativePlatform() === "ios"
                  ? "Rings until you start your day. iPhone keeps it quiet in silent mode, so keep your Clock alarm too."
                  : "Rings until you start your day, even on silent."}
            </span>
          </Label>
          <Switch id="day-alarm" checked={settings.wakeAlarm} onCheckedChange={(wakeAlarm) => void save({ wakeAlarm })} />
        </div>

        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ wakeMusicUrl: link }).then((ok) => {
              if (!ok) return;
              setMusic(null);
              toast.success(link.trim() ? "Your music opens when you start your day" : "No music");
            });
          }}
        >
          <Label htmlFor="day-music">Morning music</Label>
          <div className="flex gap-2">
            <Input id="day-music" inputMode="url" value={link} placeholder="Paste a Spotify playlist link" className="h-10" onChange={(e) => setMusic(e.target.value)} />
            <Button type="submit" variant="secondary" className="h-10" disabled={link === settings.wakeMusicUrl}>Save</Button>
          </div>
          <p className="text-xs text-muted-foreground">Opens in Spotify, Apple Music or YouTube when you tap the alarm or Start my day.</p>
        </form>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="day-quiet" className="block">
              <span className="block text-sm font-medium">Do Not Disturb</span>
              <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                {nativePlatform() === "ios"
                  ? "iPhone doesn't let apps turn this on. Add a Focus schedule in the iPhone's settings."
                  : "Turns on by itself during your time boxes. Works in the Android app."}
              </span>
            </Label>
            <select
              id="day-quiet"
              className={SELECT}
              value={settings.quietPhone}
              disabled={nativePlatform() === "ios"}
              onChange={(e) => {
                void save({ quietPhone: e.target.value as DaySettingsView["quietPhone"] });
                if (e.target.value !== "off" && !allowed) void askToQuiet();
              }}
            >
              <option value="off">Off</option>
              <option value="high">High priority</option>
              <option value="all">Every to-do</option>
            </select>
          </div>
          {quiet !== "off" && !allowed && (
            <Button size="sm" variant="secondary" onClick={() => void askToQuiet()}>
              Allow Do Not Disturb access
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

export function CalendarSettings() {
  const { data, mutate } = useCalendarConnection();
  const outcome = useSearchParams().get("calendar");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!outcome) return;
    if (outcome === "connected") toast.success("Google Calendar connected", { id: "calendar" });
    else toast.error("Google Calendar isn't connected", { id: "calendar", description: "Try again from here." });
    window.history.replaceState(null, "", "/settings");
  }, [outcome]);

  if (!data) return null;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const connect = () =>
    run(async () => {
      const { url } = await api<{ url: string }>("/api/connect/google", { method: "POST" });
      if (isNative()) await openExternal(url);
      else window.location.assign(url);
    });

  return (
    <section>
      <SectionTitle>Google Calendar</SectionTitle>
      <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border">
        <p className="text-sm text-muted-foreground">
          {!data.available
            ? "Not set up on this server yet."
            : data.status === "ok"
              ? `Connected. Your plan is in a calendar named FollowThru. Move something there and it moves here.${data.syncedAt ? "" : " First sync is on its way."}`
              : data.status === "reconnect"
                ? "Google stopped the connection. Connect again to keep your plan in sync."
                : "Puts your plan in a FollowThru calendar and plans around your meetings. FollowThru sees when you're busy, not what it's about."}
        </p>
        {data.available && (
          <div className="flex gap-2">
            {data.status !== "ok" && (
              <Button className="h-10" disabled={busy} onClick={connect}>
                {busy ? <Loader2 className="animate-spin" /> : <CalendarSync />} {data.status === "off" ? "Connect" : "Connect again"}
              </Button>
            )}
            {data.status !== "off" && (
              <Button
                variant="secondary"
                className="h-10"
                disabled={busy}
                onClick={() => run(async () => void (await mutate(api<CalendarConnectionView>("/api/connect/google", { method: "DELETE" }), { revalidate: false })))}
              >
                <Unplug /> Disconnect
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
