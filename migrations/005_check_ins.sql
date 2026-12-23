alter table challenges add column if not exists rigid boolean not null default false;
alter table challenges add column if not exists forfeit_plan text not null default 'all';
alter table challenges add column if not exists forfeit_steps integer not null default 3;
alter table challenges add column if not exists forfeit_pct integer not null default 10;

-- What a missed day took from the deposit. One row per day, so it can only be taken once.
create table if not exists missed_day_takes (
  challenge_id text not null references challenges(id) on delete cascade,
  local_date date not null,
  amount_cents integer not null,
  created_at timestamptz not null default now(),
  primary key (challenge_id, local_date)
);

alter table day_settings add column if not exists check_ins boolean not null default true;

alter table todos add column if not exists started_at timestamptz;
alter table todos add column if not exists snoozed_count integer not null default 0;
-- Set when the user said to leave their times alone after a miss.
alter table todos add column if not exists left_alone boolean not null default false;

create table if not exists goal_snoozes (
  task_id text not null references tasks(id) on delete cascade,
  local_date date not null,
  until_at timestamptz not null,
  primary key (task_id, local_date)
);

create table if not exists day_rebuilds (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  title text not null,
  body text not null,
  before jsonb not null,
  carried integer not null default 0,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index if not exists day_rebuilds_user on day_rebuilds (user_id, created_at desc);

create table if not exists check_ins_sent (
  user_id text not null references users(id) on delete cascade,
  id text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, id)
);
