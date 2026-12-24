"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { mutate } from "swr";
import { Button } from "@/components/ui/button";
import { EmailSignIn } from "@/components/screens/email-sign-in";
import { ApiError, api } from "@/lib/client/api";
import { useConfig, useMe } from "@/lib/client/hooks";
import { isNative, localTimezone, nativeGoogleIdToken } from "@/lib/client/native";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: { client_id: string; callback: (response: { credential?: string }) => void }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("script")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("script"));
    document.head.appendChild(script);
  });
}

export function SignInPanel() {
  const router = useRouter();
  const { data: config } = useConfig();
  const { data: me } = useMe();
  const buttonRef = useRef<HTMLDivElement>(null);
  // Until the page's code runs, a tap would do nothing.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  const [busy, setBusy] = useState<"google" | "demo" | null>(null);
  const [googleReady, setGoogleReady] = useState(false);

  useEffect(() => {
    if (me?.user) router.replace("/today");
  }, [me, router]);

  const enter = async () => {
    // The landing page cached a 401 for /api/me. Replace it before navigating,
    // or the app shell treats that stale error as "signed out" and bounces back.
    await mutate("/api/me", api("/api/me"), { revalidate: false });
    router.push("/today");
  };

  const finish = async (credential: string) => {
    setBusy("google");
    try {
      await api("/api/auth/google", { body: { credential, timezone: localTimezone() } });
      await enter();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Google sign-in failed. Please try again.");
      setBusy(null);
    }
  };

  useEffect(() => {
    const clientId = config?.googleWebClientId;
    if (!clientId || isNative()) return;
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !buttonRef.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) void finish(response.credential);
          },
        });
        buttonRef.current.innerHTML = "";
        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: "filled_black",
          size: "large",
          shape: "pill",
          text: "continue_with",
          width: 320,
          logo_alignment: "left",
        });
        setGoogleReady(true);
      })
      .catch(() => setGoogleReady(false));
    return () => {
      cancelled = true;
    };
    // finish closes over router only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.googleWebClientId]);

  const nativeGoogle = async () => {
    if (!config) return;
    setBusy("google");
    try {
      const credential = await nativeGoogleIdToken(config);
      await api("/api/auth/google", { body: { credential, timezone: localTimezone() } });
      await enter();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Google sign-in failed.");
      setBusy(null);
    }
  };

  const demo = async () => {
    setBusy("demo");
    try {
      await api("/api/auth/demo", { body: { timezone: localTimezone() } });
      await enter();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Couldn't start the demo.");
      setBusy(null);
    }
  };

  const googleConfigured = Boolean(config?.googleWebClientId);

  return (
    <div className="w-full max-w-sm space-y-3" data-testid="sign-in">
      {config?.emailLoginEnabled && <EmailSignIn onSignedIn={enter} />}
      {googleConfigured &&
        (isNative() ? (
          <Button
            variant={config?.emailLoginEnabled ? "secondary" : "default"}
            size="xl"
            className="w-full"
            disabled={busy !== null}
            onClick={nativeGoogle}
          >
            {busy === "google" && <Loader2 className="animate-spin" />}
            Continue with Google
          </Button>
        ) : (
          <div className="flex min-h-11 items-center justify-center">
            <div ref={buttonRef} className={busy === "google" ? "pointer-events-none opacity-60" : undefined} />
            {!googleReady && <span className="sr-only">Loading Google sign-in</span>}
          </div>
        ))}
      {config && !config.emailLoginEnabled && !googleConfigured && (
        <p className="text-center text-sm text-muted-foreground">Accounts aren&apos;t set up on this server yet.</p>
      )}

      {config?.demoLoginEnabled !== false && (
        <Button
          variant="secondary"
          size="xl"
          className="w-full"
          onClick={demo}
          disabled={!ready || busy !== null}
          data-testid="demo-sign-in"
        >
          {busy === "demo" && <Loader2 className="animate-spin" />}
          Try the demo, no card needed
        </Button>
      )}
      <p className="text-center text-xs text-muted-foreground">
        {config?.paymentsTest
          ? "Test mode: deposits take Stripe's test cards, and no real money moves."
          : config?.paymentsLive
          ? "Deposits are charged by Stripe and refunded in full when you follow through."
          : "Demo deposits are sample money. Nothing is charged until Stripe is connected."}
      </p>
    </div>
  );
}
