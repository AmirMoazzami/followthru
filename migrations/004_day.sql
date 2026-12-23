create table if not exists day_settings (
  user_id text primary key references users(id) on delete cascade,
  wake_minutes integer not null default 480,
  sleep_minutes integer not null default 1320,
  evening_minutes integer not null default 1230,
  auto_replan boolean not null default true,
  wake_alarm boolean not null default false,
  wake_music_url text not null default '',
  quiet_phone text not null default 'off',
  last_feedback_on date,
  last_followup_on date
);
create table if not exists day_starts (
  user_id text not null references users(id) on delete cascade,
  local_date date not null,
  started_at timestamptz not null,
  primary key (user_id, local_date)
);

alter table todos add column if not exists timed boolean not null default false;
alter table todos add column if not exists gcal_start timestamptz;

create table if not exists memories (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  body text not null,
  follow_up_on date,
  follow_ups integer not null default 0,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists memories_user on memories (user_id, created_at desc);

create table if not exists talk_undo (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  before jsonb not null,
  created_todos jsonb not null,
  created_memories jsonb not null,
  resolved_memories jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists connections (
  user_id text not null references users(id) on delete cascade,
  provider text not null,
  secret text not null,
  calendar_id text,
  status text not null default 'ok',
  busy jsonb not null default '[]',
  synced_at timestamptz,
  sync_started_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, provider)
);
create table if not exists oauth_states (
  state_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  provider text not null,
  expires_at timestamptz not null
);
