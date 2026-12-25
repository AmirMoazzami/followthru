import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/site";
import { OpenAffirmationsScreen } from "@/components/screens/open-affirmations";

export const metadata: Metadata = {
  title: "Affirmation counter",
  description: "Write your affirmation, say it, and tap to count every time. Free, with no account.",
};

/** For anyone, signed in or not. */
export default function AffirmPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-glow">
      <SiteHeader />
      <main className="mx-auto w-full max-w-lg flex-1 space-y-6 px-5 pt-6 pb-16">
        <OpenAffirmationsScreen />
        <p className="text-center text-sm text-muted-foreground">
          Free, with no account. Your words and counts stay in this browser and are never sent to us.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
