import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import nodemailer from 'nodemailer';
import {
  db,
  DEFAULT_ADS,
  DEFAULT_PLANS,
  DEFAULT_TEMPLATES_CFG,
  getSetting,
  pruneExpiredSessions,
  setSetting,
  writeAudit,
} from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const SESSION_COOKIE = 'sip_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const ALLOWED_PAYPAL_HOSTS = new Set([
  'https://api-m.sandbox.paypal.com',
  'https://api-m.paypal.com',
]);
const FREE_TEMPLATES = new Set(['modern', 'classic', 'minimal', 'bold', 'receipt']);
const PREMIUM_TEMPLATES = new Set([
  'corporate', 'copper', 'mono', 'rose', 'cobalt',
  'elegant', 'sidebar', 'editorial', 'letterhead', 'asymmetric',
  'midnight', 'emerald', 'violet', 'sand', 'banner',
  'centered', 'columns', 'stacked', 'bottom', 'compact',
]);
const ALL_TEMPLATES = new Set([...FREE_TEMPLATES, ...PREMIUM_TEMPLATES]);
const ALLOWED_INV_STATUS = new Set(['draft', 'sent', 'paid', 'overdue']);
const ALLOWED_DOC_TYPES = new Set(['INVOICE', 'TAX INVOICE', 'PROFORMA INVOICE', 'RECEIPT', 'ESTIMATE / QUOTE']);
const PAYPAL_LOCALES = {
  en: 'en-US',
  id: 'id-ID',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
  ar: 'ar-EG',
  ja: 'ja-JP',
  zh: 'zh-CN',
  'zh-tw': 'zh-TW',
  ru: 'ru-RU',
};
const DEFAULT_ADMIN_HINT = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();

app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers (omit X-Frame-Options because preview runs inside an iframe)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// JSON body parser (generous enough for compressed logo + signature inside invoice payload, bounded strictly)
app.use('/api', express.json({ limit: '1.5mb' }));
app.use('/api', (err, req, res, next) => {
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
    return res.status(err.type === 'entity.too.large' ? 413 : 400).json({
      error: err.type === 'entity.too.large' ? 'Ukuran data terlalu besar (maks. 1.5 MB).' : 'Format JSON tidak valid.',
    });
  }
  next(err);
});

// Helpers
const nowIso = () => new Date().toISOString();
const cleanOrigin = (v) => String(v || '').trim().replace(/\/$/, '');
const sha256Hex = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');

function getClientIp(req) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  return String(ip).replace(/^::ffff:/, '').slice(0, 64);
}

function isHttpsRequest(req) {
  if (req.secure) return true;
  const proto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function getAppOrigin(req) {
  const configured = cleanOrigin(process.env.APP_URL || process.env.FRONTEND_URL || '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const proto = isHttpsRequest(req) ? 'https' : 'http';
  const host = req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
  }
  return out;
}

function setSessionCookie(req, res, rawToken) {
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`, 'HttpOnly', 'Path=/', `Max-Age=${maxAge}`];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const parts = [`${SESSION_COOKIE}=`, 'HttpOnly', 'Path=/', 'Max-Age=0'];
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const expected = Buffer.from(hexHash, 'hex');
    const actual = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function addMonths(date, count) {
  const d = new Date(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + count);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

function getPayPalConfig() {
  const modeEnv = String(process.env.PAYPAL_MODE || '').trim().toLowerCase();
  const baseEnv = cleanOrigin(process.env.PAYPAL_API_BASE || '');
  let base = 'https://api-m.sandbox.paypal.com';
  if (baseEnv && ALLOWED_PAYPAL_HOSTS.has(baseEnv)) {
    base = baseEnv;
  } else if (modeEnv === 'live' || modeEnv === 'production') {
    base = 'https://api-m.paypal.com';
  }
  const mode = base === 'https://api-m.paypal.com' ? 'live' : 'sandbox';
  const clientId = String(process.env.PAYPAL_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.PAYPAL_CLIENT_SECRET || '').trim();
  const webhookId = String(process.env.PAYPAL_WEBHOOK_ID || '').trim();
  const monthlyPlanId = String(process.env.PAYPAL_MONTHLY_PLAN_ID || '').trim();
  const yearlyPlanId = String(process.env.PAYPAL_YEARLY_PLAN_ID || '').trim();
  const isPlaceholder = (v) => !v || /^REPLACE_|^MY_|^YOUR_/i.test(v);
  return {
    mode,
    base,
    clientId: isPlaceholder(clientId) ? '' : clientId,
    clientSecret: isPlaceholder(clientSecret) ? '' : clientSecret,
    webhookId: isPlaceholder(webhookId) ? '' : webhookId,
    monthlyPlanId: isPlaceholder(monthlyPlanId) ? '' : monthlyPlanId,
    yearlyPlanId: isPlaceholder(yearlyPlanId) ? '' : yearlyPlanId,
    configured: !isPlaceholder(clientId) && !isPlaceholder(clientSecret) && !isPlaceholder(monthlyPlanId) && !isPlaceholder(yearlyPlanId),
    webhookConfigured: !isPlaceholder(clientId) && !isPlaceholder(clientSecret) && !isPlaceholder(webhookId),
  };
}

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

async function sendResetEmail(toEmail, resetUrl, token) {
  if (!isSmtpConfigured()) return false;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  await transporter.sendMail({
    from,
    to: toEmail,
    subject: 'Reset Password — Swift Invoice Pro',
    text: `Anda meminta reset password akun Swift Invoice Pro.\n\nBuka tautan berikut (berlaku 1 jam):\n${resetUrl}\n\nAtau masukkan token ini secara manual: ${token}\n\nJika Anda tidak meminta ini, abaikan email ini.`,
  });
  return true;
}

// Rate limiter (in-memory sliding window)
const rateBuckets = new Map();
function createRateLimiter(bucketName, maxRequests, windowMs) {
  return (req, res, next) => {
    const key = `${bucketName}:${getClientIp(req)}`;
    const now = Date.now();
    let entry = rateBuckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > maxRequests) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ error: 'Terlalu banyak permintaan. Silakan coba lagi beberapa saat.' });
    }
    next();
  };
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (v.resetAt <= now) rateBuckets.delete(k);
  }
  pruneExpiredSessions();
}, 5 * 60 * 1000).unref();

const apiLimiter = createRateLimiter('api', 240, 60 * 1000);
const authLimiter = createRateLimiter('auth', 25, 15 * 60 * 1000);
const contactLimiter = createRateLimiter('contact', 5, 10 * 60 * 1000);
const subscribeLimiter = createRateLimiter('subscribe', 15, 15 * 60 * 1000);

// Strict CORS (never wildcard with credentials)
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const reqOrigin = cleanOrigin(req.get('origin') || '');
  const allowed = new Set([
    cleanOrigin(process.env.APP_URL || ''),
    cleanOrigin(process.env.FRONTEND_URL || ''),
    `${isHttpsRequest(req) ? 'https' : 'http'}://${req.get('host') || ''}`,
  ]);
  allowed.delete('');
  if (reqOrigin && allowed.has(reqOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Requested-With');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}, apiLimiter);

// CSRF protection for mutating browser API calls (exclude PayPal webhook)
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.path === '/webhook') return next();
  const hasCustomHeader = req.get('x-requested-with') === 'SwiftInvoicePro';
  const reqOrigin = cleanOrigin(req.get('origin') || '');
  const allowed = new Set([
    cleanOrigin(process.env.APP_URL || ''),
    cleanOrigin(process.env.FRONTEND_URL || ''),
    `${isHttpsRequest(req) ? 'https' : 'http'}://${req.get('host') || ''}`,
  ]);
  if (reqOrigin && !allowed.has(reqOrigin)) {
    return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  }
  if (!hasCustomHeader && !reqOrigin) {
    return res.status(403).json({ error: 'Permintaan tidak valid (header verifikasi CSRF diperlukan).' });
  }
  next();
});

