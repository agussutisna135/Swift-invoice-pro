/** Swift Invoice Pro — Cloudflare Worker / Xendit recurring subscriptions.
 * Secrets: XENDIT_SECRET_KEY, XENDIT_WEBHOOK_TOKEN
 * Vars: FRONTEND_URL (exact https://... GitHub Pages origin)
 * D1 binding: DB
 */
const PLANS = {
  monthly: { amount: 29000, interval_count: 1, label: "Monthly" },
  yearly: { amount: 249000, interval_count: 12, label: "Yearly" }
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUPPORTED_LOCALES = new Set(["en", "id", "es", "fr", "de", "pt", "ar", "ja", "zh", "ru"]);
const cleanOrigin = value => String(value || "").replace(/\/$/, "");
const cors = origin => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin"
});
const json = (data, status, origin) => new Response(JSON.stringify(data), {
  status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" }
});
const addMonths = (date, count) => {
  const d = new Date(date); const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + count);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last)); return d;
};
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
export default {
  async fetch(req, env) {
    const configuredOrigin = cleanOrigin(env.FRONTEND_URL);
    const requestOrigin = cleanOrigin(req.headers.get("Origin"));
    const origin = configuredOrigin || requestOrigin || "null";
    if (configuredOrigin && requestOrigin && requestOrigin !== configuredOrigin) return new Response("Origin not allowed", { status: 403 });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
    const url = new URL(req.url);

    if (url.pathname === "/api/health" && req.method === "GET")
      return json({ ok: true, service: "Swift Invoice Pro API" }, 200, origin);

    if (url.pathname === "/api/subscribe" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
      const planKey = String(body.plan || ""); const plan = PLANS[planKey];
      const email = String(body.email || "").trim().toLowerCase();
      const requestedLocale = String(body.locale || "en").toLowerCase().slice(0, 2);
      const checkoutLocale = SUPPORTED_LOCALES.has(requestedLocale) ? requestedLocale : "en";
      if (!plan || !EMAIL_RE.test(email) || email.length > 50) return json({ error: "Choose a valid plan and email address." }, 400, origin);
      if (!env.XENDIT_SECRET_KEY) return json({ error: "Payment service is not configured yet." }, 503, origin);
      if (!env.DB) return json({ error: "Subscription database is not configured yet." }, 503, origin);
      if (!configuredOrigin || !/^https:\/\//.test(configuredOrigin)) return json({ error: "Set FRONTEND_URL to your HTTPS GitHub Pages URL." }, 503, origin);

      const reference = `SIP-${crypto.randomUUID()}`;
      const now = new Date();
      // Payment Session subscription schedules support MONTH intervals; yearly is every 12 months.
      const anchor = new Date(now.getTime() + 10 * 60 * 1000);
      if (anchor.getUTCDate() > 28) anchor.setUTCMonth(anchor.getUTCMonth() + 1);
      anchor.setUTCDate(Math.min(anchor.getUTCDate(), 28));
      const anchorDate = anchor.toISOString();
      await env.DB.prepare(`INSERT INTO subscriptions
        (reference_id, customer_email, plan, amount, currency, status, current_period_end, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'IDR', 'PENDING', NULL, ?, ?)`)
        .bind(reference, email, planKey, plan.amount, now.toISOString(), now.toISOString()).run();

      const payload = {
        reference_id: reference,
        session_type: "SUBSCRIPTION",
        mode: "PAYMENT_LINK",
        amount: plan.amount,
        currency: "IDR",
        country: "ID",
        customer: {
          reference_id: reference.replace(/[^A-Za-z0-9]/g, ""),
          type: "INDIVIDUAL",
          email,
          individual_detail: { given_names: "Swift Customer" }
        },
        locale: checkoutLocale,
        description: `Swift Invoice Pro ${plan.label} Premium Subscription`,
        subscription: {
          schedule: {
            interval: "MONTH",
            interval_count: plan.interval_count,
            anchor_date: anchorDate,
            retry_interval: "DAY",
            retry_interval_count: 1,
            total_retry: 3,
            failed_attempt_notifications: [1, 2, 3]
          },
          failed_cycle_action: "RESUME",
          payment_link_for_failed_attempt: true
        },
        success_return_url: `${configuredOrigin}/?subscription=success&reference=${encodeURIComponent(reference)}`,
        cancel_return_url: `${configuredOrigin}/?subscription=cancelled&reference=${encodeURIComponent(reference)}`
      };
      try {
        const response = await fetch("https://api.xendit.co/sessions", {
          method: "POST",
          headers: {
            "Authorization": `Basic ${btoa(`${env.XENDIT_SECRET_KEY}:`)}`,
            "Content-Type": "application/json",
            "api-version": "2026-01-01"
          },
          body: JSON.stringify(payload)
        });
        const result = await response.json();
        if (!response.ok || !result.payment_link_url) {
          await env.DB.prepare("UPDATE subscriptions SET status='FAILED', updated_at=? WHERE reference_id=?")
            .bind(new Date().toISOString(), reference).run();
          return json({ error: result.message || result.error_code || "Xendit could not create the checkout session. Check your account's recurring payment eligibility and enabled channels." }, 502, origin);
        }
        await env.DB.prepare("UPDATE subscriptions SET xendit_plan_id=?, updated_at=? WHERE reference_id=?")
          .bind(result.recurring_plan_id || null, new Date().toISOString(), reference).run();
        return json({ checkout_url: result.payment_link_url, reference }, 200, origin);
      } catch (error) {
        await env.DB.prepare("UPDATE subscriptions SET status='FAILED', updated_at=? WHERE reference_id=?")
          .bind(new Date().toISOString(), reference).run();
        return json({ error: "Could not connect to Xendit. Please try again." }, 502, origin);
      }
    }

    if (url.pathname === "/api/webhook" && req.method === "POST") {
      const token = req.headers.get("x-callback-token");
      if (!env.XENDIT_WEBHOOK_TOKEN || token !== env.XENDIT_WEBHOOK_TOKEN) return json({ error: "Unauthorized webhook." }, 401, origin);
      let event; try { event = await req.json(); } catch { return json({ error: "Invalid webhook JSON." }, 400, origin); }
      if (!env.DB) return json({ error: "Database unavailable." }, 503, origin);
      const eventType = String(event.event || "");
      const data = event.data || {};
      const reference = String(data.reference_id || "");
      if (!reference) return json({ received: true, ignored: true }, 200, origin);
      const eventObjectId = data.id || data.plan_id || data.payment_session_id || data.cycle_id || event.id || event.created || "unknown";
      const eventKey = await digest(`${eventType}|${reference}|${eventObjectId}`);
      const inserted = await env.DB.prepare("INSERT OR IGNORE INTO webhook_events (event_id,event_type,received_at,processed) VALUES (?,?,?,0)")
        .bind(eventKey, eventType, new Date().toISOString()).run();
      if (!inserted.meta?.changes) return json({ received: true, duplicate: true }, 200, origin);

      const row = await env.DB.prepare("SELECT plan FROM subscriptions WHERE reference_id=?").bind(reference).first();
      if (!row) {
        await env.DB.prepare("UPDATE webhook_events SET processed=1 WHERE event_id=?").bind(eventKey).run();
        return json({ received: true, ignored: true }, 200, origin);
      }
      const now = new Date();
      if (eventType === "recurring.plan.activated") {
        const end = addMonths(now, PLANS[row.plan].interval_count).toISOString();
        await env.DB.prepare("UPDATE subscriptions SET status='ACTIVE', current_period_end=?, xendit_plan_id=COALESCE(?,xendit_plan_id), updated_at=? WHERE reference_id=?")
          .bind(end, data.id || null, now.toISOString(), reference).run();
      } else if (eventType === "recurring.cycle.succeeded") {
        const end = addMonths(now, PLANS[row.plan].interval_count).toISOString();
        await env.DB.prepare("UPDATE subscriptions SET status='ACTIVE', current_period_end=?, updated_at=? WHERE reference_id=?")
          .bind(end, now.toISOString(), reference).run();
      } else if (["recurring.cycle.retrying", "recurring.cycle.failed", "recurring.cycle.force_attempt_failed"].includes(eventType)) {
        await env.DB.prepare("UPDATE subscriptions SET status='PAST_DUE', updated_at=? WHERE reference_id=?")
          .bind(now.toISOString(), reference).run();
      } else if (eventType === "recurring.plan.inactivated") {
        await env.DB.prepare("UPDATE subscriptions SET status='INACTIVE', updated_at=? WHERE reference_id=?")
          .bind(now.toISOString(), reference).run();
      }
      await env.DB.prepare("UPDATE webhook_events SET processed=1 WHERE event_id=?").bind(eventKey).run();
      return json({ received: true, processed: true }, 200, origin);
    }

    if (url.pathname === "/api/status" && req.method === "GET") {
      const reference = String(url.searchParams.get("reference") || "");
      if (!reference || reference.length > 80 || !env.DB) return json({ active: false }, 400, origin);
      const row = await env.DB.prepare("SELECT status, current_period_end, plan FROM subscriptions WHERE reference_id=?")
        .bind(reference).first();
      const expires = row?.current_period_end ? Date.parse(row.current_period_end) : 0;
      const active = !!row && ["ACTIVE", "PAST_DUE"].includes(row.status) && expires > Date.now();
      return json({ active, status: row?.status || "NOT_FOUND", expiresAt: expires || null, plan: row?.plan || null }, 200, origin);
    }
    return json({ error: "Not found." }, 404, origin);
  }
};
