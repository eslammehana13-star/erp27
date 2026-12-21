// تعويض العروض: مخزون التاجر قبل العرض ← اللي اتباع خلال العرض ← التعويض = الفرق × الكمية، بسقف مخزون بداية العرض
import { esc, fmtNum, getAll, STORAGE_KEYS, getSetting, setSetting, getPromos, getSelloutEffective, getTradeDealers, isTradeDealer } from './erp-data-layer.js?v=rz2';

const money = (n) => fmtNum(Number(n) || 0, { mode: 'fixed2' });
const day = (v) => String(v || '').slice(0, 10);

const key = (promoId) => `promoOpening:${promoId}`;
const approvedKey = (promoId) => `promoCompApproved:${promoId}`;

export function openingOf(promoId, customerId) {
  const m = getSetting(key(promoId), {}) || {};
  const v = m[customerId];
  return v === undefined || v === null || v === '' ? null : Number(v);
}
export function setOpening(promoId, customerId, qty) {
  const m = { ...(getSetting(key(promoId), {}) || {}) };
  const n = qty === '' || qty === null || qty === undefined ? '' : Math.max(0, Math.floor(Number(qty) || 0));
  if (n === '') delete m[customerId]; else m[customerId] = n;
  setSetting(key(promoId), m);
}
export function approvedOf(promoId) { return getSetting(approvedKey(promoId), null); }
export function approveComp(promoId, payload) { setSetting(approvedKey(promoId), payload); }

/**
 * الكمية اللي التاجر باعها من صنف العرض خلال فترة العرض (سيل أوت — مبيعاته هو للمستهلك).
 * التعويض عن بضاعة اشتراها بالسعر القديم وباعها بسعر العرض، فالمصدر هو سيل أوت التاجر مش تسليماتنا له.
 * لو مفيش سيل أوت مسجّل للفترة، بيرجّع خريطة فاضية والشاشة بتقول إن التعويض محتاج ملف السيل أوت.
 */
export function soldDuring(promo) {
  const from = day(promo.from);
  if (!from) return new Map(); // عرض من غير تاريخ بداية ميتحسبش — مش كل التاريخ
  const to = day(promo.to) || '9999-12-31';
  const sku = String(promo.sku || '').trim().toLowerCase();
  const custByCode = new Map(getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => c.code).map((c) => [String(c.code).trim().toLowerCase(), c.id]));
  const byCustomer = new Map();
  getSelloutEffective().forEach((o) => {
    if (!o || String(o.sku || '').trim().toLowerCase() !== sku) return;
    const d = day(o.date);
    if (!d || d < from || d > to) return;
    const cid = custByCode.get(String(o.cc || '').trim().toLowerCase());
    if (!cid) return;
    byCustomer.set(cid, (byCustomer.get(cid) || 0) + (Number(o.qty) || 0));
  });
  return byCustomer;
}

/** صفوف التعويض: تاجر ← مخزون البداية، اللي اتباع، الفرق، التعويض (بسقف البداية) */
export function compRows(promoId) {
  const promo = getPromos().find((p) => p.id === promoId);
  if (!promo) return null;
  const product = getAll(STORAGE_KEYS.PRODUCTS).find((p) => (p.sku || '').toLowerCase() === String(promo.sku || '').toLowerCase());
  const pid = product ? product.id : '';
  const p = pid ? { ...promo, productId: pid } : promo;
  const sold = p.productId ? soldDuring(p) : new Map();
  const diff = Math.max(0, (Number(promo.rrp) || 0) - (Number(promo.promo) || 0));
  const trade = getTradeDealers();
  const customers = getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => !c.deleted && (trade.size ? trade.has(String(c.code || '').trim()) : true));
  const rows = customers.map((c) => {
    const opening = openingOf(promoId, c.id);
    const s = sold.get(c.id) || 0;
    const capped = opening === null ? null : Math.min(s, opening);
    return { customerId: c.id, name: c.name, code: c.code || '', opening, sold: s, capped, diff, comp: capped === null ? null : capped * diff };
  }).sort((a, b) => (b.comp || 0) - (a.comp || 0) || String(a.name).localeCompare(String(b.name), 'ar'));
  const totals = {
    sold: rows.reduce((x, r) => x + r.sold, 0),
    comp: rows.reduce((x, r) => x + (r.comp || 0), 0),
    missing: rows.filter((r) => r.opening === null).length,
    dealers: rows.filter((r) => r.comp).length,
  };
  return { promo, product, diff, rows, totals, approved: approvedOf(promoId) };
}

