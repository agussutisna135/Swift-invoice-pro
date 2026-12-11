/* Swift Invoice Pro Premium client. Set API_BASE to the deployed Cloudflare Worker URL. */
(() => {
  const API_BASE = window.SWIFT_INVOICE_API || "";
  const ACCESS_KEY = "swiftInvoiceProPremiumAccess";
  const status = document.getElementById("premiumStatus");
  const hasAccess = () => {
    try { const x=JSON.parse(localStorage.getItem(ACCESS_KEY)||"null"); return !!(x && x.active===true && x.expiresAt>Date.now()); } catch { return false; }
  };
  window.SwiftPremium = { hasAccess };
  function paint() {
    document.querySelectorAll("[data-template]").forEach((b,i)=>{
      b.classList.toggle("is-locked",i>=5&&!hasAccess());
      b.setAttribute("aria-label",i>=5&&!hasAccess()?b.textContent+" — Premium locked":b.textContent);
    });
  }
  async function subscribe(plan) {
    if(!API_BASE){ status.textContent="Subscription checkout is not configured yet. Deploy the Cloudflare Worker and set SWIFT_INVOICE_API first."; return; }
    const email=prompt("Enter your email for your Premium subscription:");
    if(!email || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)){status.textContent="Please enter a valid email address.";return;}
    status.textContent="Connecting securely to Xendit…";
    try {
      const r=await fetch(API_BASE.replace(/\/$/,"")+"/api/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({plan,email})});
      const data=await r.json(); if(!r.ok) throw new Error(data.error||"Unable to start checkout.");
      if(!data.checkout_url) throw new Error("Checkout URL was not returned.");
      location.href=data.checkout_url;
    } catch(e){status.textContent=e.message||"Checkout could not be started. Please try again.";}
  }
  document.querySelectorAll(".premium-buy").forEach(b=>b.addEventListener("click",()=>subscribe(b.dataset.plan)));
  const params=new URLSearchParams(location.search);
  if(params.get("subscription")==="success" && API_BASE){
    status.textContent="Payment setup received. Premium access will unlock after Xendit confirms the subscription.";
    const ref=params.get("reference");
    if(ref) fetch(API_BASE.replace(/\/$/,"")+"/api/status?reference="+encodeURIComponent(ref)).then(r=>r.json()).then(x=>{
      if(x.active){localStorage.setItem(ACCESS_KEY,JSON.stringify({active:true,expiresAt:x.expiresAt}));status.textContent="Premium activated. All 20 Premium templates are unlocked.";paint();}
    }).catch(()=>{});
  }
  paint();
})();
