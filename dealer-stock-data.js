/**
 * دوال داتا خاصة بصفحة مخزون التجار (dealer-stock.html).
 * ملف مستقل: erp-data-layer.js ما اتلمسش. التخزين في نفس جدول erp_dealer_stock في localStorage
 * (سجل عدّ: سطر لكل صنف في كل عدّ، وآخر عدّ للصنف هو اللي بيتحسب).
 * القاعدة: عدّ واحد للصنف في اليوم الواحد (لو عدّيت نفس الصنف تاني في نفس اليوم، الجديد بيحل محل القديم).
 */
import { localDay, localToday, getAll, getSetting, STORAGE_KEYS, getDealerSellThrough, productCodeAndDesc, productFamily, getModelFamily, isProductHidden } from './erp-data-layer.js?v=rz1';
 
import { NET_DIV } from './erp-constants.js?v=r2';
export const NET = NET_DIV; // أسعار اللست شاملة الضريبة، والقيمة هنا صافي ÷1.14
const KEY = STORAGE_KEYS.DEALER_STOCK;
// تصفير مخزون التجار: أي عدّ قبل علامة التصفير مش بيتحسب (السجل بيفضل موجود للتاريخ)
const dealerClearedAt = () => { const r = getSetting('dealerStockReset', null); return r && r.clearedAt ? r.clearedAt : null; };
const liveRecs = () => { const c = dealerClearedAt(); return getAll(KEY).filter((r) => !c || (r.createdAt || r.date) > c); };
const dayOf = (d) => localDay(d);
const todayStr = () => localToday();
export const ageDays = (d) => (d ? Math.max(0, Math.floor((Date.now() - new Date(dayOf(d)).getTime()) / 86400000)) : null);
const STATUS_ORDER = { zero: 0, est_zero: 1, uncounted_selling: 2, stale: 3, uncounted: 4, ok: 5 };
 
function writeAll(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    localStorage.setItem(STORAGE_KEYS.META, JSON.stringify({ lastUpdated: new Date().toISOString() }));
  } catch (e) {
    throw new Error('تعذّر الحفظ — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');
  }
}
 
/**
 * صفوف مخزون تاجر واحد: كل صنف اتعدّ، أو اتورّد، أو اتباع (سيل أوت) في آخر سنة.
 * count = آخر عدّ، est = المخزون التقديري (آخر عدّ + المسلَّم بعده − سيل أوت بعده)، movement = est − count.
 * status: zero / est_zero / uncounted_selling / stale / uncounted / ok
 */
export function getDealerStockRows(customerId, { staleDays = 30, sinceDays = 365 } = {}) {
  const from = localDay(new Date(Date.now() - sinceDays * 86400000));
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const recs = liveRecs().filter((r) => r.customerId === customerId).sort((a, b) => new Date(b.date) - new Date(a.date));
  const latest = new Map(), prev = new Map();
  recs.forEach((r) => {
    const l = latest.get(r.productId);
    if (!l) latest.set(r.productId, r);
    else if (!prev.has(r.productId) && dayOf(r.date) !== dayOf(l.date)) prev.set(r.productId, r);
  });
  return getDealerSellThrough(customerId, { from }).map((r) => {
    const p = pMap.get(r.productId), cd = productCodeAndDesc(p), pv = prev.get(r.productId);
    const price = p ? Number(p.basePrice) || 0 : 0, zeroPrice = !(price > 0), age = r.countDate ? ageDays(r.countDate) : null;
    let status = 'ok';
    if (r.count === null) status = r.sellOut > 0 ? 'uncounted_selling' : 'uncounted';
    else if (r.est !== null && r.est <= 0) status = r.count === 0 ? 'zero' : 'est_zero';
    else if (age > staleDays) status = 'stale';
    return {
      productId: r.productId, code: r.sku || cd.code || '', desc: cd.desc || r.name || '', family: p ? getModelFamily(r.sku || cd.code || p.sku, p.category) : 'بدون تصنيف', price, zeroPrice,
      count: r.count, countDate: r.countDate, age, prevCount: pv ? pv.qty : null, prevDate: pv ? dayOf(pv.date) : null,
      change: r.count !== null && pv ? r.count - pv.qty : null, movement: r.count !== null && r.est !== null ? r.est - r.count : null,
      est: r.est, sellIn: r.sellIn, sellOut: r.sellOut, valueNet: r.count !== null ? (r.count * price) / NET : 0, status };
  }).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.code.localeCompare(b.code));
}
 
