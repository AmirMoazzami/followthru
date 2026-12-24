import type { Metadata } from "next";
import { TextPage } from "@/components/site";
import { APP_NAME, MAX_STAKE_CENTS, MIN_STAKE_CENTS, PLATFORM_FEE_PERCENT, SUPPORT_EMAIL } from "@/lib/catalog";
import { formatMoney } from "@/lib/format";

export const metadata: Metadata = {
  title: "Terms",
  description: "The rules for deposits, refunds and forfeited money, in plain words.",
};

const CHARITY_PERCENT = 100 - PLATFORM_FEE_PERCENT;

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: "The short version",
    body: [
      `You set a goal and put down a deposit. Finish, and what is left of it goes back to your card. Miss days or quit, and you give up the part you agreed to give up. ${CHARITY_PERCENT}% of that is for the charity you picked and ${PLATFORM_FEE_PERCENT}% is for us.`,
      "You can only ever get your own money back. There are no prizes, no odds, and nobody wins what somebody else lost.",
    ],
  },
  {
    title: "Who can use it",
    body: [
      "You must be 18 or older, and the card you pay with must be yours or one you are allowed to use.",
      "Only deposit what you can afford to lose. Don't use money you need for rent, food, medicine or debts.",
    ],
  },
  {
    title: "Your deposit",
    body: [
      `You choose the amount, from ${formatMoney(MIN_STAKE_CENTS)} to ${formatMoney(MAX_STAKE_CENTS)}. Your card is charged once, when the goal starts. Stripe takes the payment. We never see your card number.`,
      "The rules of each goal are fixed before you pay: its days, tasks and deadlines, what a late task costs, how many missed days are free, how missed days take your deposit, which charity gets it, and whether you can quit. They stay on the goal's page and don't change once it starts.",
      "We don't pay interest on deposits. A deposit is not a savings account or an investment.",
    ],
  },
  {
    title: "Getting it back",
    body: [
      "When you reach the end of a goal, what is left of your deposit is refunded to the card you paid with. We send it the same day. Banks usually take 5 to 10 business days to show it.",
      "If a refund can't reach your card, for example because the account is closed, we will arrange another way to pay you.",
      "If we charge you by mistake, or a fault on our side makes you miss a deadline, tell us and we will put it right.",
    ],
  },
  {
    title: "Giving it up",
    body: [
      "A late task, a missed day or quitting costs what the goal's rules say. That part of your deposit is not refunded.",
      `${CHARITY_PERCENT}% of it is recorded for the charity you picked, and we pass it on. The gift is made by us, so it isn't a tax-deductible donation by you. If a charity can't accept it, we give it to one with a similar purpose.`,
      "A rigid goal can't be quit. You choose that yourself when you set it up.",
    ],
  },
  {
    title: "Checking in",
    body: [
      "You check in yourself, and we take your word for it. Reminders help, but they can fail: a phone can be off, silent or without a connection. Meeting the deadline is up to you, reminder or not.",
    ],
  },
  {
    title: "Ranks and your public page",
    body: [
      "Your rank comes from the promises you keep, never from how much you deposit. Ranks and what they unlock have no cash value and can't be sold, swapped or paid out.",
      "Your public page is off until you turn it on. Use a name that is yours to use, and don't put anything on it that is hateful, illegal or about someone else. We can switch off a page that breaks this.",
    ],
  },
  {
    title: "Stay safe",
    body: [
      "Don't set a goal that could hurt you or someone else, or that breaks the law. If a goal becomes unsafe, stop, and write to us about your deposit.",
      "The coach is software. It can be wrong, and it is not medical, mental health or financial advice.",
    ],
  },
  {
    title: "Problems with a charge",
    body: [
      "Please write to us before you dispute a charge with your bank, since we can usually fix it faster. While a dispute is open we can't refund the same payment as well.",
    ],
  },
  {
    title: "Your account",
    body: [
      "You can delete your account in Settings at any time, once your deposits are settled. We may close an account that is used for fraud or to harm others. If we close yours for any other reason, or stop the service, we refund the deposits on goals that are still running.",
      "If we change these terms, goals that are already running keep the rules they started with.",
      "None of this takes away rights the law gives you as a consumer.",
    ],
  },
];

export default function TermsPage() {
  return (
    <TextPage title="Terms" sections={SECTIONS}>
      <p className="text-sm text-muted-foreground">
        {APP_NAME} is made by Advizion.
        {SUPPORT_EMAIL && (
          <>
            {" "}
            Write to{" "}
            <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>
              {SUPPORT_EMAIL}
            </a>
            .
          </>
        )}{" "}
        Last changed December 24, 2026.
      </p>
    </TextPage>
  );
}
