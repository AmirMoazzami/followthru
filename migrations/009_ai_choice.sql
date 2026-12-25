-- The AI provider someone agreed to have their words sent to, or 'none' if they said no. Null until they are asked.
alter table users add column if not exists ai_choice text;
alter table users add column if not exists ai_choice_at timestamptz;
