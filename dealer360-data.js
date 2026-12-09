/**
 * دوال داتا خاصة بصفحة تاجر 360 (تاب تاجر 360 في manager.html + dealer360.js).
 * ملف مستقل: erp-data-layer.js ما اتلمسش. كله قراءة من الداتا الموجودة (من غير ما يكتب أي حاجة).
 * القيم: المبيعات صافي بعد خصم التاجر ÷(1+ضريبة) (vatRate)، والرصيد والفواتير شامل الضريبة زي صفحة العملاء والفواتير.
 */
import {
  localDay, getAll, STORAGE_KEYS, getFactRows, getAllCustomerBalances, getCustomerBalance, customerPayType, getCustomerAging, getChecksOverdue,
  getCookerCreditOrders, getDealerNotCounted, getStatusMismatchOrders, getDealerTargetProgress, getDealerSellThrough, getWhiteSpaceGroups, DEALER_SLAB_NAMES,
} from './erp-data-layer.js?v=r1';
 
export const MONTHS = ['يناير', 'فبراير', 'مارس', 'إبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const yOf = (d) => Number(String(d).slice(0, 4)), mOf = (d) => Number(String(d).slice(5, 7));
const hasCat = (cat, k) => String(cat || '').split('|').map((x) => x.trim()).includes(String(k || '').trim());
const growth = (c, p) => (p > 0 ? Math.round(((c - p) / p) * 1000) / 10 : null);
const daysSince = (d) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null);
const sumBy = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
const OPEN_CHECK = ['holding', 'delivered_office', 'deposited_bank'];
 
/** معلومات إضافية لتاجر في سنة: الحساب والائتمان، الشيكات، المعلّق غير المسلَّم، التارجت بالتفصيل، آخر الفواتير */
export function getDealer360Extra(customerId, year, { vatRate = 14 } = {}) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) return null;
  const div = 1 + (Number(vatRate) || 0) / 100, payType = customerPayType(c), balance = r2(getCustomerBalance(customerId));
  const nc = getDealerNotCounted(customerId);
  const notCounted = { unconfirmed: r2(nc.unconfirmed / div), confirmed: r2(nc.confirmed / div), release: r2(nc.release / div) };
  notCounted.total = r2(notCounted.unconfirmed + notCounted.confirmed + notCounted.release);
  const tp = getDealerTargetProgress(customerId, year);
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => o.customerId === customerId && !o.voided).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 8)
    .map((o) => ({ invoiceNo: o.invoiceNo || '', orderNumber: o.orderNumber || '', date: localDay(o.date), status: o.status || 'unconfirmed', total: o.total, delivered: o.items.filter((it) => it.status === 'delivered').length, items: o.items.length, deferred: !!o.deferred, cooker: !!o.cookerCredit }));
  return {
    customer: c, payType, creditLimit: Number(c.creditLimit) || 0, balance, overLimit: payType !== 'cash' && c.creditLimit > 0 && balance > c.creditLimit,
    aging: getCustomerAging(customerId).buckets,
    openChecks: getAll(STORAGE_KEYS.CHECKS).filter((k) => k.customerId === customerId && OPEN_CHECK.includes(k.status)),
    lateChecks: getChecksOverdue().filter((k) => k.customerId === customerId),
    cookerOpen: getCookerCreditOrders().filter((x) => x.customerId === customerId && !x.settled),
    notCounted, mismatch: getStatusMismatchOrders(customerId), orders,
    target: tp.hasTargets ? {
      slabs: tp.slabs.map((s) => ({ name: s.name, annual: s.annual, reached: s.reached, pctAnnual: s.pctAnnual, pctYtd: s.pctYtd, remaining: s.remaining, requiredPerMonth: s.requiredPerMonth })),
      focus: tp.focus.slab ? { name: tp.focus.slab.name, pinned: tp.focus.pinned } : null, achieved: tp.achieved.total, runRate: tp.runRate, monthsLeft: tp.monthsLeft, behindSlab1: tp.behindSlab1,
      reachedText: tp.reachedCount ? DEALER_SLAB_NAMES[tp.reachedCount - 1] : 'لسه تحت Slab 1',
      cookers: { annual: tp.cookers.annual, achieved: tp.cookers.achieved, remaining: tp.cookers.remaining, pct: tp.cookers.pct },
    } : null,
  };
}
 
