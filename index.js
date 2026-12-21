import {
  localToday, getAll, STORAGE_KEYS, DIVISIONS, getFactRows, getMonthlyScorecard, getAllCustomerBalances,
  getDealerTargetsOverview, getDealerTargetProgress, getOverCreditLimitCustomers, getAtpWatchlist, getAtpAgeDays,
  getOrdersNeedingRenewal, getDeferredOrders, getChecksDueSoon, getChecksOverdue, getCookerCreditOrders,
  getDaysSinceLastBackup, getSelloutAnalysis, getSelloutDetail, getSetting, setSetting } from './erp-data-layer.js?v=rz2';

import { VAT_PCT as VAT } from './erp-constants.js?v=r2'; // مبيعات الشهر صافي ÷1.14 (قسم 2 في erp27.md)
const f0 = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const rd = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** كل أرقام الرئيسية لشهر معيّن (period = YYYY-MM). كل حاجة بتتحسب من الدوال الموجودة من غير تعديل أي حاجة */
export function loadHome(period) {
  const year = Number(period.slice(0, 4)), cName = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name]));
  const rows = getFactRows({ basis: 'delivery', vatRate: VAT }).filter((r) => r.date.slice(0, 7) === period);

  // ---- الكروت ----
  const sales = rd(rows.reduce((s, r) => s + r.net, 0));
  const active = new Set(rows.filter((r) => r.kind === 'بيع').map((r) => r.customerId)).size;
  const sc = getMonthlyScorecard(period);
  const bal = getAllCustomerBalances(), customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const debt = rd(customers.reduce((s, c) => s + Math.max(bal[c.id] || 0, 0), 0));
  const ov = getDealerTargetsOverview(year).filter((x) => x.progress.hasTargets);
  const slabs = { under: 0, s1: 0, s2: 0, s3: 0 };
  ov.forEach(({ progress: p }) => { const k = p.reachedCount; if (k === 0) slabs.under++; else slabs[`s${k}`]++; });

  // ---- توزيع المبيعات حسب الفئة ----
  const byDiv = new Map();
  rows.forEach((r) => byDiv.set(r.division, (byDiv.get(r.division) || 0) + r.net));
  const divs = [...DIVISIONS, ...[...byDiv.keys()].filter((k) => !DIVISIONS.includes(k))].map((name) => ({ name, value: rd(byDiv.get(name) || 0) })).filter((d) => DIVISIONS.includes(d.name) || d.value);

  // ---- أكبر 5 تجار (المبيعات في الشهر + نسبة الـ Slab الشغال عليه) ----
  const byDealer = new Map();
  rows.forEach((r) => byDealer.set(r.customerId, (byDealer.get(r.customerId) || 0) + r.net));
  const top = [...byDealer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, v]) => {
    const p = getDealerTargetProgress(id, year), s = p.hasTargets ? p.focus.slab : null;
    return { name: cName.get(id) || '(محذوف)', value: rd(v), slab: s ? s.name : null, pct: s ? s.pctAnnual : null, reached: s ? s.reached : false };
  });

  // ---- أصناف ATP الحرجة ----
  const w = getAtpWatchlist();
  const atp = [...w.negatives.map((r) => ({ ...r, st: 'تجاوز' })), ...w.watch.map((r) => ({ ...r, st: 'قريب من النفاد' }))].slice(0, 8);

  // ---- المطلوب النهارده ----
  const tiles = [];
  const add = (id, label, sev, items) => { if (items.length) tiles.push({ id, label, sev, items }); };
  add('over', 'تعدّي ائتمان', 'bad', getOverCreditLimitCustomers().map((c) => `${c.name} — الرصيد ${f0(c.balance)} (الحد ${f0(c.creditLimit)})`));
  add('atp', 'تجاوز ATP', 'bad', w.negatives.map((r) => `${r.fs90 ? ' ' : ''}${r.sku || r.name} — المتاح الفعلي ${r.effective}`));
  const ren = getOrdersNeedingRenewal();
  add('renew', 'تجديد حجز', ren.some((o) => o.daysLeft <= 0) ? 'bad' : 'warn', ren.map((o) => `${cName.get(o.customerId) || '?'} — طلبية ${o.orderNumber || 'لسه ماتدخلش'} — ${o.daysLeft <= 0 ? 'فات المعاد' : `باقي ${o.daysLeft} يوم`}`));
  const DEF = { ready: 'اتوفر ', partial: 'اتوفر جزء', wait: 'لسه', unknown: 'مفيش ATP' }, def = getDeferredOrders();
  add('defer', 'كميات مؤجلة', def.some((d) => d.state === 'ready') ? 'warn' : 'info', def.map((d) => `${d.customerName} — ${DEF[d.state]}`));
  add('behind', 'تجار متأخرين عن Slab 1', 'warn', ov.filter((x) => x.progress.behindSlab1).map(({ customer, progress: p }) => `${customer.name} — المحقق ${f0(p.achieved.total)} من المطلوب ${f0(p.slabs[0].ytdTarget)}`));
  const late = getChecksOverdue(), soon = getChecksDueSoon(7);
  add('checks', 'تنبيه الشيكات', late.length ? 'bad' : 'warn', [
    ...late.map((c) => `⏰ ${c.customerName} — شيك ${c.checkNumber || '-'} بمبلغ ${f0(c.amount)} — متأخر ${c.lateDays} يوم`),
    ...soon.map((c) => `${cName.get(c.customerId) || '?'} — شيك ${c.checkNumber || '-'} بمبلغ ${f0(c.amount)} — استحقاق ${c.dueDate}`)]);
  add('cooker', 'ائتمان بوتاجاز متأخر', 'bad', getCookerCreditOrders().filter((x) => x.lateDays > 0).map((x) => `${x.customerName} — فاتورة #${x.invoiceNo || '-'} بمبلغ ${f0(x.total)} — متأخر ${x.lateDays} يوم`));
  const so = getSelloutAnalysis({ from: `${period}-01`, to: `${period}-31`, vatRate: VAT }).unknown;
  add('sellout', 'سيل أوت: أكواد مش معروفة', 'info', [...so.dealers.map((c) => `كود تاجر ${c} مش مسجل في العملاء`), ...so.skus.slice(0, 10).map((s) => `كود صنف ${s} مش في المخزون`)]);
  const bk = getDaysSinceLastBackup();
  add('backup', 'نسخة احتياطية', 'warn', bk === null ? ['لسه معملتش نسخة احتياطية خالص'] : bk >= 7 ? [`آخر نسخة من ${bk} يوم`] : []);

  return { period, year, sales, active, score: sc.kpis.length ? sc.scoreLabel : null, debt, slabs, slabTotal: ov.length, divs, top, atp, atpAge: getAtpAgeDays(), tiles };
}

