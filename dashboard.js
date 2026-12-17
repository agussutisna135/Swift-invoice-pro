(() => {
  const $ = (id) => document.getElementById(id);
  let loadedInvoices = [];
  let searchTimer = null;

  function setTab(tabName) {
    const valid = ['invoices', 'profile', 'billing'].includes(tabName) ? tabName : 'invoices';
    document.querySelectorAll('[data-dash-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dashTab === valid);
    });
    document.querySelectorAll('[data-dash-panel]').forEach((panel) => {
      panel.style.display = panel.dataset.dashPanel === valid ? 'block' : 'none';
    });
    if (valid === 'billing') loadTransactions();
  }

  function renderUserSummary(user) {
    const gate = $('dashGate');
    const app = $('dashApp');
    if (!user) {
      gate.style.display = 'block';
      app.style.display = 'none';
      return;
    }
    gate.style.display = 'none';
    app.style.display = 'block';

    $('dashHeading').textContent = `Halo, ${user.displayName || user.email.split('@')[0]}`;
    $('dashSub').textContent = `Akun ${user.email} · Sinkronisasi cloud aktif.`;

    const isPrem = Boolean(user.entitlement?.active);
    const planLabel = isPrem
      ? (user.entitlement.plan === 'yearly' ? 'Pro Yearly' : 'Pro Monthly')
      : 'Free';
    $('kpiQuota').textContent = `${user.invoiceCount || 0} / ${user.cloudLimit || 10} terpakai`;
    $('kpiPlan').textContent = planLabel;
    $('kpiPlanSub').textContent = isPrem && user.entitlement.expiresAt
      ? `Aktif s/d ${window.SwiftUI.formatDate(user.entitlement.expiresAt)}`
      : '5 template Gratis';
    const upBtn = $('dashUpgradeBtn');
    if (upBtn) upBtn.textContent = isPrem ? 'Kelola Langganan' : 'Upgrade ke Pro';

    // Fill profile form
    $('profDisplayName').value = user.displayName || '';
    $('profBusinessName').value = user.businessName || '';
    $('profBusinessEmail').value = user.businessEmail || '';
    $('profBusinessPhone').value = user.businessPhone || '';
    $('profBusinessAddress').value = user.businessAddress || '';
    $('profCurrency').value = user.defaultCurrency || 'USD';
    $('profTax').value = user.defaultTax ?? 0;
    $('profPrefix').value = user.invoicePrefix || 'INV-';
    $('profNextNo').value = user.nextInvoiceNumber || 1;

    // Billing metadata
    const meta = $('billingMeta');
    meta.innerHTML = '';
    const ent = user.entitlement || {};
    const rows = [
      ['Status', isPrem ? 'Aktif (Terverifikasi Server)' : (ent.status || 'FREE')],
      ['Paket', planLabel],
      ['Kuota Invoice Cloud', `${user.invoiceCount || 0} / ${user.cloudLimit || 10}`],
      ['Akses Template', isPrem ? '25 template (5 Gratis + 20 Premium)' : '5 template Gratis'],
      ['Berlaku Hingga', ent.expiresAt ? window.SwiftUI.formatDate(ent.expiresAt) : '—'],
      ['Referensi', ent.reference || '—'],
      ['Tagihan Terakhir', ent.billedAmount ? `${ent.billedCurrency || ''} ${ent.billedAmount}`.trim() : '—'],
    ];
    rows.forEach(([label, val]) => {
      const row = document.createElement('div');
      row.className = 'saas-meta-row';
      const s = document.createElement('span');
      s.textContent = label;
      const st = document.createElement('strong');
      st.textContent = String(val);
      row.append(s, st);
      meta.appendChild(row);
    });
  }

  function renderInvoices(list) {
    loadedInvoices = Array.isArray(list) ? list : [];
    const tbody = $('invBody');
    const empty = $('invEmpty');
    tbody.innerHTML = '';

    const paidCount = loadedInvoices.filter((i) => i.status === 'paid').length;
    const pendingCount = loadedInvoices.filter((i) => i.status === 'sent' || i.status === 'overdue').length;
    $('kpiTotal').textContent = String(loadedInvoices.length);
    $('kpiPaid').textContent = String(paidCount);
    $('kpiPending').textContent = String(pendingCount);

    empty.style.display = loadedInvoices.length ? 'none' : 'block';

    loadedInvoices.forEach((inv) => {
      const tr = document.createElement('tr');

      const tdNo = document.createElement('td');
      const strong = document.createElement('strong');
      strong.textContent = inv.invoice_no || 'Tanpa Nomor';
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:11px;color:#64748b';
      sub.textContent = inv.doc_type || 'INVOICE';
      tdNo.append(strong, sub);

      const tdClient = document.createElement('td');
      tdClient.textContent = inv.client_name || '—';

      const tdIssue = document.createElement('td');
      tdIssue.textContent = window.SwiftUI.formatDate(inv.issue_date);

      const tdDue = document.createElement('td');
      tdDue.textContent = window.SwiftUI.formatDate(inv.due_date);

      const tdTotal = document.createElement('td');
      tdTotal.className = 'num';
      tdTotal.textContent = window.SwiftUI.formatMoney(inv.total, inv.currency);

      const tdStatus = document.createElement('td');
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `Status ${inv.invoice_no || ''}`);
      sel.style.cssText = 'padding:5px 8px;border-radius:6px;border:1px solid #cbd5e1;font-size:12px;background:#fff';
      ['draft', 'sent', 'paid', 'overdue'].forEach((st) => {
        const opt = document.createElement('option');
        opt.value = st;
        opt.textContent = st.toUpperCase();
        opt.selected = inv.status === st;
        sel.appendChild(opt);
      });
      sel.addEventListener('change', async () => {
        const nextStatus = sel.value;
        try {
          await window.SwiftAPI.request(`/api/invoices/${encodeURIComponent(inv.id)}/status`, {
            method: 'PATCH',
            body: { status: nextStatus },
          });
          inv.status = nextStatus;
          renderInvoices(loadedInvoices);
          window.SwiftUI.toast('Status invoice diperbarui.', 'success');
        } catch (err) {
          sel.value = inv.status;
          window.SwiftUI.toast(err.message, 'error');
        }
      });
      tdStatus.appendChild(sel);

      const tdAct = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'actions';

      const openLink = document.createElement('a');
      openLink.href = `index.html?invoice=${encodeURIComponent(inv.id)}`;
      openLink.className = 'saas-btn saas-btn-outline saas-btn-sm';
      openLink.textContent = 'Buka';

      const dupLink = document.createElement('a');
      dupLink.href = `index.html?duplicate=${encodeURIComponent(inv.id)}`;
      dupLink.className = 'saas-btn saas-btn-ghost saas-btn-sm';
      dupLink.textContent = 'Duplikasi';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'saas-btn saas-btn-danger saas-btn-sm';
      delBtn.textContent = 'Hapus';
      delBtn.addEventListener('click', async () => {
        if (!await window.SwiftUI.confirm(`Hapus invoice ${inv.invoice_no || ''}?`, 'Hapus', true)) return;
        try {
          await window.SwiftAPI.request(`/api/invoices/${encodeURIComponent(inv.id)}`, { method: 'DELETE' });
          window.SwiftUI.toast('Invoice dihapus.', 'success');
          await window.SwiftAuth.refresh();
          await loadInvoices();
        } catch (err) {
          window.SwiftUI.toast(err.message, 'error');
        }
      });

      wrap.append(openLink, dupLink, delBtn);
      tdAct.appendChild(wrap);

      tr.append(tdNo, tdClient, tdIssue, tdDue, tdTotal, tdStatus, tdAct);
      tbody.appendChild(tr);
    });
  }

  async function loadInvoices() {
    if (!window.SwiftAuth.getUser()) return;
    const qs = new URLSearchParams();
    const q = ($('invSearch')?.value || '').trim();
    const st = ($('invStatusFilter')?.value || '').trim();
    if (q) qs.set('q', q);
    if (st) qs.set('status', st);
    try {
      const res = await window.SwiftAPI.request(`/api/invoices${qs.toString() ? `?${qs.toString()}` : ''}`);
      renderInvoices(res.invoices || []);
    } catch (err) {
      window.SwiftUI.toast(err.message || 'Gagal memuat invoice.', 'error');
    }
  }

  async function loadTransactions() {
    if (!window.SwiftAuth.getUser()) return;
    try {
      const res = await window.SwiftAPI.request('/api/transactions/me');
      const rows = Array.isArray(res.transactions) ? res.transactions : [];
      const tbody = $('txBody');
      const empty = $('txEmpty');
      tbody.innerHTML = '';
      empty.style.display = rows.length ? 'none' : 'block';
      rows.forEach((tx) => {
        const tr = document.createElement('tr');
        [
          window.SwiftUI.formatDate(tx.created_at),
          tx.reference_id,
          tx.plan || '—',
          tx.event_type || '—',
          `${tx.currency || ''} ${tx.amount || '0'}`.trim(),
        ].forEach((val, idx) => {
          const td = document.createElement('td');
          if (idx === 4) td.className = 'num';
          td.textContent = val;
          tr.appendChild(td);
        });
        const tdSt = document.createElement('td');
        const tag = document.createElement('span');
        tag.className = `saas-tag saas-tag-${String(tx.status || 'info').toLowerCase()}`;
        tag.textContent = tx.status || 'INFO';
        tdSt.appendChild(tag);
        tr.appendChild(tdSt);
        tbody.appendChild(tr);
      });
    } catch (err) {
      window.SwiftUI.toast(err.message || 'Gagal memuat transaksi.', 'error');
    }
  }

  function csvCell(value) {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    if (!loadedInvoices.length) {
      window.SwiftUI.toast('Tidak ada invoice untuk diekspor.', 'warning');
      return;
    }
    const header = ['Invoice No', 'Type', 'Client', 'Client Email', 'Issue Date', 'Due Date', 'Currency', 'Subtotal', 'Discount', 'Tax', 'Total', 'Status', 'Template'];
    const lines = [header.map(csvCell).join(',')];
    loadedInvoices.forEach((i) => {
      lines.push([
        i.invoice_no, i.doc_type, i.client_name, i.client_email, i.issue_date, i.due_date,
        i.currency, i.subtotal, i.discount_amount, i.tax_amount, i.total, i.status, i.template,
      ].map(csvCell).join(','));
    });
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `swift-invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    $('dashLoginBtn')?.addEventListener('click', () => window.SwiftAuth.openModal('login'));
    $('dashRegisterBtn')?.addEventListener('click', () => window.SwiftAuth.openModal('register'));

    document.querySelectorAll('[data-dash-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.dashTab));
    });

    $('invSearch')?.addEventListener('input', () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(loadInvoices, 240);
    });
    $('invStatusFilter')?.addEventListener('change', loadInvoices);
    $('refreshInvBtn')?.addEventListener('click', loadInvoices);
    $('exportCsvBtn')?.addEventListener('click', exportCsv);

    $('profileForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.SwiftAPI.request('/api/auth/profile', {
          method: 'PATCH',
          body: {
            displayName: $('profDisplayName').value.trim(),
            businessName: $('profBusinessName').value.trim(),
            businessEmail: $('profBusinessEmail').value.trim(),
            businessPhone: $('profBusinessPhone').value.trim(),
            businessAddress: $('profBusinessAddress').value.trim(),
            defaultCurrency: $('profCurrency').value.trim().toUpperCase() || 'USD',
            defaultTax: Number($('profTax').value || 0),
            invoicePrefix: $('profPrefix').value.trim() || 'INV-',
            nextInvoiceNumber: Number($('profNextNo').value || 1),
          },
        });
        await window.SwiftAuth.refresh();
        window.SwiftUI.toast('Profil bisnis berhasil disimpan.', 'success');
      } catch (err) {
        window.SwiftUI.toast(err.message || 'Gagal menyimpan profil.', 'error');
      }
    });

    $('passwordForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.SwiftAPI.request('/api/auth/change-password', {
          method: 'POST',
          body: {
            currentPassword: $('curPass').value,
            newPassword: $('newPass').value,
          },
        });
        $('curPass').value = '';
        $('newPass').value = '';
        window.SwiftUI.toast('Password berhasil diperbarui.', 'success');
      } catch (err) {
        window.SwiftUI.toast(err.message || 'Gagal mengubah password.', 'error');
      }
    });

    window.SwiftAuth.onChange((user) => {
      renderUserSummary(user);
      if (user) loadInvoices();
    });

    const { user } = await window.SwiftAuth.ready();
    renderUserSummary(user);
    if (user) {
      await loadInvoices();
      const hash = (window.location.hash || '').replace('#', '').toLowerCase();
      if (hash === 'profile' || hash === 'billing') setTab(hash);
    }
  });
})();
