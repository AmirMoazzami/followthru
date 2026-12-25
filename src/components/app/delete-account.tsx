"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/client/api";
import { scheduleAlarms } from "@/lib/client/native";

export function DeleteAccount({ hasPassword }: { hasPassword: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await api("/api/me", { method: "DELETE", body: { confirm: typed.trim(), ...(password ? { password } : {}) } });
      await scheduleAlarms({ checkIns: [], todos: [], day: null, focus: null, pushEnabled: false });
      localStorage.clear();
      window.location.replace("/");
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <>
      <Button variant="ghost" className="h-11 w-full text-danger" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              Your goals, profile and public page, plan, journal, affirmations, notes and coach chat are deleted for good. Records of real payments are kept
              without your name or email. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <form
            id="delete-account"
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void remove();
            }}
          >
            {hasPassword && (
              <div className="space-y-1.5">
                <Label htmlFor="delete-password">Your password</Label>
                <Input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="delete-confirm">Type DELETE to confirm</Label>
              <Input id="delete-confirm" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </div>
          </form>
          <DialogFooter>
            <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
              Keep my account
            </Button>
            <Button type="submit" form="delete-account" variant="destructive" disabled={busy || typed.trim() !== "DELETE" || (hasPassword && password === "")}>
              {busy && <Loader2 className="animate-spin" />} Delete for good
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
