import type { Priority } from "./planner";

export interface QuickTodo {
  title: string;
  startMinutes: number | null;
  tomorrow: boolean;
  durationMinutes: number | null;
  priority: Priority | null;
}

/** Reads "Call mom tomorrow at 3pm for 20 min urgent" into its parts. */
export function parseQuickTodo(text: string): QuickTodo {
  let rest = ` ${text} `;
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    if (match) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
    return match;
  };

  let priority: Priority | null = null;
  if (take(/\s(?:urgent|important|high priority|asap)(?=[\s,.!])|\s!+(?=\s)/i)) priority = 1;
  else if (take(/\s(?:low priority|whenever|if i can)(?=[\s,.])/i)) priority = 3;

  const tomorrow = take(/\stomorrow(?=[\s,.])/i) !== null;
  take(/\stoday(?=[\s,.])/i);

  let durationMinutes: number | null = null;
  const span = take(/\s(?:for\s+)?(\d{1,3}(?:\.5)?)\s*(m|min|mins|minutes|h|hr|hrs|hour|hours)(?=[\s,.])/i);
  if (span) {
    const amount = Number(span[1]) * (span[2].toLowerCase().startsWith("h") ? 60 : 1);
    if (amount >= 5 && amount <= 480) durationMinutes = Math.round(amount);
  }

  let startMinutes: number | null = null;
  const clock = take(/\s(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=[\s,.])|\s(?:at\s+|@\s*)?(\d{1,2}):(\d{2})(?=[\s,.])/i);
  if (clock) {
    const meridiem = clock[3]?.toLowerCase();
    let hour = Number(clock[1] ?? clock[4]);
    const minute = Number(clock[2] ?? clock[5] ?? 0);
    const valid = minute < 60 && (meridiem ? hour >= 1 && hour <= 12 : hour < 24);
    if (meridiem) hour = (hour % 12) + (meridiem === "pm" ? 12 : 0);
    if (valid) startMinutes = hour * 60 + minute;
  }

  const title = rest.replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").replace(/^[\s,.]+|[\s,]+$/g, "");
  return { title: title || text.trim(), startMinutes, tomorrow, durationMinutes, priority };
}
