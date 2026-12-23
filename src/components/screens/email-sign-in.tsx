"use client";

import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/client/api";
import { localTimezone } from "@/lib/client/native";

type Step = "sign-in" | "sign-up" | "confirm" | "forgot" | "reset";

const SUBMIT: Record<Step, string> = {
  "sign-in": "Sign in",
  "sign-up": "Create account",
  confirm: "Confirm email",
  forgot: "Email me a code",
  reset: "Set new password",
};

export function EmailSignIn({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [step, setStep] = useState<Step>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = (next: Step) => {
    setStep(next);
    setCode("");
    setError(null);
    if (next === "forgot") setPassword("");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ status: "confirm" | "reset" | "signed-in" }>("/api/auth/email", {
        body: { action: step, name, email, password, code, timezone: localTimezone() },
      });
      if (res.status === "signed-in") return await onSignedIn();
      go(res.status);
    } catch (cause) {
      setError(errorMessage(cause));
    }
    setBusy(false);
  };

  const resend = async () => {
    try {
      await api("/api/auth/email", { body: { action: "resend", email } });
      toast("If that account still needs confirming, a new code is on its way.");
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const hasPassword = step === "sign-in" || step === "sign-up" || step === "reset";
  const hasCode = step === "confirm" || step === "reset";

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="email-sign-in">
      {hasCode && (
        <p className="text-sm text-muted-foreground">
          {step === "confirm" ? "Enter the 6-digit code we emailed to " : "If there's an account for "}
          <span className="font-medium break-all text-foreground">{email}</span>
          {step === "confirm" ? "." : ", we've emailed it a 6-digit code."}
        </p>
      )}
      {step === "sign-up" && (
        <Input className="h-11" aria-label="Name" placeholder="Name" autoComplete="name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      )}
      {!hasCode && (
        <Input className="h-11" type="email" aria-label="Email" placeholder="Email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      )}
      {hasCode && (
        <Input
          className="h-11 tracking-widest"
          aria-label="Code from the email"
          placeholder="123456"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
      )}
      {hasPassword && (
        <Input
          className="h-11"
          type="password"
          aria-label={step === "reset" ? "New password" : "Password"}
          placeholder={step === "sign-in" ? "Password" : "Password, at least 10 characters"}
          autoComplete={step === "sign-in" ? "current-password" : "new-password"}
          required
          minLength={step === "sign-in" ? undefined : 10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button type="submit" size="xl" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />}
        {SUBMIT[step]}
      </Button>
      <div className="flex justify-between text-sm">
        {step === "sign-in" ? (
          <>
            <Button type="button" variant="link" className="px-0" onClick={() => go("sign-up")}>
              Create an account
            </Button>
            <Button type="button" variant="link" className="px-0" onClick={() => go("forgot")}>
              Forgot password?
            </Button>
          </>
        ) : (
          <>
            <Button type="button" variant="link" className="px-0" onClick={() => go("sign-in")}>
              Back to sign in
            </Button>
            {step === "confirm" && (
              <Button type="button" variant="link" className="px-0" onClick={resend}>
                Send a new code
              </Button>
            )}
          </>
        )}
      </div>
    </form>
  );
}
