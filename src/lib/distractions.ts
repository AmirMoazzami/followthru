import type { NoGoView } from "./types";

/** What usually gets people, offered as one tap. */
export const COMMON_DISTRACTIONS = ["Phone", "Instagram", "TikTok", "YouTube", "Messages", "Someone talking", "My thoughts", "Snacks", "News", "Games"];

const ALSO_COMMON = ["Email", "Facebook", "Netflix", "Online shopping", "Reddit", "Snapchat", "TV", "WhatsApp", "X"];

const OTHER_NAMES: Record<string, string> = {
  cell: "Phone", cellphone: "Phone", smartphone: "Phone", ig: "Instagram", insta: "Instagram", reels: "Instagram", "instagram reels": "Instagram",
  "tik tok": "TikTok", yt: "YouTube", "you tube": "YouTube", "youtube shorts": "YouTube", shorts: "YouTube", texts: "Messages", texting: "Messages",
  "text messages": "Messages", emails: "Email", fb: "Facebook", snap: "Snapchat", television: "TV", twitter: "X", shopping: "Online shopping",
  "video games": "Games", gaming: "Games", "the news": "News", snacking: "Snacks", daydreaming: "My thoughts", thoughts: "My thoughts",
};

const KNOWN = new Map([...COMMON_DISTRACTIONS, ...ALSO_COMMON].map((label) => [label.toLowerCase(), label]));

/** One name for one thing, so "insta" and "Instagram" count together. */
export function tidyDistraction(text: string): string {
  const clean = text.replace(/\s+/g, " ").replace(/^[\s"'.,-]+|[\s"'.,!?-]+$/g, "").slice(0, 40).trim();
  const key = clean.toLowerCase().replace(/^(?:my|the|on|by) (?!thoughts$)/, "");
  const known = KNOWN.get(key) ?? KNOWN.get(clean.toLowerCase()) ?? OTHER_NAMES[key];
  return known ?? clean.charAt(0).toUpperCase() + clean.slice(1);
}

/** Only everyday things are named in notifications. Anything typed by hand could be private, so it stays inside the app. */
export const nameInPublic = (label: string) => KNOWN.has(label.toLowerCase());

const PULLED = /\b(?:distracted|sidetracked) (?:by|with|on) ([^.,;!?\n]+)/gi;
/** "Spent 2 hours on the report" is work, so spending only counts for scrolling and watching. */
const LOST = /\b(?:lost|wasted|spent(?= [\w ]+ (?:scrolling|watching) )) (?:about |like |almost |over )?(\d+|half an?|an?) (min(?:ute)?s?|hours?) (?:on |to |scrolling |watching )+([^.,;!?\n]+)/gi;
const STOPS = /\s+(?:and|again|today|tonight|yesterday|this|when|while|for|instead|because|so|but|at|all|until|after|before|during)\b.*$/i;

/** What someone says pulled them away, for when no AI reads it. */
export function saidDistractions(text: string): { by: string; minutes: number | null }[] {
  const found = new Map<string, number | null>();
  const add = (what: string, minutes: number | null) => {
    const by = tidyDistraction(what.replace(STOPS, ""));
    if (by.length > 1 && by.split(" ").length <= 4) found.set(by, minutes ?? found.get(by) ?? null);
  };
  for (const [, what] of text.matchAll(PULLED)) add(what, null);
  for (const [, amount, unit, what] of text.matchAll(LOST)) {
    const n = /^half/i.test(amount) ? 0.5 : /^an?$/i.test(amount) ? 1 : Number(amount);
    add(what, /^h/i.test(unit) ? n * 60 : n);
  }
  return [...found].map(([by, minutes]) => ({ by, minutes }));
}

/** Active entries, the ones that usually strike at this hour first. The list already comes worst first. */
export function likelyAt(noGo: NoGoView[], hour: number): NoGoView[] {
  const active = noGo.filter((n) => n.active);
  const due = (n: NoGoView) => n.hours !== null && hour >= n.hours[0] && hour < n.hours[1];
  return [...active.filter(due), ...active.filter((n) => !due(n))];
}
