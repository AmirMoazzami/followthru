import type { Metadata } from "next";
import { TextPage } from "@/components/site";
import { SUPPORT_EMAIL } from "@/lib/catalog";

export const metadata: Metadata = { title: "Privacy" };

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: "What we keep",
    body: [
      "Your email and name, your time zone, and, if you sign in with Google, your profile picture.",
      "What you put in the app: goals, tasks, check-ins, to-dos, journal entries, affirmations and their counts, focus time, what distracted you, notes, and your chat with the coach.",
      "Your profile: the name and color you pick, and your score and rank, which we work out from your goals.",
      "The affirmation page you can use without an account keeps everything in your browser. We don't receive it.",
      "What you deposited, what was refunded and what was forfeited. Card numbers go straight to Stripe. We never see or store them. Stripe keeps your card so you can start goals from your watch, and you can remove it in Settings.",
    ],
  },
  {
    title: "Your public page",
    body: [
      "Your profile is private until you turn your public page on. You can turn it off again at any time, and then the link stops working right away.",
      "Anyone with the link can see the name you chose for it, your rank, and your score: goals won and lost, promises kept, streak, kept days and comebacks. We ask search engines not to list it.",
      "A goal you won shows its name, its length and the reason you wrote on day 1 only if you pick that goal. Your email, deposit amounts, journal, notes and distractions are never on it.",
      "The cards you share are made on your own device. What happens to a card after you share it is up to the people and apps you send it to.",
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
      "Open Settings, then Delete my account. Everything you wrote is deleted right away, your public page with it, and is gone from our backups about a week later.",
      "Records of real payments stay, for our books and for what is owed to charities, without your name or email. Stripe keeps its own payment records.",
      "While a deposit is on an active goal, or a refund is on its way, the account has to wait until that is settled.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <TextPage title="Privacy" sections={SECTIONS}>
      <p className="text-sm text-muted-foreground">
        FollowThru is made by Advizion.{SUPPORT_EMAIL && <> Questions? Write to <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</>}
      </p>
    </TextPage>
  );
}
