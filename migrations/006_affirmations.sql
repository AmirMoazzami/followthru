create table if not exists affirmations (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  body text not null,
  -- 0 means no daily goal.
  daily_goal integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists affirmations_user on affirmations (user_id, created_at);

create table if not exists affirmation_counts (
  affirmation_id text not null references affirmations(id) on delete cascade,
  local_date date not null,
  count integer not null default 0,
  -- The last set of taps that was added, so sending it again after a lost answer changes nothing.
  last_batch text,
  primary key (affirmation_id, local_date)
);
