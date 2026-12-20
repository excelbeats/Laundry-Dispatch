-- The email typed for a booking belongs to that booking, so updates only go to the person who made it.
ALTER TABLE orders ADD COLUMN email TEXT NOT NULL DEFAULT '';
ALTER TABLE subscriptions ADD COLUMN email TEXT NOT NULL DEFAULT '';
UPDATE orders SET email = (SELECT email FROM customers WHERE id = orders.customer_id);
UPDATE subscriptions SET email = (SELECT email FROM customers WHERE id = subscriptions.customer_id);

-- Every update we emailed, so nobody gets the same one twice.
CREATE TABLE emails (
  id       INTEGER PRIMARY KEY,
  about    TEXT NOT NULL,                             -- 'ticket-12' or 'plan-3'
  kind     TEXT NOT NULL,                             -- 'confirmed-2026-12-22', 'paid', ...
  sent_to  TEXT NOT NULL,
  sent_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (about, kind)
);
CREATE INDEX emails_sent_to ON emails(sent_to, sent_at);

-- People who asked us to stop.
CREATE TABLE email_off (
  email TEXT PRIMARY KEY,
  at    TEXT NOT NULL DEFAULT (datetime('now'))
);
