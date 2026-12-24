import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand";
import { SUPPORT_EMAIL } from "@/lib/catalog";

export const metadata: Metadata = { title: "Privacy" };

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: "What we keep",
    body: [
      "Your email and name, your time zone, and, if you sign in with Google, your profile picture.",
      "What you put in the app: goals, tasks, check-ins, to-dos, journal entries, affirmations and their counts, focus time, what distracted you, notes, and your chat with the coach.",
      "The affirmation page you can use without an account keeps everything in your browser. We don't receive it.",
      "What you deposited, what was refunded and what was forfeited. Card numbers go straight to Stripe. We never see or store them.",
    ],
  },
  {
    title: "Your voice",
    body: ["When you talk to FollowThru, the recording is turned into text by Amazon Transcribe. We keep the text, not the recording."],
  },
  {
    title: "The coach",
    body: [
      "The coach and planner can use an AI model, Google Gemini. We ask you first, and nothing goes to it unless you allow it. You can change your answer in Settings at any time. If you say no, you get simpler built-in answers.",
      "If you allow it, Google is sent your first name, goals and deposit amounts, plan, focus time and no-go list, recent journal entries and mood, notes, and what you write or say to the coach and planner. Google doesn't use it to improve its products, and keeps a copy for a limited time to check for misuse. Your email address and card details are not sent.",
      "The AI is only for people 18 and older. It can be wrong, and it is not medical, mental health or financial advice.",
    ],
  },
  {
    title: "Your calendar",
    body: ["Only if you connect Google Calendar: we see when you are busy, not what your events are, and we manage one calendar that FollowThru creates. You can disconnect it in Settings."],
  },
  {
    title: "Who else handles it",
    body: [
      "Amazon Web Services (sign-in, storage and speech), Google (the coach's AI if you allow it, and sign-in and calendar if you use them), Stripe (payments) and Apple (notifications on iPhone). There are no ads or ad trackers in the app, and we don't sell your data.",
    ],
  },
  {
    title: "Deleting your account",
    body: [
      "Open Settings, then Delete my account. Everything you wrote is deleted right away, and is gone from our backups about a week later.",
      "Records of real payments stay, for our books and for what is owed to charities, without your name or email. Stripe keeps its own payment records.",
      "While a deposit is on an active goal, or a refund is on its way, the account has to wait until that is settled.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-2xl space-y-8 px-5 py-8 pt-safe">
      <Link href="/" className="inline-block py-2">
        <Logo />
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight">Privacy</h1>
      {SECTIONS.map((section) => (
        <section key={section.title} className="space-y-2">
          <h2 className="text-lg font-semibold">{section.title}</h2>
          {section.body.map((text) => (
            <p key={text} className="text-sm leading-relaxed text-muted-foreground">
              {text}
            </p>
          ))}
        </section>
      ))}
      <p className="text-sm text-muted-foreground">
        FollowThru is made by Advizion.{SUPPORT_EMAIL && <> Questions? Write to <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</>}
      </p>
    </main>
  );
}