// Entitlement & User serialization
function computeUserEntitlement(userId, email) {
  const row = db.prepare(`
    SELECT reference_id, plan, status, current_period_end, billed_amount, billed_currency
    FROM subscriptions
    WHERE (user_id = ? OR lower(customer_email) = lower(?))
    ORDER BY
      CASE WHEN status IN ('ACTIVE','PAST_DUE','CANCELLED') AND current_period_end IS NOT NULL THEN 0 ELSE 1 END,
      COALESCE(current_period_end, '') DESC,
      updated_at DESC
    LIMIT 1
  `).get(userId || '', email || '');
  if (!row) {
    return { active: false, status: 'FREE', plan: null, expiresAt: null, reference: null, billedAmount: null, billedCurrency: null };
  }
  const expiresMs = row.current_period_end ? Date.parse(row.current_period_end) : 0;
  const active = ['ACTIVE', 'PAST_DUE', 'CANCELLED'].includes(row.status) && expiresMs > Date.now();
  return {
    active,
    status: row.status,
    plan: row.plan,
    expiresAt: expiresMs ? new Date(expiresMs).toISOString() : null,
    reference: row.reference_id,
    billedAmount: row.billed_amount || null,
    billedCurrency: row.billed_currency || null,
  };
}

function serializeUser(row) {
  if (!row) return null;
  const entitlement = computeUserEntitlement(row.id, row.email);
  const plans = getSetting('plans', DEFAULT_PLANS);
  const freeLimit = Math.max(1, Number(plans?.free?.cloudLimit || 10));
  const proLimit = Math.max(freeLimit, Number(plans?.[entitlement.plan || 'monthly']?.cloudLimit || 1000));
  const countRow = db.prepare('SELECT COUNT(*) AS c FROM invoices WHERE user_id = ?').get(row.id);
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    businessName: row.business_name,
    businessEmail: row.business_email,
    businessAddress: row.business_address,
    businessPhone: row.business_phone,
    defaultCurrency: row.default_currency || 'USD',
    defaultTax: Number(row.default_tax || 0),
    invoicePrefix: row.invoice_prefix || 'INV-',
    nextInvoiceNumber: Math.max(1, Number(row.next_invoice_number || 1)),
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    invoiceCount: Number(countRow?.c || 0),
    cloudLimit: entitlement.active ? proLimit : freeLimit,
    entitlement,
  };
}

function createSession(req, res, userId) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const hash = sha256Hex(raw);
  const now = nowIso();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, user_agent, ip_addr)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(hash, userId, now, expiresAt, now, String(req.get('user-agent') || '').slice(0, 240), getClientIp(req));
  setSessionCookie(req, res, raw);
}

