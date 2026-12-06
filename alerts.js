/**
 * تنبيهات النهاردة — اللي محتاج منك اليوم، محسوب من الداتا المخزّنة في البرنامج بس (مفيش أي مصدر خارجي).
 *
 * الحدود التلاتة اللي بيشتغل عليها كل تاجر بنفسه:
 *   creditRatio  : نسبة الرصيد من حد الائتمان اللي بعدها يعتبر "قريب من الحد" (افتراضي 85%)
 *   checkDays    : كام يوم قبل استحقاق الشيك يظهر (افتراضي 7)
 *   noBuyMonths  : كام شهر بدون شراء يبقى التاجر "وقف شراء" (افتراضي 3)
 *
 * القواعد:
 *  - مفيش تنبيه من غير رقم وراه: كل سطر فيه المبلغ أو التاريخ اللي بنى عليه.
 *  - مفيش تنبيه من حد ملهوش داتا: تاجر من غير حد ائتمان مكتوب = صفر تنبيه ائتمان (مش "متعدّي").
 *  - الشيكات المفتوحة بس (في الحيازة / مسلَّم للمكتب / مودع بالبنك) هي اللي بتتنبه.
 *  - أي حاجة الداتا ناقصة بتتقال صريح في missing، مش شاشة فاضية مطمنة.
 */
import {
  getAll, STORAGE_KEYS, getSetting, setSetting, getCustomerBalance, customerPayType, isTradeDealer,
  getDeliveredLines, localDay, localToday,
} from './erp-data-layer.js?v=fu11';

export const ALERT_DEFAULTS = { creditRatio: 85, checkDays: 7, noBuyMonths: 3 };
const OPEN_CHECK = ['holding', 'delivered_office', 'deposited_bank'];
const dayMs = 86400000;

const clampNum = (v, def, min, max) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : def; };

/** الحدود الحالية، والافتراضي بيرجع لو مفيش حاجة محفوظة أو المحفوظ بايظ */
export function getAlertSettings() {
  const s = getSetting('alertSettings', null) || {};
  return {
    creditRatio: clampNum(s.creditRatio, ALERT_DEFAULTS.creditRatio, 1, 100),
    checkDays: clampNum(s.checkDays, ALERT_DEFAULTS.checkDays, 0, 365),
    noBuyMonths: clampNum(s.noBuyMonths, ALERT_DEFAULTS.noBuyMonths, 1, 36),
  };
}

/** حفظ الحدود (أي واحدة لوحدها). بيرجع الحدود بعد الحفظ */
export function setAlertSettings(patch = {}) {
  const cur = getAlertSettings();
  const next = {
    creditRatio: clampNum(patch.creditRatio ?? cur.creditRatio, cur.creditRatio, 1, 100),
    checkDays: clampNum(patch.checkDays ?? cur.checkDays, cur.checkDays, 0, 365),
    noBuyMonths: clampNum(patch.noBuyMonths ?? cur.noBuyMonths, cur.noBuyMonths, 1, 36),
  };
  setSetting('alertSettings', next);
  return next;
}

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
/** تاريخ بشكل يوم/شهر/سنة — أسهل في القراءة جوه نص عربي من 2026-12-01 */
const dmy = (d) => { const s = localDay(d); if (!s) return '-'; const [y, m, dd] = s.split('-'); return `${dd}/${m}/${y}`; };
const fmt2 = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const dayNum = (d) => { const s = localDay(d); if (!s) return NaN; const [y, m, dd] = s.split('-').map(Number); return Date.UTC(y, (m || 1) - 1, dd || 1); };
const daysBetween = (from, to) => Math.round((dayNum(to) - dayNum(from)) / dayMs);

