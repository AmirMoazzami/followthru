import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  Check,
  ChevronDown,
  HeartHandshake,
  MessageCircle,
  Mic,
  ShieldCheck,
  Sparkles,
  Timer,
  Watch,
  X,
} from "lucide-react";
import desktopToday from "@/assets/desktop-today.webp";
import phoneToday from "@/assets/phone-today.webp";
import { SiteFooter, SiteHeader } from "@/components/site";
import { SignInPanel } from "@/components/screens/sign-in";
import { APP_NAME, CHARITIES, MAX_STAKE_CENTS, MIN_STAKE_CENTS, PLATFORM_FEE_PERCENT } from "@/lib/catalog";
import { formatMoney } from "@/lib/format";

const EXAMPLE_CENTS = 5000;
const OURS = (EXAMPLE_CENTS * PLATFORM_FEE_PERCENT) / 100;
const CHARITY_PERCENT = 100 - PLATFORM_FEE_PERCENT;

const STEPS = [
  { n: "01", title: "Name the thing you keep postponing", body: "One goal, one to five daily tasks, each with a deadline that fits your day." },
  { n: "02", title: "Make a deposit", body: "An amount you'd hate to lose. You pay it through Stripe when the goal starts." },
  { n: "03", title: "Check in, every day, on time", body: "Your phone and your watch nag you before every deadline. Your coach tells you exactly what to do next." },
  { n: "04", title: "Get it all back, or don't", body: "Follow through and every remaining cent is refunded. Quit, miss too many days, and it's gone." },
];

const INSIDE = [
  { icon: Mic, title: "Plan by talking", body: "Say what's on your mind at night. Tomorrow gets planned, with a time for everything." },
  { icon: CalendarClock, title: "A day that repairs itself", body: "Miss something and the rest of your day is rearranged, most important first." },
  { icon: MessageCircle, title: "A coach who checks your work", body: "Ask \"should I skip today?\" and get a straight answer. The daily check-in is part of the goal." },
  { icon: Timer, title: "Focus time", body: "Work on one thing. Say what pulled you away, and get warned before it happens again." },
  { icon: Sparkles, title: "Affirmations that count", body: "Write what you want to believe, say it, and tap to count every time." },
  { icon: Watch, title: "On your wrist", body: "See the next deadline, check in and start your day from an Apple Watch or a Galaxy Watch." },
];

const RULES = [
  {
    title: "Late still costs you",
    body: `Miss a deadline and a slice of your deposit is forfeited on the spot, split the same way: charity and ${APP_NAME}. Check in before midnight and you dodge the strike. Miss whole days and your deposit goes the way you chose: all at once, in steps with a warning each time, or a share for every missed day.`,
  },
  {
    title: "Flexible or rigid. You choose once.",
    body: "A flexible goal can be quit, and whatever is left of your deposit is forfeited on the spot. A rigid goal can't be quit at all. You pick at the start and it never changes.",
  },
  {
    title: "You see every rule first",
    body: "What a late task costs, what a missed day costs, and which charity gets it. It's all on one screen before you pay, and on the goal's page afterwards.",
  },
];

const QUESTIONS = [
  { q: "Do I really get my money back?", a: "Yes. When you finish, what's left of your deposit is refunded to the card you paid with. If nothing was forfeited, that's all of it. Banks usually take 5 to 10 business days to show a refund." },
  { q: "Can I win more than I deposited?", a: "No. There are no prizes and no other people's money. The most you can get back is what you put in." },
  { q: "How much do I deposit?", a: `Anything from ${formatMoney(MIN_STAKE_CENTS)} to ${formatMoney(MAX_STAKE_CENTS)}. Pick an amount that would hurt a little, never money you need for rent or food.` },
  { q: "What if I get sick or have an emergency?", a: "You can give a goal lifelines when you set it up: missed days that cost nothing. After those, the rules you agreed to apply." },
  { q: "Does an AI read what I write?", a: "Only if you allow it. The first time you sign in we ask, and you can change your answer in Settings. Without it you get simpler built-in answers." },
  { q: "Can I look around first?", a: "Yes. The demo works like the real thing with sample money, and needs no card or account." },
];

