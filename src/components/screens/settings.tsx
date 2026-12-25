"use client";

import Link from "next/link";
import { useState } from "react";
import { Bell, Loader2, LogOut, Smartphone, Trash2, Watch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AiSettings } from "@/components/app/ai-permission";
import { PageHeader, SectionTitle, Stat } from "@/components/app/bits";
import { DeleteAccount } from "@/components/app/delete-account";
import { CalendarSettings, DaySettings } from "@/components/app/day-settings";
import { api, errorMessage } from "@/lib/client/api";
import { useMe, useWatches } from "@/lib/client/hooks";
import {
  isNative,
  nativePlatform,
  registerPush,
  remindersEnabled,
  scheduleAlarms,
  sendTestAlarm,
  setRemindersEnabled,
  storedPushToken,
} from "@/lib/client/native";
import { formatMoney } from "@/lib/format";

function ForgetCard() {
  const { mutate } = useMe();
  const [busy, setBusy] = useState(false);
  const forget = async () => {
    setBusy(true);
    try {
      await api("/api/me", { method: "PATCH", body: { forgetCard: true } });
      await mutate();
      toast.success("Card removed");
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center justify-between gap-3">
      <p>Your card is saved with Stripe, so you can start goals from your watch.</p>
      <Button variant="secondary" size="sm" onClick={forget} disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} Remove
      </Button>
    </div>
  );
}

export function SettingsScreen() {
  const { data } = useMe();
  const watches = useWatches();
  const [alarms, setAlarms] = useState(remindersEnabled());
  const [code, setCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const user = data?.user;
  const stats = data?.stats;

  const pair = async () => {
    setPairing(true);
    try {
      const res = await api<{ platform: string; deviceName: string }>("/api/watch/pair/confirm", { body: { code } });
      toast.success(`${res.deviceName || "Watch"} connected`);
      setCode("");
      void watches.mutate();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPairing(false);
    }
  };

  const signOut = async () => {
    setSigningOut(true);
    try {
      await api("/api/auth/logout", { body: { pushToken: storedPushToken() ?? undefined } });
      await scheduleAlarms({ checkIns: [], todos: [], day: null, focus: null, pushEnabled: false });
      // A full load, so nothing this account cached is left for the next one.
      window.location.replace("/");
    } catch (error) {
      toast.error(errorMessage(error));
      setSigningOut(false);
    }
  };

  if (!user || !stats) return null;

  return (
    <div className="space-y-7 lg:columns-2 lg:gap-6 lg:*:break-inside-avoid">
      <PageHeader title={user.name} subtitle={user.provider === "demo" ? "Demo account · sample money only" : user.email} />

      <section className="grid grid-cols-2 gap-2">
        <Stat label="Active goals" value={stats.activeBets} accent />
        <Stat label="Finished" value={stats.completed} />
        <Stat label="Got back" value={formatMoney(stats.refundedCents)} />
        <Stat label="Donated" value={formatMoney(stats.donatedCents)} />
      </section>

      <DaySettings />
      <CalendarSettings />
      <AiSettings />

      <section>
        <SectionTitle>Alarms</SectionTitle>
        <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Deadline alarms</p>
              <p className="text-xs text-muted-foreground">
                {isNative()
                  ? "Rings on this phone before every deadline for the next 7 days."
                  : "Rings in the iOS and Android apps. On the web, subscribe from a goal's page."}
              </p>
            </div>
            <Switch
              checked={alarms}
              aria-label="Deadline alarms"
              onCheckedChange={(on) => {
                setAlarms(on);
                setRemindersEnabled(on);
                toast(on ? "Alarms on" : "Alarms off");
              }}
            />
          </div>
          {isNative() && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  const result = await registerPush();
                  toast(result === "granted" ? "Notifications on" : result === "denied" ? "Notifications blocked in system settings" : "Notifications aren't available here");
                }}
              >
                <Bell /> Allow notifications
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  const ok = await sendTestAlarm();
                  toast(ok ? "Test alarm in 5 seconds" : "Allow notifications first");
                }}
              >
                Test alarm
              </Button>
            </div>
          )}
        </div>
      </section>

      <section>
        <SectionTitle
          action={
            <Button asChild size="sm" variant="ghost">
              <Link href="/watch">
                <Smartphone /> Preview
              </Link>
            </Button>
          }
        >
          Watches
        </SectionTitle>
        <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border">
          <p className="text-sm text-muted-foreground">
            Open FollowThru on your Apple Watch or Wear OS watch. It shows a 6-digit code. Enter it here.
          </p>
          <div className="flex gap-2">
            <Input
              inputMode="numeric"
              value={code}
              placeholder="482 913"
              aria-label="Watch pairing code"
              className="h-11 tracking-widest"
              onChange={(e) => setCode(e.target.value)}
            />
            <Button className="h-11" disabled={pairing || code.replace(/\D/g, "").length !== 6} onClick={pair}>
              {pairing ? <Loader2 className="animate-spin" /> : <Watch />}
              Connect
            </Button>
          </div>
          <ul className="space-y-2">
            {(watches.data?.devices ?? []).map((device) => (
              <li key={device.id} className="flex items-center justify-between gap-3 rounded-xl bg-muted/50 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{device.label || (device.platform === "watchos" ? "Apple Watch" : "Wear OS watch")}</p>
                  <p className="text-xs text-muted-foreground">
                    Paired {new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(device.pairedAt))}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Disconnect watch"
                  onClick={async () => {
                    try {
                      await api("/api/watch/devices", { method: "DELETE", body: { id: device.id } });
                      void watches.mutate();
                    } catch (error) {
                      toast.error(errorMessage(error));
                    }
                  }}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
            {watches.data && watches.data.devices.length === 0 && (
              <li className="text-sm text-muted-foreground">No watch connected yet.</li>
            )}
          </ul>
        </div>
      </section>

      <section>
        <SectionTitle>About the money</SectionTitle>
        <div className="space-y-2 rounded-2xl bg-card p-4 text-sm text-muted-foreground ring-1 ring-border">
          <p>
            Deposits {user.paymentsLive ? "are charged by Stripe and refunded to the same card" : "are sample money in this demo"} when
            you finish. Anything you lose is split 70% to the charity you picked and 30% to FollowThru.
          </p>
          <p>
            The full rules are in the{" "}
            <Link href="/terms" className="text-foreground underline">
              terms
            </Link>
            .
          </p>
          {user.hasSavedCard && <ForgetCard />}
          <p>You&apos;re on {nativePlatform() === "web" ? "the web" : nativePlatform() === "ios" ? "iPhone" : "Android"}.</p>
          {user.isAdmin && (
            <Button asChild variant="secondary" size="sm">
              <Link href="/admin">Money overview</Link>
            </Button>
          )}
        </div>
      </section>

      <Button variant="secondary" size="xl" className="w-full" onClick={signOut} disabled={signingOut}>
        {signingOut ? <Loader2 className="animate-spin" /> : <LogOut />}
        Sign out
      </Button>
      <Link href="/privacy" className="block text-center text-sm text-muted-foreground underline">Privacy</Link>
      <DeleteAccount hasPassword={user.hasPassword} />
    </div>
  );
}
