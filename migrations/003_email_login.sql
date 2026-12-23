-- Email and password accounts, kept in FollowThru's own Cognito user pool.
alter table users add column if not exists cognito_sub text;
create unique index if not exists users_cognito_sub on users (cognito_sub);
