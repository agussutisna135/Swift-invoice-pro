(() => {
"use strict";
const $ = id => document.getElementById(id);
const DRAFT_KEY="swiftInvoiceProDraftV2", HISTORY_KEY="swiftInvoiceProHistoryV2";
const FIELD_IDS=["businessType","documentType","currency","accent","fromName","fromEmail","fromAddress","fromPhone","clientName","clientEmail","clientAddress","invoiceNo","issueDate","dueDate","reference","discount","tax","notes","payment"];
const TEMPLATES=["modern","classic","minimal","bold","receipt","elegant","corporate","emerald","rose","midnight","cobalt","copper","violet","sand","mono"];
const messages={
 en:{confirmNew:"Start a new invoice? Save the current invoice to history first if you need it.",saved:"Invoice saved to history.",imported:"Backup imported successfully.",badImport:"This file is not a valid Swift Invoice Pro backup.",select:"Please select a saved invoice first.",delete:"Delete this saved invoice?",deleted:"Saved invoice deleted.",logo:"Please choose an image file smaller than 2 MB."},
 id:{confirmNew:"Buat faktur baru? Simpan faktur saat ini ke riwayat terlebih dahulu jika masih diperlukan.",saved:"Faktur berhasil disimpan ke riwayat.",imported:"Cadangan berhasil diimpor.",badImport:"File ini bukan cadangan Swift Invoice Pro yang valid.",select:"Silakan pilih faktur dari riwayat terlebih dahulu.",delete:"Hapus faktur tersimpan ini?",deleted:"Faktur berhasil dihapus.",logo:"Pilih gambar dengan ukuran kurang dari 2 MB."},
 es:{confirmNew:"¿Crear una factura nueva? Guarda primero la factura actual si la necesitas.",saved:"Factura guardada.",imported:"Copia de seguridad importada.",badImport:"El archivo de copia de seguridad no es válido.",select:"Selecciona primero una factura guardada.",delete:"¿Eliminar esta factura guardada?",deleted:"Factura eliminada.",logo:"Elige una imagen de menos de 2 MB."},
 fr:{confirmNew:"Créer une nouvelle facture ? Enregistrez d’abord la facture actuelle si nécessaire.",saved:"Facture enregistrée.",imported:"Sauvegarde importée.",badImport:"Fichier de sauvegarde invalide.",select:"Sélectionnez d’abord une facture enregistrée.",delete:"Supprimer cette facture enregistrée ?",deleted:"Facture supprimée.",logo:"Choisissez une image de moins de 2 Mo."},
 de:{confirmNew:"Neue Rechnung erstellen? Speichern Sie die aktuelle Rechnung zuerst, falls Sie sie benötigen.",saved:"Rechnung gespeichert.",imported:"Sicherung importiert.",badImport:"Ungültige Sicherungsdatei.",select:"Bitte zuerst eine gespeicherte Rechnung auswählen.",delete:"Diese gespeicherte Rechnung löschen?",deleted:"Rechnung gelöscht.",logo:"Bitte ein Bild unter 2 MB auswählen."},
 pt:{confirmNew:"Criar uma nova fatura? Salve a fatura atual antes, se precisar dela.",saved:"Fatura salva.",imported:"Backup importado.",badImport:"Arquivo de backup inválido.",select:"Selecione uma fatura salva primeiro.",delete:"Excluir esta fatura salva?",deleted:"Fatura excluída.",logo:"Escolha uma imagem com menos de 2 MB."},
 ar:{confirmNew:"هل تريد إنشاء فاتورة جديدة؟ احفظ الفاتورة الحالية أولاً إذا كنت تحتاج إليها.",saved:"تم حفظ الفاتورة.",imported:"تم استيراد النسخة الاحتياطية.",badImport:"ملف النسخة الاحتياطية غير صالح.",select:"يرجى اختيار فاتورة محفوظة أولاً.",delete:"هل تريد حذف هذه الفاتورة؟",deleted:"تم حذف الفاتورة.",logo:"اختر صورة أصغر من 2 ميجابايت."},
 ja:{confirmNew:"新しい請求書を作成しますか？必要な場合は先に現在の請求書を保存してください。",saved:"請求書を保存しました。",imported:"バックアップを読み込みました。",badImport:"バックアップファイルが無効です。",select:"保存済み請求書を選択してください。",delete:"この請求書を削除しますか？",deleted:"請求書を削除しました。",logo:"2MB未満の画像を選択してください。"},
 zh:{confirmNew:"要创建新发票吗？如需保留当前发票，请先保存。",saved:"发票已保存。",imported:"备份导入成功。",badImport:"备份文件无效。",select:"请先选择已保存的发票。",delete:"确定删除此发票吗？",deleted:"发票已删除。",logo:"请选择小于 2MB 的图片。"},
 "zh-TW":{confirmNew:"要建立新發票嗎？如需保留目前發票，請先儲存。",saved:"發票已儲存。",imported:"備份匯入成功。",badImport:"備份檔案無效。",select:"請先選擇已儲存的發票。",delete:"確定刪除此發票嗎？",deleted:"發票已刪除。",logo:"請選擇小於 2MB 的圖片。"}
};
let items=[],logoData="",signatureData="",activeTemplate="modern",saveTimer=null;
const lang=()=> $("language")?.value||"en";
const msg=k=>(messages[lang()]||messages.en)[k]||messages.en[k];
const val=id=>$(id)?.value??"";
const set=(id,v)=>{if($(id)&&v!==undefined&&v!==null)$(id).value=v};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const n=v=>Math.max(0,Number(v)||0);
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`};
const money=v=>{const c=val("currency")||"USD";try{return new Intl.NumberFormat(lang(),{style:"currency",currency:c,maximumFractionDigits:["IDR","JPY"].includes(c)?0:2}).format(v)}catch{return `${c} ${Number(v||0).toFixed(2)}`}};
function calc(){const subtotal=items.reduce((s,x)=>s+n(x.qty)*n(x.rate),0),discount=Math.min(100,n(val("discount"))),discountAmount=subtotal*discount/100,taxable=subtotal-discountAmount,tax=Math.min(100,n(val("tax"))),taxAmount=taxable*tax/100;return{subtotal,discountAmount,taxAmount,total:taxable+taxAmount}}
function snapshot(){const d={};FIELD_IDS.forEach(id=>d[id]=val(id));return {...d,items,logoData,signatureData,template:activeTemplate}}
function renderItems(){
 const host=$("items");if(!host)return;
 host.innerHTML=items.map((x,i)=>`<div class="item-row" data-index="${i}">
 <input data-field="sku" aria-label="SKU" placeholder="SKU" value="${esc(x.sku)}">
 <input data-field="description" aria-label="Description" placeholder="Description" value="${esc(x.description)}">
 <input data-field="qty" aria-label="Quantity" type="number" min="0" step="any" value="${esc(x.qty)}">
 <input data-field="unit" aria-label="Unit" placeholder="pcs" value="${esc(x.unit)}">
 <input data-field="rate" aria-label="Rate" type="number" min="0" step="any" value="${esc(x.rate)}">
 <span class="amount">${money(n(x.qty)*n(x.rate))}</span>
 <button class="remove" type="button" data-remove="${i}" aria-label="Remove item">×</button></div>`).join("");
}
function renderPreview(){
 const p=$("invoicePreview");if(!p)return;
 const t=calc(),doc=val("documentType")||"INVOICE", logo=logoData?`<img class="logo" src="${logoData}" alt="Business logo">`:"";
 const rows=items.map(x=>`<tr><td>${esc(x.description||"—")}${x.sku?`<br><small>SKU: ${esc(x.sku)}</small>`:""}</td><td>${esc(x.qty)}</td><td>${esc(x.unit)}</td><td>${money(n(x.rate))}</td><td>${money(n(x.qty)*n(x.rate))}</td></tr>`).join("");
 p.className=`invoice ${TEMPLATES.includes(activeTemplate)?activeTemplate:"modern"}`;
 p.style.setProperty("--accent",val("accent")||"#2563eb");
 p.innerHTML=`
 <div class="invoice-header">
  <div class="issuer">${logo}<div class="party">${esc(val("fromName")||"Your Business")}</div><div class="muted">${esc(val("fromAddress"))}</div><div class="muted">${esc(val("fromEmail"))}${val("fromPhone")?" · "+esc(val("fromPhone")):""}</div></div>
  <div class="docmeta"><h1>${esc(doc)}</h1><b>${esc(val("invoiceNo")||"INV-0001")}</b><div class="muted">Issue date: ${esc(val("issueDate"))}</div><div class="muted">Due date: ${esc(val("dueDate"))}</div></div>
 </div>
 <div class="billrow"><div><div class="kicker">BILL TO</div><div class="party">${esc(val("clientName")||"Client name")}</div><div class="muted">${esc(val("clientEmail"))}</div><div class="muted">${esc(val("clientAddress"))}</div></div><div class="reference-block">${val("reference")?`<div class="kicker">REFERENCE / PO</div><div class="party">${esc(val("reference"))}</div>`:""}</div></div>
 <table><thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows||'<tr><td colspan="5">Add items to your invoice.</td></tr>'}</tbody></table>
 <div class="summary"><div class="sumrow"><span>Subtotal</span><b>${money(t.subtotal)}</b></div><div class="sumrow"><span>Discount (${n(val("discount"))}%)</span><b>− ${money(t.discountAmount)}</b></div><div class="sumrow"><span>Tax / VAT (${n(val("tax"))}%)</span><b>${money(t.taxAmount)}</b></div><div class="sumrow grand"><span>Total</span><b>${money(t.total)}</b></div></div>
 ${val("notes")?`<div class="notes"><b>Notes</b><p>${esc(val("notes"))}</p></div>`:""}
 ${val("payment")?`<div class="notes"><b>Payment details</b><p>${esc(val("payment"))}</p></div>`:""}
 ${signatureData?`<div class="sign"><b>Authorized signature</b><img src="${signatureData}" alt="Signature"></div>`:""}
 <div class="invoice-footer">Thank you for your business.</div>`;
}
function saveDraft(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>{try{localStorage.setItem(DRAFT_KEY,JSON.stringify(snapshot()));const s=$("saveState");if(s)s.textContent="● Auto-saved"}catch{const s=$("saveState");if(s)s.textContent="● Storage full"}},220)}
function applyData(d={}){
 FIELD_IDS.forEach(id=>set(id,d[id]));
 items=Array.isArray(d.items)?d.items.map(x=>({sku:x.sku||"",description:x.description||"",qty:x.qty??1,unit:x.unit||"pcs",rate:x.rate??0})):[{sku:"",description:"",qty:1,unit:"pcs",rate:0}];
 logoData=d.logoData||"";signatureData=d.signatureData||"";activeTemplate=TEMPLATES.includes(d.template)?d.template:"modern";
 document.querySelectorAll("[data-template]").forEach(b=>b.classList.toggle("active",b.dataset.template===activeTemplate));
 renderItems();restoreSignature();renderPreview();
}
function history(){try{return JSON.parse(localStorage.getItem(HISTORY_KEY)||"[]")}catch{return []}}
function refreshHistory(selected=""){const s=$("historySelect");if(!s)return;s.innerHTML='<option value="">Select a saved invoice</option>'+history().map(x=>`<option value="${esc(x.id)}">${esc(x.label)}</option>`).join("");if(selected)s.value=selected}
function saveInvoice(){const d=snapshot(),id=String(Date.now()),label=`${d.invoiceNo||"Invoice"} — ${d.clientName||"New client"} (${d.issueDate||today()})`;const h=history();h.unshift({id,label,data:d});try{localStorage.setItem(HISTORY_KEY,JSON.stringify(h.slice(0,100)));refreshHistory(id);alert(msg("saved"))}catch{alert("Could not save. Browser storage may be full.")}}
function selected(){const id=val("historySelect");return history().find(x=>x.id===id)}
function exportBackup(){const data={app:"Swift Invoice Pro",version:2,exportedAt:new Date().toISOString(),draft:snapshot(),history:history()};const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="swift-invoice-pro-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function importBackup(file){const r=new FileReader();r.onload=()=>{try{const d=JSON.parse(r.result);if(d.app!=="Swift Invoice Pro"&&!d.draft)throw Error();if(d.draft)applyData(d.draft);else applyData(d);if(Array.isArray(d.history))localStorage.setItem(HISTORY_KEY,JSON.stringify(d.history));saveDraft();refreshHistory();alert(msg("imported"))}catch{alert(msg("badImport"))}};r.readAsText(file)}
function restoreSignature(){const c=$("signature");if(!c)return;const ctx=c.getContext("2d");ctx.clearRect(0,0,c.width,c.height);if(signatureData){const im=new Image();im.onload=()=>ctx.drawImage(im,0,0,c.width,c.height);im.src=signatureData}}
function setupSignature(){const c=$("signature");if(!c)return;const ctx=c.getContext("2d");ctx.lineWidth=2.4;ctx.lineCap="round";ctx.strokeStyle="#172554";let drawing=false;const point=e=>{const r=c.getBoundingClientRect();return{x:(e.clientX-r.left)*c.width/r.width,y:(e.clientY-r.top)*c.height/r.height}};c.addEventListener("pointerdown",e=>{drawing=true;c.setPointerCapture(e.pointerId);const p=point(e);ctx.beginPath();ctx.moveTo(p.x,p.y)});c.addEventListener("pointermove",e=>{if(!drawing)return;const p=point(e);ctx.lineTo(p.x,p.y);ctx.stroke()});const stop=()=>{if(!drawing)return;drawing=false;signatureData=c.toDataURL("image/png");renderPreview();saveDraft()};c.addEventListener("pointerup",stop);c.addEventListener("pointercancel",stop)}
function bind(){
 FIELD_IDS.forEach(id=>{const el=$(id);if(el){el.addEventListener("input",()=>{renderPreview();saveDraft()});el.addEventListener("change",()=>{renderPreview();saveDraft()})}});
 $("addItem")?.addEventListener("click",()=>{items.push({sku:"",description:"",qty:1,unit:"pcs",rate:0});renderItems();renderPreview();saveDraft()});
 $("items")?.addEventListener("input",e=>{const row=e.target.closest(".item-row");if(!row)return;const i=Number(row.dataset.index),key=e.target.dataset.field;if(!items[i]||!key)return;items[i][key]=e.target.value;const amount=row.querySelector(".amount");if(amount)amount.textContent=money(n(items[i].qty)*n(items[i].rate));renderPreview();saveDraft()});
 $("items")?.addEventListener("click",e=>{const b=e.target.closest("[data-remove]");if(!b)return;items.splice(Number(b.dataset.remove),1);renderItems();renderPreview();saveDraft()});
 document.querySelectorAll("[data-template]").forEach(b=>b.addEventListener("click",()=>{activeTemplate=b.dataset.template;document.querySelectorAll("[data-template]").forEach(x=>x.classList.toggle("active",x===b));renderPreview();saveDraft()}));
 $("newInvoiceBtn")?.addEventListener("click",()=>{if(!confirm(msg("confirmNew")))return;const keep={businessType:val("businessType"),currency:val("currency"),accent:val("accent"),fromName:val("fromName"),fromEmail:val("fromEmail"),fromAddress:val("fromAddress"),fromPhone:val("fromPhone")};applyData({...keep,documentType:"INVOICE",invoiceNo:"INV-"+Date.now().toString().slice(-6),issueDate:today(),dueDate:"",reference:"",discount:0,tax:0,notes:"",payment:"",items:[{sku:"",description:"",qty:1,unit:"pcs",rate:0}],template:activeTemplate});saveDraft()});
 $("saveInvoiceBtn")?.addEventListener("click",saveInvoice);
 $("loadInvoiceBtn")?.addEventListener("click",()=>{const x=selected();if(!x)return alert(msg("select"));applyData(x.data);saveDraft()});
 $("duplicateInvoiceBtn")?.addEventListener("click",()=>{const x=selected();if(!x)return alert(msg("select"));const d={...x.data,invoiceNo:(x.data.invoiceNo||"INV")+"-COPY",issueDate:today()};applyData(d);saveDraft()});
 $("deleteInvoiceBtn")?.addEventListener("click",()=>{const x=selected();if(!x)return alert(msg("select"));if(!confirm(msg("delete")))return;localStorage.setItem(HISTORY_KEY,JSON.stringify(history().filter(y=>y.id!==x.id)));refreshHistory();alert(msg("deleted"))});
 $("exportBtn")?.addEventListener("click",exportBackup);
 $("importFile")?.addEventListener("change",e=>{if(e.target.files?.[0])importBackup(e.target.files[0]);e.target.value=""});
 $("logoFile")?.addEventListener("change",e=>{const f=e.target.files?.[0];if(!f)return;if(!f.type.startsWith("image/")||f.size>2*1024*1024){alert(msg("logo"));e.target.value="";return}const r=new FileReader();r.onload=()=>{logoData=r.result;renderPreview();saveDraft()};r.readAsDataURL(f)});
 $("clearLogo")?.addEventListener("click",()=>{logoData="";if($("logoFile"))$("logoFile").value="";renderPreview();saveDraft()});
 $("clearSignature")?.addEventListener("click",()=>{signatureData="";const c=$("signature");c?.getContext("2d").clearRect(0,0,c.width,c.height);renderPreview();saveDraft()});
 $("printBtn")?.addEventListener("click",()=>{renderPreview();window.print()});
 $("year")&&($("year").textContent=new Date().getFullYear());
}
function init(){let d=null;try{d=JSON.parse(localStorage.getItem(DRAFT_KEY)||"null")}catch{}if(d)applyData(d);else{set("issueDate",today());set("currency","USD");items=[{sku:"",description:"",qty:1,unit:"pcs",rate:0}];renderItems();renderPreview()}refreshHistory();bind();setupSignature()}
document.addEventListener("DOMContentLoaded",init);
})();