create table if not exists focus_sessions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  title text not null,
  todo_id text references todos(id) on delete set null,
  planned_minutes integer not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists focus_sessions_user on focus_sessions (user_id, started_at desc);
-- One at a time.
create unique index if not exists focus_sessions_open on focus_sessions (user_id) where ended_at is null;

-- The no-go list: what pulls someone off their goals.
create table if not exists pitfalls (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  label text not null,
  -- What they'll do about it, in their own words.
  instead text not null default '',
  -- Put on the list by hand, so it stays there without ever having happened.
  pinned boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists pitfalls_label on pitfalls (user_id, lower(label));

create table if not exists slips (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  pitfall_id text not null references pitfalls(id) on delete cascade,
  session_id text references focus_sessions(id) on delete set null,
  minutes_lost integer not null default 0,
  at timestamptz not null default now()
);
create index if not exists slips_user on slips (user_id, at desc);
create index if not exists slips_pitfall on slips (pitfall_id);
create index if not exists slips_session on slips (session_id);

alter table day_settings add column if not exists last_warning_on date;
alter table talk_undo add column if not exists created_slips jsonb not null default '[]';
