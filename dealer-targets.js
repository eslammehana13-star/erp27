import {
  localDay, localToday, getAll, STORAGE_KEYS, DEALER_SLAB_NAMES, getDealerTargetProgress, getDealerTargetsOverview,
  getDeliveredLines, getDeliveredReturns, getReportOrders, getSupplyAnalysis, productCodeAndDesc, getModelFamily,
} from './erp-data-layer.js?v=r9';

import { NET_DIV } from './erp-constants.js?v=r2';
export const NET = NET_DIV;
import { MONTHS } from './erp-constants.js?v=r2';
const ST = { unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', release: 'Release', delivered: 'Delivered' };
const rd = (n) => Math.round((Number(n) || 0) * 100) / 100;
const dayOf = (d) => localDay(d);
const inR = (d, from, to) => { const x = dayOf(d); return (!from || x >= from) && (!to || x <= to); };
const today = () => localToday();
const fmt = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

export function supplyMap(year) {
  const m = new Map();
  getSupplyAnalysis({ from: `${year}-01-01`, to: `${year}-12-31` }).byDealer.forEach((d) => m.set(d.customerId, d));
  return m;
}

function ctxBuild() {
  return { lines: getDeliveredLines(), rets: getDeliveredReturns(), oMap: new Map(getReportOrders().map((o) => [o.id, o])), pMap: new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p])) };
}

/**
 * المسلَّم لكل تاجر × عائلة، من نفس ctxBuild بالظبط (Line-level delivered + المرتجعات بالسالب).
 * مصدر واحد لأي رقم «مسحوبات» في البرنامج — تارجت 2027 بيقرا من هنا ومش بيحسب لنفسه.
 */
export function deliveredFamilyMatrix({ from = '', to = '' } = {}) {
  const ctx = ctxBuild();
  const famOf = (pid) => { const p = ctx.pMap.get(pid); return p ? getModelFamily(p.sku, p.category) : 'غير مصنف'; };
  const inR = (d) => (!from || d >= from) && (!to || d <= to);
  const out = new Map(); // customerId -> { byFam, byMonth, byYear }
  const bump = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  const add = (cid, fam, qty, date) => {
    if (!cid || !qty) return;
    const rec = out.get(cid) || { byFam: new Map(), byMonth: new Map(), byYear: new Map() };
    bump(rec.byFam, fam, qty);
    const ym = String(date).slice(0, 7), y = String(date).slice(0, 4);
    const mm = rec.byMonth.get(ym) || new Map(); bump(mm, fam, qty); rec.byMonth.set(ym, mm);
    const yy = rec.byYear.get(y) || new Map(); bump(yy, fam, qty); rec.byYear.set(y, yy);
    out.set(cid, rec);
  };
  ctx.lines.forEach((l) => { if (inR(l.date)) add(l.customerId, famOf(l.productId), l.qty, l.date); });
  ctx.rets.forEach((l) => { if (inR(l.date)) add(l.customerId, famOf(l.productId), -l.qty, l.date); });
  return out;
}

/** المسلَّم في عيلة لتاجر في مدة بالأيام — نفس مصدر deliveredFamilyMatrix (سطور التسليم ناقص المرتجعات)،
 *  لكن بحدود العقد نفسها بالأيام مش بالشهر كله. قبل كده عقد 15–20 مارس كان بيحسب كل مسلَّمات مارس. */
export function deliveredFamilyInRange(customerId, fam, from, to) {
  const ctx = ctxBuild();
  const famOf = (pid) => { const p = ctx.pMap.get(pid); return p ? getModelFamily(p.sku, p.category) : 'غير مصنف'; };
  const inR = (d) => (!from || d >= from) && (!to || d <= to);
  let n = 0;
  ctx.lines.forEach((l) => { if (l.customerId === customerId && famOf(l.productId) === fam && inR(l.date)) n += l.qty; });
  ctx.rets.forEach((l) => { if (l.customerId === customerId && famOf(l.productId) === fam && inR(l.date)) n -= l.qty; });
  return n;
}