/** فرق بالميلادي: كام شهر وكام يوم */
function monthsDays(from, to) {
  const a = localDay(from), b = localDay(to);
  if (!a || !b) return null;
  const [ay, am, ad] = a.split('-').map(Number), [by, bm, bd] = b.split('-').map(Number);
  let months = (by - ay) * 12 + (bm - am);
  const anchor = (m) => Date.UTC(ay, am - 1 + m, ad);
  if (anchor(months) > Date.UTC(by, bm - 1, bd)) months -= 1;
  const days = Math.round((Date.UTC(by, bm - 1, bd) - anchor(months)) / dayMs);
  return { months: Math.max(0, months), days: Math.max(0, days) };
}
const arMonths = (n) => (n === 1 ? 'شهر' : n === 2 ? 'شهرين' : n <= 10 ? `${n} شهور` : `${n} شهر`);
const arDays = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوم`);

/** "قبل 3 شهور و12 يوم" من تاريخ لتاريخ */
export function agoText(from, to) {
  const md = monthsDays(from, to);
  if (!md) return '';
  if (!md.months && !md.days) return 'النهاردة';
  const parts = [];
  if (md.months) parts.push(arMonths(md.months));
  if (md.days) parts.push(arDays(md.days));
  return 'قبل ' + parts.join(' و');
}

/** تاريخ قبل كام شهر بالميلادي (آخر يوم في الشهر لو اليوم مش موجود فيه) */
function monthsBefore(today, months) {
  const [y, m, d] = localDay(today).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 - months, d));
  if (dt.getUTCDate() !== d) dt.setUTCDate(0);
  const p2 = (x) => String(x).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${p2(dt.getUTCMonth() + 1)}-${p2(dt.getUTCDate())}`;
}

/**
 * التنبيهات نفسها.
 * tradeOnly=true (الافتراضي في الصفحة): التجارة بس، وكل قسم بيقول كام تنبيه برّه التجارة.
 * بيرجع { today, settings, groups, missing, total, hidden }
 * كل item: { key, name, text, href, tone }
 */
