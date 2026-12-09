(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "swiftInvoiceProDraftV1";
  const HISTORY_KEY = "swiftInvoiceProHistoryV1";
  const fields = ["businessType","documentType","currency","accent","fromName","fromEmail","fromAddress","fromPhone","clientName","clientEmail","clientAddress","invoiceNo","issueDate","dueDate","reference","discount","tax","notes","payment"];
  let items = [];
  let logoData = "";
  let signatureData = "";
  let activeTemplate = "modern";
  let signatureDrawing = false;

  const today = () => new Date().toISOString().slice(0,10);
  const safe = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const num = (v) => Math.max(0, Number(v) || 0);
  const currency = () => $("currency")?.value || "USD";
  const money = (v) => {
    try { return new Intl.NumberFormat(undefined,{style:"currency",currency:currency(),maximumFractionDigits: currency()==="IDR"||currency()==="JPY"?0:2}).format(v); }
    catch { return `${currency()} ${Number(v||0).toFixed(2)}`; }
  };
  const getVal = id => $(id)?.value ?? "";
  const setVal = (id,v) => { if ($(id) && v !== undefined && v !== null) $(id).value = v; };

  function addItem(data = {}) {
    items.push({sku:data.sku||"",description:data.description||"",qty:data.qty ?? 1,unit:data.unit||"pcs",rate:data.rate ?? 0});
    renderItems();
    renderPreview();
  }
  function renderItems() {
    const host = $("items");
    if (!host) return;
    host.innerHTML = items.map((it,i) => `
      <div class="item-row" data-index="${i}">
        <input aria-label="SKU" data-field="sku" value="${safe(it.sku)}" placeholder="SKU">
        <input aria-label="Description" data-field="description" value="${safe(it.description)}" placeholder="Item or service">
        <input aria-label="Quantity" data-field="qty" type="number" min="0" step="any" value="${safe(it.qty)}">
        <input aria-label="Unit" data-field="unit" value="${safe(it.unit)}" placeholder="pcs">
        <input aria-label="Rate" data-field="rate" type="number" min="0" step="any" value="${safe(it.rate)}">
        <output>${money(num(it.qty)*num(it.rate))}</output>
        <button type="button" class="remove-item" data-remove="${i}" aria-label="Remove item" title="Remove item">×</button>
      </div>`).join("");
  }
  function totals() {
    const subtotal = items.reduce((s,it)=>s+num(it.qty)*num(it.rate),0);
    const discount = Math.min(100,num(getVal("discount")));
    const discountAmount = subtotal*discount/100;
    const taxable = Math.max(0,subtotal-discountAmount);
    const tax = Math.min(100,num(getVal("tax")));
    const taxAmount = taxable*tax/100;
    return {subtotal,discountAmount,taxAmount,total:taxable+taxAmount};
  }
  function collect() {
    const data = {};
    fields.forEach(id => data[id]=getVal(id));
    data.items = items; data.logoData=logoData; data.signatureData=signatureData; data.template=activeTemplate;
    return data;
  }
  function renderPreview() {
    const p = $("invoicePreview");
    if (!p) return;
    const t = totals(), doc = getVal("documentType") || "INVOICE";
    const rows = items.map(it=>`<tr><td>${safe(it.description || "—")}${it.sku?`<small>SKU: ${safe(it.sku)}</small>`:""}</td><td>${safe(it.qty)}</td><td>${safe(it.unit)}</td><td>${money(num(it.rate))}</td><td>${money(num(it.qty)*num(it.rate))}</td></tr>`).join("");
    const logo = logoData ? `<img class="invoice-logo" src="${logoData}" alt="Business logo">` : "";
    p.className = `invoice ${activeTemplate}`;
    p.style.setProperty("--invoice-accent",getVal("accent")||"#2563eb");
    p.innerHTML = `
      <div class="invoice-top"><div>${logo}<h2>${safe(getVal("fromName")||"Your Business")}</h2><div>${safe(getVal("fromAddress")).replace(/\n/g,"<br>")}</div><div>${safe(getVal("fromEmail"))} ${safe(getVal("fromPhone"))}</div></div>
      <div class="invoice-heading"><h1>${safe(doc)}</h1><strong>${safe(getVal("invoiceNo")||"INV-0001")}</strong><div>Issue date: ${safe(getVal("issueDate"))}</div><div>Due date: ${safe(getVal("dueDate"))}</div></div></div>
      <div class="invoice-bill"><strong>BILL TO</strong><div>${safe(getVal("clientName")||"Client name")}</div><div>${safe(getVal("clientEmail"))}</div><div>${safe(getVal("clientAddress")).replace(/\n/g,"<br>")}</div></div>
      <div class="invoice-table-wrap"><table class="invoice-table"><thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Add items to your invoice.</td></tr>'}</tbody></table></div>
      <div class="invoice-summary"><div><span>Subtotal</span><b>${money(t.subtotal)}</b></div><div><span>Discount</span><b>− ${money(t.discountAmount)}</b></div><div><span>Tax / VAT</span><b>${money(t.taxAmount)}</b></div><div class="grand-total"><span>Total</span><b>${money(t.total)}</b></div></div>
      ${getVal("reference")?`<p><strong>Reference:</strong> ${safe(getVal("reference"))}</p>`:""}
      ${getVal("notes")?`<div class="invoice-note"><strong>Notes</strong><p>${safe(getVal("notes")).replace(/\n/g,"<br>")}</p></div>`:""}
      ${getVal("payment")?`<div class="invoice-note"><strong>Payment details</strong><p>${safe(getVal("payment")).replace(/\n/g,"<br>")}</p></div>`:""}
      ${signatureData?`<div class="invoice-signature"><strong>Authorized signature</strong><br><img src="${signatureData}" alt="Signature"></div>`:""}
      <div class="invoice-thanks">Thank you for your business.</div>`;
    updateItemAmounts();
  }
  function updateItemAmounts() {
    document.querySelectorAll("#items .item-row").forEach((row,i)=>{
      const out=row.querySelector("output"); if(out && items[i]) out.textContent=money(num(items[i].qty)*num(items[i].rate));
    });
  }
  let saveTimer;
  function saveDraft() {
    clearTimeout(saveTimer);
    saveTimer=setTimeout(()=>{
      try { localStorage.setItem(STORAGE_KEY,JSON.stringify(collect())); if($("saveState")) $("saveState").textContent="● Auto-saved"; }
      catch(e){ if($("saveState")) $("saveState").textContent="● Storage full"; }
    },250);
  }
  function applyData(data={}) {
    fields.forEach(id=>setVal(id,data[id]));
    items=Array.isArray(data.items)?data.items.map(x=>({...x})): [{qty:1,unit:"pcs",rate:0}];
    logoData=data.logoData||""; signatureData=data.signatureData||""; activeTemplate=data.template||"modern";
    document.querySelectorAll("[data-template]").forEach(b=>b.classList.toggle("active",b.dataset.template===activeTemplate));
    if($("signature")) restoreSignature();
    renderItems(); renderPreview();
  }
  function getHistory(){try{return JSON.parse(localStorage.getItem(HISTORY_KEY)||"[]")}catch{return []}}
  function updateHistorySelect(){
    const sel=$("historySelect"); if(!sel)return;
    const selected=sel.value, history=getHistory();
    sel.innerHTML='<option value="">Select a saved invoice</option>'+history.map(x=>`<option value="${safe(x.id)}">${safe(x.label)}</option>`).join("");
    if(history.some(x=>x.id===selected))sel.value=selected;
  }
  function saveInvoice(){
    const data=collect(), history=getHistory(), id=String(Date.now());
    const label=`${data.invoiceNo||"Invoice"} — ${data.clientName||"New client"} (${data.issueDate||today()})`;
    history.unshift({id,label,data}); localStorage.setItem(HISTORY_KEY,JSON.stringify(history.slice(0,100)));
    updateHistorySelect(); $("historySelect").value=id;
    if($("saveState"))$("saveState").textContent="● Invoice saved";
  }
  function loadSelected(){
    const id=$("historySelect")?.value, entry=getHistory().find(x=>x.id===id);
    if(entry){applyData(entry.data);saveDraft();}
    else alert("Please select a saved invoice first.");
  }
  function exportData(){
    const payload={app:"Swift Invoice Pro",version:1,exportedAt:new Date().toISOString(),draft:collect(),history:getHistory()};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
    const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="swift-invoice-pro-backup.json";a.click();URL.revokeObjectURL(a.href);
  }
  function importData(file){
    const reader=new FileReader();
    reader.onload=()=>{try{const d=JSON.parse(reader.result);if(d.draft)applyData(d.draft);else if(d.items)applyData(d);if(Array.isArray(d.history))localStorage.setItem(HISTORY_KEY,JSON.stringify(d.history));saveDraft();updateHistorySelect();alert("Data imported successfully.");}catch{alert("Could not import this file. Please choose a valid Swift Invoice Pro JSON backup.");}};
    reader.readAsText(file);
  }
  function restoreSignature(){
    const c=$("signature");if(!c)return;
    const ctx=c.getContext("2d");ctx.clearRect(0,0,c.width,c.height);
    if(signatureData){const img=new Image();img.onload=()=>ctx.drawImage(img,0,0,c.width,c.height);img.src=signatureData;}
  }
  function setupSignature(){
    const c=$("signature");if(!c)return;const ctx=c.getContext("2d");
    ctx.lineWidth=2.5;ctx.lineCap="round";ctx.lineJoin="round";ctx.strokeStyle="#172554";
    const pos=e=>{const r=c.getBoundingClientRect();return{x:(e.clientX-r.left)*c.width/r.width,y:(e.clientY-r.top)*c.height/r.height};};
    c.addEventListener("pointerdown",e=>{signatureDrawing=true;c.setPointerCapture(e.pointerId);const p=pos(e);ctx.beginPath();ctx.moveTo(p.x,p.y);});
    c.addEventListener("pointermove",e=>{if(!signatureDrawing)return;const p=pos(e);ctx.lineTo(p.x,p.y);ctx.stroke();});
    const stop=()=>{if(signatureDrawing){signatureDrawing=false;signatureData=c.toDataURL("image/png");renderPreview();saveDraft();}};
    c.addEventListener("pointerup",stop);c.addEventListener("pointercancel",stop);c.addEventListener("pointerleave",stop);
  }
  function bind(){
    fields.forEach(id=>{const el=$(id);if(el){el.addEventListener("input",()=>{renderPreview();saveDraft();});el.addEventListener("change",()=>{renderPreview();saveDraft();});}});
    $("addItem")?.addEventListener("click",()=>{addItem();saveDraft();});
    $("items")?.addEventListener("input",e=>{const row=e.target.closest(".item-row");if(!row)return;const i=Number(row.dataset.index);items[i][e.target.dataset.field]=e.target.type==="number"?e.target.value:e.target.value;renderPreview();saveDraft();});
    $("items")?.addEventListener("click",e=>{const b=e.target.closest("[data-remove]");if(!b)return;items.splice(Number(b.dataset.remove),1);renderItems();renderPreview();saveDraft();});
    document.querySelectorAll("[data-template]").forEach(b=>b.addEventListener("click",()=>{activeTemplate=b.dataset.template;document.querySelectorAll("[data-template]").forEach(x=>x.classList.toggle("active",x===b));renderPreview();saveDraft();}));
    $("newInvoiceBtn")?.addEventListener("click",()=>{if(!confirm("Start a new invoice? Save the current invoice first if you need it."))return;const keep={businessType:getVal("businessType"),currency:getVal("currency"),accent:getVal("accent"),fromName:getVal("fromName"),fromEmail:getVal("fromEmail"),fromAddress:getVal("fromAddress"),fromPhone:getVal("fromPhone")};applyData({...keep,invoiceNo:"INV-"+String(Date.now()).slice(-6),issueDate:today(),dueDate:"",items:[{qty:1,unit:"pcs",rate:0}],template:activeTemplate});saveDraft();});
    $("saveInvoiceBtn")?.addEventListener("click",saveInvoice);
    $("loadInvoiceBtn")?.addEventListener("click",loadSelected);
    $("duplicateInvoiceBtn")?.addEventListener("click",()=>{const id=$("historySelect")?.value,entry=getHistory().find(x=>x.id===id);if(!entry)return alert("Please select an invoice first.");const d={...entry.data,invoiceNo:(entry.data.invoiceNo||"INV")+"-COPY",issueDate:today()};applyData(d);saveDraft();});
    $("deleteInvoiceBtn")?.addEventListener("click",()=>{const id=$("historySelect")?.value;if(!id)return alert("Please select an invoice first.");if(!confirm("Delete this saved invoice?"))return;localStorage.setItem(HISTORY_KEY,JSON.stringify(getHistory().filter(x=>x.id!==id)));updateHistorySelect();});
    $("exportBtn")?.addEventListener("click",exportData);
    $("importFile")?.addEventListener("change",e=>{if(e.target.files[0])importData(e.target.files[0]);e.target.value="";});
    $("logoFile")?.addEventListener("change",e=>{const f=e.target.files[0];if(!f)return;if(!f.type.startsWith("image/"))return alert("Please choose an image file.");if(f.size>2*1024*1024)return alert("Please use an image smaller than 2 MB.");const r=new FileReader();r.onload=()=>{logoData=r.result;renderPreview();saveDraft();};r.readAsDataURL(f);});
    $("clearLogo")?.addEventListener("click",()=>{logoData="";$("logoFile").value="";renderPreview();saveDraft();});
    $("clearSignature")?.addEventListener("click",()=>{signatureData="";const c=$("signature");c?.getContext("2d").clearRect(0,0,c.width,c.height);renderPreview();saveDraft();});
    $("printBtn")?.addEventListener("click",()=>{renderPreview();window.print();});
    $("year")&&( $("year").textContent=new Date().getFullYear());
    $("language")?.addEventListener("change",e=>{document.documentElement.lang=e.target.value;});
  }
  function init(){
    let draft=null;try{draft=JSON.parse(localStorage.getItem(STORAGE_KEY)||"null")}catch{}
    if(draft)applyData(draft);else{setVal("issueDate",today());setVal("currency","USD");items=[{qty:1,unit:"pcs",rate:0}];renderItems();renderPreview();}
    updateHistorySelect();bind();setupSignature();
    if($("saveState"))$("saveState").textContent="● Auto-saved";
  }
  document.addEventListener("DOMContentLoaded",init);
})();