/** نظرة على كل التجار اللي ليهم مبيعات في السنة أو سنة المقارنة: المبيعات، النمو (YTD عادل)، آخر شراء، الرصيد، التارجت */
export function getDealersOverview360(year, { cmpYear = null, vatRate = 14 } = {}) {
  year = Number(year);
  const cy = cmpYear ? Number(cmpYear) : year - 1, facts = getFactRows({ basis: 'delivery', vatRate }), bal = getAllCustomerBalances();
  let lastM = 0;
  facts.forEach((r) => { if (yOf(r.date) === year && mOf(r.date) > lastM) lastM = mOf(r.date); });
  const by = new Map();
  facts.forEach((r) => {
    let x = by.get(r.customerId);
    if (!x) { x = { total: 0, prevTotal: 0, ytdCur: 0, ytdPrev: 0, last: '', inv: new Set() }; by.set(r.customerId, x); }
    if (r.kind === 'بيع' && r.date > x.last) x.last = r.date;
    const y = yOf(r.date);
    if (y === year) { x.total += r.net; if (mOf(r.date) <= lastM) x.ytdCur += r.net; if (r.kind === 'بيع') x.inv.add(r.invoiceNo || r.orderNumber); }
    else if (y === cy) { x.prevTotal += r.net; if (mOf(r.date) <= lastM) x.ytdPrev += r.net; }
  });
  const withTarget = new Set(getAll(STORAGE_KEYS.DEALER_TARGETS).filter((t) => Number(t.year) === year).map((t) => t.customerId));
  const rows = [];
  getAll(STORAGE_KEYS.CUSTOMERS).forEach((c) => {
    const x = by.get(c.id);
    if (!x || (!x.total && !x.prevTotal)) return;
    const payType = customerPayType(c), balance = r2(bal[c.id] || 0);
    let target = '-', behind = false;
    if (withTarget.has(c.id)) { const p = getDealerTargetProgress(c.id, year); if (p.hasTargets) { target = p.reachedCount ? `وصل ${DEALER_SLAB_NAMES[p.reachedCount - 1]}` : 'تحت Slab 1'; behind = p.behindSlab1; } }
    rows.push({
      id: c.id, name: c.name, code: c.code || '', payType, total: r2(x.total), ytdCur: r2(x.ytdCur), ytdPrev: r2(x.ytdPrev), growth: growth(x.ytdCur, x.ytdPrev),
      lastDate: x.last || null, daysSince: daysSince(x.last), orders: x.inv.size, balance, creditLimit: Number(c.creditLimit) || 0,
      over: payType !== 'cash' && c.creditLimit > 0 && balance > c.creditLimit, target, behind,
    });
  });
  return { rows: rows.sort((a, b) => b.total - a.total), lastMonth: lastM, cmpYear: cy };
}
 
/**
 * ملف إكسل لتاجر أو أكتر بمدة (شهر من/إلى) ومقارنة بنفس الشهور في سنة تانية.
 * customerIds = null <i class="ic" data-ic="right"></i> كل التجار اللي ليهم مبيعات في المدة (أو سنة المقارنة). ترجع { sheets, dealers }.
 * تاجر واحد: الملخص، شهري، الفاميلي، الأصناف، White Space، المسحوبات (اختياري)، مخزونه وسيل أوت.
 * كل التجار: ملخص التجار، كل المسحوبات (اختياري)، وشيت لكل تاجر (ملخص + شهري + فاميلي).
 */
