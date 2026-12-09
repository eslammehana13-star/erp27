/**
 * الأصناف البطيئة — الموديلات اللي عند التاجر ولسه ما اتباعتش في مدة هو بيحددها.
 *
 * المصادر (كلها داتا مخزّنة في البرنامج، مفيش أي حاجة مخترعة):
 *   - الكمية اللي عند التاجر: آخر عدّ مخزون مسجل للصنف (erp_dealer_stock)، ومعاه تاريخ العدّ نفسه.
 *   - آخر بيع: عمليات السيل أوت الفعلية (الـ add اللي ما اتلغاش) لكل تاجر وصنف، ومنها "آخر بيع في أي مكان" للصنف.
 *   - القيمة: الكمية × سعر اللست الحالي. مفيش تكلفة مخزّنة في البرنامج، فالصفحة بتتكلم عن قيمة بسعر اللست وبس — مفيش هامش ولا ربح.
 *
 * قواعد:
 *   - "من غير بيع مسجل" مش دليل على إن الصنف بطيء، فبيتحسب قسم لوحده تحت، مش على قمة القايمة.
 *   - العدّ الأقدم من المدة نفسها بيخرج من الإجمالي الرئيسي وبيتجمع لوحده كـ"على جرد قديم".
 *   - كل سطر شايل تاريخ العدّ اللي الكمية راكبة عليه، ولو العدّ قديم بيتعلّم عليه.
 *   - مفيش بيع مسجل = مش معروف آخر بيع، وبيتعرض كده صريح مش كتاريخ وهمي.
 */
import {
  getAll, STORAGE_KEYS, getSetting, setSetting, getSelloutEffective, getDealerStock, productCodeAndDesc,
  productFamily, getModelFamily, getPriceHistory, getTradeDealers, localDay, localToday,
} from './erp-data-layer.js?v=fu28';

export const SLOW_DEFAULTS = { days: 90, staleDays: 30 };
const dayMs = 86400000;
const clamp = (v, def, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : def; };
// كود التاجر: نفس تطبيع باقي البرنامج (بدون أصفار بادئة، حروف صغيرة). أكواد الموديلات بتتطابق بنفسها بالظبط.
const normDealer = (s) => String(s || '').trim().replace(/^0+/, '').toLowerCase();

const dayNum = (d) => { const s = localDay(d); if (!s) return NaN; const [y, m, dd] = s.split('-').map(Number); return Date.UTC(y, (m || 1) - 1, dd || 1); };
const daysBetween = (from, to) => Math.round((dayNum(to) - dayNum(from)) / dayMs);

/** إعدادات الصفحة: المدة (افتراضي 90 يوم) والتجارة بس (افتراضي آه) */
export function getSlowSettings() {
  const s = getSetting('slowModels', null) || {};
  return { days: clamp(s.days, SLOW_DEFAULTS.days, 7, 730), tradeOnly: s.tradeOnly !== false };
}
export function setSlowSettings(patch = {}) {
  const cur = getSlowSettings();
  const next = {
    days: clamp(patch.days ?? cur.days, cur.days, 7, 730),
    tradeOnly: patch.tradeOnly === undefined ? cur.tradeOnly : !!patch.tradeOnly,
  };
  setSetting('slowModels', next);
  return next;
}

/**
 * الحساب كله.
 * بيرجع { today, settings, dealers, noSale, models, modelsNoSale, totals, oldTotals, noSaleTotals, missing, hidden }
 * dealers[]: { customerId, name, code, trade, items[], qty, value, oldQty, oldValue, oldestCount, staleItems }
 * models[]:  { productId, code, desc, family, dealers, qty, value, oldQty, oldValue, lastSale, daysSinceSale, soldRecently, oldestCount, staleCount, staleDealers }
 */