function Heading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-2xl">
      <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
      {children && <p className="mt-3 text-muted-foreground">{children}</p>}
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-dvh bg-glow">
      <SiteHeader />

      <main className="mx-auto w-full max-w-6xl px-5">
        <section className="grid items-center gap-12 py-12 lg:grid-cols-[1.15fr_0.85fr] lg:py-20">
          <div>
            <p className="text-sm font-semibold tracking-wide text-primary uppercase">Deposit money. Reach your goal. Get it back.</p>
            <h1 className="mt-3 text-5xl leading-[1.05] font-semibold tracking-tight sm:text-6xl lg:text-7xl">
              Follow through.
              <br />
              Or pay for it.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted-foreground">
              Deposit money on a goal. Do the tasks you promised, on the days you promised, and we send every cent
              back. Miss them and {CHARITY_PERCENT}% goes to a charity you choose, starting with cancer
              research. We keep {PLATFORM_FEE_PERCENT}%.
            </p>
            <ul className="mt-8 grid max-w-xl grid-cols-2 gap-3 text-sm">
              {[
                { icon: ShieldCheck, label: "Money back if you finish" },
                { icon: HeartHandshake, label: "Cancer research by default" },
                { icon: BellRing, label: "Alarms before every deadline" },
                { icon: Watch, label: "Phone, and your watch" },
              ].map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-2 rounded-xl bg-card/70 px-3 py-2.5 ring-1 ring-border">
                  <Icon className="size-4 shrink-0 text-primary" />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <div id="sign-in" className="scroll-mt-24 rounded-3xl bg-card p-6 ring-1 ring-border sm:p-8 lg:justify-self-end">
            <h2 className="text-xl font-semibold">Start a goal</h2>
            <p className="mt-1 mb-6 text-sm text-muted-foreground">
              Sign in with the account you want to use. One account for your goals, your deposits, your coach and your watch.
            </p>
            <SignInPanel />
          </div>
        </section>

        <section className="relative pb-12 sm:pr-28 lg:pb-20" aria-label={`What ${APP_NAME} looks like`}>
          <Image
            src={desktopToday}
            alt="The Today screen on a computer: a running goal with its deposit, streak and tasks, and the rest of the day beside it."
            unoptimized
            className="hidden rounded-2xl ring-1 shadow-[0_40px_120px_rgb(198_241_53/0.08)] ring-white/15 sm:block"
          />
          <Image
            src={phoneToday}
            alt="The same goal on a phone."
            unoptimized
            className="mx-auto w-64 rounded-[2.25rem] ring-4 shadow-2xl ring-zinc-800 sm:absolute sm:right-0 sm:bottom-4 sm:w-44 lg:bottom-8 lg:w-60"
          />
        </section>

        <section id="how" className="scroll-mt-20 py-12">
          <Heading title="How it works" />
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step) => (
              <li key={step.n} className="rounded-2xl bg-card/70 p-5 ring-1 ring-border">
                <p className="font-mono text-sm text-primary">{step.n}</p>
                <h3 className="mt-2 font-semibold">{step.title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="py-12">
          <Heading title={`Where your ${formatMoney(EXAMPLE_CENTS)} goes`} />
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <article className="rounded-3xl bg-primary/10 p-6 ring-1 ring-primary/30 sm:p-8">
              <p className="flex items-center gap-2 font-semibold text-primary">
                <Check className="size-5" /> You follow through
              </p>
              <p className="mt-4 font-mono text-5xl font-semibold tabular">{formatMoney(EXAMPLE_CENTS)}</p>
              <p className="mt-2 text-muted-foreground">back on your card. Nobody else gets a cent of it.</p>
            </article>
            <article className="rounded-3xl bg-card p-6 ring-1 ring-border sm:p-8">
              <p className="flex items-center gap-2 font-semibold text-danger">
                <X className="size-5" /> You don&apos;t
              </p>
              <div className="mt-4 flex gap-8">
                <div>
                  <p className="font-mono text-5xl font-semibold tabular">{formatMoney(EXAMPLE_CENTS - OURS)}</p>
                  <p className="mt-2 text-muted-foreground">for the charity you picked</p>
                </div>
                <div>
                  <p className="font-mono text-5xl font-semibold text-muted-foreground tabular">{formatMoney(OURS)}</p>
                  <p className="mt-2 text-muted-foreground">for {APP_NAME}</p>
                </div>
              </div>
            </article>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            {RULES.map((rule) => (
              <article key={rule.title} className="rounded-2xl bg-card/70 p-5 ring-1 ring-border">
                <h3 className="font-semibold">{rule.title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{rule.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="inside" className="scroll-mt-20 py-12">
          <Heading title="Everything that helps you finish">The deposit gets you started. The rest gets you through a Tuesday.</Heading>
          <ul className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {INSIDE.map(({ icon: Icon, title, body }) => (
              <li key={title}>
                <Icon className="size-6 text-primary" />
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ul>
          <Link href="/affirm" className="mt-10 flex items-center gap-4 rounded-2xl bg-card/70 p-5 ring-1 ring-border hover:ring-primary/40">
            <Sparkles className="size-8 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Try the affirmation counter. No account needed.</span>
              <span className="mt-1 block text-sm text-muted-foreground">It opens right here and keeps your count in this browser.</span>
            </span>
            <ArrowRight className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        </section>

        <section className="py-12">
          <Heading title="Where forfeited deposits go">
            You pick the charity when you make the deposit. Cancer research is the default. {APP_NAME} keeps{" "}
            {PLATFORM_FEE_PERCENT}% of whatever you forfeit; the rest is recorded against the charity you chose.
          </Heading>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CHARITIES.map((charity) => (
              <li key={charity.id} className="rounded-2xl bg-card/70 p-4 ring-1 ring-border">
                <p className="text-xs font-medium tracking-wide text-primary uppercase">{charity.cause}</p>
                <p className="mt-1 font-medium">{charity.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{charity.blurb}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="questions" className="grid scroll-mt-20 gap-8 py-12 lg:grid-cols-[0.8fr_1.2fr]">
          <Heading title="Questions">
            The full rules are in the{" "}
            <Link href="/terms" className="text-foreground underline">
              terms
            </Link>
            .
          </Heading>
          <div className="divide-y divide-border rounded-2xl bg-card/70 ring-1 ring-border">
            {QUESTIONS.map(({ q, a }) => (
              <details key={q} className="group px-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium [&::-webkit-details-marker]:hidden">
                  {q}
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-5 text-sm leading-relaxed text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="my-12 flex flex-col items-start gap-5 rounded-3xl bg-primary/10 p-6 ring-1 ring-primary/30 sm:flex-row sm:items-center sm:justify-between sm:p-10">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Your move.</h2>
            <p className="mt-2 text-muted-foreground">
              The goal you&apos;ve been postponing is waiting. Start here in your browser. The iPhone, Android and watch apps are on their way.
            </p>
          </div>
          <a
            href="#sign-in"
            className="inline-flex h-12 shrink-0 items-center gap-2 rounded-xl bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Deposit and start <ArrowRight className="size-5" />
          </a>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
