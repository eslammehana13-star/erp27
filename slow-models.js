/**
 * الأصناف البطيئة — الموديلات اللي عند التاجر ولسه ما اتباعتش في مدة هو بيحددها.
 *
 * المصادر (كلها داتا مخزّنة في البرنامج، مفيش أي حاجة مخترعة):
 *   - الكمية اللي عند التاجر: آخر عدّ مخزون مسجل للصنف (erp_dealer_stock)، ومعاه تاريخ العدّ نفسه.
 *   - آخر بيع: عمليات السيل أوت الفعلية (الـ add اللي ما اتلغاش) لكل تاجر وصنف، ومنها "آخر بيع في أي مكان" للصنف.
 *   - القيمة: الكمية × سعر اللست الحالي. مفيش تكلفة مخزّنة في البرنامج، فالصفحة بتتكلم عن قيمة بسعر اللست وبس — مفيش هامش ولا ربح.
 *
 * قواعد:
 *   - كل سطر شايل تاريخ العدّ اللي الكمية راكبة عليه، ولو العدّ قديم بيتعلّم عليه.
 *   - صنف بيتحرك عند تاجر من غير عدّ مينفعش يتحسب "بطيء" ولا "بيتحرك" — بيتحسب ناقص داتا ويتقال.
 *   - مفيش بيع مسجل = مش معروف آخر بيع، وبيتعرض كده صريح مش كتاريخ وهمي.
 */
import {
  getAll, STORAGE_KEYS, getSetting, setSetting, getSelloutEffective, getDealerStock, productCodeAndDesc,
  productFamily, getPriceHistory, isTradeDealer, localDay, localToday,
} from './erp-data-layer.js?v=fu11';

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
 * بيرجع { today, settings, dealers, models, missing, uncounted, totals, hidden }
 * dealers[]: { customerId, name, code, trade, items[], qty, value, oldestCount }
 * models[]:  { productId, code, desc, family, dealers, qty, value, lastSale, daysSinceSale, oldestCount, staleDealers }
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
  // تاريخ الأسعار مرة واحدة (قراءة الإعدادات لكل سطر بتتقل مع الداتا الكبيرة): آخر سعر مسجل للموديل
  const hist = getPriceHistory().models || {};
  const priceOf = (code) => {
    const h = hist[String(code || '').trim()];
    if (!h || !h.length) return 0;
    let best = h[0];
    h.forEach((x) => { if (x.d > best.d) best = x; });
    return Number(best.p) || 0;
  };

  // آخر بيع: لكل تاجر وصنف، ولكل صنف في أي مكان
  const lastSale = new Map(), lastAny = new Map(), soldByDealer = new Map();
  getSelloutEffective().forEach((o) => {
    const p = pBySku.get(String(o.code || '').trim().toLowerCase());
    if (!p) return;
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
  const allDealers = [];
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
      if (daysSinceSale !== null && daysSinceSale < win) return; // بيتباع في المدة → مش بطيء
      if (!(price > 0)) noPrice++;
      items.push({
        productId: r.productId, code, desc: cd.desc || p.name, family: productFamily(p.category),
        qty, price, value: Math.round(qty * price * 100) / 100,
        countDate, countAge, staleCount: countAge > staleDays,
        lastSale: sale, daysSinceSale, noPrice: !(price > 0),
      });
    });
    if (!items.length) return;
    items.sort((a, b) => (b.daysSinceSale === null ? 1e9 : b.daysSinceSale) - (a.daysSinceSale === null ? 1e9 : a.daysSinceSale) || b.value - a.value);
    allDealers.push({
      customerId: c.id, name: c.name, code: c.code || '', trade: isTradeDealer(c.code), items,
      qty: items.reduce((s, i) => s + i.qty, 0), value: Math.round(items.reduce((s, i) => s + i.value, 0) * 100) / 100,
      oldestCount: items.reduce((m, i) => (!m || i.countDate < m ? i.countDate : m), ''),
      staleItems: items.filter((i) => i.staleCount).length,
    });
  });

  const dealers = allDealers.filter((d) => !tradeOnly || d.trade).sort((a, b) => b.value - a.value);
  const hiddenDealers = allDealers.length - dealers.length;

  // لكل صنف: كام تاجر شايله، وقد إيه من غير بيع
  const mMap = new Map();
  dealers.forEach((d) => d.items.forEach((i) => {
    const x = mMap.get(i.productId) || { productId: i.productId, code: i.code, desc: i.desc, family: i.family, dealers: 0, qty: 0, value: 0, oldestCount: '', staleDealers: 0, price: i.price };
    x.dealers += 1; x.qty += i.qty; x.value = Math.round((x.value + i.value) * 100) / 100;
    if (!x.oldestCount || i.countDate < x.oldestCount) x.oldestCount = i.countDate;
    if (i.staleCount) x.staleDealers += 1;
    mMap.set(i.productId, x);
  }));
  const models = [...mMap.values()].map((x) => {
    const sale = lastAny.get(x.productId) || null;
    const daysSinceSale = sale ? daysBetween(sale, today) : null;
    const soldRecently = daysSinceSale !== null && daysSinceSale < win;
    return { ...x, lastSale: sale, daysSinceSale, soldRecently, staleCount: x.oldestCount ? daysBetween(x.oldestCount, today) > staleDays : false };
  }).sort((a, b) => (Number(a.soldRecently) - Number(b.soldRecently)) || (b.daysSinceSale === null ? 1e9 : b.daysSinceSale) - (a.daysSinceSale === null ? 1e9 : a.daysSinceSale) || b.value - a.value);

  if (!prods.length) missing.push('مفيش أصناف في الكتالوج لسه.');
  if (!custs.length) missing.push('مفيش تجار مسجلين.');
  if (!anyCount) missing.push('مفيش عدّ مخزون مسجل لأي تاجر — الصفحة دي محتاجة عدّ من صفحة «مخزون التجار» عشان تعرف التاجر شايل إيه.');
  if (!getSelloutEffective().length) missing.push('مفيش عمليات سيل أوت مسجلة، فمفيش تاريخ «آخر بيع» — كل صنف شايله تاجر هيظهر إنه من غير بيع مسجل.');
  if (uncounted) missing.push(`${uncounted} صنف اتباع عند تجار من غير عدّ مخزون — مش داخلين الحساب (اعمل عدّ من صفحة مخزون التجار).`);
  if (noPrice) missing.push(`${noPrice} صنف من غير سعر مسجل، فقيمته في الصفحة صفر.`);

  return {
    today, settings: { days: win, staleDays, tradeOnly }, dealers, models, missing, uncounted, noPrice, hidden: { dealers: hiddenDealers },
    totals: {
      dealers: dealers.length, models: models.length,
      qty: dealers.reduce((s, d) => s + d.qty, 0),
      value: Math.round(dealers.reduce((s, d) => s + d.value, 0) * 100) / 100,
    },
  };
}
