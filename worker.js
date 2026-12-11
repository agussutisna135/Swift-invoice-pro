/**
 * Swift Invoice Pro — Cloudflare Worker
 * Configure secrets: XENDIT_SECRET_KEY, XENDIT_WEBHOOK_TOKEN
 * Configure vars: FRONTEND_URL
 * D1 binding: DB
 *
 * IMPORTANT: This is a secure integration scaffold. Complete the Xendit
 * SUBSCRIPTION Payment Session request body against your enabled account's
 * API schema before production. Never expose XENDIT_SECRET_KEY in browser code.
 */
const PLANS = {
  monthly: { amount: 49000, interval: "MONTH", interval_count: 1 },
  yearly:  { amount: 399000, interval: "YEAR", interval_count: 1 }
};
const cors = origin => ({
  "Access-Control-Allow-Origin": origin || "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin"
});
const json = (data,status=200,origin="*") => new Response(JSON.stringify(data),{status,headers:{...cors(origin),"Content-Type":"application/json"}});
export default {
 async fetch(req,env) {
   const origin=req.headers.get("Origin")||env.FRONTEND_URL||"*";
   if(req.method==="OPTIONS") return new Response(null,{headers:cors(origin)});
   const url=new URL(req.url);
   if(url.pathname==="/api/subscribe" && req.method==="POST") {
     let body; try{body=await req.json()}catch{return json({error:"Invalid JSON"},400,origin)}
     const plan=PLANS[body.plan], email=String(body.email||"").trim().toLowerCase();
     if(!plan || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return json({error:"Choose a valid plan and email."},400,origin);
     if(!env.XENDIT_SECRET_KEY) return json({error:"Xendit is not configured. Add XENDIT_SECRET_KEY in Worker secrets."},503,origin);
     // Do not create a fake checkout URL. The account-specific SUBSCRIPTION
     // Payment Session payload and enabled recurring channels must be verified.
     return json({error:"Xendit credentials are present, but the SUBSCRIPTION Payment Session payload and recurring payment channels must be configured and tested for this merchant account before checkout can be enabled.",plan:body.plan,amount:plan.amount},501,origin);
   }
   if(url.pathname==="/api/webhook" && req.method==="POST") {
     const token=req.headers.get("x-callback-token");
     if(!env.XENDIT_WEBHOOK_TOKEN || token!==env.XENDIT_WEBHOOK_TOKEN) return json({error:"Unauthorized webhook"},401,origin);
     const event=await req.json();
     // TODO: Verify event type and idempotently update D1 license only on
     // recurring_plan.activated / recurring.cycle.succeeded; revoke/expire
     // on terminal failure/inactive events. Store event IDs to prevent replay.
     return json({received:true,processed:false},202,origin);
   }
   if(url.pathname==="/api/status" && req.method==="GET") return json({active:false,error:"License status endpoint requires completed webhook persistence."},501,origin);
   return json({error:"Not found"},404,origin);
 }
};
