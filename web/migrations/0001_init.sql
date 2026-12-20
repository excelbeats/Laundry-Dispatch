-- Laundry Dispatch: bookings, weekly plans, drivers and the dispatch board.
-- Money is always whole cents. Dates are 'YYYY-MM-DD' in Los Angeles time.

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE customers (
  id                 INTEGER PRIMARY KEY,
  phone              TEXT NOT NULL UNIQUE,          -- 10 digits
  name               TEXT NOT NULL,
  email              TEXT NOT NULL DEFAULT '',
  referral_code      TEXT NOT NULL UNIQUE,
  credit_cents       INTEGER NOT NULL DEFAULT 0,
  stripe_customer_id TEXT,
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE drivers (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  token      TEXT NOT NULL UNIQUE,                  -- opens the driver's route sheet
  active     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A weekly plan. Price and pounds are copied in at signup so later price
-- changes never alter what an existing customer agreed to.
CREATE TABLE subscriptions (
  id                     INTEGER PRIMARY KEY,
  token                  TEXT NOT NULL UNIQUE,
  customer_id            INTEGER NOT NULL REFERENCES customers(id),
  status                 TEXT NOT NULL CHECK (status IN ('checkout','requested','active','ending','cancelled')),
  plan_id                TEXT NOT NULL,
  plan_name              TEXT NOT NULL,
  price_cents            INTEGER NOT NULL,
  included_lb            REAL NOT NULL,
  rate_cents             INTEGER NOT NULL,
  next_date              TEXT NOT NULL,             -- next pickup that has no order yet
  pickup_window          TEXT NOT NULL,
  address                TEXT NOT NULL,
  unit                   TEXT NOT NULL DEFAULT '',
  city                   TEXT NOT NULL,
  zip                    TEXT NOT NULL,
  detergent              TEXT NOT NULL,
  notes                  TEXT NOT NULL DEFAULT '',
  referrer_id            INTEGER REFERENCES customers(id),
  referral_cents         INTEGER NOT NULL DEFAULT 0,
  ends_on                TEXT,
  payment_problem        INTEGER NOT NULL DEFAULT 0,
  stripe_session_id      TEXT,
  stripe_subscription_id TEXT UNIQUE,
  created_at             TEXT NOT NULL DEFAULT (datetime('now')),
  started_at             TEXT,
  cancelled_at           TEXT
);
CREATE INDEX subscriptions_status ON subscriptions(status);

CREATE TABLE orders (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  token                  TEXT NOT NULL UNIQUE,
  customer_id            INTEGER NOT NULL REFERENCES customers(id),
  subscription_id        INTEGER REFERENCES subscriptions(id),
  status                 TEXT NOT NULL CHECK (status IN ('new','confirmed','picked_up','ready','delivered','cancelled','skipped')),
  pickup_date            TEXT NOT NULL,
  pickup_window          TEXT NOT NULL,
  address                TEXT NOT NULL,
  unit                   TEXT NOT NULL DEFAULT '',
  city                   TEXT NOT NULL,
  zip                    TEXT NOT NULL,
  detergent              TEXT NOT NULL,
  notes                  TEXT NOT NULL DEFAULT '',
  est_lb                 REAL,
  -- prices the customer was quoted
  rate_cents             INTEGER NOT NULL,
  min_cents              INTEGER NOT NULL DEFAULT 0,
  fee_cents              INTEGER NOT NULL DEFAULT 0,
  fee_waived             INTEGER NOT NULL DEFAULT 0,
  included_lb            REAL NOT NULL DEFAULT 0,
  plan_cents             INTEGER NOT NULL DEFAULT 0, -- only when the plan is not billed by Stripe
  referrer_id            INTEGER REFERENCES customers(id),
  referral_cents         INTEGER NOT NULL DEFAULT 0,
  referral_paid          INTEGER NOT NULL DEFAULT 0, -- referrer already got their credit
  credit_cents           INTEGER NOT NULL DEFAULT 0,
  adjust_cents           INTEGER NOT NULL DEFAULT 0,
  adjust_note            TEXT NOT NULL DEFAULT '',
  -- filled in at the laundromat
  bags                   INTEGER,
  weight_lb              REAL,
  total_cents            INTEGER,
  pay_status             TEXT NOT NULL DEFAULT 'unpaid' CHECK (pay_status IN ('unpaid','paid')),
  pay_method             TEXT,
  stripe_session_id      TEXT,
  stripe_invoice_item_id TEXT,
  pickup_driver_id       INTEGER REFERENCES drivers(id),
  delivery_driver_id     INTEGER REFERENCES drivers(id),
  created_at             TEXT NOT NULL DEFAULT (datetime('now')),
  picked_up_at           TEXT,
  ready_at               TEXT,
  delivered_at           TEXT,
  paid_at                TEXT,
  UNIQUE (subscription_id, pickup_date)
);
CREATE INDEX orders_status ON orders(status, pickup_date);
CREATE INDEX orders_customer ON orders(customer_id);

CREATE TABLE events (
  id       INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  at       TEXT NOT NULL DEFAULT (datetime('now')),
  who      TEXT NOT NULL,
  what     TEXT NOT NULL
);
CREATE INDEX events_order ON events(order_id);

-- People who can open the dispatch board.
CREATE TABLE staff (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE staff_links (                          -- one-time "set your password" links
  token_hash TEXT PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  staff_id   INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