export function buildDealer360Sheets({ customerIds = null, year, cmpYear = null, monthFrom = 1, monthTo = 12, vatRate = 14, withLines = true } = {}) {
  year = Number(year);
  const cy = cmpYear ? Number(cmpYear) : year - 1;
  monthFrom = Math.min(Math.max(Number(monthFrom) || 1, 1), 12);
  monthTo = Math.min(Math.max(Number(monthTo) || 12, monthFrom), 12);
  const div = Math.round((1 + (Number(vatRate) || 0) / 100) * 1000) / 1000, pad = (n) => String(n).padStart(2, '0');
  const from = `${year}-${pad(monthFrom)}-01`, to = `${year}-${pad(monthTo)}-${pad(new Date(year, monthTo, 0).getDate())}`;
  const facts = getFactRows({ basis: 'delivery', vatRate }), byC = new Map();
  facts.forEach((r) => { if (!byC.has(r.customerId)) byC.set(r.customerId, []); byC.get(r.customerId).push(r); });
  const inR = (r, y) => yOf(r.date) === y && mOf(r.date) >= monthFrom && mOf(r.date) <= monthTo;
  const customers = getAll(STORAGE_KEYS.CUSTOMERS), bal = getAllCustomerBalances();
  const basis = vatRate ? `صافي بعد خصم التاجر ÷${div}` : 'شامل الضريبة بعد خصم التاجر';
  const periodTxt = `${year}: ${MONTHS[monthFrom - 1]} <i class="ic" data-ic="left"></i> ${MONTHS[monthTo - 1]} (مقارنة بنفس الشهور في ${cy})`;
  const title = (t, c) => [[t, c ? c.name : 'كل التجار'], ['كود التاجر', c ? c.code || '' : ''], ['المدة', periodTxt], ['أساس القيم', basis], []];
  const gv = (c, p) => { const v = growth(c, p); return v === null ? '' : v; };
  const calc = (c) => {
    const mine = byC.get(c.id) || [], cur = mine.filter((r) => inR(r, year)), prev = mine.filter((r) => inR(r, cy));
    return { c, mine, cur, prev, tc: r2(sumBy(cur, 'net')), tp: r2(sumBy(prev, 'net')), qc: sumBy(cur, 'qty'), qp: sumBy(prev, 'qty'), last: mine.reduce((m, r) => (r.kind === 'بيع' && r.date > m ? r.date : m), '') };
  };
  const group = (cur, prev, keyFn, nameFn) => {
    const m = new Map();
    const get = (r) => { const k = keyFn(r); let x = m.get(k); if (!x) { x = { name: nameFn(r), cur: 0, prev: 0, qc: 0, qp: 0, row: r }; m.set(k, x); } return x; };
    cur.forEach((r) => { const x = get(r); x.cur += r.net; x.qc += r.qty; });
    prev.forEach((r) => { const x = get(r); x.prev += r.net; x.qp += r.qty; });
    return [...m.values()].sort((a, b) => b.cur - a.cur || b.prev - a.prev);
  };
  const monthTable = (d) => {
    const rows = [];
    for (let m = monthFrom; m <= monthTo; m++) {
      const a = r2(sumBy(d.cur.filter((r) => mOf(r.date) === m), 'net')), b = r2(sumBy(d.prev.filter((r) => mOf(r.date) === m), 'net'));
      rows.push([MONTHS[m - 1], a, b, r2(a - b), gv(a, b), sumBy(d.cur.filter((r) => mOf(r.date) === m), 'qty'), sumBy(d.prev.filter((r) => mOf(r.date) === m), 'qty')]);
    }
    rows.push(['الإجمالي', d.tc, d.tp, r2(d.tc - d.tp), gv(d.tc, d.tp), d.qc, d.qp]);
    return rows;
  };
  const monthHead = [['الشهر', String(year), String(cy), 'الفرق', 'النمو %', `كمية ${year}`, `كمية ${cy}`]];
  const famHead = [['الفاميلي', String(year), String(cy), 'الفرق', 'النمو %', '% من مبيعاته', `كمية ${year}`, `كمية ${cy}`]];
  const famRows = (d) => group(d.cur, d.prev, (r) => r.family, (r) => r.family).map((f) => [f.name, r2(f.cur), r2(f.prev), r2(f.cur - f.prev), gv(f.cur, f.prev), d.tc ? Math.round((f.cur / d.tc) * 1000) / 10 : '', f.qc, f.qp]);
  const lineHead = ['تاريخ التسليم', 'رقم الفاتورة', 'رقم الطلبية', 'الكود', 'الصنف', 'الفاميلي', 'الكمية', 'القيمة', 'النوع'];
  const lineRow = (r) => [r.date, String(r.invoiceNo || ''), String(r.orderNumber || ''), r.sku, r.product, r.family, r.qty, r2(r.net), r.kind];
  const sheets = [];
 
  const full = (d) => {
    const c = d.c, tpg = getDealerTargetProgress(c.id, year), groups = getWhiteSpaceGroups();
    const orders = new Set(d.cur.filter((r) => r.kind === 'بيع').map((r) => r.invoiceNo || r.orderNumber)).size;
    const bought = groups.filter((g) => d.cur.some((r) => g.tags.some((t) => hasCat(r.category, t))));
    const t0 = title('تاجر 360', c);
    const sum = [...t0, ['البند', 'القيمة'], ['مبيعات المدة', d.tc], [`نفس المدة ${cy}`, d.tp], ['الفرق', r2(d.tc - d.tp)], ['النمو %', gv(d.tc, d.tp)], ['الكمية (قطع)', d.qc], [`كمية ${cy}`, d.qp],
      ['عدد الفواتير', orders], ['متوسط الفاتورة', orders ? r2(d.tc / orders) : ''], ['آخر شراء', d.last || ''], ['رصيد العميل (شامل الضريبة)', r2(getCustomerBalance(c.id))], ['نوع العميل', customerPayType(c) === 'cash' ? 'كاش' : 'ائتمان'],
      ['الحد الائتماني', customerPayType(c) === 'cash' ? 'متوقف (كاش)' : Number(c.creditLimit) || 0], ['White Space (فاميلي اشتراها)', `${bought.length}/${groups.length}`],
      [`التارجت ${year}`, tpg.hasTargets ? `${tpg.reachedCount ? DEALER_SLAB_NAMES[tpg.reachedCount - 1] : 'لسه تحت Slab 1'} — شغال على ${tpg.focus.slab ? tpg.focus.slab.name : '-'}` : 'مفيش تارجت']];
    sheets.push({ name: 'الملخص', rows: sum, headerRow: t0.length, moneyCols: [1], widths: [34, 30] });
    const t1 = title('شهري', c), mrows = monthTable(d);
    sheets.push({ name: 'شهري', rows: [...t1, ...monthHead, ...mrows], headerRow: t1.length, totalRow: t1.length + mrows.length, moneyCols: [1, 2, 3], widths: [14, 16, 16, 16, 10, 12, 12] });
    const t2 = title('الفاميلي', c), frows = famRows(d);
    sheets.push({ name: 'الفاميلي', rows: [...t2, ...famHead, ...frows], headerRow: t2.length, moneyCols: [1, 2, 3], widths: [22, 16, 16, 16, 10, 14, 12, 12] });
    const t3 = title('الأصناف', c), prows = group(d.cur, d.prev, (r) => r.productId || r.sku, (r) => r.product).map((p) => [p.row.sku, p.name, p.row.family, p.qc, r2(p.cur), p.qp, r2(p.prev), gv(p.cur, p.prev)]);
    sheets.push({ name: 'الأصناف', rows: [...t3, ['الكود', 'الصنف', 'الفاميلي', `كمية ${year}`, `قيمة ${year}`, `كمية ${cy}`, `قيمة ${cy}`, 'النمو %'], ...prows], headerRow: t3.length, moneyCols: [4, 6], widths: [18, 46, 18, 12, 16, 12, 16, 10] });
    const allCur = facts.filter((r) => inR(r, year)), t4 = title('White Space', c), wrows = groups.map((g) => {
      const mineQ = sumBy(d.cur.filter((r) => g.tags.some((t) => hasCat(r.category, t))), 'qty');
      let sug = '';
      if (!mineQ) { const m = new Map(); allCur.filter((r) => g.tags.some((t) => hasCat(r.category, t))).forEach((r) => m.set(r.sku || r.product, (m.get(r.sku || r.product) || 0) + r.qty)); sug = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]).join('، '); }
      return [g.name, mineQ ? 'اشترى' : 'لسه', mineQ, sug];
    });
    sheets.push({ name: 'White Space', rows: [...t4, ['المجموعة', 'الحالة', 'الكمية في المدة', 'الأكتر مبيعاً عند باقي التجار (للناقصة)'], ...wrows], headerRow: t4.length, widths: [22, 10, 16, 40] });
    if (withLines) {
      const t5 = title('المسحوبات', c), lrows = d.cur.slice().sort((a, b) => a.date.localeCompare(b.date)).map(lineRow);
      lrows.push(['الإجمالي', '', '', '', '', '', d.qc, d.tc, '']);
      sheets.push({ name: 'المسحوبات', rows: [...t5, lineHead, ...lrows], headerRow: t5.length, totalRow: t5.length + lrows.length, moneyCols: [7], widths: [13, 14, 14, 16, 46, 18, 9, 14, 8] });
    }
    const t6 = title('مخزونه وسيل أوت', c), srows = getDealerSellThrough(c.id, { from, to }).map((r) => [r.sku, r.name, r.sellIn, r.sellOut, r.count === null ? '' : r.count, r.countDate || '', r.est === null ? '' : r.est]);
    sheets.push({ name: 'مخزونه وسيل أوت', rows: [...t6, ['الكود', 'الصنف', 'سيل إن (المدة)', 'سيل أوت (المدة)', 'آخر عدّ', 'تاريخ العدّ', 'مخزون تقديري'], ...srows], headerRow: t6.length, widths: [18, 46, 14, 14, 10, 12, 14] });
  };
 
  const compact = (d) => {
    const c = d.c, top = [...title('تاجر 360', c), ['مبيعات المدة', d.tc], [`نفس المدة ${cy}`, d.tp], ['النمو %', gv(d.tc, d.tp)], ['آخر شراء', d.last || ''], ['رصيد العميل (شامل الضريبة)', r2(bal[c.id] || 0)], []];
    const mrows = monthTable(d), frows = famRows(d);
    sheets.push({ name: c.name, rows: [...top, ...monthHead, ...mrows, [], ...famHead, ...frows], headerRow: top.length, totalRow: top.length + 1 + mrows.length - 1, moneyCols: [1, 2, 3], widths: [26, 16, 16, 16, 10, 14, 12, 12] });
  };
 
  if (customerIds && customerIds.length === 1) {
    const c = customers.find((x) => x.id === customerIds[0]);
    if (!c) return { sheets: [], dealers: 0 };
    full(calc(c));
    return { sheets, dealers: 1 };
  }
  const want = customerIds ? new Set(customerIds) : null;
  const list = customers.filter((c) => !want || want.has(c.id)).map(calc).filter((d) => d.tc || d.tp).sort((a, b) => b.tc - a.tc);
  if (!list.length) return { sheets: [], dealers: 0 };
  const t0 = title('تاجر 360: ملخص التجار', null);
  const srows = list.map((d) => [d.c.name, d.c.code || '', customerPayType(d.c) === 'cash' ? 'كاش' : 'ائتمان', d.tc, d.tp, r2(d.tc - d.tp), gv(d.tc, d.tp), d.qc, d.last || '', d.last ? daysSince(d.last) : '',
    new Set(d.cur.filter((r) => r.kind === 'بيع').map((r) => r.invoiceNo || r.orderNumber)).size, r2(bal[d.c.id] || 0), Number(d.c.creditLimit) || 0]);
  srows.push(['الإجمالي', '', '', r2(sumBy(list, 'tc')), r2(sumBy(list, 'tp')), r2(sumBy(list, 'tc') - sumBy(list, 'tp')), gv(sumBy(list, 'tc'), sumBy(list, 'tp')), sumBy(list, 'qc'), '', '', '', '', '']);
  sheets.push({ name: 'ملخص التجار', rows: [...t0, ['التاجر', 'الكود', 'النوع', 'مبيعات المدة', `نفس المدة ${cy}`, 'الفرق', 'النمو %', 'الكمية', 'آخر شراء', 'من (يوم)', 'فواتير', 'الرصيد (شامل الضريبة)', 'الحد الائتماني'], ...srows],
    headerRow: t0.length, totalRow: t0.length + srows.length, moneyCols: [3, 4, 5, 11, 12], widths: [28, 14, 9, 16, 16, 16, 10, 10, 12, 10, 9, 18, 14] });
  if (withLines) {
    const tl = title('المسحوبات', null), lrows = [];
    list.forEach((d) => d.cur.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach((r) => lrows.push([d.c.name, ...lineRow(r)])));
    sheets.push({ name: 'كل المسحوبات', rows: [...tl, ['التاجر', ...lineHead], ...lrows], headerRow: tl.length, moneyCols: [8], widths: [26, 13, 14, 14, 16, 46, 18, 9, 14, 8] });
  }
  list.forEach(compact);
  return { sheets, dealers: list.length };
}
 