function loadSessionUser(req) {
  const cookies = parseCookies(req);
  const raw = cookies[SESSION_COOKIE];
  if (!raw || raw.length > 200) return null;
  const hash = sha256Hex(raw);
  const row = db.prepare(`
    SELECT s.expires_at, u.*
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).get(hash);
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  return { sessionHash: hash, user: row };
}

function attachUser(req, res, next) {
  const loaded = loadSessionUser(req);
  if (loaded) {
    if (loaded.user.status === 'suspended') {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(loaded.sessionHash);
      clearSessionCookie(req, res);
    } else {
      req.authUser = loaded.user;
      req.sessionHash = loaded.sessionHash;
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.authUser) return res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
  if (req.authUser.status !== 'active') return res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.authUser) return res.status(401).json({ error: 'Autentikasi admin diperlukan.' });
  if (req.authUser.role !== 'admin' || req.authUser.status !== 'active') {
    return res.status(403).json({ error: 'Akses ditolak. Diperlukan hak akses admin.' });
  }
  next();
}

app.use('/api', attachUser);

function getPublicAds() {
  const saved = getSetting('ads', DEFAULT_ADS) || DEFAULT_ADS;
  const clientId = /^ca-pub-\d{10,20}$/.test(String(saved.clientId || ''))
    ? String(saved.clientId)
    : (/^ca-pub-\d{10,20}$/.test(String(process.env.ADSENSE_CLIENT_ID || '')) ? String(process.env.ADSENSE_CLIENT_ID) : '');
  const slotTop = /^\d{6,20}$/.test(String(saved.slotTop || ''))
    ? String(saved.slotTop)
    : (/^\d{6,20}$/.test(String(process.env.ADSENSE_SLOT_TOP || '')) ? String(process.env.ADSENSE_SLOT_TOP) : '');
  const slotBottom = /^\d{6,20}$/.test(String(saved.slotBottom || ''))
    ? String(saved.slotBottom)
    : (/^\d{6,20}$/.test(String(process.env.ADSENSE_SLOT_BOTTOM || '')) ? String(process.env.ADSENSE_SLOT_BOTTOM) : '');
  return {
    enabled: Boolean(saved.enabled && clientId),
    clientId,
    slotTop,
    slotBottom,
    requireConsent: saved.requireConsent !== false,
  };
}

function getDisabledTemplates() {
  const saved = getSetting('templates', DEFAULT_TEMPLATES_CFG) || DEFAULT_TEMPLATES_CFG;
  const raw = Array.isArray(saved.disabled) ? saved.disabled : [];
  return raw.filter((id) => PREMIUM_TEMPLATES.has(String(id)));
}

// Public endpoints
app.get('/api/health', (req, res) => {
  const pp = getPayPalConfig();
  res.json({
    ok: true,
    service: 'Swift Invoice Pro API',
    payment: pp.mode === 'live' ? 'PayPal Live' : 'PayPal Sandbox',
    paypalMode: pp.mode,
    paypalConfigured: pp.configured,
    webhookConfigured: pp.webhookConfigured,
  });
});

app.get('/api/public-config', (req, res) => {
  const pp = getPayPalConfig();
  const plans = getSetting('plans', DEFAULT_PLANS);
  const announcements = db.prepare(`
    SELECT id, title, message, type, link_url, link_label
    FROM announcements
    WHERE active = 1
    ORDER BY created_at DESC
    LIMIT 3
  `).all();
  res.json({
    paypalConfigured: pp.configured,
    paypalMode: pp.mode,
    ads: getPublicAds(),
    disabledTemplates: getDisabledTemplates(),
    announcements,
    plans,
    user: req.authUser ? serializeUser(req.authUser) : null,
  });
});

// Auth routes
app.post('/api/auth/register', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const displayName = String(req.body?.displayName || '').trim().slice(0, 120);
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Password minimal 8 karakter (maks. 128).' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'Email sudah terdaftar. Silakan masuk.' });
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  const hash = hashPassword(password);
  db.prepare(`
    INSERT INTO users (id, email, password_hash, display_name, business_name, role, status, created_at, updated_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, 'user', 'active', ?, ?, ?)
  `).run(id, email, hash, displayName || email.split('@')[0], displayName, now, now, now);

  // Link any existing PayPal subscription matching this email
  db.prepare('UPDATE subscriptions SET user_id = ? WHERE user_id IS NULL AND lower(customer_email) = ?').run(id, email);
  db.prepare('UPDATE transactions SET user_id = ? WHERE user_id IS NULL AND lower(customer_email) = ?').run(id, email);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  createSession(req, res, id);
  writeAudit({ actorUserId: id, actorEmail: email, action: 'auth.register', targetType: 'user', targetId: id, ipAddr: getClientIp(req) });
  res.status(201).json({ user: serializeUser(user) });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!EMAIL_RE.test(email) || !password || password.length > 128) {
    return res.status(400).json({ error: 'Email dan password wajib diisi.' });
  }
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    writeAudit({ actorEmail: email, action: 'auth.login_failed', ipAddr: getClientIp(req) });
    return res.status(401).json({ error: 'Email atau password salah.' });
  }
  if (user.status !== 'active') {
    return res.status(403).json({ error: 'Akun Anda sedang disuspend. Hubungi dukungan.' });
  }
  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), user.id);
  db.prepare('UPDATE subscriptions SET user_id = ? WHERE user_id IS NULL AND lower(customer_email) = ?').run(user.id, email);
  createSession(req, res, user.id);
  writeAudit({ actorUserId: user.id, actorEmail: user.email, action: 'auth.login', ipAddr: getClientIp(req) });
  res.json({ user: serializeUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.sessionHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionHash);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.authUser ? serializeUser(req.authUser) : null });
});

app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
  }
  const genericMsg = isSmtpConfigured()
    ? 'Jika email terdaftar, tautan reset password telah dikirim (berlaku 1 jam).'
    : 'Layanan email reset (SMTP) belum dikonfigurasi oleh pengelola server. Permintaan dicatat secara aman; hubungi admin atau konfigurasi SMTP_* di environment.';
  const user = db.prepare('SELECT id, email, status FROM users WHERE lower(email) = ?').get(email);
  if (user && user.status === 'active') {
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + RESET_TTL_MS).toISOString();
    db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(user.id);
    db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
      tokenHash, user.id, expiresAt, nowIso()
    );
    writeAudit({ actorUserId: user.id, actorEmail: user.email, action: 'auth.forgot_password', ipAddr: getClientIp(req) });
    if (isSmtpConfigured()) {
      const resetUrl = `${getAppOrigin(req)}/?reset_token=${encodeURIComponent(rawToken)}`;
      try {
        await sendResetEmail(user.email, resetUrl, rawToken);
      } catch (err) {
        console.error('SMTP reset email failed:', err.message);
      }
    }
  }
  res.json({ ok: true, message: genericMsg, smtpConfigured: isSmtpConfigured() });
});

app.post('/api/auth/reset-password', authLimiter, (req, res) => {
  const token = String(req.body?.token || '').trim();
  const newPassword = String(req.body?.newPassword || '');
  if (!token || token.length > 200) {
    return res.status(400).json({ error: 'Token reset tidak valid.' });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
  }
  const row = db.prepare('SELECT token_hash, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?').get(sha256Hex(token));
  if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
    return res.status(400).json({ error: 'Token reset tidak valid atau sudah kedaluwarsa.' });
  }
  const now = nowIso();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hashPassword(newPassword), now, row.user_id);
    db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(now, row.token_hash);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  writeAudit({ actorUserId: row.user_id, action: 'auth.password_reset', ipAddr: getClientIp(req) });
  res.json({ ok: true, message: 'Password berhasil diperbarui. Silakan masuk.' });
});

app.patch('/api/auth/profile', requireAuth, (req, res) => {
  const b = req.body || {};
  const displayName = String(b.displayName ?? req.authUser.display_name).trim().slice(0, 120);
  const businessName = String(b.businessName ?? req.authUser.business_name).trim().slice(0, 160);
  const businessEmail = String(b.businessEmail ?? req.authUser.business_email).trim().slice(0, 254);
  const businessPhone = String(b.businessPhone ?? req.authUser.business_phone).trim().slice(0, 120);
  const businessAddress = String(b.businessAddress ?? req.authUser.business_address).trim().slice(0, 400);
  const defaultCurrency = String(b.defaultCurrency ?? req.authUser.default_currency).trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'USD';
  const defaultTax = Math.min(100, Math.max(0, Number(b.defaultTax ?? req.authUser.default_tax) || 0));
  const invoicePrefix = String(b.invoicePrefix ?? req.authUser.invoice_prefix).trim().replace(/[^\w\-/#.]/g, '').slice(0, 20) || 'INV-';
  const nextInvoiceNumber = Math.min(9999999, Math.max(1, Math.floor(Number(b.nextInvoiceNumber ?? req.authUser.next_invoice_number) || 1)));
  if (businessEmail && !EMAIL_RE.test(businessEmail)) {
    return res.status(400).json({ error: 'Format email bisnis tidak valid.' });
  }
  db.prepare(`
    UPDATE users SET
      display_name = ?, business_name = ?, business_email = ?, business_phone = ?,
      business_address = ?, default_currency = ?, default_tax = ?, invoice_prefix = ?,
      next_invoice_number = ?, updated_at = ?
    WHERE id = ?
  `).run(displayName, businessName, businessEmail, businessPhone, businessAddress, defaultCurrency, defaultTax, invoicePrefix, nextInvoiceNumber, nowIso(), req.authUser.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.authUser.id);
  res.json({ user: serializeUser(updated) });
});

app.post('/api/auth/change-password', requireAuth, authLimiter, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (!verifyPassword(currentPassword, req.authUser.password_hash)) {
    return res.status(401).json({ error: 'Password saat ini salah.' });
  }
  const minLen = req.authUser.role === 'admin' ? 10 : 8;
  if (newPassword.length < minLen || newPassword.length > 128) {
    return res.status(400).json({ error: `Password baru minimal ${minLen} karakter.` });
  }
  db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hashPassword(newPassword), nowIso(), req.authUser.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(req.authUser.id, req.sessionHash || '');
  writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'auth.change_password', ipAddr: getClientIp(req) });
  res.json({ ok: true, message: 'Password berhasil diperbarui.' });
});

// Invoice cloud CRUD (strictly owner-scoped)
function sanitizeInvoicePayload(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const str = (v, max) => String(v ?? '').slice(0, max);
  const num = (v) => {
    const x = Number(v);
    return Number.isFinite(x) && x >= 0 ? x : 0;
  };
  const itemsRaw = Array.isArray(p.items) ? p.items.slice(0, 200) : [];
  const items = itemsRaw.map((it) => ({
    sku: str(it?.sku, 60),
    description: str(it?.description, 500),
    qty: num(it?.qty),
    unit: str(it?.unit || 'pcs', 30),
    rate: num(it?.rate),
  }));
  const subtotal = items.reduce((s, it) => s + it.qty * it.rate, 0);
  const discountMode = ['none', 'percent', 'fixed'].includes(p.discountMode) ? p.discountMode : 'none';
  const discountRaw = num(p.discount);
  const discountAmount = discountMode === 'percent' ? subtotal * Math.min(100, discountRaw) / 100 : (discountMode === 'fixed' ? Math.min(subtotal, discountRaw) : 0);
  const taxable = Math.max(0, subtotal - discountAmount);
  const tax = Math.min(100, num(p.tax));
  const taxAmount = taxable * tax / 100;
  const total = taxable + taxAmount;
  const logoData = typeof p.logoData === 'string' && p.logoData.length <= 450000 && SAFE_DATA_IMAGE_RE.test(p.logoData) ? p.logoData : '';
  const signatureData = typeof p.signatureData === 'string' && p.signatureData.length <= 350000 && SAFE_DATA_IMAGE_RE.test(p.signatureData) ? p.signatureData : '';
  const template = ALL_TEMPLATES.has(p.template) ? p.template : 'modern';
  const docType = ALLOWED_DOC_TYPES.has(p.documentType) ? p.documentType : 'INVOICE';
  const currency = str(p.currency || 'USD', 8).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) || 'USD';
  const status = ALLOWED_INV_STATUS.has(p.status) ? p.status : 'draft';

  return {
    payload: {
      businessType: str(p.businessType || 'freelance', 40),
      documentType: docType,
      currency,
      accent: /^#[0-9a-fA-F]{6}$/.test(String(p.accent || '')) ? p.accent : '#2563eb',
      fromName: str(p.fromName, 160),
      fromEmail: str(p.fromEmail, 254),
      fromAddress: str(p.fromAddress, 500),
      fromPhone: str(p.fromPhone, 120),
      clientName: str(p.clientName, 160),
      clientEmail: str(p.clientEmail, 254),
      clientAddress: str(p.clientAddress, 500),
      invoiceNo: str(p.invoiceNo || 'INV-0001', 80),
      issueDate: str(p.issueDate, 20),
      dueDate: str(p.dueDate, 20),
      reference: str(p.reference, 100),
      discountMode,
      discount: discountRaw,
      tax,
      notes: str(p.notes, 2000),
      payment: str(p.payment, 2000),
      items,
      logoData,
      signatureData,
      template,
    },
    meta: { docType, currency, subtotal, discountAmount, taxAmount, total, status, template },
  };
}

app.get('/api/invoices', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
  const status = String(req.query.status || '').trim().toLowerCase();
  const clauses = ['user_id = ?'];
  const params = [req.authUser.id];
  if (ALLOWED_INV_STATUS.has(status)) {
    clauses.push('status = ?');
    params.push(status);
  }
  if (q) {
    clauses.push('(lower(invoice_no) LIKE ? OR lower(client_name) LIKE ? OR lower(client_email) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  const rows = db.prepare(`
    SELECT id, invoice_no, doc_type, client_name, client_email, issue_date, due_date, currency,
           subtotal, discount_amount, tax_amount, total, status, template, created_at, updated_at
    FROM invoices
    WHERE ${clauses.join(' AND ')}
    ORDER BY updated_at DESC
    LIMIT 200
  `).all(...params);
  res.json({ invoices: rows });
});

app.get('/api/invoices/:id', requireAuth, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const row = db.prepare('SELECT * FROM invoices WHERE id = ? AND user_id = ?').get(id, req.authUser.id);
  if (!row) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
  let payload = {};
  try { payload = JSON.parse(row.payload_json); } catch {}
  res.json({
    invoice: {
      id: row.id,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      data: payload,
    },
  });
});

app.post('/api/invoices', requireAuth, (req, res) => {
  const userInfo = serializeUser(req.authUser);
  if (userInfo.invoiceCount >= userInfo.cloudLimit) {
    return res.status(403).json({
      error: `Kuota invoice cloud tercapai (${userInfo.cloudLimit}). Upgrade ke Pro untuk kapasitas hingga 1.000 invoice.`,
      code: 'QUOTA_EXCEEDED',
    });
  }
  const { payload, meta } = sanitizeInvoicePayload(req.body?.data || req.body);
  const id = crypto.randomUUID();
  const now = nowIso();
  db.prepare(`
    INSERT INTO invoices (
      id, user_id, invoice_no, doc_type, client_name, client_email, issue_date, due_date,
      currency, subtotal, discount_amount, tax_amount, total, status, template, payload_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, req.authUser.id, payload.invoiceNo, meta.docType, payload.clientName, payload.clientEmail,
    payload.issueDate, payload.dueDate, meta.currency, meta.subtotal, meta.discountAmount,
    meta.taxAmount, meta.total, meta.status, meta.template, JSON.stringify(payload), now, now
  );

  // Advance sequential counter if user saved with the expected prefix + number (or higher)
  const prefix = req.authUser.invoice_prefix || 'INV-';
  if (payload.invoiceNo.startsWith(prefix)) {
    const suffix = payload.invoiceNo.slice(prefix.length);
    if (/^\d{1,7}$/.test(suffix)) {
      const used = Number(suffix);
      if (used >= Number(req.authUser.next_invoice_number || 1)) {
        db.prepare('UPDATE users SET next_invoice_number = ?, updated_at = ? WHERE id = ?').run(used + 1, now, req.authUser.id);
      }
    }
  }
  res.status(201).json({
    invoice: { id, invoice_no: payload.invoiceNo, status: meta.status, updated_at: now, data: payload },
  });
});