// ============================================================
// «أرقامي»: شريط مختصر جاهز في أي وقت (الشهر الحالي + النمو)
// المقارنة بتعتمد على بيانات البرنامج الأول، ولو مفيش تاريخ بيستخدم أرقام
// الشهور القديمة اللي المستخدم يدخلها بنفسه (settings.myNumbersBaseline).
// ============================================================
const prevMonthKey = (period) => {
  const y = Number(period.slice(0, 4)), m = Number(period.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

export function getBaselineSales() {
  const b = getSetting('myNumbersBaseline');
  return b && typeof b === 'object' ? b : {};
}

/** يحفظ رقم مبيعات شهر قديم (YYYY-MM) كأساس للمقارنة */
export function saveBaselineSales(monthKey, value) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKey || ''))) throw new Error('اختار شهر صحيح');
  const v = Number(value);
  if (!Number.isFinite(v) || v < 0) throw new Error('اكتب رقم مبيعات صحيح');
  const all = { ...getBaselineSales(), [monthKey]: Math.round(v * 100) / 100 };
  setSetting('myNumbersBaseline', all);
  return all;
}

/** أرقامي لشهر: مبيعات الشهر + النمو (نفس الشهر السنة اللي فاتت + الشهر اللي فات) + مديونية + أوردرات + نواقص ATP */
export function loadMyNumbers(period) {
  const rows = getFactRows({ basis: 'delivery', vatRate: VAT });
  const byMonth = new Map();
  rows.forEach((r) => { const m = String(r.date || '').slice(0, 7); byMonth.set(m, (byMonth.get(m) || 0) + r.net); });
  const cur = rd(byMonth.get(period) || 0);
  const baseline = getBaselineSales();
  const pick = (key) => (byMonth.has(key) ? rd(byMonth.get(key)) : (typeof baseline[key] === 'number' ? baseline[key] : null));
  const pct = (base) => (base && base > 0 ? Math.round(((cur - base) / base) * 1000) / 10 : null);
  const pm = prevMonthKey(period), ly = `${Number(period.slice(0, 4)) - 1}-${period.slice(5, 7)}`;
  const pmV = pick(pm), lyV = pick(ly);

  const bal = getAllCustomerBalances(), customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const debt = rd(customers.reduce((s, c) => s + Math.max(bal[c.id] || 0, 0), 0));
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => !o.voided && String(o.date || '').slice(0, 7) === period);
  const confirmed = orders.filter((o) => o.status === 'confirmed').length;
  const pending = orders.filter((o) => (o.status || 'unconfirmed') === 'unconfirmed').length;
  const w = getAtpWatchlist();

  return {
    period, sales: cur,
    prevMonth: { key: pm, value: pmV, pct: pct(pmV) },
    lastYear: { key: ly, value: lyV, pct: pct(lyV) },
    debt, confirmed, pending, atpShort: w.negatives.length,
    hasBaseline: Object.keys(baseline).length > 0 };
}

