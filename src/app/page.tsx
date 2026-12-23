import Link from "next/link";
import { ArrowRight, BellRing, HeartHandshake, ShieldCheck, Sparkles, Watch } from "lucide-react";
import { Logo } from "@/components/brand";
import { SignInPanel } from "@/components/screens/sign-in";
import { CHARITIES, PLATFORM_FEE_PERCENT } from "@/lib/catalog";

const STEPS = [
  { n: "01", title: "Name the thing you keep postponing", body: "One goal, one to five daily tasks, each with a deadline that fits your day." },
  { n: "02", title: "Make a deposit", body: "An amount you'd hate to lose. You pay it through Stripe when the goal starts." },
  { n: "03", title: "Check in, every day, on time", body: "Your phone and your watch nag you before every deadline. Your coach tells you exactly what to do next." },
  { n: "04", title: "Get it all back, or don't", body: "Follow through and every remaining cent is refunded. Quit, miss too many days, and it's gone." },
];

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-glow">
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-5 pt-safe">
        <Logo />
        <nav className="flex items-center gap-5 text-sm font-medium text-muted-foreground" aria-label="Main">
          <Link href="/affirm" className="py-2 hover:text-foreground">
            Affirmations
          </Link>
          <a href="#sign-in" className="py-2 hover:text-foreground">
            Sign in
          </a>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl px-5 pb-24">
        <section className="grid items-center gap-12 py-12 lg:grid-cols-[1.1fr_0.9fr] lg:py-20">
          <div>
            <p className="text-sm font-semibold tracking-wide text-primary uppercase">Deposit money. Reach your goal. Get it back.</p>
            <h1 className="mt-3 text-5xl leading-[1.05] font-semibold tracking-tight sm:text-6xl">
              Follow through.
              <br />
              Or pay for it.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">
              Deposit money on a goal. Do the tasks you promised, on the days you promised, and we send every cent
              back. Miss them and {100 - PLATFORM_FEE_PERCENT}% goes to a charity you choose, starting with cancer
              research. We keep {PLATFORM_FEE_PERCENT}%.
            </p>
            <ul className="mt-8 grid max-w-xl grid-cols-2 gap-3 text-sm">
              {[
                [ShieldCheck, "Money back if you finish"],
                [HeartHandshake, "Cancer research by default"],
                [BellRing, "Alarms before every deadline"],
                [Watch, "Phone, and your watch"],
              ].map(([Icon, label]) => (
                <li key={String(label)} className="flex items-center gap-2 rounded-xl bg-card/70 px-3 py-2.5 ring-1 ring-border">
                  <Icon className="size-4 shrink-0 text-primary" />
                  {String(label)}
                </li>
              ))}
            </ul>
          </div>

          <div id="sign-in" className="rounded-3xl bg-card p-6 ring-1 ring-border sm:p-8">
            <h2 className="text-xl font-semibold">Start a goal</h2>
            <p className="mt-1 mb-6 text-sm text-muted-foreground">
              Sign in with the account you want to use. One account for your goals, your deposits, your coach and your watch.
            </p>
            <SignInPanel />
          </div>
        </section>

        <section className="py-8">
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step) => (
              <li key={step.n} className="rounded-2xl bg-card/70 p-5 ring-1 ring-border">
                <p className="font-mono text-sm text-primary">{step.n}</p>
                <h3 className="mt-2 font-semibold">{step.title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid gap-4 py-8 lg:grid-cols-3">
          <article className="rounded-2xl bg-card/70 p-5 ring-1 ring-border">
            <h3 className="font-semibold">Late still costs you</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Miss a deadline and a slice of your deposit is forfeited on the spot, split the same way: charity and
              FollowThru. Check in before midnight and you dodge the strike. Miss whole days and your deposit goes the way you chose: all at once, in steps with
              a warning each time, or a share for every missed day.
            </p>
          </article>
          <article className="rounded-2xl bg-card/70 p-5 ring-1 ring-border">
            <h3 className="font-semibold">A coach who checks your work</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Ask &quot;should I skip today?&quot; and get a straight answer. Every day you also check in with your coach,
              and that check-in is part of the goal.
            </p>
          </article>
          <article className="rounded-2xl bg-card/70 p-5 ring-1 ring-border">
            <h3 className="font-semibold">Flexible or rigid. You choose once.</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">
              A flexible goal can be quit, and whatever is left of your deposit is forfeited on the spot. A rigid goal
              can&apos;t be quit at all. You pick at the start and it never changes.
            </p>
          </article>
        </section>

        <Link href="/affirm" className="my-8 flex items-center gap-4 rounded-2xl bg-card/70 p-5 ring-1 ring-border hover:ring-primary/40">
          <Sparkles className="size-8 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Try the affirmation counter. No account needed.</span>
            <span className="mt-1 block text-sm text-muted-foreground">Write what you want to believe, say it, and tap to count every time.</span>
          </span>
          <ArrowRight className="size-5 shrink-0 text-muted-foreground" />
        </Link>

        <section className="py-8">
          <h2 className="text-2xl font-semibold tracking-tight">Where forfeited deposits go</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            You pick the charity when you make the deposit. Cancer research is the default. FollowThru keeps{" "}
            {PLATFORM_FEE_PERCENT}% of whatever you forfeit; the rest is recorded against the charity you chose.
          </p>
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CHARITIES.map((charity) => (
              <li key={charity.id} className="rounded-2xl bg-card/70 p-4 ring-1 ring-border">
                <p className="text-xs font-medium tracking-wide text-primary uppercase">{charity.cause}</p>
                <p className="mt-1 font-medium">{charity.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{charity.blurb}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-4 flex flex-col items-start gap-4 rounded-3xl bg-primary/10 p-6 ring-1 ring-primary/30 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Your move.</h2>
            <p className="mt-1 text-muted-foreground">The goal you&apos;ve been postponing is waiting. Make it official.</p>
          </div>
          <a
            href="#sign-in"
            className="inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground"
          >
            Deposit and start <ArrowRight className="size-5" />
          </a>
        </section>
      </main>

      <footer className="border-t border-border/60 py-8 text-center text-xs text-muted-foreground">
        FollowThru by Advizion. Deposits are paid through Stripe and refunded when you finish. This is a commitment contract,
        not a prize draw: you only ever get your own money back.
        <Link href="/privacy" className="mt-2 block underline">Privacy and deleting your account</Link>
      </footer>
    </div>
  );
}