app.put('/api/invoices/:id', requireAuth, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const existing = db.prepare('SELECT id, status FROM invoices WHERE id = ? AND user_id = ?').get(id, req.authUser.id);
  if (!existing) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
  const raw = req.body?.data || req.body;
  const { payload, meta } = sanitizeInvoicePayload({ ...raw, status: raw?.status || existing.status });
  const now = nowIso();
  db.prepare(`
    UPDATE invoices SET
      invoice_no = ?, doc_type = ?, client_name = ?, client_email = ?, issue_date = ?, due_date = ?,
      currency = ?, subtotal = ?, discount_amount = ?, tax_amount = ?, total = ?, status = ?,
      template = ?, payload_json = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    payload.invoiceNo, meta.docType, payload.clientName, payload.clientEmail, payload.issueDate,
    payload.dueDate, meta.currency, meta.subtotal, meta.discountAmount, meta.taxAmount,
    meta.total, meta.status, meta.template, JSON.stringify(payload), now, id, req.authUser.id
  );
  res.json({ invoice: { id, invoice_no: payload.invoiceNo, status: meta.status, updated_at: now, data: payload } });
});

app.patch('/api/invoices/:id/status', requireAuth, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const status = String(req.body?.status || '').trim().toLowerCase();
  if (!ALLOWED_INV_STATUS.has(status)) return res.status(400).json({ error: 'Status invoice tidak valid.' });
  const info = db.prepare('UPDATE invoices SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(status, nowIso(), id, req.authUser.id);
  if (!info.changes) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
  res.json({ ok: true, status });
});

app.delete('/api/invoices/:id', requireAuth, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const info = db.prepare('DELETE FROM invoices WHERE id = ? AND user_id = ?').run(id, req.authUser.id);
  if (!info.changes) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
  res.json({ ok: true });
});

// PayPal integration (Sandbox & Live)
async function paypalRequest(pp, endpoint, options = {}) {
  if (!ALLOWED_PAYPAL_HOSTS.has(pp.base)) {
    throw new Error('Host PayPal API tidak valid.');
  }
  if (!pp.clientId || !pp.clientSecret) {
    throw new Error('Kredensial PayPal belum dikonfigurasi.');
  }
  const basic = Buffer.from(`${pp.clientId}:${pp.clientSecret}`).toString('base64');
  const authRes = await fetch(`${pp.base}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  const authData = await authRes.json().catch(() => ({}));
  if (!authRes.ok || !authData.access_token) {
    throw new Error('Gagal mengautentikasi dengan PayPal API.');
  }
  const apiRes = await fetch(`${pp.base}${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${authData.access_token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await apiRes.json().catch(() => ({}));
  if (!apiRes.ok) {
    throw new Error(data.message || data.details?.[0]?.description || 'Permintaan ke PayPal gagal.');
  }
  return data;
}

async function verifyPayPalWebhook(req, pp, event) {
  const required = {
    auth_algo: req.get('paypal-auth-algo'),
    cert_url: req.get('paypal-cert-url'),
    transmission_id: req.get('paypal-transmission-id'),
    transmission_sig: req.get('paypal-transmission-sig'),
    transmission_time: req.get('paypal-transmission-time'),
  };
  if (Object.values(required).some((v) => !v) || !pp.webhookId || !pp.clientId || !pp.clientSecret) {
    return false;
  }
  const result = await paypalRequest(pp, '/v1/notifications/verify-webhook-signature', {
    method: 'POST',
    body: JSON.stringify({ ...required, webhook_id: pp.webhookId, webhook_event: event }),
  });
  return result.verification_status === 'SUCCESS';
}

app.post('/api/subscribe', subscribeLimiter, async (req, res) => {
  const planKey = String(req.body?.plan || '').trim().toLowerCase();
  const plans = getSetting('plans', DEFAULT_PLANS);
  const planCfg = planKey === 'monthly' || planKey === 'yearly' ? plans[planKey] || DEFAULT_PLANS[planKey] : null;
  const email = String(req.authUser?.email || req.body?.email || '').trim().toLowerCase();
  const rawLocale = String(req.body?.locale || 'en').trim().toLowerCase();
  const checkoutLocale = PAYPAL_LOCALES[rawLocale] || PAYPAL_LOCALES[rawLocale.slice(0, 2)] || 'en-US';

  if (!planCfg || planCfg.active === false) {
    return res.status(400).json({ error: 'Pilih paket bulanan atau tahunan yang aktif.' });
  }
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
  }
  const pp = getPayPalConfig();
  const paypalPlanId = planKey === 'monthly' ? pp.monthlyPlanId : pp.yearlyPlanId;
  if (!pp.configured || !paypalPlanId) {
    return res.status(503).json({
      error: 'Pembayaran PayPal belum dikonfigurasi oleh pengelola server. Isi PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_MONTHLY_PLAN_ID, dan PAYPAL_YEARLY_PLAN_ID di environment.',
      code: 'PAYPAL_NOT_CONFIGURED',
    });
  }

  // Prevent duplicate active or very-recent pending checkout
  const activeSub = db.prepare(`
    SELECT reference_id, current_period_end FROM subscriptions
    WHERE (user_id = ? OR lower(customer_email) = ?) AND status = 'ACTIVE' AND current_period_end IS NOT NULL
    ORDER BY current_period_end DESC LIMIT 1
  `).get(req.authUser?.id || '', email);
  if (activeSub && Date.parse(activeSub.current_period_end) > Date.now()) {
    return res.status(409).json({ error: 'Akun ini sudah memiliki langganan Premium yang aktif.' });
  }

  const recentCutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const pendingSub = db.prepare(`
    SELECT reference_id, paypal_subscription_id FROM subscriptions
    WHERE lower(customer_email) = ? AND plan = ? AND status = 'PENDING' AND created_at > ?
    ORDER BY created_at DESC LIMIT 1
  `).get(email, planKey, recentCutoff);
  if (pendingSub) {
    return res.status(409).json({
      error: 'Permintaan checkout untuk paket ini baru saja dibuat. Selesaikan di halaman PayPal atau tunggu 2 menit.',
      reference: pendingSub.reference_id,
    });
  }

  // PayPal Plan IDs must be configured with USD pricing; never silently charge another currency.
  const paypalPlan = await paypalRequest(pp, `/v1/billing/plans/${encodeURIComponent(paypalPlanId)}`);
  const fixedPrices = (paypalPlan.billing_cycles || []).flatMap((cycle) =>
    cycle.pricing_scheme?.fixed_price ? [cycle.pricing_scheme.fixed_price] : []
  );
  if (!fixedPrices.length || fixedPrices.some((price) => String(price.currency_code || '').toUpperCase() !== 'USD')) {
    return res.status(503).json({ error: 'Plan PayPal belum menggunakan USD. Buat/atur ulang Plan ID bulanan dan tahunan dengan mata uang USD.' });
  }

  const reference = `SIP-${crypto.randomUUID()}`;
  const amount = Number(planCfg.priceUsd ?? (planKey === 'yearly' ? 21.67 : 2.66));
  const now = nowIso();
  const origin = getAppOrigin(req);

  db.prepare(`
    INSERT INTO subscriptions (reference_id, user_id, customer_email, plan, amount, currency, paypal_plan_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'USD', ?, 'PENDING', ?, ?)
  `).run(reference, req.authUser?.id || null, email, planKey, amount, paypalPlanId, now, now);

  try {
    const subscription = await paypalRequest(pp, '/v1/billing/subscriptions', {
      method: 'POST',
      headers: { 'PayPal-Request-Id': reference },
      body: JSON.stringify({
        plan_id: paypalPlanId,
        custom_id: reference,
        subscriber: { email_address: email },
        application_context: {
          brand_name: 'Swift Invoice Pro',
          locale: checkoutLocale,
          user_action: 'SUBSCRIBE_NOW',
          shipping_preference: 'NO_SHIPPING',
          return_url: `${origin}/payment-status.html?subscription=success&reference=${encodeURIComponent(reference)}`,
          cancel_url: `${origin}/payment-status.html?subscription=cancelled&reference=${encodeURIComponent(reference)}`,
        },
      }),
    });
    const approve = (subscription.links || []).find((l) => l.rel === 'approve')?.href;
    if (!subscription.id || !approve) throw new Error('PayPal tidak mengembalikan tautan persetujuan.');
    db.prepare('UPDATE subscriptions SET paypal_subscription_id = ?, updated_at = ? WHERE reference_id = ?').run(
      subscription.id, nowIso(), reference
    );
    writeAudit({
      actorUserId: req.authUser?.id || null,
      actorEmail: email,
      action: 'subscription.checkout_created',
      targetType: 'subscription',
      targetId: reference,
      details: { plan: planKey, mode: pp.mode },
      ipAddr: getClientIp(req),
    });
    res.json({ checkout_url: approve, reference });
  } catch (err) {
    db.prepare("UPDATE subscriptions SET status = 'FAILED', updated_at = ? WHERE reference_id = ?").run(nowIso(), reference);
    res.status(502).json({ error: err.message || 'Gagal memulai checkout PayPal.' });
  }
});

app.post('/api/webhook', async (req, res) => {
  const event = req.body;
  if (!event || typeof event !== 'object') return res.status(400).json({ error: 'Payload webhook tidak valid.' });
  const pp = getPayPalConfig();
  const eventType = String(event.event_type || '').slice(0, 100);
  if (!pp.webhookConfigured) {
    writeAudit({ action: 'webhook.rejected_unconfigured', targetType: 'webhook', details: { eventType }, ipAddr: getClientIp(req) });
    return res.status(503).json({ error: 'Webhook PayPal belum dikonfigurasi.' });
  }
  let verified = false;
  try {
    verified = await verifyPayPalWebhook(req, pp, event);
  } catch {
    return res.status(502).json({ error: 'Gagal memverifikasi tanda tangan webhook PayPal.' });
  }
  if (!verified) {
    writeAudit({ action: 'webhook.signature_rejected', targetType: 'webhook', details: { eventType }, ipAddr: getClientIp(req) });
    return res.status(401).json({ error: 'Verifikasi tanda tangan webhook PayPal gagal.' });
  }

  const resource = event.resource || {};
  const subscriptionId = String(resource.billing_agreement_id || resource.supplementary_data?.related_ids?.subscription_id || resource.id || '').slice(0, 120);
  const customRef = String(resource.custom_id || resource.custom || '').slice(0, 120);
  const eventId = String(event.id || `${eventType}:${subscriptionId || customRef}:${event.create_time || ''}`).slice(0, 160);
  if (!eventId) return res.status(200).json({ received: true, ignored: true });

  const inserted = db.prepare('INSERT OR IGNORE INTO webhook_events (event_id, event_type, received_at, processed) VALUES (?, ?, ?, 0)').run(
    eventId, eventType, nowIso()
  );
  if (!inserted.changes) return res.status(200).json({ received: true, duplicate: true });

  let row = null;
  if (subscriptionId) {
    row = db.prepare('SELECT * FROM subscriptions WHERE paypal_subscription_id = ?').get(subscriptionId);
  }
  if (!row && customRef) {
    row = db.prepare('SELECT * FROM subscriptions WHERE reference_id = ?').get(customRef);
  }
  if (!row) {
    db.prepare("UPDATE webhook_events SET processed = 1, outcome = 'ignored_unknown_sub' WHERE event_id = ?").run(eventId);
    return res.status(200).json({ received: true, ignored: true });
  }

  const now = new Date();
  const nowStr = now.toISOString();
  const interval = row.plan === 'yearly' ? 12 : (row.plan === 'monthly' ? 1 : 0);
  const billedTotal = String(resource.amount?.total || resource.amount?.value || resource.billing_info?.last_payment?.amount?.value || '');
  const billedCurrency = String(resource.amount?.currency || resource.amount?.currency_code || resource.billing_info?.last_payment?.amount?.currency_code || '');
  const txId = String(resource.id || eventId).slice(0, 120);
  let outcome = 'processed';
  let txStatus = null;

  if (eventType === 'BILLING.SUBSCRIPTION.ACTIVATED') {
    const nextBilling = resource.billing_info?.next_billing_time;
    const nextEnd = nextBilling && Number.isFinite(Date.parse(nextBilling))
      ? new Date(nextBilling).toISOString()
      : (row.current_period_end && Date.parse(row.current_period_end) > now.getTime()
        ? row.current_period_end
        : (interval ? addMonths(now, interval).toISOString() : null));
    db.prepare(`
      UPDATE subscriptions SET status = 'ACTIVE', current_period_end = COALESCE(?, current_period_end),
        paypal_subscription_id = COALESCE(paypal_subscription_id, ?),
        billed_amount = COALESCE(NULLIF(?, ''), billed_amount),
        billed_currency = COALESCE(NULLIF(?, ''), billed_currency),
        updated_at = ?
      WHERE reference_id = ?
    `).run(nextEnd, subscriptionId || null, billedTotal, billedCurrency, nowStr, row.reference_id);
    txStatus = 'ACTIVATED';
  } else if (eventType === 'PAYMENT.SALE.COMPLETED' || eventType === 'PAYMENT.CAPTURE.COMPLETED') {
    const prior = row.current_period_end && Date.parse(row.current_period_end) > now.getTime() ? new Date(row.current_period_end) : now;
    const end = interval ? addMonths(prior, interval).toISOString() : row.current_period_end;
    db.prepare(`
      UPDATE subscriptions SET status = 'ACTIVE', current_period_end = ?,
        billed_amount = COALESCE(NULLIF(?, ''), billed_amount),
        billed_currency = COALESCE(NULLIF(?, ''), billed_currency),
        updated_at = ?
      WHERE reference_id = ?
    `).run(end, billedTotal, billedCurrency, nowStr, row.reference_id);
    txStatus = 'COMPLETED';
  } else if (eventType === 'PAYMENT.SALE.DENIED' || eventType === 'BILLING.SUBSCRIPTION.PAYMENT.FAILED' || eventType === 'BILLING.SUBSCRIPTION.SUSPENDED') {
    db.prepare("UPDATE subscriptions SET status = 'PAST_DUE', updated_at = ? WHERE reference_id = ?").run(nowStr, row.reference_id);
    txStatus = eventType === 'BILLING.SUBSCRIPTION.SUSPENDED' ? 'SUSPENDED' : 'DENIED';
  } else if (eventType === 'PAYMENT.SALE.REFUNDED' || eventType === 'PAYMENT.SALE.REVERSED') {
    db.prepare("UPDATE subscriptions SET status = 'REFUNDED', current_period_end = ?, updated_at = ? WHERE reference_id = ?").run(nowStr, nowStr, row.reference_id);
    txStatus = eventType === 'PAYMENT.SALE.REFUNDED' ? 'REFUNDED' : 'REVERSED';
  } else if (eventType === 'BILLING.SUBSCRIPTION.CANCELLED') {
    db.prepare("UPDATE subscriptions SET status = 'CANCELLED', updated_at = ? WHERE reference_id = ?").run(nowStr, row.reference_id);
    txStatus = 'CANCELLED';
  } else if (eventType === 'BILLING.SUBSCRIPTION.EXPIRED') {
    db.prepare("UPDATE subscriptions SET status = 'EXPIRED', current_period_end = ?, updated_at = ? WHERE reference_id = ?").run(nowStr, nowStr, row.reference_id);
    txStatus = 'CANCELLED';
  } else {
    outcome = 'ignored_event_type';
  }

  if (txStatus) {
    db.prepare(`
      INSERT OR IGNORE INTO transactions (
        id, reference_id, user_id, customer_email, paypal_transaction_id, paypal_subscription_id,
        event_type, plan, amount, currency, status, raw_summary, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      row.reference_id,
      row.user_id,
      row.customer_email,
      txId,
      row.paypal_subscription_id || subscriptionId,
      eventType,
      row.plan,
      billedTotal || String(row.amount),
      billedCurrency || row.currency || 'IDR',
      txStatus,
      JSON.stringify({ eventId, eventType, resourceId: resource.id || null }).slice(0, 1000),
      nowStr
    );
  }
  db.prepare('UPDATE webhook_events SET processed = 1, outcome = ? WHERE event_id = ?').run(outcome, eventId);
  writeAudit({
    actorEmail: row.customer_email,
    action: `webhook.${eventType.toLowerCase()}`,
    targetType: 'subscription',
    targetId: row.reference_id,
    details: { eventId, txStatus, outcome },
  });
  res.json({ received: true, processed: true, outcome });
});

