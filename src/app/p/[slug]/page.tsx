import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense, cache } from "react";
import { SectionTitle } from "@/components/app/bits";
import { DayOneQuote, Scoreboard } from "@/components/app/score";
import { SiteFooter, SiteHeader } from "@/components/site";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SUPPORT_EMAIL } from "@/lib/catalog";
import { plural } from "@/lib/format";
import { rankFor } from "@/lib/reputation";
import { publicProfile } from "@/lib/server/profile";

// Read on every visit, never cached: a page that was turned off has to be gone at once.
const load = cache(async (slug: string) => {
  await io();
  return (await publicProfile(slug)) ?? notFound();
});

export async function generateMetadata({ params }: PageProps<"/p/[slug]">): Promise<Metadata> {
  const { name, score } = await load((await params).slug);
  return {
    title: `${name} vs. ${name}`,
    description: `${rankFor(score).name}. ${plural(score.won, "goal")} won, ${score.lost} lost.`,
    // For people who were given the link, not for search engines.
    robots: { index: false, follow: false },
  };
}

export default function PublicProfilePage({ params }: PageProps<"/p/[slug]">) {
  return (
    <div className="flex min-h-dvh flex-col bg-glow">
      <SiteHeader />
      <main className="mx-auto w-full max-w-lg flex-1 px-5 pt-8 pb-16">
        <Suspense fallback={<Loading />}>{params.then(({ slug }) => <Profile slug={slug} />)}</Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}

function Loading() {
  return (
    <div className="space-y-7" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-14 w-48" />
      <Skeleton className="h-96 w-full rounded-3xl" />
    </div>
  );
}

async function Profile({ slug }: { slug: string }) {
  const { name, theme, score, wins } = await load(slug);
  return (
    <div className="space-y-7" data-theme={theme}>
      <div>
        <h1 dir="auto" className="text-3xl font-semibold tracking-tight break-words">{name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">One opponent: the {name} who used to give up.</p>
      </div>
      <Scoreboard score={score} you={name} oldYou={`Old ${name}`} />
      {score.won + score.lost === 0 && <p className="text-center text-sm text-muted-foreground">No wins yet. Everyone starts here.</p>}
      {wins.length > 0 && (
        <section>
          <SectionTitle>I told you so</SectionTitle>
          <ul className="space-y-3">
            {wins.map((win) => (
              <li key={win.id} className="space-y-4 rounded-2xl bg-card p-5 ring-1 ring-border" data-testid="public-win">
                <DayOneQuote why={win.why} title={win.title} by={name} />
                <div className="text-sm">
                  <p dir="auto" className="font-medium">{win.title}</p>
                  <p className="text-muted-foreground">
                    {plural(win.days, "day")} done · {win.onTime} of {win.due} promises kept on time
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="space-y-3 text-center">
        <Button asChild size="xl" className="w-full">
          <Link href="/">Take on the old you</Link>
        </Button>
        <p className="text-xs text-muted-foreground">
          Only goals with a real deposit count here, and the size of the deposit never does.
          {SUPPORT_EMAIL && (
            <>
              {" "}
              <a className="underline" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`Report page ${slug}`)}`}>
                Report this page
              </a>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
