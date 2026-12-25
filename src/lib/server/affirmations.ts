import "server-only";
import { z } from "zod";
import type { AffirmationView } from "@/lib/types";
import { sql } from "./db";
import { HttpError } from "./http";
import { newId } from "./ids";

const MAX_AFFIRMATIONS = 30;
const DAY_MS = 86_400_000;

/** The day on the user's own clock. Taps saved offline can arrive a while later. */
export const dateParam = z.iso.date().refine((d) => {
  const age = Date.now() - Date.parse(`${d}T12:00:00Z`);
  return age < 30 * DAY_MS && age > -2 * DAY_MS;
}, "That day is out of range");

export const affirmationInput = z.object({
  body: z.string().trim().min(1, "Write your affirmation first").max(200),
  dailyGoal: z.number().int().min(0).max(10_000).default(0),
});
export const affirmationPatch = z.object({
  body: affirmationInput.shape.body.optional(),
  dailyGoal: z.number().int().min(0).max(10_000).optional(),
});
export const countInput = z.object({
  date: dateParam,
  delta: z.number().int().min(-10_000).max(10_000),
  /** The same for every attempt to send the same taps. */
  batch: z.string().min(8).max(64),
});

export async function listAffirmations(userId: string, date: string): Promise<AffirmationView[]> {
  return sql<AffirmationView>(
    `select a.id, a.body, a.daily_goal as "dailyGoal",
            coalesce(sum(c.count) filter (where c.local_date = $2), 0)::int as today,
            coalesce(sum(c.count), 0)::int as total,
            array(select b.batch from affirmation_batches b
                   where b.affirmation_id = a.id and b.local_date = $2 order by b.counted_at desc limit 20) as batches
       from affirmations a left join affirmation_counts c on c.affirmation_id = a.id
      where a.user_id = $1 group by a.id order by a.created_at, a.id`,
    [userId, date],
  );
}

export async function addAffirmation(userId: string, input: z.infer<typeof affirmationInput>): Promise<string> {
  const id = newId("afm");
  const rows = await sql(
    `insert into affirmations (id, user_id, body, daily_goal)
     select $1, $2, $3, $4 where (select count(*) from affirmations where user_id = $2) < $5 returning id`,
    [id, userId, input.body, input.dailyGoal, MAX_AFFIRMATIONS],
  );
  if (rows.length === 0) throw new HttpError(409, `You can keep ${MAX_AFFIRMATIONS} affirmations. Delete one first.`);
  return id;
}

export async function updateAffirmation(userId: string, id: string, input: z.infer<typeof affirmationPatch>): Promise<void> {
  const rows = await sql(
    "update affirmations set body = coalesce($3, body), daily_goal = coalesce($4, daily_goal) where id = $1 and user_id = $2 returning id",
    [id, userId, input.body ?? null, input.dailyGoal ?? null],
  );
  if (rows.length === 0) throw new HttpError(404, "Affirmation not found.");
}

export async function deleteAffirmation(userId: string, id: string): Promise<void> {
  const rows = await sql("delete from affirmations where id = $1 and user_id = $2 returning id", [id, userId]);
  if (rows.length === 0) throw new HttpError(404, "Affirmation not found.");
}

/** Adds taps to a day, or takes them back. The same batch counts once. A day never goes below zero. */
export async function countAffirmation(userId: string, id: string, { date, delta, batch }: z.infer<typeof countInput>): Promise<void> {
  const [mine] = await sql("select 1 from affirmations where id = $1 and user_id = $2", [id, userId]);
  if (!mine) throw new HttpError(404, "Affirmation not found.");
  await sql(
    // last_batch is still checked and written for the server this one replaces: both run for a moment during a deploy.
    `with added as (
       insert into affirmation_batches (affirmation_id, local_date, batch) values ($1, $2, $4) on conflict do nothing
       returning affirmation_id, local_date, batch
     )
     insert into affirmation_counts as c (affirmation_id, local_date, count, last_batch)
     select affirmation_id, local_date, greatest($3::int, 0), batch from added
     on conflict (affirmation_id, local_date) do update
       set count = greatest(c.count + $3::int, 0), last_batch = $4
       where c.last_batch is distinct from $4`,
    [id, date, delta, batch],
  );
}