app.get('/api/status', (req, res) => {
  const reference = String(req.query.reference || '').trim().slice(0, 80);
  if (reference) {
    const row = db.prepare(`
      SELECT reference_id, status, current_period_end, plan, billed_amount, billed_currency
      FROM subscriptions WHERE reference_id = ?
    `).get(reference);
    if (!row) return res.json({ active: false, status: 'NOT_FOUND', expiresAt: null, plan: null });
    const expiresMs = row.current_period_end ? Date.parse(row.current_period_end) : 0;
    const active = ['ACTIVE', 'PAST_DUE', 'CANCELLED'].includes(row.status) && expiresMs > Date.now();
    return res.json({
      active,
      status: row.status,
      expiresAt: expiresMs ? new Date(expiresMs).toISOString() : null,
      plan: row.plan,
      billedAmount: row.billed_amount || null,
      billedCurrency: row.billed_currency || null,
      reference: row.reference_id,
    });
  }
  if (req.authUser) {
    return res.json(computeUserEntitlement(req.authUser.id, req.authUser.email));
  }
  res.status(400).json({ active: false, error: 'Referensi atau sesi diperlukan.' });
});

app.get('/api/entitlement', requireAuth, (req, res) => {
  res.json(computeUserEntitlement(req.authUser.id, req.authUser.email));
});

