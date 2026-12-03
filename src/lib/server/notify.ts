import "server-only";
import { after } from "next/server";
import { sql, type Query } from "./db";
import { newId } from "./ids";
import { sendPushToUser } from "./push";

export interface NewNotification {
  userId: string;
  challengeId?: string | null;
  kind: string;
  title: string;
  body: string;
}

export async function insertNotification(q: Query, n: NewNotification): Promise<NewNotification> {
  await q(
    `insert into notifications (id, user_id, challenge_id, kind, title, body) values ($1, $2, $3, $4, $5, $6)`,
    [newId("ntf"), n.userId, n.challengeId ?? null, n.kind, n.title, n.body],
  );
  return n;
}

export async function notify(n: NewNotification): Promise<void> {
  await insertNotification(sql, n);
  deliverLater([n]);
}

async function deliver(list: NewNotification[]) {
  for (const n of list) {
    await sendPushToUser(n.userId, {
      title: n.title,
      body: n.body,
      data: { kind: n.kind, challengeId: n.challengeId ?? "" },
    });
  }
}

/** Sends push notifications after the response so the request isn't held up by APNs/FCM. */
export function deliverLater(list: NewNotification[]) {
  if (list.length === 0) return;
  try {
    after(() => deliver(list));
  } catch {
    void deliver(list).catch(() => undefined);
  }
}
