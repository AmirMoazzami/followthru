-- Every set of taps that was counted, so one sent again after a lost answer changes nothing,
-- also when another device counted in between. Cleaned up after 40 days: taps that old are refused.
create table if not exists affirmation_batches (
  affirmation_id text not null references affirmations(id) on delete cascade,
  local_date date not null,
  batch text not null,
  counted_at timestamptz not null default now(),
  primary key (affirmation_id, local_date, batch)
);
create index if not exists affirmation_batches_date on affirmation_batches (local_date);
insert into affirmation_batches (affirmation_id, local_date, batch)
  select affirmation_id, local_date, last_batch from affirmation_counts where last_batch is not null
  on conflict do nothing;
