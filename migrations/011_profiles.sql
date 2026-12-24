-- How someone shows up to others. Nobody can see any of it until they turn their page on.
create table if not exists profiles (
  user_id text primary key references users(id) on delete cascade,
  display_name text not null default '',
  theme text not null default 'volt',
  -- The end of the public link. Made the first time the page is turned on, and kept.
  slug text unique,
  public boolean not null default false,
  created_at timestamptz not null default now()
);
-- A won goal its owner picked to show on their page.
alter table challenges add column if not exists on_profile boolean not null default false;
