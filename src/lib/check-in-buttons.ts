import type { CheckInAction } from "./types";

export const CHECK_IN_LABELS: Record<CheckInAction, string> = {
  on_it: "I'm on it",
  done: "Did it",
  more: "15 more min",
  snooze: "Snooze",
  later: "Can't now",
  keep: "Keep my times",
  start_day: "Start my day",
};

/** Every set of buttons a check-in can have. iPhones have to be told about them ahead of time. */
export const CHECK_IN_BUTTONS = {
  soon: ["later", "done"],
  start: ["on_it", "snooze", "later"],
  check: ["done", "more", "later"],
  goal: ["done", "snooze"],
  coach: ["snooze"],
  rebuilt: ["keep"],
  carried: ["start_day"],
} satisfies Record<string, CheckInAction[]>;

export const buttonsFor = (set: keyof typeof CHECK_IN_BUTTONS) =>
  CHECK_IN_BUTTONS[set].map((id: CheckInAction) => ({ id, label: CHECK_IN_LABELS[id] }));

/** The name an iPhone knows a set of buttons by. */
export const categoryOf = (actions: CheckInAction[]) => actions.join("-");

export const isCheckInAction = (id: string): id is CheckInAction => id in CHECK_IN_LABELS;

/** A device that wakes up a little late still shows what just came due. */
export const CHECK_IN_LATE_MS = 10 * 60_000;