app.get('/api/transactions/me', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT id, reference_id, event_type, plan, amount, currency, status, created_at
    FROM transactions
    WHERE user_id = ? OR lower(customer_email) = lower(?)
    ORDER BY created_at DESC
    LIMIT 100
  `).all(req.authUser.id, req.authUser.email);
  res.json({ transactions: rows });
});

// Public contact form
app.post('/api/contact', contactLimiter, (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
  const subject = String(req.body?.subject || '').trim().slice(0, 180) || 'Pertanyaan Umum';
  const message = String(req.body?.message || '').trim().slice(0, 3000);
  if (name.length < 2) return res.status(400).json({ error: 'Nama wajib diisi.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Email tidak valid.' });
  if (message.length < 10) return res.status(400).json({ error: 'Pesan minimal 10 karakter.' });
  const id = crypto.randomUUID();
  db.prepare(`
    INSERT INTO contact_messages (id, name, email, subject, message, status, ip_addr, created_at)
    VALUES (?, ?, ?, ?, ?, 'new', ?, ?)
  `).run(id, name, email, subject, message, getClientIp(req), nowIso());
  writeAudit({ actorEmail: email, action: 'contact.submitted', targetType: 'contact_message', targetId: id, ipAddr: getClientIp(req) });
  res.status(201).json({ ok: true, message: 'Pesan Anda telah terkirim. Terima kasih telah menghubungi kami.' });
});

// Admin RBAC & First-Run Setup
app.get('/api/admin/setup-status', (req, res) => {
  const count = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get().c;
  const isAdmin = Boolean(req.authUser && req.authUser.role === 'admin' && req.authUser.status === 'active');
  res.json({
    needsSetup: count === 0,
    isAdmin,
    adminEmailHint: count === 0 ? DEFAULT_ADMIN_HINT : '',
  });
});

app.post('/api/admin/setup', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const displayName = String(req.body?.displayName || 'Administrator').trim().slice(0, 120);
  const password = String(req.body?.password || '');
  if (!EMAIL_RE.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Masukkan alamat email admin yang valid.' });
  }
  if (password.length < 10 || password.length > 128) {
    return res.status(400).json({ error: 'Password admin minimal 10 karakter.' });
  }
  const requiredEnvEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!requiredEnvEmail || !EMAIL_RE.test(requiredEnvEmail)) {
    return res.status(503).json({
      error: 'Setup admin dinonaktifkan. Administrator server harus mengatur ADMIN_EMAIL terlebih dahulu.'
    });
  }
  if (email !== requiredEnvEmail) {
    return res.status(403).json({ error: 'Email admin harus sesuai dengan ADMIN_EMAIL di konfigurasi server.' });
  }

  db.exec('BEGIN IMMEDIATE');
  let adminId = '';
  try {
    const count = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get().c;
    if (count > 0) {
      db.exec('ROLLBACK');
      return res.status(403).json({ error: 'Akun admin pertama sudah diklaim.' });
    }
    const now = nowIso();
    const existing = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(email);
    if (existing) {
      adminId = existing.id;
      db.prepare("UPDATE users SET role = 'admin', status = 'active', password_hash = ?, display_name = ?, updated_at = ?, last_login_at = ? WHERE id = ?")
        .run(hashPassword(password), displayName, now, now, adminId);
    } else {
      adminId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO users (id, email, password_hash, display_name, business_name, role, status, created_at, updated_at, last_login_at)
        VALUES (?, ?, ?, ?, ?, 'admin', 'active', ?, ?, ?)
      `).run(adminId, email, hashPassword(password), displayName, 'Swift Invoice Pro', now, now, now);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  createSession(req, res, adminId);
  writeAudit({ actorUserId: adminId, actorEmail: email, action: 'admin.setup_claimed', targetType: 'user', targetId: adminId, ipAddr: getClientIp(req) });
  res.status(201).json({ ok: true });
});

app.post('/api/admin/login', authLimiter, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!EMAIL_RE.test(email) || !password || password.length > 128) {
    return res.status(400).json({ error: 'Email dan password wajib diisi.' });
  }
  const user = db.prepare("SELECT * FROM users WHERE lower(email) = ? AND role = 'admin'").get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    writeAudit({ actorEmail: email, action: 'admin.login_failed', ipAddr: getClientIp(req) });
    return res.status(401).json({ error: 'Kredensial admin salah.' });
  }
  if (user.status !== 'active') {
    return res.status(403).json({ error: 'Akun admin dinonaktifkan.' });
  }
  db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), user.id);
  createSession(req, res, user.id);
  writeAudit({ actorUserId: user.id, actorEmail: user.email, action: 'admin.login', ipAddr: getClientIp(req) });
  res.json({ ok: true, user: serializeUser(user) });
});