/** ملخص كل التجار: عدد الأصناف المعدودة، القطع، القيمة (صافي)، آخر عدّ وعمره، أصناف رصيدها التقديري صفر، أصناف بتتباع ومفيش عدّ ليها */
export function getStockOverview({ staleDays = 30 } = {}) {
  const withCounts = new Set(liveRecs().map((r) => r.customerId));
  return getAll(STORAGE_KEYS.CUSTOMERS).map((c) => {
    if (!withCounts.has(c.id)) return { customer: c, hasCount: false, items: 0, units: 0, valueNet: 0, lastDate: null, daysSince: null, zeroItems: 0, uncountedSelling: 0, stale: false };
    const rows = getDealerStockRows(c.id, { staleDays }), counted = rows.filter((r) => r.count !== null);
    const lastDate = counted.reduce((m, r) => (!m || r.countDate > m ? r.countDate : m), null), age = lastDate ? ageDays(lastDate) : null;
    return {
      customer: c, hasCount: counted.length > 0, items: counted.length, units: counted.reduce((s, r) => s + r.count, 0), valueNet: counted.reduce((s, r) => s + r.valueNet, 0),
      lastDate, daysSince: age, zeroItems: rows.filter((r) => r.est !== null && r.est <= 0).length, uncountedSelling: rows.filter((r) => r.status === 'uncounted_selling').length, stale: age !== null && age > staleDays };
  });
}
 
/** يحفظ عدّ جديد: entries = [{productId, qty}]. نفس الصنف في نفس اليوم بيتستبدل. بيرمي خطأ لو التاريخ في المستقبل أو المساحة ممتلئة */
export function saveCount(customerId, entries, date) {
  const today = todayStr(), day = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : today;
  if (day > today) throw new Error('تاريخ العدّ في المستقبل');
  const byPid = new Map();
  (entries || []).forEach((e) => {
    if (!e || !e.productId || e.qty === '' || e.qty === null || e.qty === undefined) return;
    const q = Math.floor(Number(e.qty));
    if (Number.isFinite(q) && q >= 0) byPid.set(e.productId, q);
  });
  if (!byPid.size) return { saved: 0, replaced: 0 };
  const stamp = day === today ? new Date().toISOString() : `${day}T12:00:00`;
  let replaced = 0;
  const kept = getAll(KEY).filter((r) => {
    const hit = r.customerId === customerId && byPid.has(r.productId) && dayOf(r.date) === day;
    if (hit) replaced++;
    return !hit;
  });
  const now = new Date().toISOString();
  byPid.forEach((qty, productId) => kept.push({ id: `id_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, createdAt: now, customerId, productId, qty, date: stamp }));
  writeAll(kept);
  return { saved: byPid.size, replaced };
}
 
/** قراءة نص ملصوق (كود <i class="ic" data-ic="left"></i> كمية) من إكسل: بتتخطى صف العناوين، والسطور المش مفهومة بترجع في bad */
export function parseCountText(text) {
  const out = [], bad = [];
  String(text || '').split(/\r?\n/).forEach((l) => {
    const t = l.trim();
    if (!t) return;
    const parts = t.split(t.includes('\t') ? /\t/ : /;|,|\s+/).map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean);
    if (parts.length && /^(كود|code|sku|material|الكود)$/i.test(parts[0])) return;
    const q = Number((parts[1] || '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬]/g, ''));
    if (parts.length < 2 || !Number.isFinite(q) || q < 0) { bad.push(t); return; }
    out.push({ code: parts[0], qty: Math.floor(q) });
  });
  return { rows: out, bad };
}
 
/** استيراد عدّ بالنسخ واللصق (كود <i class="ic" data-ic="left"></i> كمية) بتاريخ العدّ. المطابقة بكود الصنف (SKU) حصراً */
export function importCountText(customerId, text, date) {
  const { rows, bad } = parseCountText(text);
  const bySku = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const entries = [], notFound = [];
  rows.forEach((r) => {
    const p = bySku.get(r.code.toLowerCase());
    if (!p) { notFound.push(r.code); return; }
    entries.push({ productId: p.id, qty: r.qty });
  });
  const res = saveCount(customerId, entries, date);
  return { ...res, notFound, bad };
}
 
/** سجل العدّ: لكل يوم عدّ فيه (أصناف وقطع وتفاصيل) */
export function getCountSessions(customerId) {
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p])), g = new Map();
  getAll(KEY).filter((r) => r.customerId === customerId).forEach((r) => {
    const d = dayOf(r.date), s = g.get(d) || { day: d, items: [], units: 0 }, cd = productCodeAndDesc(pMap.get(r.productId));
    s.items.push({ productId: r.productId, code: cd.code || '?', desc: cd.desc || '', qty: r.qty });
    s.units += r.qty;
    g.set(d, s);
  });
  return [...g.values()].map((s) => ({ ...s, items: s.items.sort((a, b) => a.code.localeCompare(b.code)) })).sort((a, b) => b.day.localeCompare(a.day));
}
 
/** مسح عدّ يوم معيّن لتاجر (بيرجع عدد السطور اللي اتمسحت) */
export function deleteCountSession(customerId, day) {
  const all = getAll(KEY), kept = all.filter((r) => !(r.customerId === customerId && dayOf(r.date) === day));
  if (kept.length !== all.length) writeAll(kept);
  return all.length - kept.length;
}
 
/** أكواد الأصناف النشطة (لقايمة الاقتراحات عند إضافة صنف للعدّ) */
export function listProductCodes() {
  return getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku && !isProductHidden(p)).map((p) => p.sku).sort((a, b) => a.localeCompare(b));
}
 