/** <i class="ic" data-ic="left"></i> { sheets, fileName } تقرير الشهر (Excel) */
export function buildMonthReport(d) {
  const head = [['تقرير شهر', d.period], ['أساس المبيعات', 'صافي بعد خصم التاجر ÷1.14'], ['أساس المديونيات', 'شامل الضريبة'], []];
  const hr = head.length;
  const sum = [...head, ['المؤشر', 'القيمة'], ['مبيعات الشهر (صافي)', d.sales], ['درجة تارجت الشهر', d.score === null ? 'مفيش KPIs' : d.score], ['عملاء نشطين هذا الشهر', d.active],
    ['تجار الـ Slabs (إجمالي)', d.slabTotal], ['تحت Slab 1', d.slabs.under], ['وصلوا Slab 1', d.slabs.s1], ['وصلوا Slab 2', d.slabs.s2], ['وصلوا Slab 3', d.slabs.s3], ['إجمالي المديونيات (شامل الضريبة)', d.debt]];
  const tot = d.divs.reduce((s, x) => s + x.value, 0) || 1;
  const cat = [...head, ['الفئة', 'المبيعات (صافي)', '% من الإجمالي'], ...d.divs.map((x) => [x.name, x.value, Math.round((x.value / tot) * 1000) / 10])];
  const top = [...head, ['التاجر', 'مبيعات الشهر (صافي)', 'الـ Slab الشغال عليه', 'نسبته من السنوي %'], ...d.top.map((x) => [x.name, x.value, x.slab || '-', x.pct ?? ''])];
  const atp = [...head, ['الصنف', 'المتاح الفعلي', 'الساب (Remaining)', 'الجاي', 'الحالة'], ...d.atp.map((x) => [x.sku || x.name, x.effective, x.remaining, x.incoming || 0, x.st])];
  return {
    sheets: [
      { name: 'ملخص الشهر', rows: sum, headerRow: hr, moneyCols: [1], widths: [34, 18] },
      { name: 'الفئات', rows: cat, headerRow: hr, moneyCols: [1], widths: [16, 18, 14] },
      { name: 'أكبر التجار', rows: top, headerRow: hr, moneyCols: [1], widths: [28, 18, 18, 16] },
      { name: 'أصناف ATP', rows: atp, headerRow: hr, widths: [20, 14, 16, 10, 16] },
    ],
    fileName: `تقرير-شهر-${d.period}.xlsx` };
}

// ============================================================
// سيل أوت: تفاصيل كل تاجر وكل صنف (من الدوال الموجودة getSelloutAnalysis / getSelloutDetail)
// scope: 'month' (الشهر المختار) أو 'year' (من أول السنة لحد النهارده). القيمة تقديرية بسعر اللست الحالي ÷1.14
// ============================================================
export function selloutRange(period, scope) {
  const today = localToday();
  const last = new Date(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0).getDate();
  return scope === 'year' ? { from: `${period.slice(0, 4)}-01-01`, to: today } : { from: `${period}-01`, to: `${period}-${String(last).padStart(2, '0')}` };
}

/** ملخص كل التجار: كام باع كل تاجر (قطع/قيمة)، مع سيل إن للمقارنة، وأكواد مش معروفة */
export function loadSellout(period, scope) {
  const r = getSelloutAnalysis({ ...selloutRange(period, scope), vatRate: VAT });
  return { totals: r.totals, dealers: r.byDealer, unknown: r.unknown };
}

/** تفاصيل تاجر واحد: كل صنف اتباع منه كام (والعمليات الملغاة مستبعدة) */
export function loadSelloutDealer(customerId, period, scope) {
  return getSelloutDetail(customerId, { ...selloutRange(period, scope), vatRate: VAT });
}

