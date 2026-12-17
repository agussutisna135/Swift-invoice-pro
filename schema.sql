-- Swift Invoice Pro — Cloudflare D1 / SQLite Schema (SaaS + PayPal)
-- Safe for fresh installs. For legacy Xendit tables, back up first and inspect migrate-xendit-to-paypal.sql.

CREATE TABLE IF NOT EXISTS subscriptions (
  reference_id TEXT PRIMARY KEY,
  user_id TEXT,
  customer_email TEXT NOT NULL,
  plan TEXT NOT NULL CHECK(plan IN ('monthly','yearly')),
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  billed_amount TEXT,
  billed_currency TEXT,
  paypal_plan_id TEXT NOT NULL,
  paypal_subscription_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','PAST_DUE','CANCELLED','EXPIRED','FAILED','REFUNDED')),
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_email ON subscriptions(customer_email);
CREATE INDEX IF NOT EXISTS idx_subscriptions_paypal_id ON subscriptions(paypal_subscription_id);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  reference_id TEXT,
  user_id TEXT,
  customer_email TEXT NOT NULL DEFAULT '',
  paypal_transaction_id TEXT UNIQUE,
  paypal_subscription_id TEXT,
  event_type TEXT NOT NULL,
  plan TEXT,
  amount TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'IDR',
  status TEXT NOT NULL CHECK(status IN ('COMPLETED','DENIED','FAILED','REFUNDED','REVERSED','PENDING','ACTIVATED','CANCELLED','SUSPENDED')),
  raw_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_email ON transactions(customer_email, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_ref ON transactions(reference_id);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  target_type TEXT NOT NULL DEFAULT '',
  target_id TEXT NOT NULL DEFAULT '',
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','read','resolved')),
  created_at TEXT NOT NULL
);
