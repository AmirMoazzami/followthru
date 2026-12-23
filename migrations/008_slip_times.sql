-- False when it was only mentioned afterwards, in the journal or a chat: then nobody knows what time it happened.
alter table slips add column if not exists timed boolean not null default true;
