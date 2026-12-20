-- One-off washes: a card is saved when booking and charged once the laundry is weighed.
ALTER TABLE orders ADD COLUMN card_state TEXT NOT NULL DEFAULT '';      -- '' no card needed, 'needed', 'saved', 'failed' (declined)
ALTER TABLE orders ADD COLUMN card_id TEXT;                             -- Stripe's id for the card, never the number
ALTER TABLE orders ADD COLUMN card_customer TEXT;                       -- the Stripe customer that card belongs to
ALTER TABLE orders ADD COLUMN card_label TEXT NOT NULL DEFAULT '';      -- 'Visa ending 4242'
ALTER TABLE orders ADD COLUMN card_session_id TEXT;                     -- the Stripe page where they add it
ALTER TABLE orders ADD COLUMN charging INTEGER NOT NULL DEFAULT 0;      -- cents being charged right now, so it can't happen twice
ALTER TABLE orders ADD COLUMN charge_tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN stripe_payment_id TEXT;                   -- the payment, for refunds
ALTER TABLE orders ADD COLUMN refunded_cents INTEGER NOT NULL DEFAULT 0;