app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const now = nowIso();
  const totalUsers = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const suspendedUsers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE status = 'suspended'").get().c;
  const premiumUsers = db.prepare(`
    SELECT COUNT(DISTINCT COALESCE(user_id, lower(customer_email))) AS c
    FROM subscriptions
    WHERE status IN ('ACTIVE','PAST_DUE','CANCELLED') AND current_period_end > ?
  `).get(now).c;
  const totalInvoices = db.prepare('SELECT COUNT(*) AS c FROM invoices').get().c;
  const completedTransactions = db.prepare("SELECT COUNT(*) AS c FROM transactions WHERE status = 'COMPLETED'").get().c;
  const unreadMessages = db.prepare("SELECT COUNT(*) AS c FROM contact_messages WHERE status = 'new'").get().c;
  const revenueByCurrency = db.prepare(`
    SELECT currency, ROUND(SUM(CAST(amount AS REAL)), 2) AS total
    FROM transactions
    WHERE status = 'COMPLETED'
    GROUP BY currency
  `).all();
  const recentUsers = db.prepare('SELECT id, email, role, status, created_at FROM users ORDER BY created_at DESC LIMIT 8').all();
  const pp = getPayPalConfig();
  const ads = getPublicAds();
  res.json({
    stats: {
      totalUsers,
      suspendedUsers,
      premiumUsers,
      freeUsers: Math.max(0, totalUsers - premiumUsers),
      totalInvoices,
      completedTransactions,
      unreadMessages,
      revenueByCurrency,
    },
    integrations: {
      paypalMode: pp.mode,
      paypalConfigured: pp.configured,
      webhookConfigured: pp.webhookConfigured,
      adsConfigured: Boolean(ads.clientId),
      smtpConfigured: isSmtpConfigured(),
    },
    recentUsers,
  });
});

app.get('/api/admin/users', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 100);
  const filter = String(req.query.filter || '').trim().toLowerCase();
  const now = nowIso();
  let rows = db.prepare(`
    SELECT u.id, u.email, u.display_name, u.role, u.status, u.created_at, u.last_login_at,
      (SELECT COUNT(*) FROM invoices i WHERE i.user_id = u.id) AS invoice_count,
      (SELECT s.plan FROM subscriptions s
       WHERE (s.user_id = u.id OR lower(s.customer_email) = lower(u.email))
         AND s.status IN ('ACTIVE','PAST_DUE','CANCELLED') AND s.current_period_end > ?
       ORDER BY s.current_period_end DESC LIMIT 1) AS active_plan
    FROM users u
    ORDER BY u.created_at DESC
    LIMIT 300
  `).all(now);
  if (q) rows = rows.filter((u) => u.email.toLowerCase().includes(q) || (u.display_name || '').toLowerCase().includes(q));
  if (filter === 'premium') rows = rows.filter((u) => Boolean(u.active_plan));
  else if (filter === 'free') rows = rows.filter((u) => !u.active_plan);
  else if (filter === 'suspended') rows = rows.filter((u) => u.status === 'suspended');
  else if (filter === 'admin') rows = rows.filter((u) => u.role === 'admin');
  res.json({ users: rows });
});

app.patch('/api/admin/users/:id/status', requireAdmin, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const status = String(req.body?.status || '').trim().toLowerCase();
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  if (!['active', 'suspended'].includes(status)) return res.status(400).json({ error: 'Status tidak valid.' });
  if (id === req.authUser.id) return res.status(400).json({ error: 'Anda tidak dapat mengubah status akun Anda sendiri.' });
  const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
  db.prepare('UPDATE users SET status = ?, suspended_reason = ?, updated_at = ? WHERE id = ?').run(status, status === 'suspended' ? reason : '', nowIso(), id);
  if (status === 'suspended') db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  writeAudit({
    actorUserId: req.authUser.id,
    actorEmail: req.authUser.email,
    action: status === 'suspended' ? 'admin.user_suspended' : 'admin.user_reactivated',
    targetType: 'user',
    targetId: id,
    details: { email: target.email, reason },
    ipAddr: getClientIp(req),
  });
  res.json({ ok: true });
});

app.get('/api/admin/transactions', requireAdmin, (req, res) => {
  const subscriptions = db.prepare('SELECT * FROM subscriptions ORDER BY updated_at DESC LIMIT 200').all();
  const transactions = db.prepare('SELECT * FROM transactions ORDER BY created_at DESC LIMIT 200').all();
  res.json({ subscriptions, transactions });
});

app.post('/api/admin/subscriptions/:ref/sync', requireAdmin, async (req, res) => {
  const ref = String(req.params.ref || '').slice(0, 80);
  const row = db.prepare('SELECT * FROM subscriptions WHERE reference_id = ?').get(ref);
  if (!row || !row.paypal_subscription_id) return res.status(404).json({ error: 'Langganan PayPal tidak ditemukan.' });
  const pp = getPayPalConfig();
  if (!pp.clientId || !pp.clientSecret) return res.status(503).json({ error: 'Kredensial PayPal belum dikonfigurasi.' });
  try {
    const remote = await paypalRequest(pp, `/v1/billing/subscriptions/${encodeURIComponent(row.paypal_subscription_id)}`);
    const st = String(remote.status || '').toUpperCase();
    const mapped = st === 'ACTIVE' ? 'ACTIVE' : (st === 'SUSPENDED' ? 'PAST_DUE' : (st === 'CANCELLED' ? 'CANCELLED' : (st === 'EXPIRED' ? 'EXPIRED' : row.status)));
    const nextBilling = remote.billing_info?.next_billing_time;
    const end = nextBilling && Number.isFinite(Date.parse(nextBilling)) ? new Date(nextBilling).toISOString() : row.current_period_end;
    db.prepare('UPDATE subscriptions SET status = ?, current_period_end = ?, updated_at = ? WHERE reference_id = ?').run(mapped, end, nowIso(), ref);
    writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'admin.subscription_synced', targetType: 'subscription', targetId: ref, details: { paypalStatus: st }, ipAddr: getClientIp(req) });
    res.json({ ok: true, paypalStatus: st, mappedStatus: mapped, currentPeriodEnd: end });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  const announcements = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50').all();
  res.json({
    plans: getSetting('plans', DEFAULT_PLANS),
    templates: { disabled: getDisabledTemplates() },
    ads: getSetting('ads', DEFAULT_ADS),
    announcements,
  });
});

app.put('/api/admin/settings/plans', requireAdmin, (req, res) => {
  const b = req.body || {};
  const next = {};
  for (const key of ['free', 'monthly', 'yearly']) {
    const src = b[key] || {};
    const def = DEFAULT_PLANS[key];
    next[key] = {
      ...def,
      name: String(src.name || def.name).trim().slice(0, 60),
      priceUsd: key === 'free' ? 0 : Math.max(0, Number(src.priceUsd ?? def.priceUsd) || 0),
      priceLabel: String(src.priceLabel || def.priceLabel).trim().slice(0, 40),
      cloudLimit: Math.min(100000, Math.max(1, Math.floor(Number(src.cloudLimit ?? def.cloudLimit) || def.cloudLimit))),
      description: String(src.description || def.description).trim().slice(0, 240),
      active: key === 'free' ? true : src.active !== false,
    };
  }
  setSetting('plans', next, req.authUser.email);
  writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'admin.plans_updated', ipAddr: getClientIp(req) });
  res.json({ ok: true, plans: next });
});

app.put('/api/admin/settings/templates', requireAdmin, (req, res) => {
  const raw = Array.isArray(req.body?.disabled) ? req.body.disabled : [];
  const disabled = [...new Set(raw.map((x) => String(x).trim()).filter((id) => PREMIUM_TEMPLATES.has(id)))];
  setSetting('templates', { disabled }, req.authUser.email);
  writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'admin.templates_updated', details: { disabledCount: disabled.length }, ipAddr: getClientIp(req) });
  res.json({ ok: true, disabled });
});

