import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { OpenAffirmationsScreen } from "@/components/screens/open-affirmations";

export const metadata: Metadata = {
  title: "Affirmation counter",
  description: "Write your affirmation, say it, and tap to count every time. Free, with no account.",
};

/** For anyone, signed in or not. */
export default function AffirmPage() {
  return (
    <div className="min-h-dvh bg-glow">
      <header className="mx-auto flex h-16 w-full max-w-lg items-center justify-between px-5 pt-safe">
        <Link href="/" className="py-2">
          <Logo />
        </Link>
        <Link href="/#sign-in" className="py-2 text-sm font-medium text-muted-foreground hover:text-foreground">
          Sign in
        </Link>
      </header>
      <main className="mx-auto w-full max-w-lg space-y-6 px-5 pt-4 pb-16">
        <OpenAffirmationsScreen />
        <p className="text-center text-sm text-muted-foreground">
          Free, with no account. Your words and counts stay in this browser and are never sent to us.
        </p>
      </main>
    </div>
  );
}
