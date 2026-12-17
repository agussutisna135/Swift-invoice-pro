import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'swift-invoice.db');

// Clean orphaned WAL/SHM sidecar files if the primary DB file is absent (e.g., after container restore)
if (!fs.existsSync(DB_PATH)) {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${DB_PATH}${suffix}`;
    try {
      if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
    } catch {
      // Ignore cleanup errors; SQLite open will report if unreadable
    }
  }
}

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    business_name TEXT NOT NULL DEFAULT '',
    business_email TEXT NOT NULL DEFAULT '',
    business_phone TEXT NOT NULL DEFAULT '',
    business_address TEXT NOT NULL DEFAULT '',
    default_currency TEXT NOT NULL DEFAULT 'USD',
    default_tax REAL NOT NULL DEFAULT 0,
    invoice_prefix TEXT NOT NULL DEFAULT 'INV-',
    next_invoice_number INTEGER NOT NULL DEFAULT 1,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'active',
    suspended_reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    ip_addr TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);

  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    invoice_no TEXT NOT NULL DEFAULT '',
    doc_type TEXT NOT NULL DEFAULT 'INVOICE',
    client_name TEXT NOT NULL DEFAULT '',
    client_email TEXT NOT NULL DEFAULT '',
    issue_date TEXT NOT NULL DEFAULT '',
    due_date TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'USD',
    subtotal REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    tax_amount REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft',
    template TEXT NOT NULL DEFAULT 'modern',
    payload_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_invoices_user_updated ON invoices(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_invoices_user_status ON invoices(user_id, status);

  CREATE TABLE IF NOT EXISTS subscriptions (
    reference_id TEXT PRIMARY KEY,
    user_id TEXT,
    customer_email TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'IDR',
    paypal_plan_id TEXT NOT NULL DEFAULT '',
    paypal_subscription_id TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    current_period_end TEXT,
    billed_amount TEXT,
    billed_currency TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
  CREATE INDEX IF NOT EXISTS idx_subscriptions_email ON subscriptions(lower(customer_email));
  CREATE INDEX IF NOT EXISTS idx_subscriptions_pp_id ON subscriptions(paypal_subscription_id);

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    reference_id TEXT NOT NULL,
    user_id TEXT,
    customer_email TEXT NOT NULL DEFAULT '',
    paypal_transaction_id TEXT,
    paypal_subscription_id TEXT,
    event_type TEXT NOT NULL DEFAULT '',
    plan TEXT NOT NULL DEFAULT '',
    amount TEXT NOT NULL DEFAULT '0',
    currency TEXT NOT NULL DEFAULT 'IDR',
    status TEXT NOT NULL DEFAULT '',
    raw_summary TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id);
  CREATE INDEX IF NOT EXISTS idx_transactions_email ON transactions(lower(customer_email));
  CREATE INDEX IF NOT EXISTS idx_transactions_ref ON transactions(reference_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_dedup ON transactions(paypal_transaction_id, event_type)
    WHERE paypal_transaction_id IS NOT NULL AND paypal_transaction_id != '';

  CREATE TABLE IF NOT EXISTS webhook_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL DEFAULT '',
    received_at TEXT NOT NULL,
    processed INTEGER NOT NULL DEFAULT 0,
    outcome TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL DEFAULT 'system'
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'info',
    link_url TEXT NOT NULL DEFAULT '',
    link_label TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    ip_addr TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id TEXT,
    actor_email TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target_type TEXT NOT NULL DEFAULT '',
    target_id TEXT NOT NULL DEFAULT '',
    details_json TEXT NOT NULL DEFAULT '{}',
    ip_addr TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
`);

export const DEFAULT_PLANS = {
  free: {
    name: 'Free',
    priceIdr: 0,
    priceLabel: 'Rp0',
    intervalLabel: 'Selamanya',
    cloudLimit: 10,
    active: true,
    description: '5 template invoice, 11 bahasa, 28 mata uang, ekspor PDF, hingga 10 invoice cloud.',
  },
  monthly: {
    name: 'Pro Monthly',
    priceIdr: 49000,
    priceLabel: 'Rp49.000',
    intervalLabel: '/bulan',
    intervalCount: 1,
    cloudLimit: 1000,
    active: true,
    description: 'Seluruh 25 template, bebas iklan, 1.000 invoice cloud, pelacakan status & ekspor CSV.',
  },
  yearly: {
    name: 'Pro Yearly',
    priceIdr: 399000,
    priceLabel: 'Rp399.000',
    intervalLabel: '/tahun',
    intervalCount: 12,
    cloudLimit: 1000,
    active: true,
    description: 'Hemat ~32% dibanding bulanan. Seluruh 25 template, bebas iklan, & fitur Pro penuh.',
  },
};

export const DEFAULT_ADS = {
  enabled: false,
  clientId: '',
  slotTop: '',
  slotBottom: '',
  requireConsent: true,
};

export const DEFAULT_TEMPLATES_CFG = {
  disabled: [],
};

const stmtGetSetting = db.prepare('SELECT value_json FROM site_settings WHERE key = ?');
const stmtSetSetting = db.prepare(`
  INSERT INTO site_settings (key, value_json, updated_at, updated_by)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET
    value_json = excluded.value_json,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by
`);
const stmtInsertDefaultSetting = db.prepare(`
  INSERT OR IGNORE INTO site_settings (key, value_json, updated_at, updated_by)
  VALUES (?, ?, ?, 'system')
`);
const stmtWriteAudit = db.prepare(`
  INSERT INTO audit_logs (actor_user_id, actor_email, action, target_type, target_id, details_json, ip_addr, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);
const stmtPruneSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
const stmtPruneResets = db.prepare('DELETE FROM password_resets WHERE expires_at <= ? OR used_at IS NOT NULL');

// Seed default settings cleanly when missing
const bootIso = new Date().toISOString();
stmtInsertDefaultSetting.run('plans', JSON.stringify(DEFAULT_PLANS), bootIso);
stmtInsertDefaultSetting.run('ads', JSON.stringify(DEFAULT_ADS), bootIso);
stmtInsertDefaultSetting.run('templates', JSON.stringify(DEFAULT_TEMPLATES_CFG), bootIso);

export function getSetting(key, fallback = null) {
  try {
    const row = stmtGetSetting.get(String(key));
    if (!row) return fallback;
    const parsed = JSON.parse(row.value_json);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

export function setSetting(key, value, updatedBy = 'system') {
  stmtSetSetting.run(
    String(key),
    JSON.stringify(value),
    new Date().toISOString(),
    String(updatedBy || 'system').slice(0, 254)
  );
}

export function writeAudit({
  actorUserId = null,
  actorEmail = '',
  action = '',
  targetType = '',
  targetId = '',
  details = {},
  ipAddr = '',
} = {}) {
  try {
    stmtWriteAudit.run(
      actorUserId ? String(actorUserId).slice(0, 80) : null,
      String(actorEmail || '').slice(0, 254),
      String(action || '').slice(0, 100),
      String(targetType || '').slice(0, 60),
      String(targetId || '').slice(0, 120),
      JSON.stringify(details && typeof details === 'object' ? details : {}).slice(0, 2000),
      String(ipAddr || '').slice(0, 80),
      new Date().toISOString()
    );
  } catch {
    // Audit logging must not crash primary request handling
  }
}

export function pruneExpiredSessions() {
  try {
    const now = new Date().toISOString();
    stmtPruneSessions.run(now);
    stmtPruneResets.run(now);
  } catch {
    // Ignore transient cleanup failures
  }
}

pruneExpiredSessions();
