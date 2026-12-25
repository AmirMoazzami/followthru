"use client";

import { useEffect, useMemo, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { CreditCard, FlaskConical, Loader2, Lock } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/client/api";
import { haptic } from "@/lib/client/native";
import { formatMoney } from "@/lib/format";
import type { ChallengeView } from "@/lib/types";

type PayResponse =
  | { status: "active"; challenge: ChallengeView }
  | { status: "requires_payment"; clientSecret: string; publishableKey: string };

const stripeCache = new Map<string, Promise<Stripe | null>>();

function stripeFor(key: string) {
  if (!stripeCache.has(key)) stripeCache.set(key, loadStripe(key));
  return stripeCache.get(key)!;
}

async function confirmUntilActive(challengeId: string): Promise<ChallengeView> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await api<{ status: string; challenge?: ChallengeView }>(`/api/challenges/${challengeId}/pay/confirm`, {
      body: {},
    });
    if (res.status === "active" && res.challenge) return res.challenge;
    if (res.status !== "processing") throw new Error("Your payment didn't go through. Try another card.");
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Your payment is still processing. We'll start your goal as soon as it clears.");
}

function StripeForm({ challenge, publishableKeyIsTest, onPaid }: { challenge: ChallengeView; publishableKeyIsTest: boolean; onPaid: (c: ChallengeView) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async () => {
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    try {
      const { error: stripeError } = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: { return_url: `${window.location.origin}/goals/${challenge.id}?paid=1` },
      });
      if (stripeError) throw new Error(stripeError.message ?? "Payment failed.");
      onPaid(await confirmUntilActive(challenge.id));
    } catch (e) {
      setError(errorMessage(e));
      void haptic("warning");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="max-h-[50vh] overflow-y-auto px-4">
        {publishableKeyIsTest && (
          <Alert className="mb-3">
            <FlaskConical />
            <AlertDescription>
              Test mode: no real money moves. Use card 4242 4242 4242 4242, any later date and any three digits.
            </AlertDescription>
          </Alert>
        )}
        <PaymentElement options={{ layout: "tabs" }} />
        {error && (
          <Alert variant="destructive" className="mt-3">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </div>
      <DrawerFooter>
        <Button size="xl" onClick={pay} disabled={!stripe || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Lock />}
          Deposit {formatMoney(challenge.stakeCents)}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          By depositing you agree to the{" "}
          <a href="/terms" target="_blank" rel="noreferrer" className="underline">
            terms
          </a>
          . Follow through and it&apos;s refunded to this card. Stripe keeps the card so you can start goals from your
          watch. You can remove it in Settings.
        </p>
      </DrawerFooter>
    </>
  );
}

export function PaymentDrawer({
  challenge,
  open,
  onOpenChange,
  onPaid,
}: {
  challenge: ChallengeView | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPaid: (c: ChallengeView) => void;
}) {
  const [intent, setIntent] = useState<{ id: string; clientSecret: string; publishableKey: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const isDemo = challenge?.paymentMode === "demo";

  useEffect(() => {
    if (!open || !challenge || isDemo) return;
    const id = challenge.id;
    let cancelled = false;
    api<PayResponse>(`/api/challenges/${id}/pay`, { body: {} })
      .then((res) => {
        if (cancelled) return;
        if (res.status === "active") onPaid(res.challenge);
        else setIntent({ id, clientSecret: res.clientSecret, publishableKey: res.publishableKey });
      })
      .catch((e) => {
        if (!cancelled) setError({ id, message: errorMessage(e) });
      });
    return () => {
      cancelled = true;
    };
    // onPaid is intentionally excluded: it changes every render and must not restart the payment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, challenge?.id, isDemo]);

  const placeDemoStake = async () => {
    if (!challenge) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api<PayResponse>(`/api/challenges/${challenge.id}/pay`, { body: {} });
      if (res.status === "active") onPaid(res.challenge);
    } catch (e) {
      setError({ id: challenge.id, message: errorMessage(e) });
    } finally {
      setLoading(false);
    }
  };

  const currentIntent = intent && challenge && intent.id === challenge.id ? intent : null;
  const currentError = error && challenge && error.id === challenge.id ? error.message : null;

  const options = useMemo(
    () =>
    currentIntent
      ? {
          clientSecret: currentIntent.clientSecret,
            appearance: {
              theme: "stripe" as const,
              variables: {
                colorPrimary: "#456f0a",
                colorBackground: "#ffffff",
                colorText: "#16181a",
                colorDanger: "#c92a2a",
                borderRadius: "10px",
                fontFamily: "system-ui, -apple-system, sans-serif",
              },
            },
          }
        : null,
    [currentIntent],
  );

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <div className="mx-auto w-full max-w-md pb-safe">
          <DrawerHeader>
            <DrawerTitle className="text-xl font-semibold">
              {isDemo ? "Make your demo deposit" : "Make your deposit"}
            </DrawerTitle>
            <DrawerDescription>
              {challenge ? `${formatMoney(challenge.stakeCents)} on "${challenge.title}" for ${challenge.days} days` : ""}
            </DrawerDescription>
          </DrawerHeader>

          {isDemo ? (
            <>
              <div className="space-y-3 px-4">
                <div className="rounded-2xl bg-primary/10 p-5 text-center ring-1 ring-primary/30">
                  <p className="text-xs font-medium uppercase tracking-wide text-primary/80">Your deposit</p>
                  <p className="mt-1 font-mono text-4xl font-semibold text-primary tabular">
                    {challenge ? formatMoney(challenge.stakeCents) : ""}
                  </p>
                </div>
                <Alert>
                  <FlaskConical />
                  <AlertDescription>
                    Demo mode: no card is charged. In the live app this step takes Apple Pay, Google Pay or a card through
                    Stripe.
                  </AlertDescription>
                </Alert>
                {currentError && (
                  <Alert variant="destructive">
                    <AlertDescription>{currentError}</AlertDescription>
                  </Alert>
                )}
              </div>
              <DrawerFooter>
                <Button size="xl" onClick={placeDemoStake} disabled={loading}>
                  {loading ? <Loader2 className="animate-spin" /> : <CreditCard />}
                  Make my demo deposit
                </Button>
              </DrawerFooter>
            </>
          ) : !currentIntent && !currentError ? (
            <div className="space-y-3 px-4 pb-6">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-2/3" />
            </div>
          ) : currentError ? (
            <div className="px-4 pb-6">
              <Alert variant="destructive">
                <AlertDescription>{currentError}</AlertDescription>
              </Alert>
            </div>
          ) : (
            currentIntent &&
            options &&
            challenge && (
              <Elements stripe={stripeFor(currentIntent.publishableKey)} options={options}>
                <StripeForm challenge={challenge} publishableKeyIsTest={currentIntent.publishableKey.startsWith("pk_test_")} onPaid={onPaid} />
              </Elements>
            )
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
