-- Comforters are priced each, not by the pound. The count is what the customer
-- booked until the weigh-in, then what was really in the bag. The price is copied
-- in at booking, like every other price.
ALTER TABLE orders ADD COLUMN comforters INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN comforter_cents INTEGER NOT NULL DEFAULT 1500;
ALTER TABLE subscriptions ADD COLUMN comforter_cents INTEGER NOT NULL DEFAULT 1500;
