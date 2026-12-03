create table if not exists users (
  id text primary key,
  email text not null,
  name text not null default '',
  avatar_url text,
  provider text not null default 'google',
  google_sub text unique,
  stripe_customer_id text,
  stripe_payment_method_id text,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now()
);
create unique index if not exists users_email_provider on users (email, provider);

create table if not exists sessions (
  id text primary key,
  token_hash text not null unique,
  user_id text not null references users(id) on delete cascade,
  kind text not null default 'app',
  label text not null default '',
  platform text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz
);
create index if not exists sessions_user on sessions (user_id, kind);

create table if not exists challenges (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  title text not null,
  why text not null default '',
  category text not null default 'other',
  status text not null,
  timezone text not null,
  start_option text not null default 'tomorrow',
  start_date date not null,
  days integer not null,
  stake_cents integer not null,
  currency text not null default 'usd',
  late_penalty_pct integer not null default 5,
  lifelines integer not null default 1,
  charity_id text not null,
  payment_mode text not null,
  payment_status text not null default 'unpaid',
  stripe_payment_intent_id text,
  forfeited_cents integer not null default 0,
  refunded_cents integer not null default 0,
  clock_offset_minutes integer not null default 0,
  source text not null default 'phone',
  calendar_token text unique,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  ended_at timestamptz,
  end_reason text
);
create index if not exists challenges_user on challenges (user_id, status);
create index if not exists challenges_status on challenges (status);

create table if not exists tasks (
  id text primary key,
  challenge_id text not null references challenges(id) on delete cascade,
  kind text not null default 'task',
  title text not null,
  due_minutes integer not null,
  days_mask integer not null default 127,
  remind_minutes integer not null default 30,
  position integer not null default 0
);
create index if not exists tasks_challenge on tasks (challenge_id);

create table if not exists task_days (
  id text primary key,
  challenge_id text not null references challenges(id) on delete cascade,
  task_id text not null references tasks(id) on delete cascade,
  local_date date not null,
  status text not null,
  checked_in_at timestamptz,
  note text,
  penalty_cents integer not null default 0,
  created_at timestamptz not null default now(),
  unique (task_id, local_date)
);
create index if not exists task_days_challenge on task_days (challenge_id);

create table if not exists reminders_sent (
  task_id text not null references tasks(id) on delete cascade,
  local_date date not null,
  created_at timestamptz not null default now(),
  primary key (task_id, local_date)
);

create table if not exists ledger (
  id text primary key,
  challenge_id text not null references challenges(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  kind text not null,
  amount_cents integer not null,
  charity_cents integer not null default 0,
  platform_cents integer not null default 0,
  charity_id text,
  note text not null default '',
  stripe_ref text,
  created_at timestamptz not null default now()
);
create index if not exists ledger_challenge on ledger (challenge_id);
create index if not exists ledger_kind on ledger (kind);

create table if not exists notifications (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  challenge_id text references challenges(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on notifications (user_id, created_at desc);

create table if not exists push_tokens (
  token text primary key,
  user_id text not null references users(id) on delete cascade,
  platform text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_tokens_user on push_tokens (user_id);

create table if not exists coach_messages (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  role text not null,
  content text not null,
  kind text not null default 'chat',
  created_at timestamptz not null default now()
);
create index if not exists coach_messages_user on coach_messages (user_id, created_at desc);

create table if not exists watch_pairings (
  id text primary key,
  code text not null,
  poll_secret_hash text not null,
  platform text not null,
  device_name text not null default '',
  user_id text references users(id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists watch_pairings_code on watch_pairings (code, status);

create table if not exists rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count integer not null
);
