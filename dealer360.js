import { esc, localDay, getDealer360, getDealerSellThrough } from './erp-data-layer.js?v=fu28';
import { getDealer360Extra } from './dealer360-data.js';
const MON = ['يناير','فبراير','مارس','إبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const n = (v) => Math.round(v || 0).toLocaleString('en-US');
const g = (c, p) => (p > 0 ? Math.round(((c - p) / p) * 1000) / 10 : null);
const badge = (v) => (v === null ? '<span class="muted">جديد/—</span>' : `<b style="color:var(${v >= 0 ? '--ok,#1F7A4D' : '--danger'})">${v >= 0 ? '▲' : '▼'} ${Math.abs(v)}%</b>`);
const kpi = (l, v, s = '') => `<div class="kpi"><div class="label">${l}</div><div class="value">${v}</div>${s ? `<div class="label">${s}</div>` : ''}</div>`;
const ST = { unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', release: 'Release', delivered: 'Delivered' };
 
export function renderDealer360(el, customerId, year, { vat = 14, cmpYear = null } = {}) {
  if (!customerId) { el.innerHTML = '<p class="muted">اختار تاجر.</p>'; return; }
  const d = getDealer360(customerId, year, { vatRate: vat, cmpYear }), basis = vat ? `صافي بدون ضريبة (÷${1 + vat / 100})` : 'شامل الضريبة', w = d.whiteSpace, t = d.target, s = d.supply;
  const x = getDealer360Extra(customerId, year, { vatRate: vat });
  const tbl = (head, rows) => `<div style="overflow-x:auto"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
  const E = extraParts(x, vat, tbl, year);
  el.innerHTML = `
  <p class="muted">القيم ${basis} بعد خصم التاجر، المسلَّم بتاريخ التسليم. لاحظ: المحقق والـ Slabs صافية. الرصيد والفواتير شامل الضريبة.</p>
  <div class="kpis">
    ${kpi(`مبيعات ${year}`, n(d.total), `${badge(g(d.ytdCur, d.ytdPrev))} عن نفس الفترة ${d.cmpYear}`)}
    ${kpi('آخر شراء', d.lastDate || '—', d.daysSince === null ? '' : `من ${d.daysSince} يوم`)}
    ${kpi('عدد الفواتير', d.orders, `متوسط الفاتورة ${n(d.avgOrder)}`)}
    ${kpi('White Space', `${w.bought.length}/${w.total}`, w.need ? `ناقصه ${w.need} فاميلي للـ KPI` : '<i class="ic" data-ic="check"></i> حقق الـ KPI')}
    ${kpi('التارجت', t.has ? (t.focus ? esc(t.focus.name) : 'كله اتحقق') : '—', t.has && t.focus ? (t.focus.reached ? '<i class="ic" data-ic="check"></i> اتحقق' : `الباقي ${n(t.focus.remaining)}${t.behindSlab1 ? ' <i class="ic" data-ic="warn"></i> متأخر عن Slab 1' : ''}`) : 'مفيش تارجت')}
  </div>
  ${E.kpis}${E.alerts}
  <h3><i class="ic" data-ic="calendar"></i> شهرياً</h3>${tbl(['الشهر', d.year, d.cmpYear, 'النمو'], MON.map((m, i) => `<tr><td>${m}</td><td>${i < d.lastMonth || d.curM[i] ? n(d.curM[i]) : '-'}</td><td>${n(d.prevM[i])}</td><td>${i < d.lastMonth ? badge(g(d.curM[i], d.prevM[i])) : ''}</td></tr>`))}
  <h3><i class="ic" data-ic="box"></i> الفاميلي</h3>${tbl(['الفاميلي', d.year, d.cmpYear, 'النمو', '% من مبيعاته'], d.families.map((f) => `<tr><td>${esc(f.name)}</td><td>${n(f.cur)}</td><td>${n(f.prev)}</td><td>${badge(g(f.cur, f.prev))}</td><td>${d.total ? Math.round((f.cur / d.total) * 100) : 0}%</td></tr>`))}
  <h3><i class="ic" data-ic="cart"></i> أعلى أصناف</h3>${tbl(['الصنف', 'الكمية', d.year, d.cmpYear], d.products.map((p) => `<tr><td dir="ltr">${esc(p.name)}</td><td>${p.qty}</td><td>${n(p.cur)}</td><td>${n(p.prev)}</td></tr>`))}
  <h3><i class="ic" data-ic="target"></i> فرص White Space</h3>${w.missing.length ? tbl(['فاميلي لسه مشتراهاش', 'الأكتر مبيعاً عند باقي التجار'], w.missing.map((m) => `<tr><td>${esc(m.name)}</td><td dir="ltr">${m.suggest.map(esc).join('، ') || '-'}</td></tr>`)) : '<p class="muted">اشترى من كل الفاميلي.</p>'}
  ${E.target}${E.account}
  <h3><i class="ic" data-ic="store"></i> مخزونه عنده</h3><p class="muted">${d.stock.items ? `${d.stock.items} صنف مسجّل، ${d.stock.units} قطعة، آخر عدّ ${d.stock.lastDate ? localDay(d.stock.lastDate) : '-'}. ${d.stock.zero.length ? `<b>فرصة بيع (رصيد صفر):</b> <span dir="ltr">${d.stock.zero.slice(0, 15).map(esc).join('، ')}</span>` : 'مفيش صفر.'}` : 'لسه معملتش عدّ.'} <a href="dealer-stock.html">افتح صفحة مخزون التجار</a></p>
  <h3> الإمداد (${d.year})</h3>${s ? `<p class="muted">مطلوب ${n(s.requested)} · اتسلّم ${n(s.delivered)} (${s.fillRate === null ? '-' : s.fillRate + '%'}) · مفتوح ${n(s.open)} · مؤجَّل ${n(s.deferred)}${t.focus && !t.focus.reached ? ` · المفتوح+المؤجَّل (صافي) ${n(s.netPending)} ${s.closesGap ? ' يسد باقي ' + esc(t.focus.name) : 'مش كفاية لباقي ' + esc(t.focus.name)}` : ''}</p>` : '<p class="muted">مفيش طلبيات.</p>'}` + sellOutHtml(customerId, d.year, tbl) + E.invoices;
}
 
function extraParts(x, vat, tbl, year) {
  const none = { kpis: '', alerts: '', target: '', account: '', invoices: '' };
  if (!x) return none;
  const nc = x.notCounted, late = x.lateChecks.length, cc = x.cookerOpen, ccLate = cc.filter((o) => o.lateDays > 0);
  const kpis = `<div class="kpis">
    ${kpi('رصيد العميل (شامل الضريبة)', `<span style="color:var(${x.balance > 0 ? '--danger' : '--ok,#1F7A4D'})">${n(x.balance)}</span>`, x.payType === 'cash' ? 'عميل كاش' : x.creditLimit > 0 ? `ائتمان — الحد ${n(x.creditLimit)}${x.overLimit ? '  تعدّاه' : ''}` : 'ائتمان — من غير حد')}
    ${kpi(`غير مسلَّم${vat ? ' (صافي)' : ''}`, n(nc.total), `Unconfirmed ${n(nc.unconfirmed)} · Confirmed ${n(nc.confirmed)} · Release ${n(nc.release)}`)}
    ${kpi('شيكات مفتوحة', x.openChecks.length, late ? `<i class="ic" data-ic="warn"></i> ${late} متأخر عن مدة التحصيل` : 'مفيش متأخر')}
    ${kpi('ائتمان بوتاجاز مفتوح', cc.length, ccLate.length ? `<i class="ic" data-ic="warn"></i> ${ccLate.length} متأخر عن السداد` : cc.length ? 'جوه المدة' : '')}
  </div>`;
  const al = [];
  if (x.overLimit) al.push(`<i class="ic" data-ic="ban"></i> الرصيد ${n(x.balance)} تعدّى الحد الائتماني ${n(x.creditLimit)}`);
  x.lateChecks.forEach((k) => al.push(`⏰ شيك ${esc(k.checkNumber || '-')} بمبلغ ${n(k.amount)} متأخر ${k.lateDays} يوم`));
  ccLate.forEach((o) => al.push(`<i class="ic" data-ic="fire"></i> ائتمان بوتاجاز فاتورة #${esc(o.invoiceNo || '-')} بمبلغ ${n(o.total)} متأخر ${o.lateDays} يوم`));
  if (x.mismatch.length) al.push(`<i class="ic" data-ic="warn"></i> ${x.mismatch.length} طلبية حالتها مش مطابقة لحالة أصنافها (راجعها من صفحة الفواتير)`);
  const alerts = al.length ? `<div class="alert danger-alert"><ul style="margin:0;padding-inline-start:18px;">${al.map((a) => `<li>${a}</li>`).join('')}</ul></div>` : '';
  let target = '<h3><i class="ic" data-ic="target"></i> التارجت بالتفصيل</h3>';
  if (x.target) {
    const T = x.target, c = T.cookers;
    target += `<p class="muted">المحقق من أول ${year} (صافي): <b>${n(T.achieved)}</b> — وصل لـ <b>${esc(T.reachedText)}</b> — متوسط شهري فعلي ${n(T.runRate)}${T.focus ? ` — شغال على <b>${esc(T.focus.name)}</b>${T.focus.pinned ? ' <i class="ic" data-ic="pin"></i>' : ''}` : ''}${T.behindSlab1 ? ' <b style="color:var(--danger)"><i class="ic" data-ic="warn"></i> متأخر عن Slab 1</b>' : ''}</p>`
      + tbl(['Slab', 'السنوي', '% من السنوي', '% من المطلوب لحد دلوقتي', 'الباقي', 'مطلوب/شهر', 'الحالة'], T.slabs.map((sl) => sl.annual > 0
        ? `<tr><td>${esc(sl.name)}</td><td>${n(sl.annual)}</td><td>${sl.pctAnnual === null ? '-' : sl.pctAnnual + '%'}</td><td>${sl.pctYtd === null ? '-' : sl.pctYtd + '%'}</td><td>${n(sl.remaining)}</td><td>${sl.requiredPerMonth === null ? '-' : n(sl.requiredPerMonth)}</td><td>${sl.reached ? ' اتحقق' : 'لسه'}</td></tr>`
        : `<tr><td>${esc(sl.name)}</td><td colspan="6" class="muted">مفيش رقم</td></tr>`))
      + (c.annual > 0 ? `<p class="muted"> بوتاجاز: ${n(c.achieved)} من ${n(c.annual)} قطعة (${c.pct === null ? '-' : c.pct + '%'}) — الباقي ${n(c.remaining)}</p>` : '');
  } else target += '<p class="muted">مفيش تارجت مسجّل للتاجر ده في السنة دي.</p>';
  const b = x.aging, tot = b.d0_30 + b.d31_60 + b.d61_90 + b.d90plus;
  const account = `<h3><i class="ic" data-ic="money"></i> الحساب وتقادم الدين (شامل الضريبة)</h3>` + (tot > 0.01
    ? tbl(['0-30 يوم', '31-60 يوم', '61-90 يوم', '+90 يوم', 'الإجمالي'], [`<tr><td>${n(b.d0_30)}</td><td>${n(b.d31_60)}</td><td style="${b.d61_90 > 0 ? 'color:var(--danger);font-weight:700' : ''}">${n(b.d61_90)}</td><td style="${b.d90plus > 0 ? 'color:var(--danger);font-weight:700' : ''}">${n(b.d90plus)}</td><td><b>${n(tot)}</b></td></tr>`])
    : '<p class="muted">مفيش مديونية قائمة.</p>');
  const invoices = `<h3><i class="ic" data-ic="receipt"></i> آخر الفواتير (شامل الضريبة)</h3>` + (x.orders.length
    ? tbl(['الفاتورة', 'التاريخ', 'رقم الطلبية', 'الحالة', 'مسلَّم', 'الإجمالي'], x.orders.map((o) => `<tr><td dir="ltr">#${esc(o.invoiceNo || '-')}${o.deferred ? ' ⏳' : ''}${o.cooker ? ' <i class="ic" data-ic="fire"></i>' : ''}</td><td>${esc(o.date)}</td><td dir="ltr">${esc(o.orderNumber || '-')}</td><td>${esc(ST[o.status] || o.status)}</td><td>${o.delivered}/${o.items}</td><td>${n(o.total)}</td></tr>`))
    : '<p class="muted">مفيش فواتير.</p>');
  return { kpis, alerts, target, account, invoices };
}
 
function sellOutHtml(cid, year, tbl) {
  const rows = getDealerSellThrough(cid, { from: `${year}-01-01`, to: `${year}-12-31` });
  const so = rows.reduce((s, r) => s + r.sellOut, 0), si = rows.reduce((s, r) => s + r.sellIn, 0);
  if (!so) return `<h3><i class="ic" data-ic="out"></i> سيل أوت (البروموتر)</h3><p class="muted">مفيش سيل أوت مسجل للتاجر ده في ${year}.</p>`;
  const zero = rows.filter((r) => r.est !== null && r.est <= 0 && r.sellOut > 0);
  return `<h3><i class="ic" data-ic="out"></i> سيل أوت (البروموتر) ${year}</h3><p class="muted">سيل أوت ${n(so)} قطعة مقابل سيل إن ${n(si)} (${si ? Math.round((so / si) * 100) + '%' : '-'}).${zero.length ? ` <b style="color:var(--danger)"><i class="ic" data-ic="warn"></i> بيبيع أصناف رصيدها التقديري صفر أو أقل: ${zero.slice(0, 10).map((r) => esc(r.sku || r.name)).join('، ')}</b>` : ''}</p>`
    + tbl(['الصنف', 'سيل إن', 'سيل أوت', 'آخر عدّ', 'مخزون تقديري'], rows.filter((r) => r.sellOut || r.sellIn).slice(0, 15).map((r) => `<tr><td dir="ltr">${esc(r.sku || r.name)}</td><td>${n(r.sellIn)}</td><td>${n(r.sellOut)}</td><td>${r.count === null ? '-' : n(r.count)}</td><td>${r.est === null ? '-' : n(r.est)}</td></tr>`));
}
 