export function getTodayAlerts({ tradeOnly = true } = {}) {
  const today = localToday();
  const st = getAlertSettings();
  const custs = getAll(STORAGE_KEYS.CUSTOMERS);
  const cById = new Map(custs.map((c) => [c.id, c]));
  const inScope = (c) => !!c && (!tradeOnly || isTradeDealer(c.code));
  const missing = [];

  // ---------- 1) حد الائتمان ----------
  const creditAll = [];
  custs.filter((c) => customerPayType(c) !== 'cash' && Number(c.creditLimit) > 0).forEach((c) => {
    const bal = Number(getCustomerBalance(c.id)) || 0, lim = Number(c.creditLimit);
    if (bal <= 0) return; // رصيد صفر أو دائن: مفيش حاجة قرب الحد
    const pct = (bal / lim) * 100;
    if (pct < st.creditRatio) return;
    creditAll.push({
      key: c.id, customerId: c.id, name: c.name, balance: bal, limit: lim, pct: Math.round(pct), over: bal > lim, headroom: Math.round((lim - bal) * 100) / 100,
      text: bal > lim
        ? `الرصيد ${fmt(bal)} من حد ${fmt(lim)} — تعدّى الحد بـ ${fmt(bal - lim)}`
        : `الرصيد ${fmt(bal)} من حد ${fmt(lim)} — ${Math.round(pct)}% من الحد، فاضل ${fmt(lim - bal)}`,
      href: `customers.html?c=${encodeURIComponent(c.id)}`,
      tone: bal > lim ? 'danger' : 'warn',
    });
  });
  creditAll.sort((a, b) => b.pct - a.pct);
  if (!custs.length) missing.push('مفيش تجار مسجلين في البرنامج، فالتنبيهات مش هتلاقي حاجة تحسبها.');
  else if (!custs.some((c) => customerPayType(c) !== 'cash' && Number(c.creditLimit) > 0)) {
    missing.push('مفيش حد ائتمان مكتوب لأي تاجر — تنبيه الحد ساكت لحد ما تكتب الحد في صفحة العملاء (الحد بتاعك انت، مفيش حاجة بتملاه لوحدها).');
  }

  // ---------- 2) الشيكات ----------
  const checks = getAll(STORAGE_KEYS.CHECKS).filter((k) => OPEN_CHECK.includes(k.status) && k.dueDate);
  const dueSoon = [], overdue = [];
  checks.forEach((k) => {
    const c = cById.get(k.customerId);
    const left = daysBetween(today, k.dueDate); // موجب = لسه فاضل، سالب = فات
    const item = {
      key: k.id, checkId: k.id, customerId: k.customerId, name: c ? c.name : '(تاجر محذوف)', amount: Number(k.amount) || 0, dueDate: localDay(k.dueDate), left,
      href: `checks.html?check=${encodeURIComponent(k.id)}`,
      tone: left < 0 ? 'danger' : 'warn',
    };
    if (left < 0) {
      overdue.push({ ...item, text: `شيك ${k.checkNumber ? `رقم ${k.checkNumber} ` : ''}بمبلغ ${fmt2(k.amount)} — استحقاقه ${dmy(k.dueDate)}، فات ${arDays(-left)}` });
    } else if (left <= st.checkDays) {
      dueSoon.push({ ...item, text: `شيك ${k.checkNumber ? `رقم ${k.checkNumber} ` : ''}بمبلغ ${fmt2(k.amount)} — استحقاقه ${dmy(k.dueDate)} (${left === 0 ? 'النهاردة' : `فاضل ${arDays(left)}`})` });
    }
  });
  overdue.sort((a, b) => a.left - b.left);
  dueSoon.sort((a, b) => a.left - b.left);
  if (!getAll(STORAGE_KEYS.CHECKS).length) missing.push('مفيش أي شيك مسجل في البرنامج — تنبيهات الشيكات هتفضل فاضية لحد ما تسجل شيك من صفحة التحصيل.');

  // ---------- 3) وقفوا الشراء ----------
  const lastBuy = new Map();
  getDeliveredLines().forEach((l) => {
    if (!l.customerId || !l.date) return;
    const d = localDay(l.date), cur = lastBuy.get(l.customerId);
    if (!cur || d > cur) lastBuy.set(l.customerId, d);
  });
  const cutoff = monthsBefore(today, st.noBuyMonths);
  const stoppedAll = [];
  lastBuy.forEach((last, id) => {
    const c = cById.get(id);
    if (!c || last >= cutoff) return;
    const bal = Number(getCustomerBalance(id)) || 0;
    stoppedAll.push({
      key: id, customerId: id, name: c.name, lastDate: last, days: daysBetween(last, today), balance: bal,
      text: `آخر شراء ${dmy(last)} — ${agoText(last, today)}${bal > 0 ? ` — عليه ${fmt(bal)}` : ''}`,
      href: `customers.html?c=${encodeURIComponent(id)}`,
      tone: bal > 0 ? 'warn' : 'muted',
    });
  });
  stoppedAll.sort((a, b) => b.days - a.days);
  if (!lastBuy.size) missing.push('مفيش مبيعات مسلَّمة متسجلة — مش قادر أعرف مين وقف شراء. التنبيه ده محتاج تاريخ تسليم لكل أوردر.');

  const group = (id, label, all, empty, moreHref) => {
    const items = all.filter((i) => inScope(cById.get(i.customerId)));
    return { id, label, items, hidden: all.length - items.length, empty, moreHref };
  };

  const groups = [
    group('credit', '💳 قربوا من حد الائتمان', creditAll,
      custs.some((c) => customerPayType(c) !== 'cash' && Number(c.creditLimit) > 0) ? '✅ مفيش تاجر وصل للنسبة اللي حددتها.' : 'مفيش حد ائتمان مكتوب لأي تاجر، فالقسم ده مش هيشتغل.',
      'customers.html?f=over'),
    group('overdue', '⏰ شيكات فات استحقاقها', overdue, '✅ مفيش شيك مفتوح فات استحقاقه.', 'checks.html'),
    group('dueSoon', '📅 شيكات مستحقة قريب', dueSoon, '✅ مفيش شيك مستحق في المدة اللي حددتها.', 'checks.html'),
    group('stopped', '🛑 وقفوا الشراء', stoppedAll,
      lastBuy.size ? `✅ مفيش تاجر وقف شراء أكتر من ${arMonths(st.noBuyMonths)}.` : 'مفيش مبيعات مسلَّمة متسجلة، فمش قادر أحسب آخر شراء.',
      'customers.html'),
  ];

  const total = groups.reduce((s, g) => s + g.items.length, 0);
  const hidden = groups.reduce((s, g) => s + g.hidden, 0);
  return { today, settings: st, groups, missing, total, hidden };
}
