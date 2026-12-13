CREATE TABLE IF NOT EXISTS subscriptions (
  reference_id TEXT PRIMARY KEY,
  customer_email TEXT NOT NULL,
  plan TEXT NOT NULL CHECK(plan IN ('monthly','yearly')),
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  paypal_plan_id TEXT NOT NULL,
  paypal_subscription_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING',
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_email ON subscriptions(customer_email);
CREATE INDEX IF NOT EXISTS idx_subscriptions_paypal_id ON subscriptions(paypal_subscription_id);
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0
);