/** رسم التاب جوه صفحة العروض */
export function renderComp(box, selectEl, infoEl, promoId) {
  if (!box) return;
  const promos = getPromos();
  if (selectEl) {
    const cur = promoId || selectEl.value || (promos[0] && promos[0].id) || '';
    selectEl.innerHTML = promos.length
      ? promos.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.sku)} — ${esc(day(p.from))}${p.to ? ' → ' + esc(day(p.to)) : ''} (${money(p.promo)} بدل ${money(p.rrp)})</option>`).join('')
      : '<option value="">مفيش عروض مسجلة</option>';
    promoId = selectEl.value || cur;
  }
  const data = compRows(promoId);
  if (!data) { box.innerHTML = '<p class="muted">مفيش عرض مختار.</p>'; return; }
  const { promo, diff, rows, totals, approved } = data;
  if (infoEl) infoEl.textContent = `فرق السعر ${money(diff)} ج.م للقطعة · ${promo.to ? 'العرض من ' + day(promo.from) + ' لـ ' + day(promo.to) : 'العرض مفتوح من ' + day(promo.from)}`;
  const locked = !!approved;
  const body = rows.map((r) => `<tr>
      <td>${esc(r.name)}</td>
      <td dir="ltr" style="text-align:right;">${esc(r.code)}</td>
      <td><input type="number" min="0" step="1" value="${r.opening === null ? '' : r.opening}" data-cp-open="${esc(r.customerId)}" ${locked ? 'disabled' : ''} style="width:80px;${r.opening === null ? 'border-color:#C0392B;' : ''}"></td>
      <td class="num">${r.sold}</td>
      <td class="num">${r.opening === null ? '<span class="muted">—</span>' : r.capped}</td>
      <td class="num"><b>${r.comp === null ? '<span class="muted">—</span>' : money(r.comp)}</b></td>
    </tr>`).join('');
  box.innerHTML = `
    <div style="overflow-x:auto;"><table><thead><tr><th>التاجر</th><th>الكود</th><th>مخزون قبل العرض</th><th>اتباع من التاجر خلال العرض</th><th>المحتسب</th><th>التعويض</th></tr></thead><tbody>${body || '<tr><td colspan="6" class="muted">مفيش تجار</td></tr>'}</tbody>
      <tfoot><tr><td colspan="3"><b>الإجمالي (${totals.dealers} تاجر)</b></td><td class="num"><b>${totals.sold}</b></td><td></td><td class="num"><b>${money(totals.comp)}</b></td></tr></tfoot></table></div>
    ${totals.missing ? `<p class="muted" style="font-size:12.5px;">${totals.missing} تاجر لسه مخزونه قبل العرض مش مسجّل — التعويض بتاعه مش محسوب.</p>` : ''}
    <div class="row" style="margin-top:8px;">
      <button type="button" id="cpApprove" ${locked ? 'disabled' : ''}>اعتماد التعويض</button>
      ${locked ? `<span class="muted">معتمد في ${esc(String(approved.at || '').slice(0, 16).replace('T', ' '))} بإجمالي ${money(approved.total)}</span>` : `<span class="muted">الاعتماد بيقفل الأرقام للسجل.</span>`}
    </div>`;
  box.querySelectorAll('[data-cp-open]').forEach((inp) => {
    inp.addEventListener('change', () => { setOpening(promo.id, inp.dataset.cpOpen, inp.value); renderComp(box, selectEl, infoEl, promo.id); });
  });
  const ap = box.querySelector('#cpApprove');
  if (ap) ap.addEventListener('click', () => {
    if (totals.missing && !confirm(`فيه ${totals.missing} تاجر مخزونه مش مسجّل. تعتمد كده برضه؟`)) return;
    approveComp(promo.id, { at: new Date().toISOString(), total: totals.comp, dealers: totals.dealers, sold: totals.sold, rows: rows.map((r) => ({ customerId: r.customerId, name: r.name, opening: r.opening, sold: r.sold, comp: r.comp })) });
    renderComp(box, selectEl, infoEl, promo.id);
  });
}