/** مسحوبات تاجر في المدة: Delivered بتاريخ التسليم + المرتجعات بالسالب، القيمة صافي ÷1.14 */
function withdrawals(customerId, from, to, ctx) {
  const rows = [];
  ctx.lines.filter((l) => l.customerId === customerId && inR(l.date, from, to)).forEach((l) => rows.push({ date: dayOf(l.date), l, sign: 1 }));
  ctx.rets.filter((l) => l.customerId === customerId && inR(l.date, from, to)).forEach((l) => rows.push({ date: dayOf(l.date), l, sign: -1 }));
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows.map(({ date, l, sign }) => {
    const o = ctx.oMap.get(l.orderId) || {}, pr = ctx.pMap.get(l.productId) || {}, cd = productCodeAndDesc(pr);
    return { date, orderId: l.orderId, invoiceNo: String(o.invoiceNo || ''), orderNo: String(o.orderNumber || ''), code: cd.code || pr.sku || '',
      name: (sign < 0 ? 'مرتجع: ' : '') + (cd.desc || pr.name || ''), qty: sign * l.qty, unit: l.qty ? rd(l.value / l.qty) : 0, net: rd((sign * l.value) / NET), kind: sign < 0 ? 'مرتجع' : 'بيع' };
  });
}

const titleBlock = (name, code, year, from, to, extra) => [['تقرير تارجت التاجر', name], ['كود التاجر', code || ''], ['السنة', year], ['المدة (للمسحوبات)', `${from || 'البداية'} <i class="ic" data-ic="left"></i> ${to || today()}`], ['أساس القيم', 'صافي بعد خصم التاجر ÷1.14 (والـ Slabs صافية زي ما هي)'], ...(extra || []), []];
const W_COLS = [12, 14, 14, 16, 46, 9, 14, 16, 8];
const W_HEAD = ['تاريخ التسليم', 'رقم الفاتورة', 'رقم الطلبية', 'الكود', 'الصنف', 'الكمية', 'سعر الوحدة بعد الخصم (شامل)', 'القيمة صافي', 'النوع'];
const wRow = (w) => [w.date, w.invoiceNo, w.orderNo, w.code, w.name, w.qty, w.unit, w.net, w.kind];
const monthsOf = (p) => Array.from({ length: 12 }, (_, i) => [MONTHS[i], p.target.monthly[0][i] || '', p.target.monthly[1][i] || '', p.target.monthly[2][i] || '', p.achieved.monthly[i] || 0]);
const reachedTxt = (p) => (p.reachedCount ? DEALER_SLAB_NAMES[p.reachedCount - 1] : 'لسه تحت Slab 1');

