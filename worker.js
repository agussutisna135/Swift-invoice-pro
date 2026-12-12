/** Swift Invoice Pro — Cloudflare Worker / Xendit recurring subscriptions.
 * Secrets: XENDIT_SECRET_KEY, XENDIT_WEBHOOK_TOKEN
 * Vars: FRONTEND_URL (exact https://... GitHub Pages origin)
 * D1 binding: DB
 */
const PLANS = {
  monthly: { amount: 49000, interval_count: 1, label: "Monthly" },
  yearly: { amount: 399000, interval_count: 12, label: "Yearly" }
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cleanOrigin = value => String(value || "").replace(/\/$/, "");
const cors = origin => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Vary": "Origin"
});
const json = (data, status, origin, extraHeaders = {}) => new Response(JSON.stringify(data), {
  status, headers: { ...cors(origin), ...extraHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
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

const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const fromB64u = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/") + "===".slice((s.length+3)%4)), c=>c.charCodeAt(0));
async function signSession(payload, secret) {
  const body=b64u(new TextEncoder().encode(JSON.stringify(payload)));
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(body)); return body+"."+b64u(sig);
}
async function validSession(token, secret) {
  try { const [body,sig]=String(token||"").split("."); if(!body||!sig)return false;
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("HMAC",key,fromB64u(sig),new TextEncoder().encode(body)))return false;
    const p=JSON.parse(new TextDecoder().decode(fromB64u(body))); return p.admin===true && p.exp>Date.now();
  } catch { return false; }
}
const safeId = () => crypto.randomUUID().replace(/-/g,"");
const defaultFields = [
 {key:"fromName",label:"Nama bisnis",x:8,y:8,w:42,fontSize:18,bold:true},
 {key:"invoiceNo",label:"Nomor faktur",x:65,y:8,w:28,fontSize:18,bold:true},
 {key:"fromAddress",label:"Alamat bisnis",x:8,y:15,w:42,fontSize:9},
 {key:"fromEmail",label:"Email bisnis",x:8,y:20,w:42,fontSize:9},
 {key:"clientName",label:"Nama klien",x:8,y:30,w:42,fontSize:12,bold:true},
 {key:"clientAddress",label:"Alamat klien",x:8,y:35,w:42,fontSize:9},
 {key:"issueDate",label:"Tanggal faktur",x:65,y:15,w:28,fontSize:10},
 {key:"dueDate",label:"Jatuh tempo",x:65,y:20,w:28,fontSize:10},
 {key:"items",label:"Daftar barang/jasa",x:8,y:45,w:84,fontSize:9},
 {key:"total",label:"Total",x:65,y:82,w:28,fontSize:16,bold:true},
 {key:"notes",label:"Catatan",x:8,y:86,w:52,fontSize:9}
];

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

    // Public catalog. The template image is streamed through this Worker so the R2 bucket can stay private.
    if (url.pathname === "/api/templates" && req.method === "GET") {
      if (!env.DB) return json({ templates: [] }, 200, origin);
      const rows = await env.DB.prepare("SELECT id,name,width,height,premium,fields_json FROM invoice_templates WHERE active=1 ORDER BY created_at DESC").all();
      const templates = (rows.results || []).map(r => ({ id:r.id, name:r.name, width:r.width, height:r.height, premium:!!r.premium, fields:JSON.parse(r.fields_json), imageUrl:`${url.origin}/api/templates/${r.id}/image` }));
      return json({ templates }, 200, origin, {"Cache-Control":"public, max-age=60"});
    }
    const imageMatch = url.pathname.match(/^\/api\/templates\/([a-f0-9]{32})\/image$/);
    if (imageMatch && req.method === "GET") {
      if (!env.TEMPLATES) return json({error:"R2 bucket binding TEMPLATES is missing."},503,origin);
      const row = await env.DB?.prepare("SELECT image_key FROM invoice_templates WHERE id=? AND active=1").bind(imageMatch[1]).first();
      if (!row) return new Response("Not found",{status:404,headers:cors(origin)});
      const object = await env.TEMPLATES.get(row.image_key); if(!object)return new Response("Not found",{status:404,headers:cors(origin)});
      const headers = new Headers(cors(origin)); object.writeHttpMetadata(headers); headers.set("Cache-Control","public, max-age=3600"); headers.set("ETag",object.httpEtag);
      return new Response(object.body,{headers});
    }
    if (url.pathname === "/api/admin/login" && req.method === "POST") {
      if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) return json({error:"Set ADMIN_PASSWORD and SESSION_SECRET Worker secrets first."},503,origin);
      let body; try{body=await req.json()}catch{return json({error:"Invalid JSON."},400,origin)}
      const supplied=String(body.password||"");
      const a=await digest(supplied),b=await digest(env.ADMIN_PASSWORD);
      if(a!==b)return json({error:"Password admin salah."},401,origin);
      const token=await signSession({admin:true,exp:Date.now()+8*60*60*1000},env.SESSION_SECRET);
      return json({token,expiresIn:28800},200,origin);
    }
    if (url.pathname.startsWith("/api/admin/") && !url.pathname.endsWith("/login")) {
      const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
      if(!env.SESSION_SECRET || !await validSession(token,env.SESSION_SECRET))return json({error:"Sesi admin tidak valid atau kedaluwarsa. Silakan login lagi."},401,origin);
      if(!env.DB || !env.TEMPLATES)return json({error:"Binding D1 DB atau R2 TEMPLATES belum dipasang."},503,origin);
      if(url.pathname==="/api/admin/templates" && req.method==="POST"){
        const form=await req.formData(); const file=form.get("image"); let meta;
        try{meta=JSON.parse(String(form.get("metadata")||"{}"))}catch{return json({error:"Metadata template tidak valid."},400,origin)}
        if(!(file instanceof File))return json({error:"Pilih file JPG atau PNG."},400,origin);
        if(!["image/jpeg","image/png","image/webp"].includes(file.type))return json({error:"Format harus JPG, PNG, atau WebP."},400,origin);
        if(file.size>8*1024*1024)return json({error:"Ukuran gambar maksimal 8 MB."},413,origin);
        const name=String(meta.name||"").trim().slice(0,60); const width=Math.max(1,Math.min(3000,Number(meta.width)||794)); const height=Math.max(1,Math.min(4000,Number(meta.height)||1123));
        if(!name)return json({error:"Nama template wajib diisi."},400,origin);
        const allowed=new Set(["fromName","fromAddress","fromEmail","fromPhone","clientName","clientEmail","clientAddress","invoiceNo","issueDate","dueDate","reference","items","subtotal","discount","tax","total","notes","payment"]);
        const fields=Array.isArray(meta.fields)?meta.fields.slice(0,30):defaultFields;
        for(const f of fields){if(!allowed.has(f.key))return json({error:"Field tidak diizinkan: "+f.key},400,origin);f.x=Math.max(0,Math.min(100,Number(f.x)||0));f.y=Math.max(0,Math.min(100,Number(f.y)||0));f.w=Math.max(3,Math.min(100,Number(f.w)||20));f.fontSize=Math.max(6,Math.min(48,Number(f.fontSize)||10));f.align=["left","center","right"].includes(f.align)?f.align:"left";}
        const id=safeId(),key=`templates/${id}.${file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg"}`,now=new Date().toISOString();
        await env.TEMPLATES.put(key,file.stream(),{httpMetadata:{contentType:file.type,cacheControl:"public, max-age=3600"}});
        try{await env.DB.prepare("INSERT INTO invoice_templates(id,name,image_key,width,height,premium,fields_json,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?)").bind(id,name,key,width,height,meta.premium===false?0:1,JSON.stringify(fields),now,now).run();}
        catch(e){await env.TEMPLATES.delete(key);throw e;}
        return json({ok:true,id,name},201,origin);
      }
      const deleteMatch=url.pathname.match(/^\/api\/admin\/templates\/([a-f0-9]{32})$/);
      if(deleteMatch && req.method==="DELETE"){
        const row=await env.DB.prepare("SELECT image_key FROM invoice_templates WHERE id=?").bind(deleteMatch[1]).first();
        if(!row)return json({error:"Template tidak ditemukan."},404,origin);
        await env.DB.prepare("DELETE FROM invoice_templates WHERE id=?").bind(deleteMatch[1]).run(); await env.TEMPLATES.delete(row.image_key);
        return json({ok:true},200,origin);
      }
      if(url.pathname==="/api/admin/templates" && req.method==="GET"){
        const rows=await env.DB.prepare("SELECT id,name,width,height,premium,fields_json,created_at FROM invoice_templates ORDER BY created_at DESC").all();
        return json({templates:(rows.results||[]).map(r=>({...r,fields:JSON.parse(r.fields_json)}))},200,origin);
      }
      const updateMatch=url.pathname.match(/^\/api\/admin\/templates\/([a-f0-9]{32})$/);
      if(updateMatch && req.method==="PUT"){
        let meta;try{meta=await req.json()}catch{return json({error:"Metadata JSON tidak valid."},400,origin)}
        const allowed=new Set(["fromName","fromAddress","fromEmail","fromPhone","clientName","clientEmail","clientAddress","invoiceNo","issueDate","dueDate","reference","items","subtotal","discount","tax","total","notes","payment"]);
        const fields=Array.isArray(meta.fields)?meta.fields.slice(0,30):[];
        if(!String(meta.name||"").trim()||!fields.length)return json({error:"Nama dan minimal satu field wajib diisi."},400,origin);
        for(const f of fields){if(!allowed.has(f.key))return json({error:"Field tidak diizinkan."},400,origin);f.x=Math.max(0,Math.min(100,Number(f.x)||0));f.y=Math.max(0,Math.min(100,Number(f.y)||0));f.w=Math.max(3,Math.min(100,Number(f.w)||20));f.fontSize=Math.max(6,Math.min(48,Number(f.fontSize)||10));f.align=["left","center","right"].includes(f.align)?f.align:"left";}
        const result=await env.DB.prepare("UPDATE invoice_templates SET name=?,width=?,height=?,premium=?,fields_json=?,updated_at=? WHERE id=?").bind(String(meta.name).trim().slice(0,60),Math.max(1,Math.min(3000,Number(meta.width)||794)),Math.max(1,Math.min(4000,Number(meta.height)||1123)),meta.premium===false?0:1,JSON.stringify(fields),new Date().toISOString(),updateMatch[1]).run();
        if(!result.meta?.changes)return json({error:"Template tidak ditemukan."},404,origin);
        return json({ok:true},200,origin);
      }
    }

    if (url.pathname === "/api/subscribe" && req.method === "POST") {
      let body; try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400, origin); }
      const planKey = String(body.plan || ""); const plan = PLANS[planKey];
      const email = String(body.email || "").trim().toLowerCase();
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
        locale: "en",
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
      const eventKey = await digest(`${eventType}|${reference}|${event.created || ""}|${data.id || data.plan_id || data.payment_session_id || ""}`);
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
      } else if (eventType === "recurring.cycle.failed") {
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