app.put('/api/admin/settings/ads', requireAdmin, (req, res) => {
  const b = req.body || {};
  const clientId = String(b.clientId || '').trim();
  const slotTop = String(b.slotTop || '').trim();
  const slotBottom = String(b.slotBottom || '').trim();
  if (clientId && !/^ca-pub-\d{10,20}$/.test(clientId)) {
    return res.status(400).json({ error: 'Format Publisher ID harus ca-pub- diikuti 10–20 angka.' });
  }
  if (slotTop && !/^\d{6,20}$/.test(slotTop)) {
    return res.status(400).json({ error: 'Slot ID atas harus berupa 6–20 angka.' });
  }
  if (slotBottom && !/^\d{6,20}$/.test(slotBottom)) {
    return res.status(400).json({ error: 'Slot ID bawah harus berupa 6–20 angka.' });
  }
  const next = {
    enabled: Boolean(b.enabled && clientId),
    clientId,
    slotTop,
    slotBottom,
    requireConsent: b.requireConsent !== false,
  };
  setSetting('ads', next, req.authUser.email);
  writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'admin.ads_updated', ipAddr: getClientIp(req) });
  res.json({ ok: true, ads: next });
});

app.post('/api/admin/announcements', requireAdmin, (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const message = String(req.body?.message || '').trim().slice(0, 400);
  const type = ['info', 'success', 'warning'].includes(req.body?.type) ? req.body.type : 'info';
  const rawLink = String(req.body?.linkUrl || '').trim().slice(0, 300);
  const linkLabel = String(req.body?.linkLabel || '').trim().slice(0, 60);
  if (!message) return res.status(400).json({ error: 'Pesan pengumuman wajib diisi.' });
  let linkUrl = '';
  if (rawLink) {
    if (rawLink.startsWith('/') && !rawLink.startsWith('//')) linkUrl = rawLink;
    else {
      try {
        const u = new URL(rawLink);
        if (u.protocol === 'https:' || u.protocol === 'http:') linkUrl = u.toString();
      } catch {
        return res.status(400).json({ error: 'URL tautan harus berupa path lokal (/) atau http/https.' });
      }
    }
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  db.prepare(`
    INSERT INTO announcements (id, title, message, type, link_url, link_label, active, created_at, updated_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(id, title, message, type, linkUrl, linkLabel, now, now, req.authUser.email);
  writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'admin.announcement_created', targetType: 'announcement', targetId: id, ipAddr: getClientIp(req) });
  res.status(201).json({ ok: true, id });
});

app.patch('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const active = req.body?.active ? 1 : 0;
  const info = db.prepare('UPDATE announcements SET active = ?, updated_at = ? WHERE id = ?').run(active, nowIso(), id);
  if (!info.changes) return res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
  res.json({ ok: true });
});

app.delete('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const info = db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  if (!info.changes) return res.status(404).json({ error: 'Pengumuman tidak ditemukan.' });
  res.json({ ok: true });
});

app.get('/api/admin/messages', requireAdmin, (req, res) => {
  const messages = db.prepare('SELECT id, name, email, subject, message, status, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 200').all();
  res.json({ messages });
});

app.patch('/api/admin/messages/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id || '').slice(0, 80);
  const status = String(req.body?.status || '').trim().toLowerCase();
  if (!['new', 'read', 'resolved'].includes(status)) return res.status(400).json({ error: 'Status pesan tidak valid.' });
  const info = db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, id);
  if (!info.changes) return res.status(404).json({ error: 'Pesan tidak ditemukan.' });
  res.json({ ok: true });
});

app.get('/api/admin/audit-logs', requireAdmin, (req, res) => {
  const logs = db.prepare('SELECT id, actor_email, action, target_type, target_id, details_json, ip_addr, created_at FROM audit_logs ORDER BY id DESC LIMIT 200').all();
  res.json({ logs });
});

app.get('/api/admin/backup', requireAdmin, (req, res) => {
  // Never export password hashes, session tokens, or reset tokens
  const payload = {
    app: 'Swift Invoice Pro',
    exportedAt: nowIso(),
    users: db.prepare('SELECT id, email, display_name, business_name, default_currency, default_tax, invoice_prefix, next_invoice_number, role, status, created_at, updated_at FROM users').all(),
    invoices: db.prepare('SELECT id, user_id, invoice_no, doc_type, client_name, client_email, issue_date, due_date, currency, subtotal, discount_amount, tax_amount, total, status, template, created_at, updated_at FROM invoices').all(),
    subscriptions: db.prepare('SELECT * FROM subscriptions').all(),
    transactions: db.prepare('SELECT * FROM transactions').all(),
    site_settings: db.prepare('SELECT * FROM site_settings').all(),
    announcements: db.prepare('SELECT * FROM announcements').all(),
    contact_messages: db.prepare('SELECT id, name, email, subject, message, status, created_at FROM contact_messages').all(),
  };
  writeAudit({ actorUserId: req.authUser.id, actorEmail: req.authUser.email, action: 'admin.backup_exported', ipAddr: getClientIp(req) });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="swift-invoice-pro-backup-${nowIso().slice(0, 10)}.json"`);
  res.send(JSON.stringify(payload, null, 2));
});

// Dynamic SEO & AdSense endpoints
app.get('/ads.txt', (req, res) => {
  const ads = getPublicAds();
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  if (ads.clientId) {
    const pubId = ads.clientId.replace(/^ca-/, '');
    return res.send(`google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`);
  }
  const staticPath = path.join(__dirname, 'ads.txt');
  if (fs.existsSync(staticPath)) return res.sendFile(staticPath);
  res.send('# Configure ADSENSE_CLIENT_ID in environment or Admin -> Ads after Google AdSense approval.\n');
});

app.get('/robots.txt', (req, res) => {
  const origin = getAppOrigin(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      'Disallow: /admin.html',
      'Disallow: /dashboard.html',
      'Disallow: /payment-status.html',
      '',
      `Sitemap: ${origin}/sitemap.xml`,
      '',
    ].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const origin = getAppOrigin(req);
  const lastmod = nowIso().slice(0, 10);
  const urls = [
    { loc: '/', pri: '1.0', freq: 'weekly' },
    { loc: '/features.html', pri: '0.9', freq: 'monthly' },
    { loc: '/pricing.html', pri: '0.9', freq: 'monthly' },
    { loc: '/guides.html', pri: '0.8', freq: 'monthly' },
    { loc: '/about.html', pri: '0.5', freq: 'yearly' },
    { loc: '/contact.html', pri: '0.5', freq: 'yearly' },
    { loc: '/privacy.html', pri: '0.4', freq: 'yearly' },
    { loc: '/terms.html', pri: '0.4', freq: 'yearly' },
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${origin}${u.loc}</loc><lastmod>${lastmod}</lastmod><changefreq>${u.freq}</changefreq><priority>${u.pri}</priority></url>`)
    .join('\n')}\n</urlset>\n`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(xml);
});

// Block access to server code, database files, dotfiles, and archive bundles
const BLOCKED_EXACT = new Set([
  '/server.js',
  '/db.js',
  '/package.json',
  '/package-lock.json',
  '/bun.lock',
  '/metadata.json',
  '/worker.js',
  '/wrangler.toml',
  '/schema.sql',
  '/migrate-xendit-to-paypal.sql',
  '/tsconfig.json',
  '/vite.config.ts',
]);

app.use((req, res, next) => {
  let decoded = req.path;
  try { decoded = decodeURIComponent(req.path); } catch { return res.status(400).end(); }
  const lower = decoded.toLowerCase();
  if (
    BLOCKED_EXACT.has(lower) ||
    lower.startsWith('/node_modules/') ||
    lower.startsWith('/data/') ||
    lower.startsWith('/src/') ||
    lower.includes('/.') ||
    lower.startsWith('/.') ||
    /\.(db|db-wal|db-shm|sqlite|sql|env|zip|map|log|bak)$/i.test(lower)
  ) {
    return res.status(404).end();
  }
  next();
});

app.use(
  express.static(__dirname, {
    index: 'index.html',
    etag: false,
    dotfiles: 'deny',
    setHeaders(res, filePath) {
      if (/\.(html|css|js)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-store');
      }
    },
  })
);

app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

app.use((err, req, res, next) => {
  console.error('Unhandled server error:', err);
  if (req.path.startsWith('/api')) {
    return res.status(500).json({ error: 'Terjadi kesalahan internal pada server.' });
  }
  res.status(500).send('Internal Server Error');
});

app.listen(PORT, HOST, () => {
  pruneExpiredSessions();
  console.log(`Swift Invoice Pro listening on http://${HOST}:${PORT}`);
});
