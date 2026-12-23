create table if not exists todos (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  title text not null,
  priority integer not null default 2,
  duration_minutes integer not null default 30,
  scheduled_at timestamptz not null,
  fixed boolean not null default false,
  remind_minutes integer not null default 10,
  status text not null default 'open',
  postponed_count integer not null default 0,
  reminded_at timestamptz,
  nudged_at timestamptz,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists todos_user on todos (user_id, status, scheduled_at);
create index if not exists todos_open_due on todos (scheduled_at) where status = 'open';

create table if not exists journal_entries (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  local_date date not null,
  mood integer,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists journal_entries_user on journal_entries (user_id, local_date desc, created_at desc);