/** <i class="ic" data-ic="left"></i> { error } أو { sheets, fileName, info } */
export function buildDealerReport({ scope, customerId, year, from, to }) {
  const ctx = ctxBuild(), cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c])), sheets = [];

  if (scope === 'one') {
    if (!customerId) return { error: 'اختار تاجر الأول' };
    const c = cMap.get(customerId) || {}, p = getDealerTargetProgress(customerId, year), W = withdrawals(customerId, from, to, ctx), inPeriod = rd(W.reduce((s, w) => s + w.net, 0));
    const h = titleBlock(c.name, c.code, year, from, to);
    const sum = [...h, ['البند', 'القيمة'], ['المحقق في المدة (صافي)', inPeriod], ['المحقق من أول السنة (صافي)', p.achieved.total], ['وصل لـ', reachedTxt(p)],
      ['شغال على', p.focus.slab ? p.focus.slab.name + (p.focus.pinned ? ' (مثبّت)' : ' (تلقائي)') : '-'], ['متوسط شهري فعلي', p.runRate],
      ['بوتاجاز: محقق / سنوي / باقي (قطع)', `${p.cookers.achieved} / ${p.cookers.annual} / ${p.cookers.remaining}`], [],
      ['Slab', 'السنوي', 'المطلوب لحد الشهر الحالي', 'المحقق (من أول السنة)', '% من السنوي', '% من المطلوب لحد دلوقتي', 'الباقي', 'مطلوب شهرياً', 'الحالة']];
    p.slabs.forEach((s) => sum.push(s.annual > 0 ? [s.name, s.annual, s.ytdTarget, p.achieved.total, s.pctAnnual ?? '', s.pctYtd ?? '', s.remaining, s.requiredPerMonth ?? '', s.reached ? 'اتحقق' : 'لسه'] : [s.name, '-', '', '', '', '', '', '', 'مفيش رقم']));
    sheets.push({ name: 'الملخص', rows: sum, headerRow: h.length, moneyCols: [1, 2, 3, 6, 7], widths: [34, 16, 22, 22, 14, 22, 14, 14, 12] });

    const mrows = [...h, ['الشهر', 'Slab 1', 'Slab 2', 'Slab 3', 'المحقق', 'تراكمي المحقق', 'تراكمي Slab 1', 'الفرق عن تراكمي Slab 1']];
    let cum = 0, cum1 = 0;
    monthsOf(p).forEach((m, i) => { cum += m[4]; cum1 += Number(m[1]) || 0; const fut = i + 1 > p.curMonth; mrows.push([m[0], m[1], m[2], m[3], fut && !m[4] ? '' : m[4], fut && !m[4] ? '' : rd(cum), cum1 || '', fut || !cum1 ? '' : rd(cum - cum1)]); });
    sheets.push({ name: 'الشهري', rows: mrows, headerRow: h.length, moneyCols: [1, 2, 3, 4, 5, 6, 7], widths: [12, 14, 14, 14, 14, 16, 16, 20] });

    const crows = [...h, ['الربع', 'التارجت (قطع)', 'المحقق (قطع)', 'الباقي']];
    p.cookers.quarters.forEach((q) => crows.push([`Q${q.q}`, q.target, q.achieved, q.remaining]));
    crows.push(['السنوي', p.cookers.annual, p.cookers.achieved, p.cookers.remaining]);
    sheets.push({ name: 'البوتاجاز', rows: crows, headerRow: h.length, totalRow: crows.length - 1, widths: [12, 16, 16, 14] });

    const wr = [...h, W_HEAD];
    W.forEach((w) => wr.push(wRow(w)));
    wr.push(['الإجمالي', '', '', '', '', W.reduce((s, w) => s + w.qty, 0), '', rd(W.reduce((s, w) => s + w.net, 0)), '']);
    sheets.push({ name: 'كل المسحوبات', rows: wr, headerRow: h.length, totalRow: wr.length - 1, moneyCols: [6, 7], widths: W_COLS });

    const byOrder = new Map();
    W.forEach((w) => { if (!byOrder.has(w.orderId)) byOrder.set(w.orderId, []); byOrder.get(w.orderId).push(w); });
    let n = 0;
    byOrder.forEach((list, oid) => {
      if (n >= 150) return; n++;
      const o = ctx.oMap.get(oid) || {}, hh = [['فاتورة', String(o.invoiceNo || '')], ['رقم الطلبية', String(o.orderNumber || '')], ['التاجر', c.name || ''], ['تاريخ الفاتورة', dayOf(o.date)], ['حالة الطلبية', ST[o.status || 'unconfirmed'] || ''], ['خصم الطلبية %', o.discountRate || 0], []];
      const rows = [...hh, ['تاريخ التسليم', 'الكود', 'الصنف', 'الكمية', 'سعر الوحدة بعد الخصم (شامل)', 'القيمة صافي', 'النوع']];
      list.forEach((w) => rows.push([w.date, w.code, w.name, w.qty, w.unit, w.net, w.kind]));
      rows.push(['الإجمالي', '', '', list.reduce((s, w) => s + w.qty, 0), '', rd(list.reduce((s, w) => s + w.net, 0)), '']);
      sheets.push({ name: `فاتورة ${o.invoiceNo || o.orderNumber || n}`, rows, headerRow: hh.length, totalRow: rows.length - 1, moneyCols: [4, 5], widths: [14, 16, 46, 9, 18, 16, 8] });
    });
    return { sheets, fileName: `تارجت-${c.name || 'تاجر'}-${from || 'البداية'}-${to || today()}.xlsx`, info: `${W.length} سطر مسحوبات و${byOrder.size} فاتورة`, warn: byOrder.size > 150 ? `الفواتير ${byOrder.size}: اتعمل شيت لأول 150 بس (الباقي في شيت "كل المسحوبات").` : '' };
  }

  // ---- كل التجار ----
  const list = getDealerTargetsOverview(year).filter((x) => x.progress.hasTargets).sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'ar'));
  if (!list.length) return { error: 'مفيش تجار ليهم تارجت في السنة دي' };
  const sup = supplyMap(year), h0 = titleBlock('كل التجار', '', year, from, to, [['عدد التجار', list.length]]);
  const sumRows = [...h0, ['التاجر', 'الكود', 'المحقق في المدة (صافي)', 'المحقق من أول السنة (صافي)', 'وصل لـ', 'شغال على',
    'Slab 1 السنوي', 'Slab 1 %', 'Slab 1 الباقي', 'Slab 2 السنوي', 'Slab 2 %', 'Slab 2 الباقي', 'Slab 3 السنوي', 'Slab 3 %', 'Slab 3 الباقي', 'بوتاجاز محقق', 'بوتاجاز سنوي', 'بوتاجاز باقي', 'المعلّق (صافي)', 'يسد الفجوة؟']];
  const hm = titleBlock('كل التجار — المحقق شهرياً', '', year, '', ''), monthRows = [...hm, ['التاجر', 'الكود', ...MONTHS, 'الإجمالي']];
  const ha = titleBlock('كل التجار — المسحوبات', '', year, from, to), all = [];
  let tp = 0, ty = 0;
  list.forEach(({ customer: c, progress: p }) => {
    const W = withdrawals(c.id, from, to, ctx), inP = rd(W.reduce((s, w) => s + w.net, 0)), s = sup.get(c.id);
    tp += inP; ty += p.achieved.total;
    sumRows.push([c.name, c.code || '', inP, p.achieved.total, p.reachedCount ? DEALER_SLAB_NAMES[p.reachedCount - 1] : '—', p.focus.slab ? p.focus.slab.name : '-',
      ...p.slabs.flatMap((x) => (x.annual > 0 ? [x.annual, x.pctAnnual ?? '', x.remaining] : ['', '', ''])),
      p.cookers.achieved, p.cookers.annual || '', p.cookers.annual ? p.cookers.remaining : '', s ? rd(s.netPending) : '', s && s.closesGap !== null && s.closesGap !== undefined ? (s.closesGap ? 'نعم' : 'لأ') : '']);
    monthRows.push([c.name, c.code || '', ...p.achieved.monthly.map((v) => v || ''), p.achieved.total]);
    W.forEach((w) => all.push([c.name, ...wRow(w)]));
    const th = titleBlock(c.name, c.code, year, from, to, [['المحقق في المدة (صافي)', inP], ['المحقق من أول السنة (صافي)', p.achieved.total], ['وصل لـ', reachedTxt(p)],
      ...p.slabs.map((x) => [`${x.name}: سنوي / % / باقي`, x.annual > 0 ? `${fmt(x.annual)} / ${x.pctAnnual}% / ${fmt(x.remaining)}` : 'مفيش رقم']),
      ['بوتاجاز: محقق / سنوي / باقي', `${p.cookers.achieved} / ${p.cookers.annual} / ${p.cookers.remaining}`], ...monthsOf(p).map((m) => [`${m[0]} (المحقق صافي)`, m[4]])]);
    const rows = [...th, W_HEAD];
    W.forEach((w) => rows.push(wRow(w)));
    rows.push(['الإجمالي', '', '', '', '', W.reduce((q, w) => q + w.qty, 0), '', inP, '']);
    sheets.push({ name: c.name, rows, headerRow: th.length, totalRow: rows.length - 1, moneyCols: [6, 7], widths: W_COLS });
  });
  sumRows.push(['الإجمالي', '', rd(tp), rd(ty), ...Array(16).fill('')]);
  monthRows.push(['الإجمالي', '', ...Array.from({ length: 12 }, (_, i) => rd(list.reduce((s, x) => s + (x.progress.achieved.monthly[i] || 0), 0))), rd(ty)]);
  const front = [
    { name: 'ملخص التجار', rows: sumRows, headerRow: h0.length, totalRow: sumRows.length - 1, moneyCols: [2, 3, 6, 8, 9, 11, 12, 14, 18], widths: [26, 14, 18, 20, 12, 12, 14, 10, 14, 14, 10, 14, 14, 10, 14, 12, 12, 12, 16, 12] },
    { name: 'المحقق شهرياً', rows: monthRows, headerRow: hm.length, totalRow: monthRows.length - 1, moneyCols: Array.from({ length: 13 }, (_, i) => i + 2), widths: [26, 14, ...Array(13).fill(13)] },
    { name: 'كل المسحوبات', rows: [...ha, ['التاجر', ...W_HEAD], ...all], headerRow: ha.length, moneyCols: [7, 8], widths: [26, ...W_COLS] },
  ];
  return { sheets: [...front, ...sheets], fileName: `تارجت-كل-التجار-${year}-${from || 'البداية'}-${to || today()}.xlsx`, info: `${list.length} تاجر و${all.length} سطر مسحوبات`, warn: '' };
}