/** <i class="ic" data-ic="left"></i> { sheets, fileName } أو { error }. customerId فاضي = كل التجار: ملخص + شيت بكل الأصناف لكل تاجر + شيت لكل تاجر */
export function buildSelloutReport(period, scope, customerId) {
  const rg = selloutRange(period, scope), s = loadSellout(period, scope);
  const dealers = customerId ? s.dealers.filter((d) => d.customerId === customerId) : s.dealers;
  if (!dealers.length) return { error: 'مفيش سيل أوت في الفترة دي' };
  const head = (t, name) => [[t, name], ['الفترة', `${rg.from} <i class="ic" data-ic="left"></i> ${rg.to}`], ['أساس القيمة', 'تقديرية بسعر اللست الحالي ÷1.14'], []];
  const hAll = head('سيل أوت', customerId ? dealers[0].name : 'كل التجار'), hr = hAll.length;
  const sum = [...hAll, ['التاجر', 'البروموتر', 'قطع سيل أوت', 'قيمة تقديرية', 'سيل إن (مسلَّم)', 'سيل إن − سيل أوت']];
  const flat = [...hAll, ['التاجر', 'كود الصنف', 'الصنف', 'الفاميلي', 'كمية سيل أوت', 'سعر الوحدة', 'الإجمالي']];
  const per = [];
  dealers.forEach((d) => {
    sum.push([d.name, d.promoters.join('، '), d.units, Math.round(d.value), d.sellIn === null ? '' : d.sellIn, d.diff === null ? '' : d.diff]);
    if (!d.customerId) return; // كود تاجر مش مسجل: ملوش تفاصيل أصناف
    const det = loadSelloutDealer(d.customerId, period, scope);
    if (!det) { per.push({ name: d.name, rows: [...head('سيل أوت: أصناف التاجر', d.name), ['مفيش تفاصيل أصناف للتاجر ده في الفترة']], headerRow: 5, totalRow: -1, moneyCols: [], widths: [40] }); return; }
    const h = head('سيل أوت: أصناف التاجر', d.name), rows = [...h, ['كود الصنف', 'الصنف', 'الفاميلي', 'عدد العمليات', 'كمية سيل أوت', 'سعر الوحدة', 'الإجمالي', 'أول بيع', 'آخر بيع', 'سيل إن (مسلَّم)']];
    det.items.filter((i) => i.qty > 0).forEach((i) => {
      const nm = String(i.name).split(' — ').pop();
      const price = i.qty ? Math.round((i.value / i.qty) * 100) / 100 : 0;
      rows.push([i.sku, nm, i.family, i.ops, i.qty, price, Math.round(i.value * 100) / 100, i.first, i.last, i.sellIn]);
      flat.push([d.name, i.sku, nm, i.family, i.qty, price, Math.round(i.value * 100) / 100]);
    });
    rows.push(['الإجمالي', '', '', det.totals.ops, det.totals.qty, '', Math.round(det.totals.value * 100) / 100, '', '', '']);
    per.push({ name: d.name, rows, headerRow: h.length, totalRow: rows.length - 1, moneyCols: [5, 6], widths: [16, 40, 16, 10, 12, 12, 14, 12, 12, 12] });
  });
  const sheets = [{ name: 'ملخص التجار', rows: sum, headerRow: hr, moneyCols: [3], widths: [28, 24, 14, 16, 14, 16] }];
  // تقرير الإرسال: كود الصنف + الكمية المباعة + الإجمالي بس (من غير وصف ولا تواريخ) — للمسؤولين عن البروموتر
  const sendRows = [...hAll, ['كود الصنف', 'الكمية المباعة', 'الإجمالي']];
  const sendBySku = new Map();
  dealers.forEach((d) => {
    if (!d.customerId) return;
    const det = loadSelloutDealer(d.customerId, period, scope);
    if (!det) return;
    det.items.filter((i) => i.qty > 0).forEach((i) => {
      const k = String(i.sku).trim().toLowerCase();
      const x = sendBySku.get(k) || { sku: i.sku, qty: 0, value: 0 };
      x.qty += i.qty; x.value += i.value; sendBySku.set(k, x);
    });
  });
  const sendList = [...sendBySku.values()].sort((a, b) => b.qty - a.qty);
  sendList.forEach((x) => sendRows.push([x.sku, x.qty, Math.round(x.value * 100) / 100]));
  sendRows.push(['الإجمالي', sendList.reduce((t, x) => t + x.qty, 0), Math.round(sendList.reduce((t, x) => t + x.value, 0) * 100) / 100]);
  sendRows.push([]);
  sendRows.push(['التاجر', customerId ? dealers[0].name : 'كل التجار']);
  const sendSheet = { name: 'تقرير الإرسال', rows: sendRows, headerRow: hr, moneyCols: [2], widths: [18, 16, 16] };
  if (!customerId) sheets.push({ name: 'كل التجار والأصناف', rows: flat, headerRow: hr, moneyCols: [5, 6], widths: [28, 16, 40, 16, 12, 12, 14] });
  return { sheets: [...sheets, sendSheet, ...per], fileName: `سيل-أوت-${customerId ? dealers[0].name : 'كل-التجار'}-${rg.from}-${rg.to}.xlsx` };
}
