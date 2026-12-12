CREATE TABLE IF NOT EXISTS subscriptions (
  reference_id TEXT PRIMARY KEY,
  customer_email TEXT NOT NULL,
  plan TEXT NOT NULL CHECK(plan IN ('monthly','yearly')),
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  xendit_plan_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_email ON subscriptions(customer_email);
CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_id ON subscriptions(xendit_plan_id);
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL,
  processed INTEGER NOT NULL DEFAULT 0
);


-- Shared administrator-managed invoice templates
CREATE TABLE IF NOT EXISTS invoice_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  image_key TEXT NOT NULL,
  width INTEGER NOT NULL DEFAULT 794,
  height INTEGER NOT NULL DEFAULT 1123,
  premium INTEGER NOT NULL DEFAULT 1,
  fields_json TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_invoice_templates_active ON invoice_templates(active, created_at);
