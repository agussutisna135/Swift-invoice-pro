-- Run this ONLY on an existing Swift Invoice Pro D1 database created with the Xendit schema.
-- Back up the database first. Existing Xendit subscription records are retained for audit,
-- but only new PayPal subscriptions will have paypal_subscription_id values.
ALTER TABLE subscriptions ADD COLUMN paypal_plan_id TEXT;
ALTER TABLE subscriptions ADD COLUMN paypal_subscription_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_paypal_id ON subscriptions(paypal_subscription_id);
