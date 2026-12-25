-- Stripe keeps test mode and live mode apart, so customers, cards and payments from one don't exist in the other.
alter table users add column if not exists stripe_live boolean;
alter table challenges add column if not exists payment_live boolean;
-- A bank dispute on the deposit: 'open', 'won' or 'lost'. Nothing is refunded while one is open.
alter table challenges add column if not exists dispute_status text;
create index if not exists challenges_intent on challenges (stripe_payment_intent_id) where stripe_payment_intent_id is not null;