export function getSlowModels(opts = {}) {
  const st = getSlowSettings();
  const win = clamp(opts.days ?? st.days, st.days, 7, 730);
  const tradeOnly = opts.tradeOnly === undefined ? st.tradeOnly : !!opts.tradeOnly;
  const staleDays = clamp(opts.staleDays ?? SLOW_DEFAULTS.staleDays, SLOW_DEFAULTS.staleDays, 1, 365);
  const today = localToday();
  const missing = [];

  const prods = getAll(STORAGE_KEYS.PRODUCTS);
  const pById = new Map(prods.map((p) => [p.id, p]));
  const pBySku = new Map(prods.filter((p) => p.sku).map((p) => [String(p.sku).trim().toLowerCase(), p]));
  const custs = getAll(STORAGE_KEYS.CUSTOMERS);
  const cByCode = new Map(custs.filter((c) => c.code).map((c) => [normDealer(c.code), c]));
  // نطاق التجارة: مقارنة بكود التاجر بعد التطبيع
  const tradeSet = new Set(getTradeDealers().map(normDealer));
  const isTrade = (c) => !tradeSet.size || tradeSet.has(normDealer(c.code));
  // تاريخ الأسعار مرة واحدة (قراءة الإعدادات لكل سطر بتتقل مع الداتا الكبيرة): آخر سعر مسجل للموديل
  const hist = getPriceHistory().models || {};
  const priceOf = (code) => {
    const h = hist[String(code || '').trim()];
    if (!h || !h.length) return 0;
    let best = h[0];
    h.forEach((x) => { if (x.d > best.d) best = x; });
    return Number(best.p) || 0;
  };

  // آخر بيع: لكل تاجر وصنف، ولكل صنف في أي مكان + الأكواد اللي مش في الكتالوج
  const lastSale = new Map(), lastAny = new Map(), soldByDealer = new Map();
  const unknownCodes = new Set();
  let unknownOps = 0;
  getSelloutEffective().forEach((o) => {
    const p = pBySku.get(String(o.code || '').trim().toLowerCase());
    if (!p) { unknownOps++; if (o.code) unknownCodes.add(String(o.code).trim()); return; }
    const d = localDay(o.date);
    if (!d) return;
    const c = cByCode.get(normDealer(o.cc));
    if (c) {
      const k = `${c.id}|${p.id}`, cur = lastSale.get(k);
      if (!cur || d > cur) lastSale.set(k, d);
      if (!soldByDealer.has(c.id)) soldByDealer.set(c.id, new Set());
      soldByDealer.get(c.id).add(p.id);
    }
    const cur2 = lastAny.get(p.id);
    if (!cur2 || d > cur2) lastAny.set(p.id, d);
  });

  let anyCount = false, uncounted = 0, noPrice = 0;
  const allDealers = [], noSale = [];
  custs.forEach((c) => {
    const counts = getDealerStock(c.id);
    const counted = new Set(counts.map((r) => r.productId));
    if (counts.length) anyCount = true;
    // أصناف اتباعت عنده ومفيش لها عدّ: مش داخلة الحساب، وبتتقال
    let mineUncounted = 0;
    (soldByDealer.get(c.id) || new Set()).forEach((pid) => { if (!counted.has(pid)) mineUncounted++; });
    uncounted += mineUncounted;
    const items = [];
    counts.forEach((r) => {
      const qty = Number(r.qty) || 0;
      if (qty <= 0) return;
      const p = pById.get(r.productId);
      if (!p) return;
      const cd = productCodeAndDesc(p);
      const code = cd.code || '';
      const listPrice = priceOf(code);
      const price = listPrice > 0 ? listPrice : (Number(p.basePrice) || 0);
      const countDate = localDay(r.date);
      const countAge = daysBetween(countDate, today);
      const sale = lastSale.get(`${c.id}|${r.productId}`) || null;
      const daysSinceSale = sale ? daysBetween(sale, today) : null;
      if (daysSinceSale !== null && daysSinceSale < win) return; // بيتباع في المدة  مش بطيء
      if (!(price > 0)) noPrice++;
      const row = {
        customerId: c.id, dealerName: c.name, trade: isTrade(c),
        productId: r.productId, code, desc: cd.desc || p.name, family: getModelFamily(code, p.category),
        qty, price, value: Math.round(qty * price * 100) / 100,
        countDate, countAge, staleCount: countAge > staleDays,
        lastSale: sale, daysSinceSale, noPrice: !(price > 0),
        oldCount: countAge > win, // العدّ نفسه أقدم من المدة اللي بنحكم بيها
      };
      if (!sale) noSale.push(row); else items.push(row);
    });
    if (!items.length) return;
    items.sort((a, b) => b.daysSinceSale - a.daysSinceSale || b.value - a.value);
    const fresh = items.filter((i) => !i.oldCount), old = items.filter((i) => i.oldCount);
    allDealers.push({
      customerId: c.id, name: c.name, code: c.code || '', trade: isTrade(c), items,
      qty: fresh.reduce((s, i) => s + i.qty, 0), value: Math.round(fresh.reduce((s, i) => s + i.value, 0) * 100) / 100,
      oldQty: old.reduce((s, i) => s + i.qty, 0), oldValue: Math.round(old.reduce((s, i) => s + i.value, 0) * 100) / 100,
      oldestCount: items.reduce((m, i) => (!m || i.countDate < m ? i.countDate : m), ''),
      staleItems: items.filter((i) => i.staleCount).length,
    });
  });

  const dealers = allDealers.filter((d) => !tradeOnly || d.trade).sort((a, b) => b.value - a.value || b.oldValue - a.oldValue);
  const noSaleRows = noSale.filter((r) => !tradeOnly || r.trade)
    .sort((a, b) => b.value - a.value || String(a.countDate).localeCompare(String(b.countDate)));
  const hiddenDealers = allDealers.length - dealers.length;

  // لكل صنف: كام تاجر شايله، وقد إيه من غير بيع (من الصفوف اللي ليها بيع مسجل بس)
  const mMap = new Map();
  dealers.forEach((d) => d.items.forEach((i) => {
    const x = mMap.get(i.productId) || { productId: i.productId, code: i.code, desc: i.desc, family: i.family, dealers: 0, qty: 0, value: 0, oldQty: 0, oldValue: 0, oldestCount: '', staleDealers: 0 };
    x.dealers += 1;
    if (i.oldCount) { x.oldQty += i.qty; x.oldValue = Math.round((x.oldValue + i.value) * 100) / 100; }
    else { x.qty += i.qty; x.value = Math.round((x.value + i.value) * 100) / 100; }
    if (!x.oldestCount || i.countDate < x.oldestCount) x.oldestCount = i.countDate;
    if (i.staleCount) x.staleDealers += 1;
    mMap.set(i.productId, x);
  }));
  const models = [...mMap.values()].map((x) => {
    const sale = lastAny.get(x.productId) || null;
    const daysSinceSale = sale ? daysBetween(sale, today) : null;
    return {
      ...x, lastSale: sale, daysSinceSale,
      soldRecently: daysSinceSale !== null && daysSinceSale < win,
      staleCount: x.oldestCount ? daysBetween(x.oldestCount, today) > staleDays : false,
    };
  }).sort((a, b) => (Number(a.soldRecently) - Number(b.soldRecently)) || b.daysSinceSale - a.daysSinceSale || b.value - a.value);

  // لكل صنف: اللي مفيش له بيع مسجل في أي مكان
  const mnMap = new Map();
  noSaleRows.forEach((r) => {
    const x = mnMap.get(r.productId) || { productId: r.productId, code: r.code, desc: r.desc, family: r.family, dealers: 0, qty: 0, value: 0, oldestCount: '', staleDealers: 0 };
    x.dealers += 1; x.qty += r.qty; x.value = Math.round((x.value + r.value) * 100) / 100;
    if (!x.oldestCount || r.countDate < x.oldestCount) x.oldestCount = r.countDate;
    if (r.staleCount) x.staleDealers += 1;
    mnMap.set(r.productId, x);
  });
  const modelsNoSale = [...mnMap.values()].sort((a, b) => b.value - a.value);

  const freshRows = dealers.reduce((s, d) => s.concat(d.items.filter((i) => !i.oldCount)), []);
  const oldRows = dealers.reduce((s, d) => s.concat(d.items.filter((i) => i.oldCount)), []).concat(noSaleRows.filter((r) => r.oldCount));
  const round2 = (n) => Math.round(n * 100) / 100;

  if (!prods.length) missing.push('مفيش أصناف في الكتالوج لسه.');
  if (!custs.length) missing.push('مفيش تجار مسجلين.');
  if (!anyCount) missing.push('مفيش عدّ مخزون مسجل لأي تاجر — الصفحة دي محتاجة عدّ من صفحة «مخزون التجار» عشان تعرف التاجر شايل إيه.');
  if (!getSelloutEffective().length) missing.push('مفيش عمليات سيل أوت مسجلة، فمفيش تاريخ «آخر بيع» — كل صنف شايله تاجر هيظهر في قسم «من غير بيع مسجل».');
  if (unknownOps) missing.push(`${unknownOps} عملية سيل أوت بكود صنف مش في الكتالوج (${unknownCodes.size} كود) — مش بتتحسب في «آخر بيع». لو دي أصناف موجودة فعلًا، ضيفها للكتالوج.`);
  if (uncounted) missing.push(`${uncounted} صنف اتباع عند تجار من غير عدّ مخزون — مش داخلين الحساب (اعمل عدّ من صفحة مخزون التجار).`);
  if (noPrice) missing.push(`${noPrice} صنف من غير سعر مسجل، فقيمته في الصفحة صفر.`);

  return {
    today, settings: { days: win, staleDays, tradeOnly }, dealers, noSale: noSaleRows, models, modelsNoSale, missing, uncounted, noPrice, unknownOps, hidden: { dealers: hiddenDealers },
    totals: {
      dealers: dealers.length, models: models.length,
      qty: freshRows.reduce((s, i) => s + i.qty, 0), value: round2(freshRows.reduce((s, i) => s + i.value, 0)),
    },
    oldTotals: {
      rows: oldRows.length, qty: oldRows.reduce((s, i) => s + i.qty, 0), value: round2(oldRows.reduce((s, i) => s + i.value, 0)),
    },
    noSaleTotals: { rows: noSaleRows.length, qty: noSaleRows.reduce((s, i) => s + i.qty, 0), value: round2(noSaleRows.reduce((s, i) => s + i.value, 0)) },
  };
}
