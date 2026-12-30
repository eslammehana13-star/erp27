/**
 * ============================================================
 *  ERP Data Layer - نظام إدارة المبيعات والمخزون والعملاء
 * ============================================================
 * الفلسفة المعمارية:
 * 1) كل البيانات مخزّنة كـ "جداول" JSON منفصلة داخل localStorage
 *    (مش object واحد ضخم) لتسهيل النسخ الاحتياطي والصيانة.
 * 2) الأرصدة (رصيد العميل / كمية المخزون) لا تُخزَّن كرقم ثابت
 *    يتم تعديله مباشرة، بل تُحسَب دائماً من مجموع الحركات
 *    (Transactions). هذا يمنع تضارب البيانات ويسهّل اكتشاف الأخطاء.
 * 3) أي عملية بيع أو تحصيل تُسجَّل كـ "حركة" في جدولها الخاص
 *    (Ledger / Journal pattern) بدلاً من التعديل المباشر.
 * 4) كل العمليات المركّبة (مثل: تسجيل فاتورة بيع تؤثر على المخزون
 *    والحساب معاً) تمر عبر دوال واحدة تضمن تنفيذ كل الخطوات
 *    أو لا شيء (شبه-Transaction) لتفادي حالات البيانات الناقصة.
 * ============================================================
 */
import { VAT_PCT, NET_DIV, r2, normCode, MONTHS } from './erp-constants.js?v=r2';


import { FAMILY_MAP } from './family-map.js?v=r2';
import { parseSapDay, sapSheetMonthFirst, isRealDay } from './sap-dates.js?v=r1';
import { normFamily } from './price-list.js?v=r2';

const STORAGE_KEYS = {
  CUSTOMERS: 'erp_customers',
  PRODUCTS: 'erp_products',
  INVENTORY_TX: 'erp_inventory_transactions',
  SALES_ORDERS: 'erp_sales_orders',
  RETURNS: 'erp_sales_returns',
  AUDIT_LOG: 'erp_audit_log',
  RECEIPTS: 'erp_receipts',
  CHECKS: 'erp_checks',
  KPIS: 'erp_monthly_kpis',
  STOCK_STATUS: 'erp_stock_status_log',
  DEALER_STOCK: 'erp_dealer_stock',
  VISIT_NOTES: 'erp_visit_notes', // ملاحظات زيارات التجار
  SAP_STATEMENTS: 'erp_sap_statements', // أرصدة وحركات حسابات الساب الشهرية للعملاء المؤكدين (مش الملف الخام)
  FOLLOWUPS: 'erp_followups', // سجل المتابعة (زيارة/مكالمة/تحصيل/ورقة) مربوط بتاجر
  LEDGER_ADJUSTMENTS: 'erp_ledger_adjustments',
  BALANCE_ENTRIES: 'erp_balance_entries', // أرصدة البداية المتاريخة لكل تاجر (صفوف بتتضاف ومش بتتعدل)
  DEALER_TARGETS: 'erp_dealer_targets', // تارجت التجار (Slabs + بوتاجاز)
  SELLOUT: 'erp_sellout', // سيل أوت البروموترز (عمليات add/void من شيت البروموتر)
  SAP_SELLOUT: 'erp_sap_sellout', // سيل أوت الساب بالعائلات لكل عميل (شيت الساب)
  COMPANY_SALES: 'erp_company_sales', // تقرير مبيعات الشركة (ملف المبيعات السنوي) — مصدر منفصل تمامًا عن الدفتر
  PRICE_LIST: 'erp_price_list', // قايمة الأسعار السارية + الموديلات
  PRICE_HISTORY: 'erp_price_history', // تاريخ سعر كل موديل
  SALES_HISTORY: 'erp_sales_history', // تاريخ المبيعات المجمّع (عميل/موديل/شهر)
  TARGET_2027: 'erp_target_2027', // خطة 2027 (فاميلي × شهر) + توزيعها على التجار
  YEAR_LOCK: 'erp_year_lock', // قفل السنوات للقراءة + لقطة أرصدة ختامية لكل سنة مقفولة
  SETTINGS: 'erp_settings',
  META: 'erp_meta', // آخر تحديث، رقم النسخة، إلخ
};

// ------------------------------------------------------------
// أدوات أساسية عامة (Generic Helpers)
// ------------------------------------------------------------

/** رقم الفاتورة الجاي = أكبر رقم فاتورة (صحيح) في الفواتير غير التاريخية + 1. الحذف ما بيكرر الأرقام (التاريخي رقمه من الساب فمش بيتحسب) */
function nextInvoiceNo() {
  let max = 0;
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    if (o.historicalImport) return;
    const n = Number(String(o.invoiceNo ?? '').trim());
    if (Number.isInteger(n) && n > max && n < 1e7) max = n;
  });
  return max + 1;
}

/**
 * اليوم المحلي (YYYY-MM-DD) لأي تاريخ. نص بتاريخ بس (أو بتاريخ ووقت من غير منطقة) بيرجع زي ما هو،
 * وISO بـ Z أو offset (زي new Date().toISOString()) بيتحوّل لتوقيت الجهاز. ده الأساس الموحّد لكل مقارنات الشهور والأيام،
 * عشان تسليم بعد 12 بالليل ما يتحسبش في شهر في صفحة وشهر تاني في صفحة تانية.
 */
/** تاريخ يوم حقيقي (مش بس الشكل): 2026-02-31 شكله صح ومش موجود في التقويم */

function localDay(d) {
  if (d === null || d === undefined || d === '') return '';
  if (typeof d === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    if (/^\d{4}-\d{2}-\d{2}T[\d:.]*$/.test(d)) return d.slice(0, 10);
  }
  const x = new Date(d);
  if (isNaN(x)) return String(d).slice(0, 10);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
function localToday() { return localDay(new Date()); }

// ------------------------------------------------------------
// تاريخ بداية العمل الافتراضي (إعدادات): إسلام بيشتغل كأن النهاردة 1 يناير قبل ما السنة تبدأ.
// القاعدة: التاريخ المسجل بيتستخدم بس لو لسه في المستقبل وسنته مفتوحة؛ غير كده النهاردة.
// الافتراضي فاضي — مفيش أي سلوك بيتغيّر لحد ما حد يسجّله من الإعدادات.
// ------------------------------------------------------------
const WORK_START_KEY = 'workStartDay';

/** التاريخ المسجل في الإعدادات زي ما هو (أو '' لو مفيش/غير صالح) */
function getDefaultWorkDay() {
  let v = '';
  try { v = String(getSetting(WORK_START_KEY, '') || '').trim(); } catch (e) { v = ''; }
  return isRealDay(v) ? v : '';
}

/** التاريخ اللي أي فاتورة/طلبية جديدة بتاخده: التاريخ المسجل لو لسه جاي وسنته مفتوحة، وإلا النهاردة */
function defaultMovementDay() {
  const set = getDefaultWorkDay();
  const today = localToday();
  if (!set) return today;
  if (set <= today) return today;                              // التاريخ عدّى (أو بقى النهاردة) → النهاردة
  if (isYearLocked(Number(set.slice(0, 4)))) return today;      // سنة مقفولة → يتجاهله
  return set;
}

/** حفظ/مسح التاريخ الافتراضي — بيرجع التاريخ الفعّال بعد الحفظ */
function setDefaultWorkDay(day) {
  const v = String(day || '').trim();
  if (v && !isRealDay(v)) throw new Error('التاريخ لازم يكون يوم كامل (سنة-شهر-يوم).');
  setSetting(WORK_START_KEY, v);
  return defaultMovementDay();
}

/** حالة الإعداد للنص اللي بيظهر للمستخدم: المسجل، النهاردة، الفعّال، والسبب */
function defaultWorkDayStatus() {
  const set = getDefaultWorkDay();
  const today = localToday();
  const effective = defaultMovementDay();
  let note;
  if (!set) note = 'مفيش تاريخ مسجل — الفواتير والطلبيات الجديدة بتاخد تاريخ النهاردة.';
  else if (effective === set) note = `شغال: الفواتير والطلبيات الجديدة بتاخد ${set.split('-').reverse().join('/')} افتراضي.`;
  else if (set <= today) note = `التاريخ المسجل (${set.split('-').reverse().join('/')}) عدّى — البرنامج رجع لتاريخ النهاردة تلقائيًا.`;
  else note = `التاريخ المسجل (${set.split('-').reverse().join('/')}) جوه سنة مقفولة — البرنامج بيتجاهله وبيستخدم النهاردة.`;
  return { set, today, effective, note };
}

/**
 * فورمات الأرقام الوحيد — الخيارات هي اللي بتحدد الشكل، وكل صفحة بتحتفظ بشكلها بالظبط:
 *   int    : تقريب لعدد صحيح + فاصل آلاف           → Math.round(v).toLocaleString('en-US')
 *   intMax : تقريب لأقرب صحيح (بحد أقصى صفر كسور)   → v.toLocaleString('en-US', {maximumFractionDigits:0})
 *   raw    : زي ما هو + فاصل آلاف                   → v.toLocaleString('en-US')
 *   max2   : لحد رقمين عشريين                       → v.toLocaleString('en-US', {maximumFractionDigits:2})
 *   round2 : تقريب لرقمين عشريين ثم عرض             → (Math.round(v*100)/100).toLocaleString('en-US')
 *   fixed2 : رقمين عشريين بالظبط                     → (Math.round(v*100)/100).toLocaleString('en-US', {min/max:2})
 *   dash   : null/undefined تطلع «—»، والباقي round2
 */
function fmtNum(v, { mode = 'int' } = {}) {
  const num = Number(v) || 0;
  switch (mode) {
    case 'int': return Math.round(num).toLocaleString('en-US');
    case 'intMax': return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
    case 'raw': return num.toLocaleString('en-US');
    case 'max2': return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
    case 'round2': return (Math.round(num * 100) / 100).toLocaleString('en-US');
    case 'fixed2': return (Math.round(num * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case 'dash': return v === null || v === undefined ? '—' : (Math.round(num * 100) / 100).toLocaleString('en-US');
    default: throw new Error(`شكل رقم مش معروف: ${mode}`);
  }
}

/**
 * تاريخ الرصيد الافتتاحي: الرصيد الافتتاحي شايل كل حاجة لحد اليوم ده (بما فيه اليوم نفسه)، فأي حركة تاريخها <= التاريخ ده بتتجاهل
 * في الرصيد وكشف الحساب والتقادم. تسويات مطابقة الساب (SOA-OPEN-...) اللي تاريخها قبل/في يوم صف الرصيد الافتتاحي بتتجاهل (لأن الصف شايلها)، وأي حركة تاريخها مش مفهوم بتتجاهل.
 * العميل من غير تاريخ رصيد افتتاحي: كل الحركات بتتحسب.
 */
function openDay(c) { const d = openingDateOf(c); return d ? localDay(d) : ''; }
function isSoaOpen(doc) {
  // التسوية ممكن تكون باسمها في docNumber أو في أي حقل مرجعي، وبأي شكل (SOA-OPEN-، soa_open، SOAOPEN)
  const vals = doc && typeof doc === 'object'
    ? [doc.docNumber, doc.docNo, doc.doc, doc.ref, doc.reference, doc.note]
    : [doc];
  return vals.some((v) => String(v == null ? '' : v).toUpperCase().replace(/[^A-Z0-9]/g, '').includes('SOAOPEN'));
}
/**
 * هل الحركة دي بعد نقطة بداية التاجر؟ نقطة البداية = آخر صف رصيد بداية، وإلا تاريخ الكارت، وإلا تاريخ إنشاء العميل.
 * التسويات اللي بيكتبها «مطابقة الساب» (SOA-OPEN) مش حركة حقيقية: هي ترقيع للفرق بين رصيد الساب ورصيد البرنامج
 * لحد تاريخ معيّن. فلو فيه صف رصيد بداية بيغطيها (تاريخه بعدها أو في يومها) أو الصف اتعمل بعدها، أثرها بقى جوّه الصف
 * ومش بتتحسب تاني — غير كده كانت بتتعدّد مرتين وطلّعت أرصدة بالسالب.
 */
function afterOpen(c, date, doc) {
  const od = openDay(c);
  if (!od) return true;
  const d = localDay(date);
  if (isSoaOpen(doc)) {
    const e = getLatestBalanceEntry(c.id);
    if (!e) return true;                       // مفيش صف رصيد بداية: التسوية بتتحسب زي الأول
    const row = doc && typeof doc === 'object' ? doc : null;
    const eCreated = e.createdAt ? new Date(e.createdAt).getTime() : 0;
    const xCreated = row && row.createdAt ? new Date(row.createdAt).getTime() : 0;
    // الترتيب الزمني هو اللي بيحكم: لو التسوية اتعملت بعد صف الرصيد يبقى الصف مش شايلها، فبتتحسب ولو تاريخها قبله
    // (ده حال التسوية اللي بتتعمل بعد ما يتستورد الرصيد عشان تظبّط فرق قبل نقطة البداية). ولو اتعملت قبله فهي داخلة فيه.
    if (xCreated && eCreated) return xCreated >= eCreated; // نفس الملّي ثانية بيتحسب (الكتابة الحقيقية بينهم وقت طويل)
    const ed = localDay(e.date);
    if (!ed || !d) return false;               // مقارنة مش ممكنة: ما نعدّش تسوية على رصيد بداية
    return ed < d;                             // من غير وقت إنشاء: التسوية الأقدم من الصف شايلها الصف
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; // تاريخ مش مفهوم مايتحسبش كحركة بعد نقطة البداية
  // من غير صف رصيد بداية ولا تاريخ افتتاحي ولا رصيد مكتوب: تاريخ الكارت مش حد للحركة، فكل حركة بتتحسب.
  // لكن لو فيه رصيد افتتاحي مكتوب من غير تاريخ، بنسيب السلوك القديم (تاريخ الكارت حد) عشان الرصيد مايتعدّدش مرتين.
  const realOpen = !!getLatestBalanceEntry(c.id) || !!c.openingBalanceDate;
  const typedOpening = (Number(c.openingBalance) || 0) !== 0;
  if (!realOpen && !typedOpening) return true;
  return d > od;
}

function generateId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * كاش للقراءة: الجدول (المصفوفة) بيتعمله JSON.parse مرة واحدة طول ما نصه المخزّن ما اتغيّرش، وأي حفظ بيغيّر النص فالكاش بيتجدد لوحده.
 * بنرجّع نسخة سطحية (slice) عشان أي sort/push على النتيجة ما يوصلش للكاش. الكائنات جوه الجدول ما بتتعدّلش في مكانها في أي مكان في البرنامج (اتراجعت).
 */
const _readCache = new Map();

// ------------------------------------------------------------
// الجداول التالفة: الفرق بين «جدول فاضي» و«جدول مش قادر أقراه».
// النص الخام بيتحفظ مرة واحدة في مفتاح منفصل لكل جدول، والكتابة على الجدول بتتقفل
// لحد ما المستخدم يستعيد نسخة أو يصفّره بنفسه. مفيش أي كتابة فوق النص القديم.
// ------------------------------------------------------------
const CORRUPT_REGISTRY = '__corrupt__registry';
const _corruptMem = new Set();   // لو كتابة السجل نفسها فشلت (مساحة) تفضل الحماية شغالة في الجلسة
let _corruptBypass = 0;
function corruptList() {
  try { const a = JSON.parse(localStorage.getItem(CORRUPT_REGISTRY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function noteCorrupt(key, raw) {
  const text = String(raw == null ? '' : raw);
  _corruptMem.add(key);
  try {
    const list = corruptList();
    if (list.some((x) => x.key === key && x.bytes === text.length)) return;
    const iso = new Date().toISOString();
    const qKey = `${key}__corrupt__${iso}`;
    let saved = false;
    try { localStorage.setItem(qKey, text); saved = true; } catch (e) { console.error('تعذّر حفظ نسخة الجدول التالف:', e); }
    list.push({ key, quarantineKey: saved ? qKey : null, iso, bytes: text.length });
    localStorage.setItem(CORRUPT_REGISTRY, JSON.stringify(list));
  } catch (e) { console.error('سجل الجداول التالفة:', e); }
}
function getCorruptTables() {
  const list = corruptList();
  [..._corruptMem].forEach((k) => { if (!list.some((x) => x.key === k)) list.push({ key: k, quarantineKey: null, iso: null, bytes: null, memoryOnly: true }); });
  return list;
}
function hasAnyCorrupt() { return _corruptMem.size > 0 || corruptList().length > 0; }
function isCorrupt(key) { return _corruptMem.has(key) || corruptList().some((x) => x.key === key); }
function clearCorrupt(key) { _corruptMem.delete(key); try { localStorage.setItem(CORRUPT_REGISTRY, JSON.stringify(corruptList().filter((x) => x.key !== key))); } catch (e) { /* */ } }
/** تنفيذ كتابة مسموحة على جدول متقفل (استعادة نسخة/تصفير مؤكد من المستخدم) */
function withCorruptBypass(fn) { _corruptBypass++; try { return fn(); } finally { _corruptBypass--; } }

function getAll(key) {
  let raw = null;
  try {
    raw = localStorage.getItem(key);
    if (!raw) return [];
    if (raw.charCodeAt(0) !== 91) return JSON.parse(raw); // مش مصفوفة (الإعدادات والـ meta): بتتقرا طازة
    const c = _readCache.get(key);
    if (c && c.raw === raw) return c.val.slice();
    const val = JSON.parse(raw);
    _readCache.set(key, { raw, val });
    return val.slice();
  } catch (e) {
    console.error(`فشل قراءة ${key}:`, e);
    noteCorrupt(key, raw);
    return [];
  }
}

function saveAll(key, data) {
  // مفتاح القفل نفسه بيتفحص الأول: تلفه كان بيسمح بأول كتابة قبل ما يتكتشف (رخيصة: مقارنة نص خام)
  getYearLocks();
  if (!_corruptBypass && hasAnyCorrupt()) {
    console.error(`كتابة ممنوعة: فيه جدول تالف (${key})`);
    if (isCorrupt(STORAGE_KEYS.YEAR_LOCK)) {
      _lastYearLockBlock = { year: null, key, id: null, corruptLock: true };
      const now = Date.now();
      if (now - _lastYearLockAlertAt > 8000 && typeof alert === 'function') {
        _lastYearLockAlertAt = now;
        alert('ملف قفل السنوات نفسه مش مقروء — الكتابة متوقفة لحد ما تستعيد نسخة احتياطية فيها القفل.');
      }
    }
    return false;
  }
  if (_checkLifecycleDepth > 0) {
    // استثناء دورة حياة الشيك: بنفحص بدقة إن اللي بيتكتب هو حقول الحالة بس — مفيش مبالغ ولا تواريخ ولا صفوف جديدة في سنة مقفولة
    const cv = checkLifecycleViolation(key, data);
    if (cv) {
      _lastYearLockBlock = { year: cv.year === undefined ? null : cv.year, key, id: cv.id || null, checkLifecycle: true };
      console.error(`كتابة ممنوعة في سنة مقفولة (${labelOfKey(key)}): ${cv.reason}`);
      return false;
    }
  }
  if (!_yearLockBypass) {
    const v = yearLockViolation(key, data);
    if (v) {
      _lastYearLockBlock = v;
      console.error(`كتابة ممنوعة: سنة ${v.year} مقفولة للقراءة (${labelOfKey(key)})`);
      showYearLockBanner(v, key);
      // تنبيه واضح للمستخدم مرة كل شوية (مش مع كل حفظ)
      const now = Date.now();
      if (now - _lastYearLockAlertAt > 8000 && typeof alert === 'function') {
        _lastYearLockAlertAt = now;
        alert(v.corruptLock
          ? 'ملف قفل السنوات نفسه مش مقروء — الكتابة متوقفة لحد ما تستعيد نسخة احتياطية فيها القفل.'
          : `سنة ${v.year} مقفولة للقراءة — مينفعش تضيف أو تعدّل أو تمسح حركة فيها. (${labelOfKey(v.key)})\nلو ده حصل بالغلط: فك القفل من كارت «بداية سنة جديدة» في تاب أرصدة البداية — متاح طول ما مفيش مستند في ${Number(v.year) + 1}.`);
      }
      return false;
    }
  }
  try {
    const str = JSON.stringify(data);
    localStorage.setItem(key, str);
    if (key === STORAGE_KEYS.YEAR_LOCK) _yearLocksCache = { raw: str, val: JSON.parse(str) };
    localStorage.setItem(STORAGE_KEYS.META, JSON.stringify({ lastUpdated: new Date().toISOString() }));
    return true;
  } catch (e) {
    console.error(`فشل حفظ ${key}:`, e);
    if (typeof alert === "function") alert(" تعذّر حفظ البيانات (المساحة ممتلئة؟) — اعمل نسخة احتياطية فوراً");
    return false;
  }
}

/**
 * علامة «سعر صفر» — عرض بس، مفيش أي حساب جديد.
 * بتفرّق بين منتج سعره صفر فعلاً ومنتج سعره مش متسجل، عشان الصفر ما يبقاش صامت.
 */
function zeroPriceTag(price) {
  return Number(price) > 0 ? '' : '<span class="zp" style="display:inline-block;padding:1px 7px;border-radius:9px;background:#FFF3CD;color:#8A6D00;font-weight:700;font-size:11.5px;">سعر صفر</span>';
}

function esc(v) { return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
/** هل التاريخ في الشهر (بتوقيت الجهاز مش UTC) */
function inPeriod(dt, p) { const d = localDay(dt); return d ? d.startsWith(p) : String(dt || '').startsWith(p); }
/** مرتجعات الفواتير غير الملغاة فقط */
function validReturns() { const v = new Set(getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => o.voided).map((o) => o.id)); return getAll(STORAGE_KEYS.RETURNS).filter((r) => !v.has(r.orderId)); }
/** كل الفواتير غير الملغاة (شاملة المؤرشفة) — للتقارير والأهداف */
function getReportOrders() { return getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => !o.voided); }

function addRecord(key, record) {
  const all = getAll(key);
  const newRecord = { id: generateId(), createdAt: new Date().toISOString(), ...record };
  all.push(newRecord);
  if (!saveAll(key, all)) return null; // فشل الحفظ (مساحة ممتلئة مثلاً) — منسجلش نص عملية
  return newRecord;
}

/** تسجيل حدث في سجل التدقيق (تعديل/إلغاء/مرتجع) — نص واضح بالعربي مش تفاصيل تقنية */
function logAudit(orderId, action, details) {
  addRecord(STORAGE_KEYS.AUDIT_LOG, { orderId, action, details, date: new Date().toISOString() });
}

/** سجل تعديلات طلبية معيّنة، الأحدث أولاً */
function getOrderAuditLog(orderId) {
  return getAll(STORAGE_KEYS.AUDIT_LOG)
    .filter((a) => a.orderId === orderId)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

function updateRecord(key, id, changes) {
  const all = getAll(key);
  const idx = all.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  const updated = { ...all[idx], ...changes, updatedAt: new Date().toISOString() };
  all[idx] = updated;
  if (!saveAll(key, all)) return null; // فشل الحفظ
  return updated;
}

function deleteRecord(key, id) {
  const all = getAll(key);
  const filtered = all.filter((r) => r.id !== id);
  if (!saveAll(key, filtered)) return false; // الحفظ اترفض (سنة مقفولة/جدول تالف) — مفيش حذف
  return filtered.length !== all.length;
}

/** المفاتيح اللي شكلها كائن مش جدول — مش بنعملها صفوف فاضية، بتفضل غير موجودة لحد ما تتكتب فعلاً */
const OBJECT_KEYS = new Set([STORAGE_KEYS.YEAR_LOCK, STORAGE_KEYS.SETTINGS, STORAGE_KEYS.META, STORAGE_KEYS.SAP_SELLOUT, STORAGE_KEYS.COMPANY_SALES, STORAGE_KEYS.PRICE_LIST, STORAGE_KEYS.PRICE_HISTORY, STORAGE_KEYS.SALES_HISTORY, STORAGE_KEYS.TARGET_2027]);
/** مفاتيح مالهاش وجود لوحدها في localStorage — بياناتها جوه erp_settings (قايمة الأسعار/تاريخها/تاريخ المبيعات) */
const VIRTUAL_KEYS = new Set([STORAGE_KEYS.PRICE_LIST, STORAGE_KEYS.PRICE_HISTORY, STORAGE_KEYS.SALES_HISTORY]);
/** المفاتيح اللي بتتصدّر وتترجّع في النسخة الاحتياطية */
function backupKeys() { return Object.values(STORAGE_KEYS).filter((k) => !VIRTUAL_KEYS.has(k)); }

function initStorage() {
  Object.values(STORAGE_KEYS).forEach((key) => {
    if (OBJECT_KEYS.has(key)) return; // الكائنات بتتعمل وقت الحفظ الحقيقي (قايمة أسعار/تاريخ مبيعات/توقعات)
    if (localStorage.getItem(key) === null) saveAll(key, []);
  });
  migrateDeliveredOrders();
  migrateCashLegacy();
  migrateSapOrderDiscounts();
  showCorruptBanner();
}

/** تنبيه ثابت أعلى أي صفحة لما الكتابة تترفض بسبب قفل السنة — بيقول إيه اللي حصل وإزاي يفك القفل */
function showYearLockBanner(v, key) {
  if (typeof document === 'undefined' || !document.body) return;
  try {
    const y = v && v.year;
    const next = y ? Number(y) + 1 : '';
    const txt = y
      ? `سنة ${y} مقفولة للقراءة — مينفعش تضيف أو تعدّل أو تمسح حركة فيها (${labelOfKey(key || v.key)}). لو ده حصل بالغلط: فك القفل من كارت «بداية سنة جديدة» في تاب أرصدة البداية — متاح طول ما مفيش مستند في ${next}.`
      : 'ملف قفل السنوات نفسه مش مقروء — الكتابة متوقفة لحد ما تستعيد نسخة احتياطية فيها القفل.';
    let box = document.getElementById('yearLockBanner');
    if (!box) {
      box = document.createElement('div');
      box.id = 'yearLockBanner';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'position:sticky;top:0;z-index:9999;margin:0 0 8px;padding:10px 14px;border:1px solid #e8b44a;border-radius:10px;background:#fff6e0;color:#6b4a00;font-size:13px;line-height:1.7;display:flex;gap:10px;align-items:flex-start;flex-wrap:wrap;';
      document.body.insertBefore(box, document.body.firstChild);
    }
    box.innerHTML = `<span style="flex:1;min-width:260px;">${esc(txt)}</span>`
      + (y ? `<a href="sap-accounts.html#yearStartCard" style="text-decoration:none;color:#6b4a00;font-weight:700;">بداية سنة جديدة ›</a>` : '')
      + `<button type="button" onclick="this.parentNode.remove()" style="background:none;border:0;cursor:pointer;color:#6b4a00;font-size:16px;line-height:1;" aria-label="إغلاق">×</button>`;
  } catch (e) { console.error('yearLockBanner:', e); }
}

/** تنبيه ثابت أعلى أي صفحة باسم أي جدول تالف — مفيش قراءة صامتة لجدول فاضي */
function showCorruptBanner() {
  if (typeof document === 'undefined' || !document.body) return;
  const list = corruptList();
  if (!list.length) return;
  if (document.getElementById('corruptTableBanner')) return;
  const names = list.map((x) => labelOfKey(x.key)).join('، ');
  const div = document.createElement('div');
  div.id = 'corruptTableBanner';
  div.setAttribute('role', 'alert');
  div.style.cssText = 'position:sticky;top:0;z-index:9999;background:#C8102E;color:#fff;padding:10px 14px;border-radius:0 0 10px 10px;font-weight:700;font-size:13px;line-height:1.6;box-shadow:0 2px 8px rgba(0,0,0,.25)';
  div.innerHTML = `<i class="ic" data-ic="warn"></i> جدول بيانات تالف: ${esc(names)} — القراءة بترجع فاضي والكتابة عليه مقفولة. النص الأصلي محفوظ. افتح صفحة «النسخة الاحتياطية» واستعيد نسخة، أو صفّر الجدول بنفسك.`;
  document.body.prepend(div);
}

/**
 * عميل الكاش بيسدد عند استلام الأوردر: لما أصناف أوردره تتسلّم، بيتسجل له سند قبض نقدي تلقائي بقيمة المسلَّم (وبتاريخ التسليم)
 * فرصيده بيتخصم. السند بيتظبط لوحده لو التسليم اتعدّل أو اتشال أو الأوردر اتلغى. ائتمان البوتاجاز والتاريخي مستثنيين.
 * الأوردرات اللي اتسلّمت قبل التفعيل بتتعلّم cashLegacy ومبتتلمسش (لأن تحصيلاتها يمكن اتسجلت يدوي)، وتتسوّى بقرارك من أدوات صفحة العملاء.
 */
function migrateCashLegacy() {
  const st = getAll(STORAGE_KEYS.SETTINGS);
  if (st && !Array.isArray(st) && st.cashAutoInit) return;
  const orders = JSON.parse(localStorage.getItem(STORAGE_KEYS.SALES_ORDERS) || '[]');
  let changed = false;
  orders.forEach((o) => {
    if (!o.historicalImport && !o.cookerCredit && !o.cashLegacy && o.items.some((it) => it.status === 'delivered')) { o.cashLegacy = true; changed = true; }
  });
  if (changed) localStorage.setItem(STORAGE_KEYS.SALES_ORDERS, JSON.stringify(orders));
  setSetting('cashAutoInit', new Date().toISOString());
}

function cashDeliveredValue(o) {
  const dels = o.items.filter((it) => it.status === 'delivered');
  if (!dels.length) return { value: 0, day: '' };
  const factor = 1 - (o.discountRate || 0) / 100;
  const value = dels.length === o.items.length ? o.total : Math.round(dels.reduce((t, it) => t + it.qty * it.unitPrice * factor, 0) * 100) / 100;
  const day = dels.map((it) => localDay(it.deliveredAt || o.deliveredAt || o.date)).sort().pop();
  return { value, day };
}

/** بيظبط سند الكاش التلقائي لأوردر: ينشئه/يعدّله/يشيله حسب المسلَّم فعلاً. بيرجّع id السند أو null */
function syncCashSettlement(orderId) {
  try {
    const o = getAll(STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
    if (!o) return null;
    const ex = getAll(STORAGE_KEYS.RECEIPTS).find((r) => r.autoCashOrderId === orderId);
    const cust = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === o.customerId);
    const eligible = !o.voided && !o.historicalImport && !o.cookerCredit && !o.cashLegacy && !!cust && afterOpen(cust, o.date) && (customerPayType(cust) === 'cash' || !!ex);
    const { value, day } = cashDeliveredValue(o);
    if (!eligible || !(value > 0.004)) {
      if (ex) { deleteRecord(STORAGE_KEYS.RECEIPTS, ex.id); logAudit(orderId, 'تحصيل نقدي تلقائي', 'اتشال سند الكاش التلقائي (مفيش مسلَّم أو الأوردر اتلغى)'); }
      return null;
    }
    const date = `${day}T12:00:00`;
    if (ex) {
      if (Math.abs(ex.amount - value) > 0.004 || ex.date !== date) updateRecord(STORAGE_KEYS.RECEIPTS, ex.id, { amount: value, date });
      return ex.id;
    }
    const rc = addRecord(STORAGE_KEYS.RECEIPTS, { customerId: o.customerId, amount: value, method: 'cash', date, autoCashOrderId: orderId });
    if (rc) logAudit(orderId, 'تحصيل نقدي تلقائي', `عميل كاش: اتسجل تحصيل نقدي ${value.toLocaleString()} عند الاستلام`);
    return rc ? rc.id : null;
  } catch (e) { console.error('syncCashSettlement', e); return null; }
}

/** أوردرات كاش اتسلّمت قبل التفعيل ولسه من غير سند تلقائي، مجمّعة بالعميل (للمراجعة قبل التسوية) */
function getCashLegacyPreview() {
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  const bal = getAllCustomerBalances();
  const done = new Set(getAll(STORAGE_KEYS.RECEIPTS).filter((r) => r.autoCashOrderId).map((r) => r.autoCashOrderId));
  const by = new Map();
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    if (o.voided || o.historicalImport || o.cookerCredit || !o.cashLegacy || done.has(o.id)) return;
    const c = cMap.get(o.customerId);
    if (!c || customerPayType(c) !== 'cash' || !afterOpen(c, o.date)) return; // أوردر قبل/في يوم الرصيد الافتتاحي متجاهل في الرصيد أصلاً
    const { value } = cashDeliveredValue(o);
    if (!(value > 0.004)) return;
    const x = by.get(c.id) || { customer: c, orders: 0, amount: 0, invoices: [] };
    x.orders++; x.amount += value; x.invoices.push(o.invoiceNo || '-'); by.set(c.id, x);
  });
  const rd2 = (n) => Math.round(n * 100) / 100;
  return [...by.values()].map((x) => { const b = bal[x.customer.id] || 0; return { ...x, amount: rd2(x.amount), balance: rd2(b), balanceAfter: rd2(b - x.amount) }; }).sort((a, b) => b.amount - a.amount);
}

/** بيسوّي أوردرات العملاء المختارين: بيشيل علامة legacy وبيسجّل سند الكاش التلقائي بتاريخ تسليم كل أوردر */
function applyCashSettlement(customerIds) {
  const want = new Set(customerIds || []), res = { customers: 0, orders: 0, amount: 0 }, touched = new Set();
  getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => o.cashLegacy && want.has(o.customerId)).forEach((o) => {
    updateRecord(STORAGE_KEYS.SALES_ORDERS, o.id, { cashLegacy: false });
    const rid = syncCashSettlement(o.id);
    if (rid) { const r = getAll(STORAGE_KEYS.RECEIPTS).find((x) => x.id === rid); res.orders++; res.amount += r ? r.amount : 0; touched.add(o.customerId); }
  });
  res.customers = touched.size; res.amount = Math.round(res.amount * 100) / 100;
  return res;
}

/**
 * ترحيل لمرة واحدة: الطلبية القديمة اللي حالتها Delivered على مستوى الطلبية بس (وأصنافها لسه مش Delivered
 * لأنها اتسجلت قبل ما التارجت يعتمد على حالة كل صنف) أصنافها بتتحوّل Delivered بتاريخ الطلبية،
 * عشان تتحسب في التارجت. بتتعلّم بـ deliveryMigrated فمبتتكررش.
 */
function migrateDeliveredOrders() {
  const orders = JSON.parse(localStorage.getItem(STORAGE_KEYS.SALES_ORDERS) || '[]');
  let changed = false;
  // السطر اللي حالته متسجلة بنفسه (release / returned / pending / أي حالة) مبيتلمسش أبداً.
  // الترحيل ده للطلبيات القديمة اللي أصنافها اتسجلت من غير حالة خالص.
  const noStatus = (it) => it && (it.status === undefined || it.status === null || it.status === '');
  orders.forEach((o) => {
    if (o.deliveryMigrated) return;
    const items = Array.isArray(o.items) ? o.items : [];
    if (o.status === 'delivered' && items.some(noStatus)) {
      o.items = items.map((it) => (noStatus(it) ? { ...it, status: 'delivered', deliveredAt: it.deliveredAt || o.deliveredAt || o.date } : it));
    }
    o.deliveryMigrated = true;
    changed = true;
  });
  if (changed) localStorage.setItem(STORAGE_KEYS.SALES_ORDERS, JSON.stringify(orders));
}

// ------------------------------------------------------------
// العملاء (Customers)
// ------------------------------------------------------------

function addCustomer({ name, category = 'عام', openingBalance = 0, creditLimit = 0, phone = '', discountRate = 0, code = '', openingBalanceDate = null, payType = 'credit', checkDays = 0 }) {
  return addRecord(STORAGE_KEYS.CUSTOMERS, { name, code, category, openingBalance, creditLimit, phone, discountRate: clampRate(discountRate), openingBalanceDate, payType: payType === 'cash' ? 'cash' : 'credit', checkDays: clampCheckDays(checkDays), changeLog: [] });
}

/**
 * أرصدة البداية المتاريخة: كل صف = تاجر + مبلغ + تاريخ.
 * الصفوف بتتضاف بس — مفيش تعديل ولا حذف. التصحيح صف جديد لنفس التاجر،
 * وآخر صف (الأحدث تاريخ) هو نقطة بداية التاجر، والصفوف اللي قبله بتفضل في السجل متوسمة «متجاوَز».
 */
let _balCache = { raw: null, entries: [], latest: new Map() };
function balanceEntriesAll() {
  let raw = '';
  try { raw = localStorage.getItem(STORAGE_KEYS.BALANCE_ENTRIES) || ''; } catch (e) { raw = ''; }
  if (_balCache.raw === raw) return _balCache;
  const list = getAll(STORAGE_KEYS.BALANCE_ENTRIES)
    .filter((e) => e && e.customerId)
    .map((e) => (/^\d{4}-\d{2}-\d{2}$/.test(localDay(e.date)) ? e : { ...e, date: localDay(e.createdAt) }))
    .filter((e) => e.date);
  list.sort((a, b) => {
    const da = localDay(a.date), db = localDay(b.date);
    if (da !== db) return da < db ? -1 : 1;
    return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
  });
  const latest = new Map();
  list.forEach((e) => latest.set(e.customerId, e));
  _balCache = { raw, entries: list, latest };
  return _balCache;
}
/** صفوف رصيد البداية لتاجر، من الأقدم للأحدث */
function getBalanceEntries(customerId) { return balanceEntriesAll().entries.filter((e) => e.customerId === customerId); }
/** آخر صف رصيد بداية لتاجر = نقطة بدايته الحالية (أو null لو لسه مفيش) */
function getLatestBalanceEntry(customerId) { return balanceEntriesAll().latest.get(customerId) || null; }

/** المبلغ اللي التاجر بيبدأ منه: آخر صف رصيد بداية، وإلا الرصيد الافتتاحي القديم في كارت العميل */
function openingAmountOf(customer) {
  if (!customer) return 0;
  const e = getLatestBalanceEntry(customer.id);
  return e ? Number(e.amount) || 0 : (Number(customer.openingBalance) || 0);
}
/** تاريخ احتساب عمر الرصيد: تاريخ آخر صف رصيد بداية، وإلا التاريخ المحدد في الكارت، وإلا تاريخ الإنشاء */
function openingDateOf(customer) {
  if (!customer) return '';
  const e = getLatestBalanceEntry(customer.id);
  return e ? e.date : (customer.openingBalanceDate || customer.createdAt);
}

/** إضافة رصيد بداية — صف جديد دايمًا، والتاريخ هو اللي بيحدد منين نبدأ نحسب */
function addBalanceEntry({ customerId, amount, date, source = 'manual', note = '' }) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) throw new Error('التاجر مش موجود');
  const amt = Number(amount);
  if (!Number.isFinite(amt)) throw new Error('اكتب الرصيد');
  const d = localDay(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('اكتب تاريخ الرصيد');
  const rec = addRecord(STORAGE_KEYS.BALANCE_ENTRIES, {
    customerId, amount: Math.round(amt * 100) / 100, date: d,
    source: source === 'import' ? 'import' : 'manual', note: String(note || '').slice(0, 200) });
  if (!rec) throw new Error('الحفظ فشل (مساحة ممتلئة؟) — مفيش حاجة اتغيرت');
  logAudit('', 'رصيد بداية جديد', `${c.name} (${c.code || c.id}): ${Math.round(amt * 100) / 100} بتاريخ ${d}${note ? ' — ' + note : ''}`);
  return rec;
}

/** كل التجار: نقطة البداية، تاريخها، الرصيد الحالي، والمبيعات بعد نقطة البداية — دفعة واحدة */
function getBalanceOverview() {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const cMap = new Map(customers.map((c) => [c.id, c]));
  const sales = new Map();
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    const c = cMap.get(o.customerId);
    if (!c || o.voided) return;
    deliveredPartsOf(o).forEach((p) => {
      if (!afterOpen(c, p.day)) return;
      sales.set(c.id, (sales.get(c.id) || 0) + p.value);
    });
  });
  const bal = getAllCustomerBalances();
  const latest = balanceEntriesAll().latest;
  return customers.map((c) => {
    const e = latest.get(c.id) || null;
    return {
      id: c.id, name: c.name, code: c.code || '', payType: customerPayType(c),
      amount: openingAmountOf(c), date: localDay(openingDateOf(c)), fromEntry: !!e,
      source: e ? e.source : 'card', note: e ? e.note : '', enteredAt: e ? e.createdAt : '',
      salesSince: Math.round((sales.get(c.id) || 0) * 100) / 100,
      balance: Math.round((bal[c.id] || 0) * 100) / 100 };
  });
}

/** سجل أرصدة تاجر: الأحدث الأول، وكل صف قديم متوسم «متجاوَز» */
function getBalanceHistory(customerId) {
  return getBalanceEntries(customerId).slice().reverse().map((e, i) => ({ ...e, superseded: i > 0 }));
}

/** استيراد أرصدة بداية بالجملة: [{ code | name, amount, date }] */
function importBalanceEntries(rows, { source = 'import' } = {}) {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const byCode = new Map(customers.filter((c) => String(c.code || '').trim()).map((c) => [String(c.code).trim(), c]));
  const byName = new Map(customers.filter((c) => String(c.name || '').trim()).map((c) => [String(c.name).trim(), c]));
  const out = { added: 0, dealers: 0, skipped: [] };
  const seen = new Set();
  (rows || []).forEach((r) => {
    const code = String(r.code || '').trim();
    const c = code ? byCode.get(code) : byName.get(String(r.name || '').trim());
    const amt = r.amount === '' || r.amount === null || r.amount === undefined ? NaN : Number(r.amount), d = localDay(r.date);
    if (!c) { out.skipped.push({ row: r, why: 'تاجر مش موجود' }); return; }
    if (!Number.isFinite(amt) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) { out.skipped.push({ row: r, why: 'رصيد أو تاريخ ناقص' }); return; }
    const rec = addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: c.id, amount: Math.round(amt * 100) / 100, date: d, source, note: 'استيراد' });
    if (!rec) { out.skipped.push({ row: r, why: 'الحفظ فشل' }); return; }
    out.added++; seen.add(c.id);
  });
  out.dealers = seen.size;
  if (out.added) logAudit('', 'استيراد أرصدة بداية', `${out.added} صف لـ ${out.dealers} تاجر`);
  return out;
}

/**
 * رصيد العميل = الرصيد الافتتاحي + إجمالي المبيعات الآجلة - إجمالي التحصيلات
 * (يُحسب دائماً من الحركات، لا يُخزَّن كرقم منفصل)
 * ملاحظة: سندات القبض المُلغاة (شيك ارتد مثلاً) تُستبعد من الحساب - انظر voidReceipt
 */
/**
 * نواة حساب الأرصدة (الرصيد الحالي، الرصيد في تاريخ، وكل العملاء) بنفس القواعد:
 * الرصيد = الافتتاحي + المبيعات − التحصيلات − المرتجعات + التسويات، بعد تجاهل الحركات اللي تاريخها <= تاريخ الرصيد الافتتاحي (ما عدا تسويات SOA-OPEN الأحدث من صف الرصيد الافتتاحي).
 * الشيك المرتد: التحصيل والارتداد بيتحسبوا كل واحد بتاريخه (لو التحصيل كان قبل الرصيد الافتتاحي والارتداد بعده، الدين بيرجع).
 * سند الكاش التلقائي بيتحسب بتاريخ أوردره (عشان ما يتحسبش سند من غير فاتورته). cutoff: Date أو null.
 */
/**
 * البيع اللي بيتحسب في رصيد التاجر = المسلَّم بس. الأوردر المفتوح/المؤكد/اللي اتلغى مش بيمسك على التاجر ولا بيدخل في المبيعات.
 * - أوردر فيه أصناف وعليها حالة تسليم: بنحسب الأصناف المسلَّمة بس، بتاريخ آخر تسليم (ولو كله اتسلّم بناخد إجمالي الأوردر).
 * - أوردر من غير أي حالة تسليم خالص (بيانات قديمة/مبسّطة): بيتحسب زي الأول، وإلا كانت مبيعاته اختفت من غير ما حد يعرف.
 * - أوردر مفيهوش أصناف: بيتحسب بإجماليه لو حالته delivered أو مفيش حالة، وغير كده صفر.
 */
function deliveredSaleOf(o) {
  const parts = deliveredPartsOf(o);
  if (!parts.length) return { value: 0, day: '' };
  const value = Math.round(parts.reduce((t, p) => t + p.value, 0) * 100) / 100;
  return { value, day: parts[parts.length - 1].day };
}

/** يوم حقيقي 'YYYY-MM-DD' من أي قيمة مخزّنة (بيطبّع ISO بوقت)، أو '' لو مش مفهومة */
const realDayOf = (v) => { const d = localDay(v); return isRealDay(d) ? d : ''; };

/** اليوم البديل لطلبية مسلَّمة من غير تاريخ: تاريخ التسليم على الطلبية ← تاريخ الفاتورة ← تاريخ الإنشاء ← النهاردة */
function orderFallbackDay(o) {
  return [realDayOf(o.deliveredAt), realDayOf(o.date), realDayOf(o.createdAt)].find(Boolean) || localToday();
}

/**
 * نفس حساب deliveredSaleOf بس مقسوم على أيام التسليم: كل سطر مسلَّم بتاريخ تسليمه هو.
 * فاتورة سطورها اتسلّمت في شهرين بترجع جزئين بتاريخين، ومجموعهم = رقم getSalesLines.
 * أوردر من غير أي حالة تسليم (بيانات قديمة) بيرجع جزء واحد بإجماليه على تاريخ الأوردر.
 * الأرقام هنا غير مقرّبة — التقريب عند العرض، عشان المجاميع تفضل زي ما هي.
 */
function deliveredPartsOf(o) {
  const items = Array.isArray(o.items) ? o.items.filter((it) => it && typeof it === 'object') : [];
  const factor = 1 - (Number(o.discountRate) || 0) / 100;
  const info = items.some((it) => it.status);
  if (!info) {
    // طلبية قديمة أصنافها من غير حالات: نفس تاريخ البدل، وإلا اليوم يفضل فاضي بدل ما يختفي
    const total = items.length
      ? items.reduce((t, it) => t + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0) * factor, 0)
      : (o.status && o.status !== 'delivered' ? 0 : (Number(o.total) || 0));
    if (!(total > 0.004)) return [];
    const real = realDayOf(o.deliveredAt) || realDayOf(o.date);
    return [{ value: total, day: real || orderFallbackDay(o), estimated: !real }];
  }
  const byDay = new Map();
  // تاريخ بديل لما تاريخ التسليم يكون ناقص/مش مفهوم: تاريخ الطلبية، وإلا تاريخ الإنشاء، وإلا النهاردة.
  // مهم إن الرصيد والكشف يستخدموا نفس اليوم ده، وإلا سطر يتحسب في واحد ويغيب في التاني.
  const fallbackDay = orderFallbackDay(o);
  items.filter((it) => it.status === 'delivered').forEach((it) => {
    const value = (Number(it.qty) || 0) * (Number(it.unitPrice) || 0) * factor;
    if (!(value > 0.004)) return;
    // تاريخ الطلبية نفسها تاريخ حقيقي كتبه المستخدم، فالسطر اللي بيورثه مش «ناقص»
    const real = realDayOf(it.deliveredAt) || realDayOf(o.deliveredAt) || realDayOf(o.date);
    const day = real || fallbackDay;
    const prev = byDay.get(day);
    byDay.set(day, { value: (prev ? prev.value : 0) + value, estimated: (prev ? prev.estimated : false) || !real });
  });
  return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([day, v]) => ({ value: v.value, day, estimated: v.estimated }));
}

/**
 * قيمة المرتجع اللي بتتخصم من الرصيد: بنود المنتجات اللي اتسلّمت فعلًا في نفس الفاتورة بس.
 * دالة واحدة يستخدمها الرصيد والتقادم، عشان مايبقاش فيه فلترين مختلفين لنفس الحساب.
 */
function deliveredReturnValue(r, deliveredIn) {
  const dels = deliveredIn.get(r.orderId);
  if (!dels || !dels.size) return 0;
  return (r.items || []).filter((ri) => dels.has(ri.productId)).reduce((s, ri) => s + (Number(ri.qty) || 0) * (Number(ri.unitPrice) || 0), 0);
}

function computeBalances(ids, cutoff) {
  const want = ids ? new Set(ids) : null;
  const customers = getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => !want || want.has(c.id));
  const cMap = new Map(customers.map((c) => [c.id, c]));
  const acc = new Map(customers.map((c) => [c.id, { sales: 0, receipts: 0, returns: 0, adj: 0 }]));
  const inCut = (d) => !cutoff || new Date(d) <= cutoff;
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS), oDate = new Map(orders.map((o) => [o.id, o.date]));
  // تاريخ المبيعات = تاريخ تسليم كل سطر، مش تاريخ آخر تسليم في الفاتورة — نفس قاعدة getSalesLines،
  // عشان الفاتورة اللي سطورها اتسلّمت في شهرين تتحسب في الشهرين على التحليل والكشف والرصيد بنفس الشكل.
  orders.forEach((o) => {
    const c = cMap.get(o.customerId); if (!c || o.voided) return;
    deliveredPartsOf(o).forEach((p) => {
      if (!afterOpen(c, p.day) || !inCut(p.day)) return;
      acc.get(c.id).sales += p.value;
    });
  });
  const ckBy = new Map(getAll(STORAGE_KEYS.CHECKS).filter((k) => k.receiptId).map((k) => [k.receiptId, k]));
  getAll(STORAGE_KEYS.RECEIPTS).forEach((r) => {
    const c = cMap.get(r.customerId); if (!c) return;
    const a = acc.get(c.id), base = r.autoCashOrderId ? (oDate.get(r.autoCashOrderId) || r.date) : r.date;
    const creditOk = afterOpen(c, base) && inCut(r.date);
    if (!r.voided) { if (creditOk) a.receipts += r.amount; return; }
    const ck = ckBy.get(r.id), bd = (ck && ck.bouncedDate) || r.date, debitOk = afterOpen(c, bd) && inCut(bd);
    if (creditOk && debitOk) return; // نزل ورجع: صافيه صفر
    if (creditOk) a.receipts += r.amount; // نزل ولسه ما ارتدّش (قبل تاريخ الارتداد)
    else if (debitOk) a.receipts -= r.amount; // كان داخل في الرصيد الافتتاحي وارتد بعده
  });
  // نفس شرط getSalesLines بالظبط: المرتجع بيتحسب للصنف اللي اتسلّم فعلاً في نفس الفاتورة بس،
  // عشان الرصيد ما يخصمش مرتجع على مبيعات عمرها ما دخلت الرصيد.
  const deliveredIn = new Map();
  orders.forEach((o) => deliveredIn.set(o.id, new Set(o.items.filter((it) => it.status === 'delivered').map((it) => it.productId))));
  validReturns().forEach((r) => {
    const c = cMap.get(r.customerId); if (!c || !afterOpen(c, r.date) || !inCut(r.date)) return;
    const value = deliveredReturnValue(r, deliveredIn);
    if (value) acc.get(c.id).returns += value;
  });
  getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS).forEach((x) => { const c = cMap.get(x.customerId); if (!c || !afterOpen(c, x.date, x) || !inCut(x.date)) return; acc.get(c.id).adj += x.amount; });
  const out = new Map();
  customers.forEach((c) => { const a = acc.get(c.id); out.set(c.id, openingAmountOf(c) + a.sales - a.receipts - a.returns + a.adj); });
  return out;
}

function getCustomerBalance(customerId) {
  const m = computeBalances([customerId], null);
  return m.has(customerId) ? m.get(customerId) : 0;
}

/**
 * رصيد العميل في تاريخ معيّن في الماضي (للمطابقة مع أرقام الساب التاريخية).
 * بيبدأ من الرصيد الافتتاحي (بتاريخه المسجّل) ويجمع عليه كل حركة لحد وبما في ذلك التاريخ المطلوب.
 */
function getCustomerBalanceAsOf(customerId, asOfDate) {
  const m = computeBalances([customerId], new Date(asOfDate));
  return m.has(customerId) ? m.get(customerId) : 0;
}

function getCustomerStatement(customerId) {
  const d = getCustomerStatementDetailed(customerId, {});
  if (!d) return [];
  const ob = openingAmountOf(d.customer);
  const openingRow = { date: openingDateOf(d.customer), type: 'رصيد افتتاحي', debit: ob > 0 ? ob : 0, credit: ob < 0 ? Math.abs(ob) : 0, ref: 'opening', balance: ob };
  return [openingRow, ...d.rows.map((r) => ({ date: r.date, type: r.type, debit: r.debit, credit: r.credit, ref: r.kind, balance: r.balance }))];
}

/**
 * ملخص سريع لموقف العميل: عدد وقيمة فواتيره اللي عليها خصم مقابل اللي من غير خصم
 */
function getCustomerCashCreditMix(customerId) {
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => o.customerId === customerId && !o.voided);
  const cash = orders.filter((o) => o.discountRate > 0);
  const credit = orders.filter((o) => !(o.discountRate > 0));
  return {
    cashCount: cash.length, cashValue: cash.reduce((s, o) => s + o.total, 0),
    creditCount: credit.length, creditValue: credit.reduce((s, o) => s + o.total, 0) };
}

/** العملاء اللي رصيدهم الحالي تعدّى حد الائتمان بتاعهم (حد الائتمان لازم يكون أكبر من صفر عشان يتفعّل) */
function getOverCreditLimitCustomers() {
  return getAll(STORAGE_KEYS.CUSTOMERS)
    .filter((c) => c.creditLimit > 0 && customerPayType(c) !== 'cash') // عميل الكاش حده متوقف
    .map((c) => ({ ...c, balance: getCustomerBalance(c.id) }))
    .filter((c) => c.balance > c.creditLimit);
}

/**
 * تقادم ديون العميل (Aging) بطريقة FIFO: أقدم فاتورة بتتخصم منها
 * التحصيلات أول بأول لحد ما تتغطى بالكامل، والباقي (لو فيه) بيتصنّف
 * حسب عمره من تاريخ الفاتورة: 0-30 / 31-60 / 61-90 / 90+ يوم.
 * الشيكات المرتدة (receipts.voided) مستبعدة من التحصيلات، فبترجع
 * الفاتورة الأصلية تظهر كمديونية قائمة تاني زي ما هي.
 */
function getCustomerAging(customerId) {
  const customer = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === customerId);
  if (!customer) return { invoices: [], buckets: { d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 } };

  const debits = [], credits = [];
  const ob = openingAmountOf(customer);
  if (ob > 0) debits.push({ date: openingDateOf(customer), amount: ob, remaining: ob, label: 'رصيد افتتاحي' });
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS), oDate = new Map(orders.map((o) => [o.id, o.date]));
  orders.filter((o) => o.customerId === customerId && !o.voided).forEach((o) => {
    deliveredPartsOf(o).forEach((p) => {
      if (!afterOpen(customer, p.day)) return;
      const amount = Math.round(p.value * 100) / 100;
      debits.push({ date: p.day, amount, remaining: amount, label: 'فاتورة بيع', ref: o.id });
    });
  });
  // تسويات الحساب (إشعارات دائن/مدين، ضريبة خصم، تسوية الساب...): الموجب دين بيتعمّر من تاريخه، والسالب تخفيض بيتسدد منه الأقدم الأول
  getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS).filter((a) => a.customerId === customerId && afterOpen(customer, a.date, a)).forEach((a) => {
    const amt = Number(a.amount) || 0;
    if (amt > 0) debits.push({ date: a.date, amount: amt, remaining: amt, label: a.docType || 'حركة', ref: a.id });
    else if (amt < 0) credits.push({ date: a.date, amount: -amt });
  });
  const ckBy = new Map(getAll(STORAGE_KEYS.CHECKS).filter((k) => k.receiptId).map((k) => [k.receiptId, k]));
  getAll(STORAGE_KEYS.RECEIPTS).filter((r) => r.customerId === customerId).forEach((r) => {
    const base = r.autoCashOrderId ? (oDate.get(r.autoCashOrderId) || r.date) : r.date, creditOk = afterOpen(customer, base);
    if (!r.voided) { if (creditOk) credits.push({ date: r.date, amount: r.amount }); return; }
    // شيك مرتد: لو التحصيل كان محسوب والارتداد كمان فالفاتورة الأصلية بترجع قائمة بعمرها. لو التحصيل كان داخل في الرصيد الافتتاحي بيرجع دين من تاريخ الارتداد
    const ck = ckBy.get(r.id), bd = (ck && ck.bouncedDate) || r.date;
    if (!creditOk && afterOpen(customer, bd)) debits.push({ date: bd, amount: r.amount, remaining: r.amount, label: 'ارتداد شيك' });
  });
  // نفس شرط computeBalances بالظبط: المرتجع بيتخصم على البنود المسلّمة فعلًا في نفس الفاتورة بس
  const deliveredIn = new Map();
  orders.forEach((o) => deliveredIn.set(o.id, new Set(o.items.filter((it) => it.status === 'delivered').map((it) => it.productId))));
  validReturns().filter((r) => r.customerId === customerId && afterOpen(customer, r.date)).forEach((r) => {
    const value = deliveredReturnValue(r, deliveredIn);
    if (value) credits.push({ date: r.date, amount: value });
  });

  debits.sort((a, b) => new Date(a.date) - new Date(b.date));
  credits.sort((a, b) => new Date(a.date) - new Date(b.date));
  if (ob < 0) credits.unshift({ date: openingDateOf(customer), amount: -ob });
  credits.forEach((r) => {
    let remainingCredit = r.amount;
    for (const debit of debits) {
      if (remainingCredit <= 0) break;
      if (debit.remaining <= 0) continue;
      const applied = Math.min(debit.remaining, remainingCredit);
      debit.remaining -= applied;
      remainingCredit -= applied;
    }
  });

  const now = Date.now();
  const buckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  const openInvoices = debits.filter((d) => d.remaining > 0.01).map((d) => {
    const ageDays = Math.floor((now - new Date(d.date).getTime()) / (1000 * 60 * 60 * 24));
    let bucket = 'd0_30';
    if (ageDays > 90) bucket = 'd90plus';
    else if (ageDays > 60) bucket = 'd61_90';
    else if (ageDays > 30) bucket = 'd31_60';
    buckets[bucket] += d.remaining;
    return { ...d, ageDays, bucket };
  });

  return { invoices: openInvoices, buckets };
}

/** تقرير تقادم شامل لكل العملاء اللي عليهم مديونية قائمة */
function getAgingReport() {
  return getAll(STORAGE_KEYS.CUSTOMERS)
    .map((c) => ({ customer: c, aging: getCustomerAging(c.id) }))
    .filter((r) => r.aging.invoices.length > 0);
}

// ------------------------------------------------------------
// تقارير سريعة: أكبر العملاء وأكتر المنتجات مبيعاً
// ------------------------------------------------------------


// ------------------------------------------------------------
// نوع العميل (كاش / ائتمان)، تعديل العميل مع سجل تغييرات، شيكات متأخرة، وكشف الحساب التفصيلي
// ------------------------------------------------------------
/** العميل من غير نوع مسجّل = ائتمان (زي السلوك القديم) */
function customerPayType(c) { return c && c.payType === 'cash' ? 'cash' : 'credit'; }

/** تعديل بيانات عميل، وأي تغيير في (النوع، الرصيد الافتتاحي وتاريخه، الحد، الخصم، أيام الشيك) بيتسجل في changeLog */
/**
 * نسبة الخصم المسموحة 0..100. أي رقم برّه النطاق بيتقص لآخره (سالب = 0، فوق 100 = 100)،
 * وأي حاجة مش رقم = 0. الحماية هنا في طبقة البيانات عشان أي طريق (شاشة، استيراد، نداء مباشر)
 * ما يقدرش يخزّن نسبة بتعمل فاتورة بالسالب.
 */
function clampRate(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

/** أيام مهلة الشيك: 0..365 — تحت الصفر ولا رقم كبير بيخلّي الشيك ما يتأخرش أبداً */
function clampCheckDays(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(365, Math.max(0, Math.round(n)));
}

function updateCustomer(id, changes) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === id);
  if (!c) return null;
  const log = Array.isArray(c.changeLog) ? c.changeLog.slice() : [];
  const now = new Date().toISOString();
  const patch = { ...changes };
  if ('discountRate' in patch) patch.discountRate = clampRate(patch.discountRate);
  if ('checkDays' in patch) patch.checkDays = clampCheckDays(patch.checkDays);
  ['payType', 'openingBalance', 'openingBalanceDate', 'creditLimit', 'discountRate', 'checkDays'].forEach((k) => {
    if (!(k in patch)) return;
    const from = k === 'payType' ? customerPayType(c) : c[k], to = patch[k];
    if (String(from ?? '') !== String(to ?? '')) log.push({ date: now, field: k, from: from ?? null, to: to ?? null });
  });
  return updateRecord(STORAGE_KEYS.CUSTOMERS, id, { ...patch, changeLog: log });
}

/** شيكات لسه ما اتحصلتش وعدّى عليها عدد أيام العميل (checkDays) من تاريخ تسليمها */
function getChecksOverdue(now = new Date()) {
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  return getAll(STORAGE_KEYS.CHECKS).filter((ck) => ['holding', 'delivered_office', 'deposited_bank'].includes(ck.status)).map((ck) => {
    const c = cMap.get(ck.customerId), days = clampCheckDays(c && c.checkDays); // مقصوص على القراءة كمان، مش على الحفظ بس
    const base = localDay(ck.actualDeliveryDate || ck.deliveryDate || ck.receivedDate || '');
    if (!days || !base) return null;
    const due = new Date(base); due.setUTCDate(due.getUTCDate() + days);
    const late = Math.floor((now - due) / 86400000);
    return late > 0 ? { ...ck, customerName: c.name, allowedDays: days, lateDays: late } : null;
  }).filter(Boolean).sort((a, b) => b.lateDays - a.lateDays);
}

/**
 * كشف حساب تفصيلي لعميل في مدة (from/to بصيغة YYYY-MM-DD، شاملين): رصيد أول المدة، الحركات بملاحظات تلقائية ورصيد جاري، والإجماليات.
 * الأرقام شامل الضريبة (زي الفاتورة). المدة بتقارن اليوم بس (من غير ساعة).
 */
function getCustomerStatementDetailed(customerId, { from = '', to = '' } = {}) {
  const customer = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === customerId);
  if (!customer) return null;
  const day = (d) => localDay(d);
  const fm = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
  const METHOD = { cash: 'نقدي', bank_transfer: 'تحويل بنكي', check: 'شيك', visa: 'فيزا / بطاقة' };
  const CK = CHECK_STATUS_LABELS;
  const checks = getAll(STORAGE_KEYS.CHECKS).filter((c) => c.customerId === customerId);
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => o.customerId === customerId && !o.voided);
  const oMap = new Map(getAll(STORAGE_KEYS.SALES_ORDERS).map((o) => [o.id, o]));
  const mv = [];
  // حركات تاريخها في/قبل تاريخ الرصيد الافتتاحي: مش بتتحسب كحركة (الرصيد شايلها)، بس بنعدّها ونقولها
  // بدل ما تختفي في صمت — ده اللي كان بيخلي فاتورة مسلَّمة «متسمعش» في الكشف.
  const hidden = { invoices: 0, invoiceValue: 0, receipts: 0, receiptValue: 0, returns: 0, returnValue: 0, adjustments: 0, adjustmentValue: 0 };
  const dayOk = (d) => isRealDay(String(d || ''));
  orders.forEach((o) => {
    const bits = [];
    if (o.orderNumber) bits.push(`طلبية الساب ${o.orderNumber}`);
    if (o.discountRate > 0) bits.push(`خصم ${o.discountRate}% (الإجمالي قبل الخصم ${fm(o.subtotal)})`);
    bits.push(`${o.items.length} صنف`);
    if (o.deferred) bits.push('طلبية مؤجَّلة');
    if (o.historicalImport) bits.push('مستورد من الساب');
    if (o.cookerCredit) bits.push(`ائتمان بوتاجاز ${o.creditDays} يوم من تاريخ التسليم${o.creditSettled ? ' — مسدد' : ''}`);
    const parts = deliveredPartsOf(o);
    parts.forEach((p) => {
      // تاريخ تسليم ناقص/مش مفهوم: السطر مسلَّم فعلاً فبيظهر بعلامة «تاريخ ناقص» بدل ما يختفي،
      // لكنه لسه بيعدّي على قاعدة الرصيد الافتتاحي بتاريخ الفاتورة عشان مايتعدّش مرتين
      const missing = !!p.estimated || !dayOk(p.day);
      const day = p.day || '';
      if (day && !afterOpen(customer, day)) { hidden.invoices += 1; hidden.invoiceValue += p.value; return; }
      mv.push({ date: day, dateMissing: missing, pr: 0, kind: 'invoice', orderId: o.id, type: o.cookerCredit ? 'ائتمان بوتاجاز' : 'فاتورة بيع', doc: String(o.invoiceNo || ''), orderNo: String(o.orderNumber || ''), debit: Math.round(p.value * 100) / 100, credit: 0, note: missing ? [...bits, 'تاريخ التسليم ناقص — بيتحسب بتاريخ بديل لحد ما يتظبط'].join(' — ') : bits.join(' — '), source: o.historicalImport ? 'ساب' : 'برنامج' });
    });
    // فاتورة اتسلّمت وقيمتها صفر: مالهاش جزء بقيمة، فكانت بتختفي من الكشف خالص — بتظهر هنا كحركة صفر
    if (!parts.length) {
      const deliveredItems = (o.items || []).filter((it) => it && it.status === 'delivered');
      if (deliveredItems.length) {
        const firstDay = deliveredItems.map((it) => [localDay(it.deliveredAt), localDay(o.deliveredAt), localDay(o.date)].find(dayOk)).filter(Boolean).sort()[0] || '';
        if (firstDay && !afterOpen(customer, firstDay)) { hidden.invoices += 1; return; }
        mv.push({ date: firstDay, dateMissing: !firstDay, pr: 0, kind: 'invoice', orderId: o.id, type: o.cookerCredit ? 'ائتمان بوتاجاز' : 'فاتورة بيع', doc: String(o.invoiceNo || ''), orderNo: String(o.orderNumber || ''), debit: 0, credit: 0, note: [...bits, 'قيمة الفاتورة صفر'].join(' — '), source: o.historicalImport ? 'ساب' : 'برنامج' });
      }
    }
  });
  const myReturns = validReturns().filter((r) => r.customerId === customerId);
  myReturns.filter((r) => !afterOpen(customer, r.date)).forEach((r) => { hidden.returns += 1; hidden.returnValue += Number(r.totalValue) || 0; });
  myReturns.filter((r) => afterOpen(customer, r.date)).forEach((r) => {
    const o = oMap.get(r.orderId);
    mv.push({ date: r.date, pr: 1, kind: 'return', type: 'مرتجع', doc: o ? String(o.invoiceNo || '') : '', orderNo: o ? String(o.orderNumber || '') : '', debit: 0, credit: r.totalValue, note: `مرتجع من فاتورة رقم ${o ? o.invoiceNo || '-' : '-'} (${r.items.reduce((s, i) => s + i.qty, 0)} قطعة)`, source: 'برنامج' });
  });
  getAll(STORAGE_KEYS.RECEIPTS).filter((r) => r.customerId === customerId).forEach((r) => {
    const ck = checks.find((c) => c.receiptId === r.id);
    const label = METHOD[r.method] || r.method;
    const note = ck ? `شيك رقم ${ck.checkNumber || '-'} — بنك ${ck.bankName || '-'} — تاريخ التحصيل ${ck.dueDate || '-'} — ${CK[ck.status] || ck.status}` : r.autoCashOrderId ? `تحصيل نقدي تلقائي عند استلام فاتورة #${(oMap.get(r.autoCashOrderId) || {}).invoiceNo || '-'} (عميل كاش)` : `سند قبض ${label}`;
    const base = r.autoCashOrderId ? ((oMap.get(r.autoCashOrderId) || {}).date || r.date) : r.date, bd = (ck && ck.bouncedDate) || r.date;
    if (!r.voided && !afterOpen(customer, base)) { hidden.receipts += 1; hidden.receiptValue += Number(r.amount) || 0; }
    if (afterOpen(customer, base)) mv.push({ date: r.date, pr: 2, kind: 'receipt', type: `تحصيل (${label})`, doc: ck ? String(ck.checkNumber || '') : (r.autoCashOrderId ? String((oMap.get(r.autoCashOrderId) || {}).invoiceNo || '') : ''), orderNo: '', debit: 0, credit: r.amount, note, auto: !!r.autoCashOrderId, source: 'برنامج' });
    if (r.voided && afterOpen(customer, bd)) {
      // سبب الخروج بيتكتب في الكشف: ارتد / اتلغى / مترجع / اتغطّى بإيداع اتسجل كسند لوحده
      const why = ck && ck.closedReason === 'cancelled' ? { t: 'شيك اتلغى', n: 'الشيك اتلغى ورجعت المديونية' }
        : ck && ck.closedReason === 'returned' ? { t: 'شيك مترجع', n: 'الشيك رجع للتاجر ورجعت المديونية' }
        : ck && ck.closedReason === 'covered_deposit' ? { t: 'إيداع بدل الشيك', n: 'الإيداع اتسجل كسند قبض لوحده والشيك اتغطّى' }
        : { t: 'ارتداد شيك', n: 'ارتد الشيك ورجعت المديونية' };
      mv.push({ date: bd, pr: 2, kind: 'bounce', type: why.t, doc: ck ? String(ck.checkNumber || '') : '', orderNo: '', debit: r.amount, credit: 0, note: `${why.n}${ck ? ' — شيك رقم ' + (ck.checkNumber || '-') : ''}`, source: 'برنامج' });
    }
  });
  const myAdj = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS).filter((a) => a.customerId === customerId);
  myAdj.filter((a) => !afterOpen(customer, a.date, a)).forEach((a) => { hidden.adjustments += 1; hidden.adjustmentValue += Math.abs(Number(a.amount) || 0); });
  myAdj.filter((a) => afterOpen(customer, a.date, a)).forEach((a) => {
    mv.push({ date: a.date, pr: 3, kind: 'adjustment', type: a.docType || 'حركة', doc: String(a.docNumber || ''), orderNo: '', debit: a.amount > 0 ? a.amount : 0, credit: a.amount < 0 ? -a.amount : 0, note: a.note || '', source: (a.historicalImport || a.soaImport) ? 'ساب' : 'برنامج' });
  });
  mv.sort((a, b) => { const x = a.date || '9999-99-99', y = b.date || '9999-99-99'; return x < y ? -1 : x > y ? 1 : a.pr - b.pr; });
  let run = openingAmountOf(customer);
  const all = mv.map((m) => { run += m.debit - m.credit; return { ...m, date: day(m.date), balance: Math.round(run * 100) / 100 }; });
  // السطر اللي مالهاش تاريخ مايتحطّش في «رصيد أول المدة» ولا يختفي لما from/to مضبوطين
  const rows = all.filter((m) => (!from || !m.date || m.date >= from) && (!to || !m.date || m.date <= to));
  const prior = from ? all.filter((m) => m.date && m.date < from) : [];
  const opening = Math.round((prior.length ? prior[prior.length - 1].balance : openingAmountOf(customer)) * 100) / 100;
  const debit = rows.reduce((s, m) => s + m.debit, 0), credit = rows.reduce((s, m) => s + m.credit, 0);
  const closing = rows.length ? rows[rows.length - 1].balance : opening;
  const inR = (d) => (!from || day(d) >= from) && (!to || day(d) <= to);
  return {
    customer, from, to, opening, rows, closing: Math.round(closing * 100) / 100, totals: { debit: Math.round(debit * 100) / 100, credit: Math.round(credit * 100) / 100 },
    hiddenBeforeOpen: { ...hidden, cut: localDay(openingDateOf(customer)) || '', count: hidden.invoices + hidden.receipts + hidden.returns + hidden.adjustments },
    orders: orders.filter((o) => inR(o.date)).sort((a, b) => new Date(a.date) - new Date(b.date)),
    checks: checks.filter((c) => inR(c.receivedDate || c.createdAt)) };
}


// ------------------------------------------------------------
// ائتمان البوتاجاز لعميل كاش: طلبية بوتاجازات بس، برقم فاتورة لوحدها، المبلغ الآجل = قيمتها كلها،
// والمدة بالأيام من تاريخ التسليم. بتتعلّم cookerCredit، وبتتقفل بـ"تم السداد" (creditSettled).
// ------------------------------------------------------------
function createCookerCreditOrder({ customerId, items, discountRate = null, creditDays = 30, date = new Date().toISOString(), confirmZeroPrice = false }) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) throw new Error('العميل مش موجود');
  if (customerPayType(c) !== 'cash') throw new Error('ائتمان البوتاجاز للعميل الكاش بس. العميل الائتمان بوتاجازه جوه حده الائتماني.');
  const days = Math.floor(Number(creditDays));
  if (!(days > 0)) throw new Error('اكتب عدد أيام الائتمان');
  if (!items || !items.length) throw new Error('أضف بوتاجاز واحد على الأقل');
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  items.forEach((it) => {
    const p = pMap.get(it.productId);
    if (!p || !hasCat(p.category, 'بوتاجازات')) throw new Error('الطلبية دي بوتاجازات بس');
    if (!(Number(it.qty) > 0) || !(Number(it.unitPrice) >= 0)) throw new Error('الكمية لازم أكبر من صفر والسعر مش سالب');
  });
  const order = recordSale({ customerId, items, discountRate, date, confirmZeroPrice });
  const updated = updateRecord(STORAGE_KEYS.SALES_ORDERS, order.id, { cookerCredit: true, creditDays: days, creditSettled: false });
  logAudit(order.id, 'ائتمان بوتاجاز', `طلبية ائتمان بوتاجاز لعميل كاش بقيمة ${order.total.toLocaleString('en-US')} — ${days} يوم من تاريخ التسليم`);
  return updated || order;
}

/** تم السداد: record=true بيسجل سند قبض بقيمة الطلبية (نقدي افتراضياً)، وrecord=false بيعلّم بس (لو سددها بسند تاني) */
function settleCookerCredit(orderId, { record = true, method = 'cash', date = new Date().toISOString() } = {}) {
  const o = getAll(STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
  if (!o || !o.cookerCredit || o.creditSettled) return null;
  const receipt = record ? recordReceipt({ customerId: o.customerId, amount: o.total, method, date }) : null;
  logAudit(orderId, 'سداد ائتمان بوتاجاز', record ? `سند قبض ${method} بقيمة ${o.total.toLocaleString('en-US')}` : 'اتعلّمت مسددة من غير سند');
  return updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { creditSettled: true, settledAt: date, ...(receipt ? { settledReceiptId: receipt.id } : {}) });
}

/** طلبيات ائتمان البوتاجاز: الاستحقاق = آخر تاريخ تسليم + المدة (بيبدأ لما كل أصنافها تتسلّم)، والتأخير لو ما اتسددتش */
function getCookerCreditOrders(now = new Date()) {
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  return getReportOrders().filter((o) => o.cookerCredit).map((o) => {
    const dels = o.items.map((it) => (it.status === 'delivered' ? localDay(it.deliveredAt || o.date) : null));
    const base = o.items.length && dels.every(Boolean) ? dels.slice().sort().pop() : null;
    let due = null, daysLeft = null, lateDays = 0;
    if (base) { const d = new Date(base); d.setUTCDate(d.getUTCDate() + (Number(o.creditDays) || 0)); due = d.toISOString().slice(0, 10); daysLeft = Math.ceil((d - now) / 86400000); lateDays = !o.creditSettled && daysLeft < 0 ? -daysLeft : 0; }
    return { order: o, customerId: o.customerId, customerName: (cMap.get(o.customerId) || {}).name || '(محذوف)', invoiceNo: o.invoiceNo, total: o.total, creditDays: o.creditDays, delivered: base, due, daysLeft, lateDays, settled: !!o.creditSettled, started: !!base };
  }).sort((a, b) => (a.settled - b.settled) || b.lateDays - a.lateDays || new Date(b.order.date) - new Date(a.order.date));
}


// ------------------------------------------------------------
// مطابقة كشف الساب الشهري (SOA): ملف xlsx من الساب (شيت لكل تاجر + Summary). المقارنة بحركاتك من تاريخ معيّن (افتراضي 1/1/2026).
// previewSoaSync للقراءة بس، وapplySoaSync بيطبّق اللي تختاره بس: حركات ناقصة عندك (بنفس القيمة والاسم الأصلي)، تسوية رصيد افتتاحي، وربط رقم فاتورة.
// الفواتير اللي في الساب ومش عندك: ملاحظة بس، ما بتتضافش.
// ------------------------------------------------------------
const SOA_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function soaKind(type) {
  const t = String(type || '').trim().toLowerCase();
  if (/^(beg|opening|brought\s*forward|b\/f)/.test(t)) return 'opening';
  if (/^invoice$/.test(t)) return 'invoice';
  if (/bounced|return\s*ch/.test(t)) return 'bounce';
  if (/under\s*collection/.test(t)) return 'under_collection';
  if (/^collection$/.test(t)) return 'collection';
  if (/credit\s*note/.test(t)) return 'credit_note';
  if (/debit\s*note/.test(t)) return 'debit_note';
  if (/wht/.test(t)) return 'wht';
  if (/bon[uo]s|bouns/.test(t)) return 'bonus';
  if (/compensation/.test(t)) return 'compensation';
  return 'other';
}
/** تاريخ آخر الشهر من تسمية زي "Oct-26 3% WHT" أو "3% WHT July-25" أو "WHT 1% Q1 2025" (null لو مش مفهوم) */
function soaLabelDate(label) {
  const t = String(label || '');
  let m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s,.']*(\d{4}|\d{2})\b/i.exec(t);
  if (m) { const mo = SOA_MONTHS[m[1].toLowerCase()], y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); }
  m = /\bq([1-4])\s*(\d{4})\b/i.exec(t);
  if (m) return new Date(Date.UTC(Number(m[2]), Number(m[1]) * 3, 0)).toISOString().slice(0, 10);
  return null;
}

/** تاريخ نصي من الساب بصيغ مختلفة: 2026-03-01 / 28.02.2024 / 26/10/2023 (يوم/شهر) / 5/15/2023 (شهر/يوم). لو الصيغة ملتبسة (الاتنين ≤ 12) بنستخدم عُرف الشيت (conv) */
function soaParseDate(v, conv) {
  return parseSapDay(v, { monthFirst: conv === 'mdy' });
}

/** بيحوّل شيتات الـxlsx (من readXlsx) لحركات منظّمة: بيقرا الأعمدة بالاسم (صيغ كتير مختلفة)، وبيتعرف على صفوف الرصيد الختامي والصفوف اليدوية */
function parseSoaWorkbook(wb) {
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));
  const summary = new Map();
  const sumSheet = wb.sheets.find((x) => norm(x.name) === 'summary');
  if (sumSheet) sumSheet.rows.slice(1).forEach((r) => { const code = String(r[0] ?? '').trim(); if (code && typeof r[2] === 'number') summary.set(normCode(code), { code, name: String(r[1] || '').trim(), balance: r[2] }); });
  const slug = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
  const out = [];
  wb.sheets.forEach((sh) => {
    if (norm(sh.name) === 'summary') return;
    const hi = sh.rows.findIndex((r) => r.some((c) => norm(c) === 'posting date') && r.some((c) => norm(c) === 'document type'));
    if (hi === -1) { out.push({ sheet: sh.name, error: 'مفيش صف عناوين مفهوم' }); return; }
    const h = sh.rows[hi].map(norm), col = (...n) => h.findIndex((c) => n.includes(c));
    const C = { acct: col('account'), name: col('name 1', 'name'), doc: col('document number'), ref: col('reference'), asg: col('assignment'), docDate: col('document date'), post: col('posting date'), type: col('document type'), amt: col('amount in doc. curr.', 'amount in local currency'), text: col('text'), due: col('net due date') };
    if (C.type === -1 || C.amt === -1) { out.push({ sheet: sh.name, error: 'عمود النوع أو المبلغ مش موجود' }); return; }
    const g = (r, k) => (C[k] === -1 ? '' : (r[C[k]] ?? ''));
    // عُرف التواريخ النصية في الشيت: لو فيه تاريخ أوله > 12 يبقى يوم/شهر، ولو تانيه > 12 يبقى شهر/يوم (الافتراضي يوم/شهر)
    let conv = 'dmy';
    sh.rows.slice(hi + 1).forEach((r) => [C.post, C.docDate].forEach((i) => { const m = i >= 0 ? /^(\d{1,2})\/(\d{1,2})\/\d{4}$/.exec(String(r[i] ?? '').trim()) : null; if (m) { if (Number(m[1]) > 12) conv = 'dmy'; else if (Number(m[2]) > 12) conv = 'mdy'; } }));
    const rows = []; let account = '', name = '', ending = null;
    sh.rows.slice(hi + 1).forEach((r) => {
      if (!r.length) return;
      // سطر الرصيد الختامي: "Ending Balance" أو "Balance" بدون كود حساب (مجموع الشيت، مش حركة)
      if (r.some((c) => /^(ending\s+)?balance\s*$/i.test(String(c).trim())) && !String(g(r, 'acct')).trim()) { const nums = r.filter((c) => typeof c === 'number'); if (nums.length) ending = nums[nums.length - 1]; return; }
      const amount = g(r, 'amt');
      if (typeof amount !== 'number') return;
      const acct = String(g(r, 'acct')).trim();
      if (acct && !account) { account = acct; name = String(g(r, 'name')).trim(); }
      const manual = !acct;
      let type = String(g(r, 'type')).trim();
      if (!type) type = String(r.find((c) => typeof c === 'string' && c.trim() && !isDate(c)) || '').trim();
      if (manual && !type) { ending = amount; return; } // سطر من غير كود حساب ومن غير عنوان = مجموع الشيت (الرصيد الختامي)، مش حركة
      const post = soaParseDate(g(r, 'post'), conv), docDate = soaParseDate(g(r, 'docDate'), conv);
      const date = post || docDate || soaLabelDate(type) || '';
      rows.push({ undated: !date, account: acct, docNo: String(g(r, 'doc')).trim(), ref: String(g(r, 'ref')).trim(), asg: String(g(r, 'asg')).trim(), date, type, kind: soaKind(type), amount, text: String(g(r, 'text')).trim(), due: soaParseDate(g(r, 'due'), conv), manual });
    });
    const sum = Math.round(rows.reduce((t, x) => t + x.amount, 0) * 100) / 100;
    let sm = account ? summary.get(normCode(account)) : null;
    if (!sm) { const s1 = slug(sh.name); const hit = [...summary.values()].filter((x) => { const s2 = slug(x.name); return s1.length >= 4 && (s2.includes(s1) || s1.includes(s2)); }); if (hit.length === 1) sm = hit[0]; }
    out.push({ sheet: sh.name, account, name, rows, ending, sum, summary: sm || null });
  });
  return { sheets: out, summary: [...summary.values()] };
}

/** تسميات أنواع حركات الساب (للتفسير) */
const SOA_KIND_LABEL = { credit_note: 'إشعار دائن', debit_note: 'إشعار مدين', wht: 'ضريبة خصم (WHT)', bonus: 'ريبيت / بونص', compensation: 'تعويض', bounce: 'شيك مرتد', under_collection: 'تحصيل تحت التحصيل', collection: 'تحصيل', invoice: 'فاتورة', other: 'حركة غير مصنفة' };
/** مصادر الفرق بالترتيب (الأثر موجب = الساب أعلى منك، سالب = إنت أعلى من الساب) */
const SOA_CATS = [
  ['opening', 'الرصيد قبل بداية المقارنة مختلف'],
  ['sap_other', 'حركات الشركة اللي مش مسجلة عندك (إشعارات، خصومات، ضريبة خصم، ريبيت...)'],
  ['sap_collection', 'تحصيلات في الساب مش مسجلة عندك'],
  ['sap_invoice', 'فواتير في الساب مش عندك'],
  ['amount_diff', 'حركات متطابقة بس بقيمة مختلفة'],
  ['local_invoice', 'فواتير عندك والساب ما يعرفهاش'],
  ['local_receipt', 'تحصيلات وشيكات عندك مش ظاهرة في الساب'],
  ['local_other', 'مرتجعات وتسويات عندك مش في الساب'],
];

/** أول يوم في سنة أول حركة في الكشف — البداية الافتراضية للمقارنة بدل تاريخ مثبّت */
function soaDefaultFrom(parsed) {
  let first = '';
  ((parsed && parsed.sheets) || []).forEach((sh) => (sh.rows || []).forEach((x) => {
    if (!x || !x.date) return;
    if (x.kind === 'opening' || /^(begin|opening)/i.test(String(x.type || ''))) return; // صف الرصيد الافتتاحي مش حركة
    if (!first || x.date < first) first = x.date;
  }));
  if (!first) {
    let asOf = '';
    ((parsed && parsed.sheets) || []).forEach((sh) => { if (sh.asOf && sh.asOf > asOf) asOf = sh.asOf; });
    first = asOf;
  }
  return first ? `${first.slice(0, 4)}-01-01` : '';
}

function previewSoaSync(parsed, { from = '', tol = 1 } = {}) {
  from = from || soaDefaultFrom(parsed);
  const customers = getAll(STORAGE_KEYS.CUSTOMERS), byCode = new Map(customers.filter((c) => c.code).map((c) => [normCode(c.code), c]));
  const oMap = new Map(getAll(STORAGE_KEYS.SALES_ORDERS).map((o) => [o.id, o]));
  const ST = { unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', release: 'Release', delivered: 'Delivered' };
  const prevDay = (d) => new Date(new Date(d).getTime() - 86400000).toISOString().slice(0, 10);
  const near = (a, b, days) => Math.abs(new Date(a) - new Date(b)) <= days * 86400000;
  let asOf = '';
  parsed.sheets.forEach((sh) => (sh.rows || []).forEach((x) => { if (x.date && x.date > asOf) asOf = x.date; }));
  const res = { from, asOf, customers: [], unmatched: [], errors: [], matchedIds: new Set(), counts: { sheets: parsed.sheets.length, matched: 0, withDiff: 0, ok: 0 }, explainTotals: [], unexplainedTotal: 0 };
  const catTot = new Map(SOA_CATS.map(([k, l]) => [k, { cat: k, label: l, total: 0, count: 0 }]));
  let seq = 0;
  /** ليه فاتورة عندك مش ظاهرة في الساب */
  const why = (p) => {
    const o = oMap.get(p.orderId), num = o ? String(o.orderNumber || '').trim() : '';
    if (!o) return 'فاتورة عندك والساب ما يعرفهاش';
    if (o.deferred) return 'طلبية مؤجَّلة لسه ما اتحجزتش على الساب';
    if (!num) return 'فاتورة من غير رقم طلبية على الساب (ما اتحجزتش أو الرقم ما اتسجلش)';
    if (!(o.items.length && o.items.every((it) => it.status === 'delivered'))) return `طلبية ${num} لسه ${ST[o.status || 'unconfirmed']} (ما اتسلّمتش/اتفوترتش على الساب)`;
    return `طلبية ${num} مسلَّمة عندك لكن الساب مانزّلش لها فاتورة في الكشف: راجع الرقم على الساب (ممكن رقم غلط أو أوردر اتلغى)`;
  };
  parsed.sheets.forEach((sh) => {
    if (sh.error) { res.errors.push(`${sh.sheet}: ${sh.error}`); return; }
    const code = sh.account ? normCode(sh.account) : (sh.summary ? normCode(sh.summary.code) : '');
    const c = code ? byCode.get(code) : null;
    const sapClosing = r2(sh.summary ? sh.summary.balance : (sh.ending !== null ? sh.ending : sh.sum));
    if (!c) { res.unmatched.push({ sheet: sh.sheet, account: sh.account || (sh.summary && sh.summary.code) || '', name: sh.name, balance: sapClosing }); return; }
    res.matchedIds.add(c.id); res.counts.matched++;
    // رصيد العميل الافتتاحي شايل كل حاجة لحد تاريخه، فالمقارنة بتبدأ من اليوم اللي بعده لو كان بعد تاريخ المقارنة العام
    const od = openDay(c), nextDay = (d) => new Date(new Date(d).getTime() + 86400000).toISOString().slice(0, 10), fromC = od && nextDay(od) > from ? nextDay(od) : from;
    const inRange = sh.rows.filter((x) => (!x.date || x.date >= fromC) && x.kind !== 'opening'); // الصف من غير تاريخ واضح بيدخل المقارنة للمراجعة
    const occ = new Map();
    // رصيد الساب قبل بداية المقارنة = صف الرصيد الافتتاحي (أيّاً كان تاريخه) + أي حركات قبل التاريخ
    const sapAtFrom = r2(sh.rows.filter((x) => x.kind === 'opening' || (x.date && x.date < fromC)).reduce((t, x) => t + x.amount, 0));
    const progAtFrom = getCustomerStatementDetailed(c.id, { to: prevDay(fromC) }).closing;
    const progClosing = getCustomerStatementDetailed(c.id, { to: asOf || undefined }).closing;
    const allProg = getCustomerStatementDetailed(c.id, { from: fromC }).rows;
    const afterAsOf = asOf ? allProg.filter((x) => x.date > asOf) : []; // حركات بعد تاريخ الكشف: توقيت مش فرق
    const progRows = allProg.filter((x) => !asOf || x.date <= asOf).map((x) => ({ ...x, used: false }));
    const invRows = progRows.filter((x) => x.kind === 'invoice'), otherRows = progRows.filter((x) => x.kind !== 'invoice');
    const closest = (arr, d) => arr.sort((a, b) => Math.abs(new Date(a.date) - new Date(d)) - Math.abs(new Date(b.date) - new Date(d)))[0];
    const invoices = [], moves = [];
    inRange.filter((x) => x.kind === 'invoice').forEach((x) => {
      const keys = [x.ref, x.asg, x.docNo].map(normDoc).filter(Boolean);
      let p = invRows.find((q) => !q.used && keys.includes(normDoc(q.doc)));
      if (p) { p.used = true; invoices.push({ id: `i${++seq}`, status: Math.abs(p.debit - x.amount) <= tol ? 'match' : 'amount_diff', sap: x, prog: p }); return; }
      p = closest(invRows.filter((q) => !q.used && Math.abs(q.debit - x.amount) <= 0.5 && near(q.date, x.date, 10)), x.date);
      if (p) { p.used = true; invoices.push({ id: `i${++seq}`, status: 'guess', sap: x, prog: p, link: { kind: 'link_invoice', orderId: p.orderId, invoiceNo: x.ref || x.asg || x.docNo } }); return; }
      invoices.push({ id: `i${++seq}`, status: 'sap_only', sap: x });
    });
    invRows.filter((q) => !q.used).forEach((q) => invoices.push({ id: `i${++seq}`, status: 'local_only', prog: q }));
    inRange.filter((x) => x.kind !== 'invoice').forEach((x) => {
      const key = normDoc(x.docNo), d = x.date || asOf;
      let p = key ? otherRows.find((q) => !q.used && q.kind === 'adjustment' && normDoc(q.doc) === key) : null;
      if (!p) p = closest(otherRows.filter((q) => !q.used && Math.abs((q.debit - q.credit) - x.amount) <= 0.5 && near(q.date, d, x.manual ? 40 : 10)), d);
      if (p) { p.used = true; moves.push({ id: `m${++seq}`, status: 'match', sap: x, prog: p }); return; }
      const k0 = `${x.type}|${x.amount}|${x.date || ''}`, n0 = (occ.get(k0) || 0) + 1; occ.set(k0, n0); // مفتاح ثابت من شهر لشهر (من غير تاريخ الملف) عشان الحركة ما تتسجلش مرتين
      moves.push({ id: `m${++seq}`, status: 'add', sap: x, add: { kind: 'add_movement', customerId: c.id, date: d, docType: x.type, amount: x.amount, note: `من كشف الساب${x.text ? ': ' + x.text : ''}${x.manual ? ' (سطر يدوي في الكشف)' : ''}${x.date ? '' : ' — تاريخها مش واضح في الكشف، اتسجلت بتاريخ آخر الملف'}`, docNumber: x.docNo || `MAN-${x.type}-${x.amount}-${x.date || 'nodate'}-${n0}` } });
    });
    otherRows.filter((q) => !q.used).forEach((q) => moves.push({ id: `m${++seq}`, status: 'local_only', prog: q }));
    const openDiff = r2(sapAtFrom - progAtFrom), closeDiff = r2(sapClosing - progClosing);

    // ---- تفسير الفرق: كل بند بأثره على (رصيد الساب − رصيدك)، والباقي "غير مفسَّر" ----
    const items = [];
    const add = (cat, label, effect, detail, date, doc) => { if (Math.abs(effect) > 0.004) items.push({ cat, label, effect: r2(effect), detail: detail || '', date: date || '', doc: doc || '' }); };
    add('opening', `الرصيد قبل ${fromC}: الساب ${sapAtFrom.toLocaleString('en-US')} وعندك ${progAtFrom.toLocaleString('en-US')}`, openDiff, 'فرق من قبل بداية المقارنة (يتسوّى بزر التسوية)', fromC, '');
    invoices.forEach((i) => {
      if (i.status === 'sap_only') add('sap_invoice', `فاتورة ${i.sap.ref || i.sap.docNo || '-'} في الساب بس`, i.sap.amount, 'ممكن أوردر اتفوتر على الساب ومتسجلش عندك', i.sap.date, i.sap.ref || i.sap.docNo);
      else if (i.status === 'amount_diff') add('amount_diff', `فاتورة ${i.prog.doc || i.sap.ref}: الساب ${i.sap.amount.toLocaleString('en-US')} وعندك ${i.prog.debit.toLocaleString('en-US')}`, i.sap.amount - i.prog.debit, 'نفس الفاتورة بقيمة مختلفة (خصم أو سعر أو كمية)', i.sap.date, i.prog.doc);
      else if (i.status === 'local_only') add('local_invoice', why(i.prog), -i.prog.debit, `فاتورة #${i.prog.doc || '-'} بقيمة ${i.prog.debit.toLocaleString('en-US')}`, i.prog.date, i.prog.doc);
    });
    moves.forEach((m) => {
      if (m.status === 'add') {
        const k = m.sap.kind, isCol = k === 'collection' || k === 'under_collection', lbl = SOA_KIND_LABEL[k] || m.sap.type;
        add(isCol ? 'sap_collection' : 'sap_other', `${lbl}${m.sap.docNo ? ' ' + m.sap.docNo : ''}`, m.sap.amount, m.sap.text || m.sap.type, m.sap.date || asOf, m.sap.docNo);
      } else if (m.status === 'local_only') {
        const q = m.prog, eff = -(q.debit - q.credit);
        if (q.kind === 'receipt' || q.kind === 'bounce') add('local_receipt', q.auto ? 'تحصيل نقدي تلقائي (عميل كاش) مش ظاهر في الساب' : `${q.type}${q.doc ? ' ' + q.doc : ''} عندك ومش في الساب`, eff, q.auto ? 'اتسجل عند استلام الأوردر: ممكن الساب مسجله بمبلغ أو تاريخ مختلف أو لسه' : 'ممكن لسه تحت التحصيل في الساب أو ما اتسجلش', q.date, q.doc);
        else add('local_other', `${q.type}${q.doc ? ' ' + q.doc : ''} عندك ومش في الساب`, eff, q.note || '', q.date, q.doc);
      } else if (m.status === 'match') {
        const diff = m.sap.amount - (m.prog.debit - m.prog.credit);
        add('amount_diff', `${m.sap.type} ${m.sap.docNo || ''}: فرق قيمة بسيط`, diff, 'متطابقة بالرقم/التاريخ بس القيمة مختلفة', m.sap.date, m.sap.docNo);
      }
    });
    const explained = items.reduce((t, x) => t + x.effect, 0), unexplained = r2(closeDiff - explained);
    const byCat = SOA_CATS.map(([k, l]) => { const list = items.filter((x) => x.cat === k); return { cat: k, label: l, count: list.length, total: r2(list.reduce((t, x) => t + x.effect, 0)) }; }).filter((x) => x.count);
    byCat.forEach((b) => { const t = catTot.get(b.cat); t.total += b.total; t.count += b.count; });
    res.unexplainedTotal += unexplained;
    const explain = { items, byCat, unexplained, unexplainedBad: Math.abs(unexplained) > tol, afterAsOf: afterAsOf.map((q) => ({ date: q.date, type: q.type, doc: q.doc, amount: r2(q.debit - q.credit) })) };

    const hasDiff = Math.abs(openDiff) > tol || Math.abs(closeDiff) > tol || invoices.some((i) => i.status === 'amount_diff' || i.status === 'guess') || moves.some((m) => m.status === 'add') || items.some((x) => Math.abs(x.effect) > tol);
    if (hasDiff) res.counts.withDiff++; else res.counts.ok++;
    res.customers.push({
      customer: c, sheet: sh.sheet, from: fromC, hasDiff, sapClosing, progClosing, closeDiff, explain,
      opening: { sap: sapAtFrom, prog: progAtFrom, diff: openDiff, adjust: Math.abs(openDiff) > tol ? { kind: 'opening_adjust', customerId: c.id, amount: openDiff, date: prevDay(fromC), from: fromC } : null },
      invoices, moves,
      counts: { invMatch: invoices.filter((i) => i.status === 'match').length, invSapOnly: invoices.filter((i) => i.status === 'sap_only').length, add: moves.filter((m) => m.status === 'add').length, moveMatch: moves.filter((m) => m.status === 'match').length } });
  });
  res.notInFile = customers.length - res.matchedIds.size;
  res.customers.sort((a, b) => Number(b.hasDiff) - Number(a.hasDiff) || Math.abs(b.closeDiff) - Math.abs(a.closeDiff));
  res.explainTotals = [...catTot.values()].filter((x) => x.count).map((x) => ({ ...x, total: r2(x.total) }));
  res.unexplainedTotal = r2(res.unexplainedTotal);
  return res;
}

/** بيطبّق اللي اتحدد بس: add_movement (حركة ناقصة بنفس القيمة والاسم)، opening_adjust (تسوية رصيد افتتاحي بتاريخ اليوم اللي قبل بداية المقارنة)، link_invoice (رقم فاتورة الساب على الأوردر) */
function applySoaSync(items) {
  const res = { added: 0, openingAdjusted: 0, openingCorrected: 0, linked: 0, skipped: [] };
  items.forEach((it) => {
    const adj = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS);
    if (it.kind === 'add_movement') {
      if (it.docNumber && adj.some((a) => a.customerId === it.customerId && String(a.docNumber || '') === String(it.docNumber))) { res.skipped.push(`${it.docType} ${it.docNumber}: مضافة قبل كده`); return; }
      if (addRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, { customerId: it.customerId, date: it.date, docType: it.docType || 'حركة', amount: Number(it.amount), note: it.note || '', docNumber: it.docNumber || '', soaImport: true })) res.added++;
    } else if (it.kind === 'opening_adjust') {
      const dn = `SOA-OPEN-${it.customerId}-${it.from}`;
      const cur = adj.find((a) => a.docNumber === dn);
      const amt = Math.round((Number(it.amount) || 0) * 100) / 100;
      if (cur) {
        // نفس التسوية لنفس التاريخ: الكشف الجديد بيصحّحها مش بيتخطّاها. الفرق اللي اتقاس دلوقتي بيتضاف على
        // الموجود (لأن الموجود داخل في رصيد البرنامج اللي اتحسب عليه الفرق)، فالرصيد بيوصل لرقم الساب الأخير.
        const before = Math.round((Number(cur.amount) || 0) * 100) / 100;
        const next = Math.round((before + amt) * 100) / 100;
        if (Math.abs(next - before) < 0.005) { res.skipped.push('تسوية الرصيد الافتتاحي مطابقة للي معمول قبل كده'); return; }
        const upd = updateRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, cur.id, { amount: next, date: it.date, note: `الفرق بين رصيد الساب ورصيد البرنامج في ${it.date} (اتصحّحت من ${before.toLocaleString('en-US')} لـ${next.toLocaleString('en-US')})` });
        if (upd) { logAudit('', 'تصحيح تسوية رصيد افتتاحي', `${before.toLocaleString('en-US')} ← ${next.toLocaleString('en-US')} بتاريخ ${it.date}`); res.openingAdjusted++; res.openingCorrected = (res.openingCorrected || 0) + 1; }
        else res.skipped.push('تصحيح التسوية فشل في الحفظ');
        return;
      }
      if (addRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, { customerId: it.customerId, date: it.date, docType: 'تسوية رصيد افتتاحي مع كشف الساب', amount: amt, note: `الفرق بين رصيد الساب ورصيد البرنامج في ${it.date}`, docNumber: dn, soaImport: true })) res.openingAdjusted++;
    } else if (it.kind === 'link_invoice') {
      const dup = getAll(STORAGE_KEYS.SALES_ORDERS).some((o) => o.id !== it.orderId && !o.voided && String(o.invoiceNo || '').trim() === String(it.invoiceNo).trim());
      if (dup) { res.skipped.push(`رقم الفاتورة ${it.invoiceNo} مستخدم في فاتورة تانية`); return; }
      const cur = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === it.orderId);
      if (cur && String(cur.invoiceNo || '').trim() === String(it.invoiceNo).trim()) { res.skipped.push(`فاتورة ${it.invoiceNo}: مربوطة قبل كده`); return; }
      if (updateRecord(STORAGE_KEYS.SALES_ORDERS, it.orderId, { invoiceNo: it.invoiceNo })) { logAudit(it.orderId, 'مطابقة الساب', `رقم الفاتورة اتربط برقم الساب ${it.invoiceNo}`); res.linked++; }
    }
  });
  return res;
}

/** أكبر العملاء بيعاً بالقيمة، اختيارياً لفترة معيّنة (period بصيغة YYYY-MM) */
function getTopCustomers(period = null, limit = 5) {
  const orders = getReportOrders().filter((o) => !period || inPeriod(o.date, period));
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const totals = {};
  orders.forEach((o) => { totals[o.customerId] = (totals[o.customerId] || 0) + o.total; });

  // اطرح قيمة المرتجعات المسجّلة في نفس الفترة (صافي مبيعات حقيقي)
  validReturns()
    .filter((r) => !period || inPeriod(r.date, period))
    .forEach((r) => { totals[r.customerId] = (totals[r.customerId] || 0) - r.totalValue; });

  return Object.entries(totals)
    .map(([customerId, total]) => ({ customer: customers.find((c) => c.id === customerId), total }))
    .filter((r) => r.customer)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

/** أكتر المنتجات مبيعاً (بالكمية والقيمة، صافي بعد خصم المرتجعات)، اختيارياً لفترة معيّنة */
function getTopProducts(period = null, limit = 5) {
  // نفس محرك المبيعات: المسلَّم بس، والمرتجع بيتخصم — مش تاريخ الأوردر
  const products = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const totals = new Map();
  getSalesLines({ basis: 'delivery', vatRate: 0 }) // إجمالي قبل الضريبة
    .filter((l) => !period || inPeriod(l.date, period))
    .forEach((l) => {
      const sign = l.kind === 'return' ? -1 : 1;
      const t = totals.get(l.productId) || { qty: 0, value: 0 };
      t.qty += sign * l.qty;
      t.value += sign * l.gross;
      totals.set(l.productId, t);
    });
  return [...totals.entries()]
    .map(([productId, t]) => ({ product: products.get(productId), ...t }))
    .filter((r) => r.product)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

// ------------------------------------------------------------
// المنتجات والمخزون (Products & Inventory)
// ------------------------------------------------------------

function addProduct({ name, sku, unit = 'قطعة', reorderLevel = 0, openingStock = 0, basePrice = 0, category = '', description = '' }) {
  const product = addRecord(STORAGE_KEYS.PRODUCTS, { name, sku, unit, reorderLevel, basePrice, offerPrice: null, category, description });
  if (openingStock > 0) {
    addInventoryTransaction({ productId: product.id, type: 'in', qty: openingStock, refType: 'opening', refId: null });
  }
  return product;
}

/**
 * عرض مؤقت على منتج: سعر جديد يحل محل السعر الأساسي، وبيتشال لاحقاً
 * يدوياً برجوع السعر الأساسي (clearProductOffer). مفيش تواريخ بداية/نهاية،
 * إنت اللي بتتحكم فيه لما تحطه ولما تشيله.
 */
function setProductOffer(productId, offerPrice) {
  // null/فاضي = إلغاء العرض. أي رقم لازم يكون أكبر من صفر — الصفر مش سعر.
  // ملاحظة: في JavaScript ‏null <= 0 بتطلع true، فالفحص بيميز null عن الرقم قبل المقارنة.
  if (offerPrice === null || offerPrice === undefined || String(offerPrice).trim() === '') {
    return updateRecord(STORAGE_KEYS.PRODUCTS, productId, { offerPrice: null });
  }
  const n = Number(offerPrice);
  if (!Number.isFinite(n) || n <= 0) throw new Error('سعر العرض لازم يكون رقم أكبر من صفر. لو عايز تلغي العرض سيب الخانة فاضية.');
  return updateRecord(STORAGE_KEYS.PRODUCTS, productId, { offerPrice: n });
}

/** بيمسح أي عرض يدوي قديم من كل المنتجات (العروض بقت مجدولة من صفحة العروض). بيرجّع عدد المنتجات اللي اتمسح عرضها */
function clearAllManualOffers() {
  const all = getAll(STORAGE_KEYS.PRODUCTS);
  let n = 0;
  const next = all.map((p) => { if (p.offerPrice !== null && p.offerPrice !== undefined) { n++; return { ...p, offerPrice: null }; } return p; });
  if (n) saveAll(STORAGE_KEYS.PRODUCTS, next);
  return n;
}

function clearProductOffer(productId) {
  return updateRecord(STORAGE_KEYS.PRODUCTS, productId, { offerPrice: null });
}

/** السعر الفعلي الحالي للمنتج: سعر العرض لو موجود، وإلا السعر الأساسي */
function getEffectivePrice(productId) {
  const product = getAll(STORAGE_KEYS.PRODUCTS).find((p) => p.id === productId);
  if (!product) return 0;
  if (product.offerPrice !== null && product.offerPrice !== undefined && Number(product.offerPrice) > 0) return product.offerPrice; // عرض يدوي بيغلب (الصفر مش عرض)
  const pr = activePromoFor(product); // وإلا عرض مجدول شغال النهارده
  return pr ? pr.promo : product.basePrice;
}

// ------------------------------------------------------------
// العروض المجدولة (بفترة بداية ونهاية): بتتطبق تلقائياً على الفواتير الجديدة طول الفترة وبتنتهي لوحدها.
// الفاتورة بتاخد سعر العرض لو تاريخها جوه الفترة، والأصناف اللي اتسلمت بالسعر القديم ممكن تتصحح بـ previewPromoPrices.
// ------------------------------------------------------------
function getPromos() { const v = getSetting('promos', []); return Array.isArray(v) ? v : []; }
function activePromoFor(product, date = localToday()) {
  const sku = String((product && product.sku) || '').trim().toLowerCase();
  if (!sku) return null;
  const hits = getPromos().filter((x) => x.sku.toLowerCase() === sku && x.from <= date && (!x.to || x.to >= date)).sort((a, b) => b.from.localeCompare(a.from));
  return hits[0] || null;
}
/** سطر لكل صنف: الكود <i class="ic" data-ic="left"></i> (سعر اللست اختياري) <i class="ic" data-ic="left"></i> سعر العرض. from/to: YYYY-MM-DD ("to" فاضي = مفتوح لحد ما تمسحه) */
function importPromos(text, { from, to = '', label = '' } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '')) throw new Error('حدد تاريخ بداية العرض');
  if (to && to < from) throw new Error('تاريخ النهاية قبل البداية');
  const bySku = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const res = { added: 0, replaced: 0, notFound: [], bad: [] };
  let list = getPromos().slice();
  String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => {
    const t = l.split(/\t+|;|\s{2 }/).map((x) => x.trim()).filter(Boolean), parts = t.length >= 2 ? t : l.split(/\s+/);
    if (parts.length < 2) return;
    const promo = toNum(parts[parts.length - 1]), p = bySku.get(parts[0].toLowerCase());
    if (!(promo > 0)) { if (!/[A-Za-z]{2}/.test(parts[parts.length - 1])) res.bad.push(parts[0]); return; }
    if (!p) { res.notFound.push(parts[0]); return; }
    const rrp = parts.length >= 3 ? toNum(parts[1]) : p.basePrice;
    const before = list.length;
    list = list.filter((x) => !(x.sku.toLowerCase() === p.sku.toLowerCase() && x.from === from));
    if (list.length < before) res.replaced++; else res.added++;
    list.push({ id: generateId('promo'), sku: p.sku, rrp, promo, from, to: to || '', label: label || '' });
  });
  setSetting('promos', list);
  return res;
}
function deletePromo(id) { setSetting('promos', getPromos().filter((x) => x.id !== id)); }
/** أداء كل عرض: كمية وقيمة الطلبيات في فترته مقابل نفس المدة قبله (بتاريخ الطلب، صافي) */
function getPromoPerformance({ vatRate = VAT_PCT } = {}) {
  const today = localToday(), day = 86400000;
  const rows = getFactRows({ basis: 'order', vatRate }).filter((r) => r.kind === 'بيع');
  return getPromos().map((p) => {
    const to = p.to || today, len = Math.max(1, Math.round((new Date(to) - new Date(p.from)) / day) + 1);
    const pf = new Date(new Date(p.from).getTime() - len * day).toISOString().slice(0, 10), pt = new Date(new Date(p.from).getTime() - day).toISOString().slice(0, 10);
    const mine = rows.filter((r) => r.sku.toLowerCase() === p.sku.toLowerCase());
    const a = mine.filter((r) => r.date >= p.from && r.date <= to), b = mine.filter((r) => r.date >= pf && r.date <= pt);
    const qty = a.reduce((s, r) => s + r.qty, 0), prevQty = b.reduce((s, r) => s + r.qty, 0);
    return { ...p, days: len, status: p.from > today ? 'قادم' : (p.to && p.to < today ? 'منتهي' : 'نشط'), qty, prevQty, net: a.reduce((s, r) => s + r.net, 0), dealers: new Set(a.map((r) => r.customerId)).size,
      uplift: prevQty > 0 ? Math.round(((qty - prevQty) / prevQty) * 1000) / 10 : null, discountPct: p.rrp > 0 ? Math.round((1 - p.promo / p.rrp) * 1000) / 10 : null };
  }).sort((a, b) => b.from.localeCompare(a.from));
}

/** خريطة أرصدة كل المنتجات دفعة واحدة (أسرع بكتير من تكرار getProductStock لكل منتج) */
function getStockMap() {
  const map = {};
  getAll(STORAGE_KEYS.INVENTORY_TX).forEach((t) => {
    map[t.productId] = (map[t.productId] || 0) + (t.type === 'in' ? t.qty : -t.qty);
  });
  return map;
}

/** الكمية الحالية لمنتج واحد = مجموع حركات "وارد" - مجموع حركات "صادر" */
function getProductStock(productId) {
  return getAll(STORAGE_KEYS.INVENTORY_TX)
    .filter((t) => t.productId === productId)
    .reduce((sum, t) => sum + (t.type === 'in' ? t.qty : -t.qty), 0);
}

function addInventoryTransaction({ productId, type, qty, refType, refId }) {
  return addRecord(STORAGE_KEYS.INVENTORY_TX, { productId, type, qty, refType, refId, date: new Date().toISOString() });
}

/** هل المنتج ده استُخدم في أي فاتورة أو مرتجع؟ (لمنع حذفه لو كده) */
function isProductUsed(productId) {
  return getAll(STORAGE_KEYS.SALES_ORDERS).some((o) => o.items.some((it) => it.productId === productId))
    || getAll(STORAGE_KEYS.RETURNS).some((r) => r.items.some((it) => it.productId === productId));
}

/** خريطة أرصدة كل العملاء دفعة واحدة (أسرع بكتير من تكرار getCustomerBalance لكل عميل) */
function getAllCustomerBalances() {
  return Object.fromEntries(computeBalances(null, null));
}

/**
 * ATP والكمية الجاية (Incoming) أرقام بتوصلك جاهزة من مصدر خارجي
 * (المصنع / المخزن المركزي) وبتتحدّث كتير على مدار الشهر.
 * بنسجلها كـ "سجل تاريخي" (Log) مش كرقم ثابت بيتم الكتابة فوقه،
 * عشان تقدر ترجع تشوف امتى اتغيّرت والقيمة القديمة قبل التحديث.
 */
function addStockStatusUpdate({ productId, atp = null, incoming = null, orders = null, remaining = null, pxxGroup = '', note = '' }) {
  return addRecord(STORAGE_KEYS.STOCK_STATUS, { productId, atp, incoming, orders, remaining, pxxGroup, note, date: new Date().toISOString() });
}

/**
 * استيراد دوري لملف ATP من الساب (بيتحدّث كل يومين تقريباً).
 * الأعمدة بالترتيب: PXX | VIB (كود الموديل) | Type | Incoming | ATP | Orders | Remaining Qty
 * المطابقة بالكود (VIB) حصراً. المنتج الغير موجود بيتسجل في notFound، والسالب (Backorder) في negative.
 */
function importStockStatus(text) {
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  const byCode = new Map(products.filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const res = { updated: 0, notFound: [], missingRows: [], negative: [], mismatch: [], pruned: 0, prevCount: null };
  const prevBatch = getSetting('atpLatestBatch', null);
  if (prevBatch && typeof prevBatch.count === 'number') res.prevCount = prevBatch.count;
  let now = new Date().toISOString();
  // أي ملف بيتحمّل بعد «بدء شهر جديد» لازم يبقى تاريخه بعد علامة التصفير، وإلا صفوفه هتتشال مع القديمة.
  const clearedStamp = getAtpClearedAt();
  if (clearedStamp && now <= clearedStamp) now = new Date(new Date(clearedStamp).getTime() + 1).toISOString();
  const fresh = [];
  parseRows(text).forEach(([pxxGroup, vib, type, incoming, atp, orders, remaining]) => {
    if (!vib || vib.trim().toLowerCase() === 'vib') return; // تخطي صف العناوين
    const p = byCode.get(vib.trim().toLowerCase());
    if (!p) {
      const remMissing = remaining === undefined || remaining === '' ? toNum(atp) - toNum(orders) : toNum(remaining);
      res.notFound.push(vib);
      res.missingRows.push({ sku: String(vib).trim(), pxxGroup: pxxGroup || '', atp: toNum(atp), incoming: toNum(incoming), orders: toNum(orders), remaining: remMissing });
      return;
    }
    const rem = remaining === undefined || remaining === '' ? toNum(atp) - toNum(orders) : toNum(remaining);
    const calcRem = toNum(atp) - toNum(orders);
    if (rem !== calcRem) res.mismatch.push({ sku: p.sku, imported: rem, calc: calcRem });
    fresh.push({ id: generateId(), createdAt: now, batch: now, productId: p.id, atp: toNum(atp), incoming: toNum(incoming), orders: toNum(orders), remaining: rem, pxxGroup: pxxGroup || '', note: '', date: now });
    res.updated++;
    if (rem < 0) res.negative.push({ sku: p.sku, name: p.name, remaining: rem });
  });
  if (!fresh.length) return res;
  // ملخص للعرض بعد الاستيراد (مش بيوقف الشغل): جديد / اتغيّر / زي ما هو / اختفى من الملف
  const cleared = getAtpClearedAt();
  const before = getAll(STORAGE_KEYS.STOCK_STATUS).filter((s) => !cleared || s.date > cleared);
  const prevRows = new Map();
  if (prevBatch && prevBatch.date) before.forEach((s) => { if (s.date === prevBatch.date) prevRows.set(s.productId, s); });
  const everSeen = new Set(before.map((s) => s.productId));
  const freshIds = new Set(fresh.map((f) => f.productId));
  let newCount = 0, changedCount = 0, sameCount = 0;
  fresh.forEach((f) => {
    if (!everSeen.has(f.productId)) { newCount++; return; }
    const prev = prevRows.get(f.productId);
    const same = prev && Number(prev.atp) === Number(f.atp) && Number(prev.incoming) === Number(f.incoming) && Number(prev.orders) === Number(f.orders) && Number(prev.remaining) === Number(f.remaining);
    if (same) sameCount++; else changedCount++;
  });
  const prodById = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((x) => [x.id, x]));
  const goneIds = [...prevRows.keys()].filter((id) => !freshIds.has(id));
  res.summary = { new: newCount, changed: changedCount, unchanged: sameCount, disappeared: goneIds.length, disappearedSkus: goneIds.map((id) => (prodById.get(id) || {}).sku).filter(Boolean).slice(0, 12) };
  // كتابة واحدة للملف كله (بدل كتابة سطر سطر)، ومع الحفاظ على حجم السجل: لكل صنف بنسيب آخر تحديثين بس (الجديد واللي قبله للمقارنة).
  // البرنامج بيقرا آخر تحديث لكل صنف بس، فالتاريخ الأقدم ما بيتستخدمش في أي صفحة، وسيبه كان بيملّي التخزين (المتصفح حده حوالي 5 ميجا).
  const all = getAll(STORAGE_KEYS.STOCK_STATUS).concat(fresh);
  const byProd = new Map();
  all.forEach((s) => { if (!byProd.has(s.productId)) byProd.set(s.productId, []); byProd.get(s.productId).push(s); });
  const kept = [];
  byProd.forEach((list) => { list.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0)); kept.push(...list.slice(0, 2).reverse()); });
  res.pruned = all.length - kept.length;
  if (!saveAll(STORAGE_KEYS.STOCK_STATUS, kept)) throw new Error('تعذّر حفظ ملف ATP — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');
  // آخر دفعة استيراد بقت هي المرجع: الصنف اللي مش في الملف الجديد بيتشال من صفحات ATP (سجله القديم بيفضل محفوظ للتاريخ).
  setSetting('atpLatestBatch', { id: now, date: now, count: fresh.length });
  res.batch = now;
  return res;
}

/** آخر تحديث مسجّل لمنتج معيّن (أو null لو لسه معملوش تحديث) */
function getLatestStockStatus(productId) {
  // نفس قاعدة صفحات ATP: آخر ملف هو المرجع، فالصنف اللي اتشال من آخر ملف بيرجع null (وسجله القديم بيفضل في اللوج).
  return getLatestAtpPerProduct().get(productId) || null;
}

// ------------------------------------------------------------
// مخزون التاجر: الكمية اللي موجودة فعلياً عند كل تاجر من كل صنف،
// بتتسجل بالعدّ وقت الزيارة (سجل تاريخي زي ATP، مش رقم بيتكتب فوقه).
// ------------------------------------------------------------

/** الأعمدة: الكود <i class="ic" data-ic="left"></i> الكمية. المطابقة بالكود (SKU) حصراً. */
function importDealerStock(customerId, text) {
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  const byCode = new Map(products.filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const res = { added: 0, notFound: [] };
  const now = new Date().toISOString();
  parseRows(text).forEach(([code, qty]) => {
    if (!code) return;
    const k = code.trim().toLowerCase();
    if (k === 'كود' || k === 'code' || k === 'sku') return;
    const p = byCode.get(k);
    if (!p) { res.notFound.push(code); return; }
    addRecord(STORAGE_KEYS.DEALER_STOCK, { customerId, productId: p.id, qty: toNum(qty), date: now });
    res.added++;
  });
  return res;
}

/** آخر كمية مسجّلة لكل صنف عند تاجر معيّن */
/** وقت آخر تصفير لمخزون التجار. null = مفيش تصفير. */
function getDealerStockClearedAt() {
  const r = getSetting('dealerStockReset', null);
  return r && r.clearedAt ? r.clearedAt : null;
}
function getDealerStockResetInfo() {
  return getSetting('dealerStockReset', null);
}
function resetDealerStock() {
  const cleared = getDealerStockClearedAt();
  // الفلتر على وقت التسجيل مش تاريخ العدّ: عدّ متأخر التسجيل بتاريخ قديم لازم يظهر بعد التصفير
  const rows = getAll(STORAGE_KEYS.DEALER_STOCK).filter((r) => !cleared || (r.createdAt || r.date) > cleared);
  const dealers = new Set(rows.map((r) => r.customerId)).size;
  const qty = rows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const now = new Date().toISOString();
  setSetting('dealerStockReset', { clearedAt: now, rows: rows.length, dealers, qty });
  logAudit('', 'تصفير مخزون التجار', rows.length + ' سطر لـ ' + dealers + ' تاجر (' + qty + ' قطعة) — السجل محفوظ');
  return { clearedAt: now, rows: rows.length, dealers, qty };
}
function undoDealerStockReset() {
  const info = getSetting('dealerStockReset', null);
  if (!info) return null;
  setSetting('dealerStockReset', null);
  logAudit('', 'تراجع عن تصفير مخزون التجار', info.rows + ' سطر لـ ' + info.dealers + ' تاجر');
  return { rows: info.rows, dealers: info.dealers };
}

function getDealerStock(customerId) {
  const cleared = getDealerStockClearedAt();
  const recs = getAll(STORAGE_KEYS.DEALER_STOCK).filter((r) => r.customerId === customerId && (!cleared || (r.createdAt || r.date) > cleared));
  const latest = new Map();
  recs.forEach((r) => {
    const cur = latest.get(r.productId);
    if (!cur || new Date(r.date) > new Date(cur.date)) latest.set(r.productId, r);
  });
  return [...latest.values()];
}

// ------------------------------------------------------------
// تقرير مبيعات الشركة (ملف المبيعات اللي بيروح للمبيعات): مصدر منفصل تمامًا.
// مفيش أي كتابة في الفواتير أو الدفتر — بيتحفظ كنسخة (snapshot) لكل تاجر/سنة،
// والقراءة منه بس للمقارنة في «كشف السنة» وتقرير الفروقات.
// الأعمدة المتوقعة: Period/Year · Document number · Reference document · Product ·
// Total Quantity · Gross T/O · Bonus · Net T/O · Customer · Customer Text · Posting date
// ------------------------------------------------------------
const COMPANY_COLS = {
  period: ['period/year', 'period', 'الفترة', 'الشهر'],
  doc: ['document number', 'doc', 'رقم المستند'],
  ref: ['reference document', 'ref', 'المرجع'],
  sku: ['product', 'sku', 'الكود'],
  qty: ['total quantity', 'qty', 'الكمية'],
  gross: ['gross t/o', 'gross', 'الإجمالي'],
  bonus: ['bonus', 'البونص'],
  net: ['net t/o', 'net', 'الصافي'],
  code: ['customer', 'كود التاجر', 'العميل'],
  name: ['customer text', 'اسم التاجر'],
  post: ['posting date', 'تاريخ الترحيل'],
  type: ['billing type', 'نوع الفاتورة'],
  cnText: ['cn', 'ملاحظة الإشعار'],
};
const companyNum = (v) => { const n = Number(String(v == null ? '' : v).replace(/[,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const companyDate = (v) => {
  if (!v) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return isNaN(d) ? '' : d.toISOString().slice(0, 10);
};
const isCreditNoteDoc = (ref) => /^234/.test(String(ref || '').replace(/\D/g, '').slice(0, 3));

/** تحويل جدول الإكسل (مصفوفة صفوف) لسطور تقرير الشركة. بيرجع { rows, bad, headerFound } */
function mapCompanySalesRows(table) {
  const rows = Array.isArray(table) ? table : [];
  const hi = rows.findIndex((r) => Array.isArray(r) && r.some((c) => String(c || '').toLowerCase().includes('document number')));
  if (hi < 0) return { rows: [], bad: rows.length, headerFound: false };
  const head = rows[hi].map((c) => String(c || '').trim().toLowerCase());
  const at = (key) => { const names = COMPANY_COLS[key]; for (const n of names) { const i = head.indexOf(n); if (i >= 0) return i; } return -1; };
  const idx = Object.fromEntries(Object.keys(COMPANY_COLS).map((k) => [k, at(k)]));
  const out = [], bad = [];
  rows.slice(hi + 1).forEach((r) => {
    if (!Array.isArray(r) || !r.some((c) => c !== '' && c != null)) return;
    const g = (k) => (idx[k] >= 0 ? r[idx[k]] : '');
    let doc = String(g('doc') || '').trim();
    // سطور من غير رقم مستند (بونص/تسويات) بتتحسب في الإجماليات — مش بتترمي
    if (!doc) {
      const hasMoney = companyNum(g('qty')) || companyNum(g('gross')) || companyNum(g('net')) || companyNum(g('bonus'));
      if (!hasMoney) { bad.push(r); return; }
      doc = 'بدون مستند ' + (out.length + 1);
    }
    const ref = String(g('ref') || '').trim();
    out.push({ period: companyDate(g('period')) || '', doc, ref, sku: String(g('sku') || '').trim(),
      qty: companyNum(g('qty')), gross: companyNum(g('gross')), bonus: companyNum(g('bonus')), net: companyNum(g('net')),
      code: String(g('code') || '').trim(), name: String(g('name') || '').trim(), post: companyDate(g('post')),
      type: String(g('type') || '').trim(), cnText: String(g('cnText') || '').trim(), cn: isCreditNoteDoc(ref) });
  });
  return { rows: out, bad: bad.length, headerFound: true };
}

/**
 * حفظ تقرير الشركة كملخص محسوب بس (مفيش سطور خام):
 * تجميع بالشهر، وبالشهر×الفاميلي، وبالشهر×الصنف، وقايمة مختصرة للمستندات.
 * كده الملف الكبير (500 سطر) بيتحوّل لعشرات الكيلوبايت.
 */
/** نوع المستند حسب Billing Type: SER1 مرتجع · SEC1 تعويض مخزون أو إشعار دائن · SED2 إشعار مدين · غير كده مبيعات */
function companyDocKind(r) {
  const t = String(r.type || '').trim().toUpperCase();
  const cn = String(r.cnText || '').toLowerCase();
  if (t === 'SER1') return 'returns';
  if (t === 'SEC1') return /inventory|مخزون/.test(cn) ? 'invComp' : 'credit';
  if (t === 'SED2') return 'debit';
  if (!t) return 'bonus';
  return 'sales';
}

function buildCompanyAggregates(rows) {
  const ms = new Map(), mf = new Map(), docs = new Map();
  const add = (map, key, r) => {
    const x = map.get(key) || { qty: 0, gross: 0, bonus: 0, net: 0 };
    x.qty += r.qty; x.gross += r.gross; x.bonus += r.bonus; x.net += r.net; map.set(key, x);
  };
  const months = new Map();
  rows.forEach((r) => {
    const m = (r.period || r.post || '').slice(0, 7);
    if (!m) return;
    add(months, m, r);
    add(ms, m + '|' + r.sku, r);
    add(mf, m + '|' + (r.family || ''), r);
    if (!/^بدون مستند/.test(r.doc)) {
      const d = docs.get(r.doc) || { doc: r.doc, ref: r.ref || '', date: r.post || r.period || '', net: 0, cn: !!r.cn };
      d.net += r.net; docs.set(r.doc, d);
    }
  });
  const r2 = (n) => Math.round(n * 100) / 100;
  const pack = (map) => [...map.entries()].map(([k, v]) => { const [a, b] = k.split('|'); return [a, b, r2(v.qty), r2(v.gross), r2(v.bonus), r2(v.net)]; });
  const tot = rows.reduce((t, r) => ({ qty: t.qty + r.qty, gross: t.gross + r.gross, bonus: t.bonus + r.bonus, net: t.net + r.net }), { qty: 0, gross: 0, bonus: 0, net: 0 });
  const byType = {};
  rows.forEach((r) => {
    const k = companyDocKind(r);
    const x = byType[k] || { kind: k, gross: 0, net: 0, rows: 0, docs: new Set() };
    x.gross += r.gross; x.net += r.net; x.rows += 1;
    if (!/^بدون مستند/.test(r.doc)) x.docs.add(r.doc);
    byType[k] = x;
  });
  Object.keys(byType).forEach((k) => { byType[k].gross = r2(byType[k].gross); byType[k].net = r2(byType[k].net); byType[k].docs = byType[k].docs.size; });
  return {
    months: pack(months).map((x) => ({ month: x[0], qty: x[2], gross: x[3], bonus: x[4], net: x[5] })).sort((a, b) => a.month.localeCompare(b.month)),
    monthFamily: pack(mf), monthSku: pack(ms),
    docs: [...docs.values()].map((d) => ({ ...d, net: r2(d.net) })),
    totals: { qty: r2(tot.qty), gross: r2(tot.gross), bonus: r2(tot.bonus), net: r2(tot.net) },
    byType,
  };
}

/** حفظ ملخص تقرير الشركة لتاجر/سنة (بيستبدل النسخة القديمة لنفس التاجر والسنة) */
function saveCompanySales({ code, customerId = '', year, fileName = '', rows }) {
  const list = getAll(STORAGE_KEYS.COMPANY_SALES);
  const agg = buildCompanyAggregates(rows || []);
  const rec = { id: 'cs_' + String(code || customerId) + '_' + String(year || ''), code: String(code || ''), customerId, year: String(year || ''),
    fileName, savedAt: new Date().toISOString(), sourceRows: (rows || []).length, ...agg };
  const keep = list.filter((x) => !(String(x.code) === String(code) && String(x.year) === String(rec.year) && String(x.customerId) === String(customerId)));
  if (!saveAll(STORAGE_KEYS.COMPANY_SALES, [...keep, rec])) throw new Error('مش قادر أحفظ — المساحة ممتلئة على الأرجح.');
  return rec;
}

function getCompanySales({ code = '', customerId = '', year = '' } = {}) {
  const list = getAll(STORAGE_KEYS.COMPANY_SALES);
  return list.find((x) => (code ? String(x.code) === String(code) : true) && (customerId ? String(x.customerId) === String(customerId) : true) && (year ? String(x.year) === String(year) : true)) || null;
}

/** ملخص تقرير الشركة من التجميع المحفوظ (بالشهر وبالفاميلي وبالصنف + الإشعارات الدائنة) */
function getCompanySalesSummary({ code = '', customerId = '', year = '' } = {}) {
  const snap = getCompanySales({ code, customerId, year });
  if (!snap) return null;
  const cn = (snap.docs || []).filter((d) => d.cn || d.net < 0);
  return { snap, months: snap.months || [], docs: snap.docs || [], creditNotes: cn, byType: snap.byType || {},
    monthFamily: snap.monthFamily || [], monthSku: snap.monthSku || [], totals: snap.totals || { qty: 0, gross: 0, bonus: 0, net: 0 } };
}

/** حجم اللي الملف واخده من التخزين (كيلوبايت) */
function companySalesSizeKb(code, year) {
  const snap = getCompanySales({ code, year });
  if (!snap) return 0;
  try { return Math.round((JSON.stringify(snap).length * 2) / 1024 * 10) / 10; } catch (e) { return 0; }
}

/**
 * كشف السنة: تقرير الشركة مقابل البرنامج. أساس المقارنة = Gross T/O ÷ (1+الضريبة)
 * (البونص مش بيتخصم من المبيعات)، مقابل صافي البرنامج للمسلَّم بعد خصم التاجر وقبل الضريبة.
 */
function getYearStatement({ customerId, year, vatRate = VAT_PCT }) {
  const cust = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === customerId);
  if (!cust) return null;
  const summary = getCompanySalesSummary({ customerId, code: cust.code || '', year: String(year) });
  const div = 1 + (Number(vatRate) || 0) / 100;
  const facts = getFactRows({ basis: 'delivery', vatRate }).filter((r) => r.customerId === customerId && String(r.date || '').slice(0, 4) === String(year));
  const progByMonth = new Map();
  facts.forEach((r) => { const m = String(r.date || '').slice(0, 7); progByMonth.set(m, (progByMonth.get(m) || 0) + r.net); });
  const months = new Map();
  (summary ? summary.months : []).forEach((m) => {
    const x = months.get(m.month) || { month: m.month, companyGross: 0, companyNet: 0, qty: 0, program: 0 };
    x.companyGross = Math.round((m.gross / div) * 100) / 100; x.companyNet = m.net; x.qty = m.qty; months.set(m.month, x);
  });
  progByMonth.forEach((v, k) => { const x = months.get(k) || { month: k, companyGross: 0, companyNet: 0, qty: 0, program: 0 }; x.program = Math.round(v * 100) / 100; months.set(k, x); });
  const list = [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map((x) => ({ ...x, diff: Math.round((x.program - x.companyGross) * 100) / 100 }));
  const tot = list.reduce((t, x) => ({ companyGross: t.companyGross + x.companyGross, program: t.program + x.program }), { companyGross: 0, program: 0 });
  // فروقات المستندات: تقرير الشركة مقابل أرقام فواتيرنا
  const ourDocs = new Map();
  facts.forEach((r) => { const d = String(r.invoiceNo || r.orderNumber || '').trim(); if (d) ourDocs.set(d, (ourDocs.get(d) || 0) + r.net); });
  const companyDocs = new Map((summary ? summary.docs : []).map((d) => [String(d.doc).trim(), d]));
  const onlyCompany = [...companyDocs.values()].filter((d) => !ourDocs.has(String(d.doc).trim()));
  const onlyProgram = [...ourDocs.entries()].filter(([d]) => !companyDocs.has(String(d).trim())).map(([doc, net]) => ({ doc, net }));
  return { customer: cust, year: String(year), summary, months: list,
    totals: { companyGross: Math.round(tot.companyGross * 100) / 100, program: Math.round(tot.program * 100) / 100, diff: Math.round((tot.program - tot.companyGross) * 100) / 100 },
    onlyCompany, onlyProgram, creditNotes: summary ? summary.creditNotes : [] };
}

// ------------------------------------------------------------
// استيراد ذكي: تحديد نوع الملف من بصمة الأعمدة (مش من اسم الملف)
// سيل أوت = فيه رقم فاتورة/أمر + كمية مبيعات · مخزون = فيه مخزن/رصيد آخر المدة/Closing Qty
// النوع اللي بيتحدد هو اللي بيتكتب بس، ومفيش أي كتابة قبل التأكيد (dry-run).
// ------------------------------------------------------------
const IMPORT_SIGNS = {
  doc: ['رقم الفاتورة', 'رقم المستند', 'invoice', 'invoice no', 'document number', 'order', 'أمر', 'رقم الأمر', 'doc'],
  soldQty: ['كمية مبيعات', 'الكمية المباعة', 'sold qty', 'sales qty', 'qty sold', 'الكمية', 'quantity', 'qty'],
  stockQty: ['رصيد آخر المدة', 'closing qty', 'closing', 'الرصيد', 'رصيد', 'المخزون', 'مخزن', 'warehouse', 'stock', 'on hand', 'available', 'atp', 'المتاح'],
  dealer: ['كود العميل', 'كود التاجر', 'customer', 'cc', 'dealer', 'العميل'],
  sku: ['كود الصنف', 'كود المنتج', 'sku', 'product', 'material', 'الكود', 'code'],
  date: ['التاريخ', 'date', 'posting date', 'تاريخ'],
  promoter: ['البروموتر', 'promoter', 'المندوب'],
  id: ['id', 'رقم العملية', 'seq'],
};
const normHead = (h) => String(h || '').trim().toLowerCase().replace(/\s+/g, ' ');
function headerHas(headers, key) {
  const list = IMPORT_SIGNS[key] || [];
  return headers.some((h) => list.includes(normHead(h)));
}
/** نوع الملف من الأعمدة: { kind: 'sellout'|'stock'|null, hasDoc, hasSold, hasStock } */
function detectImportKind(headers) {
  const hasDoc = headerHas(headers, 'doc');
  const hasSold = headerHas(headers, 'soldQty');
  const hasStock = headerHas(headers, 'stockQty');
  if (hasDoc && hasSold && !hasStock) return { kind: 'sellout', hasDoc, hasSold, hasStock };
  if (hasStock && !hasDoc) return { kind: 'stock', hasDoc, hasSold, hasStock };
  if (hasStock && hasDoc && hasStock && !hasSold) return { kind: 'stock', hasDoc, hasSold, hasStock };
  return { kind: null, hasDoc, hasSold, hasStock };
}
function colIndex(headers, key) {
  const list = IMPORT_SIGNS[key] || [];
  const i = headers.findIndex((h) => list.includes(normHead(h)));
  return i;
}
/** معاينة سيل أوت (بدون كتابة): بترجّع السطور والإجماليات */
function previewSelloutImport(table) {
  const rows = Array.isArray(table) ? table : [];
  if (!rows.length) return { rows: [], totalQty: 0, dealers: 0, unknownSkus: [], bad: 0 };
  const headers = rows[0];
  const iDoc = colIndex(headers, 'doc'), iQty = colIndex(headers, 'soldQty'), iDealer = colIndex(headers, 'dealer');
  const iSku = colIndex(headers, 'sku'), iDate = colIndex(headers, 'date'), iProm = colIndex(headers, 'promoter'), iId = colIndex(headers, 'id');
  const out = [], unknown = new Set(), dealers = new Set();
  const skus = new Set(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => String(p.sku).trim().toLowerCase()));
  let bad = 0;
  rows.slice(1).forEach((r, n) => {
    if (!Array.isArray(r) || !r.some((c) => c !== '' && c != null)) return;
    const qty = companyNum(iQty >= 0 ? r[iQty] : 0);
    const sku = String(iSku >= 0 ? r[iSku] : '').trim();
    const cc = String(iDealer >= 0 ? r[iDealer] : '').trim();
    if (!sku || !qty) { bad++; return; }
    if (!skus.has(sku.toLowerCase())) unknown.add(sku);
    if (cc) dealers.add(cc);
    out.push({ id: String(iId >= 0 ? r[iId] : '').trim() || 'imp' + n, date: companyDate(iDate >= 0 ? r[iDate] : ''), promoter: String(iProm >= 0 ? r[iProm] : '').trim(), cc, sku, qty, doc: String(iDoc >= 0 ? r[iDoc] : '').trim() });
  });
  return { rows: out, totalQty: Math.round(out.reduce((t, x) => t + x.qty, 0) * 100) / 100, dealers: dealers.size, unknownSkus: [...unknown], bad };
}
/** معاينة مخزون (بدون كتابة) */
function previewStockImport(table) {
  const rows = Array.isArray(table) ? table : [];
  if (!rows.length) return { rows: [], totalQty: 0, dealers: 0, notFound: [], bad: 0 };
  const headers = rows[0];
  const iQty = colIndex(headers, 'stockQty'), iSku = colIndex(headers, 'sku'), iDealer = colIndex(headers, 'dealer');
  const bySku = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [String(p.sku).trim().toLowerCase(), p]));
  const out = [], notFound = new Set(), dealers = new Set();
  let bad = 0;
  rows.slice(1).forEach((r) => {
    if (!Array.isArray(r) || !r.some((c) => c !== '' && c != null)) return;
    const sku = String(iSku >= 0 ? r[iSku] : '').trim();
    const qty = companyNum(iQty >= 0 ? r[iQty] : 0);
    if (!sku) { bad++; return; }
    if (!bySku.has(sku.toLowerCase())) notFound.add(sku);
    const cc = String(iDealer >= 0 ? r[iDealer] : '').trim();
    if (cc) dealers.add(cc);
    out.push({ sku, qty, cc, productId: (bySku.get(sku.toLowerCase()) || {}).id || null });
  });
  return { rows: out, totalQty: Math.round(out.reduce((t, x) => t + x.qty, 0) * 100) / 100, dealers: dealers.size, notFound: [...notFound], bad };
}

/**
 * مصدر واحد لتعريف «بوتاجاز»: قسم التصنيف في ملف الأصناف = «بوتاجازات».
 * مفيش اعتماد على اسم الفاميلي ولا كلمة في الوصف — صنف اسمه Free Standing
 * ومش قسمه بوتاجازات مش بيتعدّ.
 */
const COOKER_DIVISION = 'بوتاجازات';
function isCookerProduct(p) { return !!p && hasCat(p.category, COOKER_DIVISION); }
function getCookerSkuList() { return getAll(STORAGE_KEYS.PRODUCTS).filter(isCookerProduct).map((p) => p.sku).filter(Boolean); }

/**
 * مخزون التاجر الحالي = آخر عدّ لكل صنف + اللي استلمه من الفواتير المسلَّمة بعده
 * − المرتجعات بعده − السيل أوت المسجل بعده. لو مفيش عدّ للصنف، البداية صفر.
 * العدّ نفسه (getDealerStock) بيفضل زي ما هو لأنه أساس «مخزون قبل العرض».
 */
function getDealerStockLive(customerId) {
  const cleared = getDealerStockClearedAt();
  const pById = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const pBySku = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [String(p.sku).trim().toLowerCase(), p]));
  const customer = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === customerId);
  const rows = new Map();
  const get = (pid) => { if (!rows.has(pid)) rows.set(pid, { productId: pid, baseQty: 0, baseDate: '', received: 0, returned: 0, sold: 0, lastMove: '' }); return rows.get(pid); };
  getDealerStock(customerId).forEach((r) => { const x = get(r.productId); x.baseQty = Number(r.qty) || 0; x.baseDate = r.date || ''; });
  const after = (x, d) => !x.baseDate || String(d || '') > x.baseDate;
  getDeliveredLines().filter((l) => l.customerId === customerId).forEach((l) => {
    const x = get(l.productId); if (!after(x, l.date)) return;
    x.received += Number(l.qty) || 0; if (String(l.date) > x.lastMove) x.lastMove = String(l.date);
  });
  getDeliveredReturns().filter((l) => l.customerId === customerId).forEach((l) => {
    const x = get(l.productId); if (!after(x, l.date)) return;
    x.returned += Number(l.qty) || 0; if (String(l.date) > x.lastMove) x.lastMove = String(l.date);
  });
  if (customer && customer.code) {
    const code = String(customer.code).trim().toLowerCase();
    getSelloutEffective().filter((o) => String(o.cc || '').trim().toLowerCase() === code).forEach((o) => {
      const p = pBySku.get(String(o.sku || '').trim().toLowerCase()); if (!p) return;
      const x = get(p.id); if (!after(x, o.date)) return;
      x.sold += Number(o.qty) || 0; if (String(o.date) > x.lastMove) x.lastMove = String(o.date);
    });
  }
  return [...rows.values()].map((x) => ({ ...x, qty: x.baseQty + x.received - x.returned - x.sold, sku: (pById.get(x.productId) || {}).sku || '', name: (pById.get(x.productId) || {}).name || '' }));
}

/** ملخص كل التجار: عدد الأصناف المسجلة، إجمالي القطع، القيمة التقديرية، آخر تحديث */
/**
 * تسوية عدّ المحاسب مع السيل أوت: بتقارن مخزوننا المحسوب (عدّ + مستلم − مرتجع − سيل أوت)
 * مع آخر عدّ سجّله المحاسب، صنف صنف، وبتقول الفرق جاي من إيه. مفيش أي تعديل تلقائي —
 * القرار بيتسجل بس لما حد يعتمد، وبيتحفظ في سجل التسويات.
 */
/**
 * الفرق مع الساب لتاجر واحد: بنطابق حركات كشف الساب مع حركات كشف حسابنا بنفس المبلغ
 * وبنفس الإشارة وأقرب تاريخ. الناتج بنود واضحة: في الساب ومش عندنا / عندنا ومش في الساب /
 * نفس المستند بتاريخ مختلف. تشخيص فقط — مفيش أي تعديل على البيانات.
 */
function getDealerSapDiff(customerId, { from = '', to = '' } = {}) {
  const st = (getAll(STORAGE_KEYS.SAP_STATEMENTS) || []).find((x) => x.customerId === customerId);
  if (!st) return null;
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const eomOf = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}-${String(new Date(Date.UTC(y, m + 1, 0)).getUTCDate()).padStart(2, '0')}`;
  const sapDate = (r) => {
    if (r.t === 'B') return '0000-01-01';
    if (r.d) return r.d;
    const m = new RegExp('(' + MON.join('|') + ')[a-z]*[-\\s]?(\\d{2,4})', 'i').exec(String(r.t) + ' ' + String(r.x));
    if (m) { const y = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]); return eomOf(y, MON.indexOf(m[1].toLowerCase())); }
    return st.asOf || '9999-12-31';
  };
  const inR = (d) => (!from || d >= from) && (!to || d <= to);
  let sap = (st.rows || []).map((r) => ({ dt: sapDate(r), type: r.t === 'C' ? 'تحصيل' : (r.t === 'B' ? 'رصيد افتتاحي' : 'فاتورة'), doc: r.doc || r.ref || '', amount: Math.round((Number(r.a) || 0) * 100) / 100 }))
    .filter((r) => r.type !== 'رصيد افتتاحي' && inR(r.dt));
  const oursSt = getCustomerStatementDetailed(customerId, { from: from || '0000-01-01', to: to || '9999-12-31' });
  const ours = ((oursSt && oursSt.rows) || []).map((r) => ({ dt: String(r.date || ''), type: r.type || '', doc: r.doc || '', amount: Math.round(((Number(r.debit) || 0) - (Number(r.credit) || 0)) * 100) / 100 })).filter((r) => inR(r.dt));
  const used = new Set(), sapOnly = [], dateDiff = [], amountDiff = [];
  const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) || 0;
  const normDoc = (x) => String(x || '').replace(/\s+/g, '').toUpperCase();
  // ١) مطابقة برقم المستند أولاً — لو نفس المستند بمبلغ مختلف، ده فرق مبلغ مش حركة ناقصة
  sap.forEach((r) => {
    if (!r.doc) return;
    const i = ours.findIndex((e, idx) => !used.has(idx) && e.doc && normDoc(e.doc) === normDoc(r.doc));
    if (i < 0) return;
    used.add(i);
    const e = ours[i];
    if (Math.abs(e.amount - r.amount) > 0.02) amountDiff.push({ sap: r, ours: e, diff: Math.round((e.amount - r.amount) * 100) / 100 });
    else if (e.dt !== r.dt) dateDiff.push({ sap: r, ours: e, days: Math.round(dayGap(e.dt, r.dt) / 86400000) });
    r._done = true;
  });
  sap = sap.filter((r) => !r._done);
  sap.forEach((r) => {
    let k = -1, bd = Infinity;
    ours.forEach((e, i) => { if (used.has(i) || Math.sign(e.amount) !== Math.sign(r.amount) || Math.abs(e.amount - r.amount) > 0.02) return; const d = dayGap(e.dt, r.dt); if (d < bd) { bd = d; k = i; } });
    if (k < 0) { sapOnly.push(r); return; }
    used.add(k);
    const e = ours[k];
    if (e.dt !== r.dt) dateDiff.push({ sap: r, ours: e, days: Math.round(dayGap(e.dt, r.dt) / 86400000) });
  });
  const oursOnly = ours.filter((e, i) => !used.has(i));
  const sum = (a) => Math.round(a.reduce((t, x) => t + (x.amount || 0), 0) * 100) / 100;
  const sapAll = [...sap, ...amountDiff.map((x) => x.sap), ...dateDiff.map((x) => x.sap), ...[]];
  return { asOf: st.asOf, sapOnly, oursOnly, dateDiff, amountDiff,
    totals: { sap: sum(sapAll), ours: sum(ours), diff: Math.round((sum(ours) - sum(sapAll)) * 100) / 100 },
    counts: { sap: sapAll.length, ours: ours.length, matched: used.size } };
}

function getStockReconcile(customerId) {
  // المقارنة الصح: عدّ المحاسب الجديد (بتاريخه) مقابل رصيد الدفاتر محسوب لحد تاريخ العدّ ده
  // (العدّ اللي قبله + اللي استلمه بينهم − المرتجعات − السيل أوت). مش مقابل الرصيد الحالي،
  // وإلا أي بيع بعد العدّ هيظهر «فرق» غلط.
  const cleared = getDealerStockClearedAt();
  const customer = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === customerId);
  const pById = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const pBySku = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [String(p.sku).trim().toLowerCase(), p]));
  const counts = getAll(STORAGE_KEYS.DEALER_STOCK).filter((r) => r.customerId === customerId && (!cleared || (r.createdAt || r.date) > cleared));
  const byProduct = new Map();
  counts.forEach((r) => { const a = byProduct.get(r.productId) || []; a.push(r); byProduct.set(r.productId, a); });
  byProduct.forEach((a) => a.sort((x, y) => String(x.date).localeCompare(String(y.date))));
  const moves = []; // {productId, date, delta}
  getDeliveredLines().filter((l) => l.customerId === customerId).forEach((l) => moves.push({ productId: l.productId, date: String(l.date || ''), delta: Number(l.qty) || 0 }));
  getDeliveredReturns().filter((l) => l.customerId === customerId).forEach((l) => moves.push({ productId: l.productId, date: String(l.date || ''), delta: -(Number(l.qty) || 0) }));
  if (customer && customer.code) {
    const code = String(customer.code).trim().toLowerCase();
    getSelloutEffective().filter((o) => String(o.cc || '').trim().toLowerCase() === code).forEach((o) => {
      const pr = pBySku.get(String(o.sku || '').trim().toLowerCase()); if (!pr) return;
      moves.push({ productId: pr.id, date: String(o.date || ''), delta: -(Number(o.qty) || 0), sold: true });
    });
  }
  const decisions = (getSetting('stockReconcile', []) || []).filter((x) => x.customerId === customerId);
  const rows = [];
  byProduct.forEach((list, pid) => {
    const last = list[list.length - 1], prev = list.length > 1 ? list[list.length - 2] : null;
    const d = String(last.date || ''), d0 = prev ? String(prev.date || '') : '';
    const inRange = (x) => x.productId === pid && x.date > d0 && x.date <= d;
    const received = moves.filter((m) => inRange(m) && m.delta > 0).reduce((t, m) => t + m.delta, 0);
    const returned = -moves.filter((m) => inRange(m) && m.delta < 0 && !m.sold).reduce((t, m) => t + m.delta, 0);
    const sold = -moves.filter((m) => inRange(m) && m.sold).reduce((t, m) => t + m.delta, 0);
    const book = (prev ? Number(prev.qty) || 0 : 0) + received - returned - sold;
    const countQty = Number(last.qty) || 0;
    const diff = book - countQty;
    const reasons = [];
    if (received) reasons.push(`استلم ${received}`);
    if (returned) reasons.push(`مرتجع ${returned}`);
    if (sold) reasons.push(`سيل أوت ${sold}`);
    const decision = decisions.find((x) => x.productId === pid && String(x.countDate) === d) || null;
    const p = pById.get(pid) || {};
    rows.push({ productId: pid, sku: p.sku || '', name: p.name || '', countDate: d, prevDate: d0,
      countQty, bookQty: book, ourQty: book, diff, received, returned, sold,
      reason: reasons.join(' · ') || (diff ? 'فرق مش مفسّر' : ''), decision });
  });
  return rows.filter((r) => r.diff !== 0 || r.decision).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}

/** تسجيل قرار تسوية لصنف واحد (اعتماد المحاسب أو اعتماد الرجالة) — سجل فقط، مفيش تعديل تلقائي */
function saveStockReconcileDecision({ customerId, productId, choice, note = '' }) {
  const list = getSetting('stockReconcile', []) || [];
  const row = getStockReconcile(customerId).find((r) => r.productId === productId);
  if (!row) throw new Error('الصنف مش موجود في التسوية');
  const rec = { id: 'rc' + Date.now() + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), customerId, productId,
    sku: row.sku, name: row.name, countDate: row.countDate || '', countQty: row.countQty, bookQty: row.bookQty, ourQty: row.bookQty, diff: row.diff,
    choice: choice === 'accountant' ? 'accountant' : 'promoters', note };
  setSetting('stockReconcile', [...list, rec]);
  return rec;
}

/** كل التسويات المسجلة (اختياري: تاجر واحد) */
function getStockReconcileLog(customerId) {
  const list = getSetting('stockReconcile', []) || [];
  return customerId ? list.filter((x) => x.customerId === customerId) : list;
}

/** عدد الفروق المستنية قرار — للتنبيه في الشاشة الأولى */
function getStockReconcilePending() {
  let n = 0, dealers = 0, top = null, topRows = 0;
  getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => !c.deleted).forEach((c) => {
    const rows = getStockReconcile(c.id).filter((r) => r.diff !== 0 && !r.decision);
    if (rows.length) { n += rows.length; dealers += 1; if (rows.length > topRows) { topRows = rows.length; top = c.id; } }
  });
  return { rows: n, dealers, topCustomerId: top };
}

function getDealersStockOverview() {
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  const pMap = new Map(products.map((p) => [p.id, p]));
  return getAll(STORAGE_KEYS.CUSTOMERS).map((c) => {
    const stock = getDealerStockLive(c.id).filter((r) => r.qty !== 0);
    const totalUnits = stock.reduce((s, r) => s + r.qty, 0);
    const totalValue = stock.reduce((s, r) => s + r.qty * (pMap.get(r.productId)?.basePrice || 0), 0);
    const lastDate = stock.reduce((m, r) => (!m || r.date > m ? r.date : m), null);
    return { customer: c, itemsCount: stock.length, totalUnits, totalValue, lastDate };
  });
}

// ------------------------------------------------------------
// عمليات مركّبة: فاتورة بيع (تؤثر على المخزون + حساب العميل معاً)
// ------------------------------------------------------------

/**
 * نسبة الخصم للفاتورة: لو اتحددت نسبة يدوياً (رقم، حتى لو 0) بتتطبق،
 * ولو متحددتش (null / فاضي) بتتاخد تلقائياً من نسبة الخصم المسجلة للعميل.
 */
function resolveDiscountRate(customerId, requested) {
  if (requested !== null && requested !== undefined && requested !== '' && Number.isFinite(Number(requested))) {
    return Math.min(100, Math.max(0, Number(requested)));
  }
  const customer = getAll(STORAGE_KEYS.CUSTOMERS).find((c) => c.id === customerId);
  // خط دفاع تاني: لو العميل متخزّن بنسبة قديمة برّه النطاق، الفاتورة ما تتأثرش بيها
  return clampRate(customer?.discountRate || 0);
}

/**
 * items: [{ productId, qty, unitPrice }]
 * discountRate: اختياري. لو مااتحددش، بيتطبق خصم العميل المسجل في صفحة العملاء
 * تلقائياً. لو اتحدد (حتى 0) بيحل محله للفاتورة دي بس. بيتسجل بشفافية
 * (subtotal / discountRate / discountAmount / total) عشان تقدر ترجع تتأكد.
 * ملاحظة: سعر العرض (لو موجود على المنتج) بيتطبق دايماً، والخصم فوقه.
 */
function recordSale({ customerId, items, repId = null, discountRate: requestedRate = null, date = new Date().toISOString(), confirmZeroPrice = false }) {
  // سطر بسعر صفر مش بيتحفظ من غير تأكيد صريح (الواجهة بتسأل وتعيد النداء بـconfirmZeroPrice)
  const zeroLines = (items || []).filter((i) => !(Number(i.unitPrice) > 0));
  if (zeroLines.length && !confirmZeroPrice) {
    const err = new Error('فيه سطر بسعر صفر — محتاج تأكيد قبل الحفظ');
    err.code = 'ZERO_PRICE_CONFIRM';
    err.lines = zeroLines.map((i) => ({ productId: i.productId, qty: i.qty, unitPrice: Number(i.unitPrice) || 0 }));
    throw err;
  }
  const subtotal = items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const discountRate = resolveDiscountRate(customerId, requestedRate);
  const discountAmount = subtotal * (discountRate / 100);
  const total = subtotal - discountAmount;

  // كل صنف بياخد حالته الخاصة + سعر اللستة وقت البيع (عشان لو كان فيه عرض،
  // نسخة العميل تقدر توضح "كان X، عرض Y" حتى لو العرض اتشال بعدين)
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  const itemsWithStatus = items.map((i) => {
    const product = products.find((p) => p.id === i.productId);
    return { ...i, status: i.status || 'confirmed', listPriceAtSale: product ? product.basePrice : i.unitPrice };
  });

  const invoiceNo = nextInvoiceNo();

  const order = addRecord(STORAGE_KEYS.SALES_ORDERS, {
    customerId, repId, items: itemsWithStatus, subtotal, cashDiscount: discountRate > 0, discountRate, discountAmount, total, date,
    invoiceNo,                     // رقم فاتورة داخلي تسلسلي بسيط (#1, #2, ...)
    orderNumber: null,             // رقم الطلبية على الساب - بيتدخل يدوي بعدين
    sentByEmail: false,            // تشك بسيط: اتبعتت الطلبية بالإيميل ولا لأ
    orderNumberUpdatedAt: date,    // بداية عد الـ 5 أيام (حجز الكمية على الساب)
    archived: false,               // بيتحول true لما تبدأ شهر جديد
    status: 'unconfirmed',         // Unconfirmed -> Confirmed -> Release -> Delivered (تتغير براحتك في أي وقت)
  });
  if (!order) throw new Error('تعذّر حفظ الفاتورة — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');

  items.forEach((item) => {
    addInventoryTransaction({
      productId: item.productId,
      type: 'out',
      qty: item.qty,
      refType: 'sales_order',
      refId: order.id });
  });

  return order;
}


/**
 * قراءة الأوردرات التاريخية بصيغتين:
 * (1) تقرير الساب الكامل بعناوينه (لو فيه عمود Goods Issue Date): الأعمدة بتتلقط بالاسم، والتواريخ شهر/يوم/سنة.
 * (2) الصيغة المختصرة (8 أعمدة، التاريخ YYYY-MM-DD) + عمود تاسع اختياري = تاريخ التسليم الفعلي.
 */
function parseHistRows(text, { useDeliveryDate = false } = {}) {
  const rows = parseRows(text);
  const notes = [];
  const hi = rows.findIndex((r) => r.some((c) => /^document date/i.test(c.trim())) && r.some((c) => /^sales\s*document/i.test(c.trim())));
  if (hi === -1) return { rows: rows.map((r) => ({ date: r[0], doc: r[1], cust: r[2], mat: r[3], desc: r[4], qty: r[5], net: r[6], status: r[7], gi: r[8] || '' })), full: false, notes };
  const h = rows[hi].map((c) => c.trim().toLowerCase());
  const col = (re) => h.findIndex((c) => re.test(c));
  const C = {
    date: col(/^document date|^date\b/), doc: col(/^sales\s*document|^sales doc/), cust: col(/^sold-to|^sold to|^customer/),
    mat: col(/^material( number)?\b|^material$|^item code/), desc: col(/material desc|^description|^item desc/), qty: col(/quantity|\bqty\b/),
    status: col(/delivery status|^status/), rej: col(/reject/), gi: col(/goods\s*issue/), dd: col(/^delivery date/),
    price: col(/net price|unit price|^price/), value: col(/net value|line value|^value|amount/) };
  // لو التصدير فيه سعر وحدة (Net Price) بناخده زي ما هو، ولو فيه قيمة سطر (Net Value) بنقسمها على الكمية
  const mode = C.price !== -1 ? 'unit' : (C.value !== -1 ? 'total' : '');
  const missing = [];
  if (C.date === -1) missing.push('تاريخ المستند (Document Date)');
  if (C.doc === -1) missing.push('رقم الأوردر (Sales Document)');
  if (C.cust === -1) missing.push('كود العميل (Sold-to Party)');
  if (C.mat === -1) missing.push('كود الصنف (Material)');
  if (C.qty === -1) missing.push('الكمية (Order Quantity)');
  if (!mode) missing.push('السعر أو القيمة (Net Price أو Net Value)');
  if (missing.length) throw new Error(`مقدرتش ألاقي الأعمدة دي في صف العناوين:\n${missing.map((x) => '• ' + x).join('\n')}\n\nالعناوين اللي لقيتها في الملف (${rows[hi].length} عمود):\n${rows[hi].map((x) => String(x).trim()).filter(Boolean).join(' | ')}`);
  if (C.status === -1) notes.push('مفيش عمود حالة تسليم في الملف، فكل الطلبيات اتسجلت «مش مسلَّم» — مش هتتحسب في التقارير لحد ما تحدد المسلَّم.');
  const get = (r, k) => (C[k] === -1 ? '' : r[C[k]] || '');
  const d = (v) => normSapDate(v, true);
  let zeroQty = 0;
  const out = rows.slice(hi + 1).map((r) => {
    const qty = toNum(get(r, 'qty'));
    let unit = toNum(mode === 'unit' ? get(r, 'price') : get(r, 'value'));
    if (mode === 'total') {
      if (qty > 0) unit = unit / qty;
      else { if (unit) zeroQty++; unit = 0; }
    }
    return { date: d(get(r, 'date')), doc: get(r, 'doc'), cust: get(r, 'cust'), mat: get(r, 'mat'), desc: get(r, 'desc'), qty, net: unit,
      status: String(get(r, 'rej')).trim() ? 'Not Relevant' : (get(r, 'status') || 'Not Delivered'),
      gi: d(get(r, 'gi')) || (useDeliveryDate ? d(get(r, 'dd')) : ''), proxy: !d(get(r, 'gi')) && useDeliveryDate && !!d(get(r, 'dd')) };
  });
  if (zeroQty) notes.push(`${zeroQty} سطر فيهم قيمة من غير كمية — اتسجلوا بكمية صفر وسعر صفر عشان ميبوظوش أي إجمالي.`);
  return { full: true, rows: out, notes };
}

/**
 * استيراد أوردرات تاريخية بالتفصيل الكامل (من تصدير الساب).
 * الأعمدة بالترتيب: Document Date (YYYY-MM-DD) | Sales Document | Sold-to Party (كود العميل)
 *   | Material (كود الصنف) | Material Description | Order Quantity | Net Price (سعر الوحدة صافي بعد الضريبة) | Delivery Status
 *
 * - بتتجمّع الأسطر اللي عندها نفس "Sales Document" في طلبية واحدة.
 * - الطلبية بتتسجل مؤرشفة (archived) من غير أي تأثير على المخزون الحالي — الكمية دي خرجت من زمان.
 * - حماية من التكرار: أي "Sales Document" موجود أصلاً برقم طلبية (orderNumber) في النظام بيتخطى.
 * - Net Price بيتضرب × (1 + vatRate/100) عشان يتسق مع تسعير النظام (سعر لست شامل الضريبة)،
 *   ليتوافق مع خصم الضريبة اللي بيتطبق وقت حساب التارجت والـ KPIs.
 * - حالة التسليم: Completed <i class="ic" data-ic="right"></i> delivered | Not Delivered <i class="ic" data-ic="right"></i> confirmed | Partially Delivered <i class="ic" data-ic="right"></i> release
 *   | أي قيمة تانية غير معروفة <i class="ic" data-ic="right"></i> confirmed (افتراضي آمن). صف الطلبية اللي كل بنودها Not Relevant بيتستبعد بالكامل.
 * - الصنف اللي كوده مش موجود في الكتالوج الحالي بيتسجّل تلقائياً كمنتج "مؤرشف" (بسعر الاستيراد كسعر مبدئي)
 *   عشان القيمة متضيعش، وبيترجع في autoCreatedProducts عشان تراجعه.
 */
function importHistoricalOrders(text, { cutoffDate = null, vatRate = VAT_PCT, updateMode = false, useDeliveryDate = false } = {}) {
  const STATUS_MAP = { Completed: 'delivered', 'Not Delivered': 'confirmed', 'Partially Delivered': 'release' };
  const existingOrders = getAll(STORAGE_KEYS.SALES_ORDERS);
  // في وضع التحديث: الطلبيات المستوردة تاريخياً بس هي اللي ممكن تتستبدل — أي فاتورة دخّلتها إنت يدوياً مش بتتلمس أبداً
  const updatableByNumber = new Map(existingOrders.filter((o) => o.historicalImport).map((o) => [String(o.orderNumber || '').trim(), o]));
  const existingOrderNumbers = new Set(existingOrders.map((o) => String(o.orderNumber || '').trim()).filter(Boolean));
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const customerByCode = new Map(customers.filter((c) => c.code).map((c) => [String(c.code).trim(), c]));
  let products = getAll(STORAGE_KEYS.PRODUCTS);
  const productBySku = new Map(products.filter((p) => p.sku).map((p) => [String(p.sku).trim().toLowerCase(), p]));

  const res = { imported: 0, updated: 0, skippedDuplicate: 0, skippedCustomerNotFound: [], autoCreatedProducts: [], totalValue: 0, withDeliveryDate: 0, range: { from: null, to: null }, notes: [] };

  // تجميع الأسطر في طلبيات بحسب رقم الـ Sales Document
  const groups = new Map();
  const parsed = parseHistRows(text, { useDeliveryDate });
  (parsed.notes || []).forEach((n) => res.notes.push(n));
  parsed.rows.forEach(({ date: dateStr, doc: salesDoc, cust: custCode, mat: material, desc: materialDesc, qty, net: netPrice, status, gi, proxy }) => {
    if (!salesDoc || salesDoc.trim().toLowerCase() === 'sales document') return; // تخطي صف العناوين
    salesDoc = salesDoc.trim();
    if (cutoffDate && dateStr && dateStr.trim() > cutoffDate) return;
    if (!groups.has(salesDoc)) groups.set(salesDoc, []);
    groups.get(salesDoc).push({ date: (dateStr || '').trim(), custCode: (custCode || '').trim(), material: (material || '').trim(), materialDesc: (materialDesc || '').trim(), qty: toNum(qty), netPrice: toNum(netPrice), status: (status || '').trim(), gi: (gi || '').trim(), proxy: !!proxy });
  });

  groups.forEach((lines, salesDoc) => {
    const historicalMatch = updatableByNumber.get(salesDoc); // فاتورة مستوردة تاريخياً بنفس الرقم، لو موجودة
    const isManualDuplicate = existingOrderNumbers.has(salesDoc) && !historicalMatch; // رقم موجود لكنه فاتورة يدوية، ميتلمسش أبداً
    if (isManualDuplicate) { res.skippedDuplicate++; return; }
    const updatingExisting = updateMode ? historicalMatch : null;
    if (historicalMatch && !updateMode) { res.skippedDuplicate++; return; } // موجودة تاريخياً ووضع التحديث مقفول
    const relevant = lines.filter((l) => l.status !== 'Not Relevant');
    if (relevant.length === 0) return; // طلبية كل بنودها Not Relevant، متسجلش حاجة

    const customer = customerByCode.get(relevant[0].custCode);
    if (!customer) { res.skippedCustomerNotFound.push(`${salesDoc} (كود ${relevant[0].custCode})`); return; }

    const items = relevant.map((l) => {
      let product = productBySku.get(l.material.toLowerCase());
      const raw = l.netPrice * (1 + vatRate / 100);
      const unitPrice = Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
      if (!product) {
        product = addProduct({ name: l.materialDesc || l.material, sku: l.material, category: 'مؤرشف | غير موجود في القايمة الحالية', basePrice: unitPrice, openingStock: 0, reorderLevel: 0, description: 'نشأ تلقائياً من استيراد أوردرات تاريخية' });
        updateRecord(STORAGE_KEYS.PRODUCTS, product.id, { historicalImport: true, discontinued: true });
        productBySku.set(l.material.toLowerCase(), product);
        res.autoCreatedProducts.push(`${l.material} — ${l.materialDesc || l.material}`);
      }
      const st = STATUS_MAP[l.status] || 'confirmed';
      if (st === 'delivered' && l.gi) res.withDeliveryDate++;
      return { productId: product.id, qty: l.qty, unitPrice, listPriceAtSale: unitPrice, status: st, ...(st === 'delivered' && l.gi ? { deliveredAt: l.gi < relevant[0].date ? relevant[0].date : l.gi, ...(l.proxy ? { deliveredProxy: true } : {}) } : {}) };
    });

    const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
    const orderStatus = items.every((i) => i.status === 'delivered') ? 'delivered' : 'confirmed';
    const fields = {
      customerId: customer.id, repId: null, items, subtotal, cashDiscount: false, discountRate: 0, discountAmount: 0, total: subtotal,
      date: relevant[0].date, invoiceNo: salesDoc, orderNumber: salesDoc, sentByEmail: false, orderNumberUpdatedAt: relevant[0].date,
      archived: true, status: orderStatus, historicalImport: true };
    if (updatingExisting) {
      updateRecord(STORAGE_KEYS.SALES_ORDERS, updatingExisting.id, fields);
      res.updated++;
    } else {
      const order = addRecord(STORAGE_KEYS.SALES_ORDERS, fields);
      if (!order) return;
      existingOrderNumbers.add(salesDoc);
      res.imported++;
    }
    res.totalValue += subtotal;
    const dd = localDay(relevant[0].date);
    if (dd && (!res.range.from || dd < res.range.from)) res.range.from = dd;
    if (dd && (!res.range.to || dd > res.range.to)) res.range.to = dd;
  });

  return res;
}

/**
 * استيراد حركات كشف حساب تاريخية غير الفواتير (تحصيل، شيك مرتد، إشعار دائن/مدين، ضرائب خصم... إلخ).
 * الأعمدة: كود العميل | التاريخ (YYYY-MM-DD) | نوع الحركة | المبلغ (موجب = زيادة مديونية، سالب = تخفيض) | ملاحظة | رقم المستند
 * حماية من التكرار: نفس (العميل + التاريخ + النوع + المبلغ + رقم المستند) بيتخطى لو موجود.
 */
function importLedgerAdjustments(text) {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const customerByCode = new Map(customers.filter((c) => c.code).map((c) => [String(c.code).trim(), c]));
  const existing = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS);
  const existingKeys = new Set(existing.map((a) => `${a.customerId}|${a.date}|${a.docType}|${a.amount}|${a.docNumber || ''}`));

  const res = { imported: 0, skippedDuplicate: 0, skippedCustomerNotFound: [], skippedBadDate: [], onOpeningDate: { count: 0, total: 0, codes: [] } };
  parseRows(text).forEach(([code, date, docType, amount, note, docNumber]) => {
    if (!code || code.trim().toLowerCase() === 'كود العميل') return;
    code = code.trim();
    const customer = customerByCode.get(code);
    if (!customer) { res.skippedCustomerNotFound.push(`${code} (${date})`); return; }
    // التاريخ بيمر من القارئ الوحيد (parseSapDay) قبل ما يتخزّن: «15/03/2026» و«15.03.2026» وISO كلهم لنفس اليوم.
    // قبل كده كان بيتخزّن خام، وكل القارّين بيطبّعوا بـlocalDay، فالحركة كانت تتحسب مستوردة وتختفي من الرصيد.
    const day = parseSapDay(date);
    if (!day) { res.skippedBadDate.push(`${code} (${date})`); return; }
    const amt = toNum(amount);
    const key = `${customer.id}|${day}|${docType}|${amt}|${docNumber || ''}`;
    if (existingKeys.has(key)) { res.skippedDuplicate++; return; }
    existingKeys.add(key);
    addRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, { customerId: customer.id, date: day, docType: docType || 'حركة', amount: amt, note: note || '', docNumber: docNumber || '', historicalImport: true });
    res.imported++;
    // حركة بتاريخ الرصيد الافتتاحي نفسه: القاعدة الحالية بتشيلها من الرصيد (الرصيد الافتتاحي شايلها).
    // بنقولها في رسالة الاستيراد بالعدد والإجمالي، عشان لو تاريخها غلط يظبطه بدل ما يضيع الرقم في صمت.
    if (openDay(customer) === day) {
      res.onOpeningDate.count++;
      res.onOpeningDate.total = Math.round((res.onOpeningDate.total + amt) * 100) / 100;
      if (!res.onOpeningDate.codes.includes(code)) res.onOpeningDate.codes.push(code);
    }
  });
  return res;
}

/**
 * تصفير مديونيات العملاء — الطرفين: اللي عليهم واللي ليهم.
 * مفيش حذف لأي فاتورة أو سند أو شيك أو عميل. لكل عميل بيتحط الرصيد الافتتاحي صفر
 * وبيتسجّل قيد تصفير بالفرق، فالمحصلة بتبقى صفر — وأي رصيد جديد يتحمّل بعد كده
 * (تثبيت الأرصدة الافتتاحية من صفحة الفواتير) بيظهر بالظبط زي الشيت.
 * قابل للتراجع بـ undoCustomerZero().
 */
function zeroCustomerBalances() {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const balances = computeBalances(null, null);
  const batchId = `zero_${Date.now()}`;
  const day = localDay(new Date());
  const prev = [];
  let debit = 0, credit = 0, count = 0;
  customers.forEach((c) => {
    const bal = Math.round((balances.get(c.id) || 0) * 100) / 100;
    const cardOb = Number(c.openingBalance) || 0;
    const ob = openingAmountOf(c);   // نقطة البداية الفعلية (رصيد بداية متاريخ لو موجود)
    if (Math.abs(ob) < 0.01 && Math.abs(bal) < 0.01) return; // مفيش حاجة تتصفّر
    const adj = Math.round((ob - bal) * 100) / 100;
    const e = getLatestBalanceEntry(c.id);
    prev.push({ customerId: c.id, openingBalance: cardOb, openingBalanceDate: c.openingBalanceDate || null, entry: e ? { amount: e.amount, date: e.date } : null });
    updateRecord(STORAGE_KEYS.CUSTOMERS, c.id, { openingBalance: 0 });
    if (e) {
      // تاجر ليه رصيد بداية متاريخ: التصفير بيبقى صف صفر بتاريخ النهارده (بيتشال مع التراجع)، ومش محتاج قيد تسوية
      addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: c.id, amount: 0, date: day, source: 'manual', note: 'تصفير قبل تحميل الأرصدة', zeroResetBatch: batchId });
    } else if (Math.abs(adj) >= 0.01) {
      // قيد بمبلغ صفر مالوش لازمة — الافتتاحي لوحده كفاية
      addRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, {
        customerId: c.id, date: day, docType: 'تصفير مديونيات قبل تحميل الأرصدة',
        amount: adj, note: 'قيد تصفير — الفواتير والسندات زي ما هي',
        docNumber: `SOA-OPEN-ZERO-${batchId}`, zeroResetBatch: batchId });
    }
    if (bal > 0) debit += bal; else credit += -bal;
    count++;
  });
  const info = { batchId, date: day, count, debit: Math.round(debit * 100) / 100, credit: Math.round(credit * 100) / 100, prev };
  setSetting('customerZeroReset', info);
  logAudit('', 'تصفير مديونيات العملاء', `${count} عميل — عليهم ${info.debit} / ليهم ${info.credit}`);
  return { batchId, count, debit: info.debit, credit: info.credit };
}

/** بيانات آخر تصفير للعرض والتراجع */
function getCustomerZeroInfo() {
  return getSetting('customerZeroReset', null);
}

/** تراجع عن التصفير: بيرجّع الأرصدة الافتتاحية ويشيل قيود التصفير. */
function undoCustomerZero() {
  const info = getSetting('customerZeroReset', null);
  if (!info) return null;
  // لو اتحمّلت أرصدة جديدة بعد التصفير، التراجع هيدمّرها ويرجّع القديمة — بنرفض التراجع كله.
  const byId = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  const changed = (info.prev || []).filter((p) => {
    const c = byId.get(p.customerId);
    if (!c) return true;
    const sameOpening = Math.abs((Number(c.openingBalance) || 0) - 0) < 0.004;
    const sameDate = (c.openingBalanceDate || null) === (p.openingBalanceDate || null);
    if (!(sameOpening && sameDate)) return true;
    if (p.entry) {
      const e = getLatestBalanceEntry(c.id);
      // لازم آخر صف يكون صف التصفير اللي إحنا ضفناه — لو اتضاف رصيد أحدث، التراجع هيدمّره
      if (!e || e.zeroResetBatch !== info.batchId) return true;
    }
    return false;
  }).length;
  if (changed) return { blocked: true, changed };
  const all = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS);
  const keep = all.filter((a) => a.zeroResetBatch !== info.batchId);
  saveAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS, keep);
  // صفوف التصفير اللي اتضافت على أرصدة البداية بتتشال هي كمان، فيرجع آخر صف حقيقي هو نقطة البداية
  const be = getAll(STORAGE_KEYS.BALANCE_ENTRIES);
  const beKeep = be.filter((e) => e.zeroResetBatch !== info.batchId);
  const beRemoved = be.length - beKeep.length;
  if (beRemoved) saveAll(STORAGE_KEYS.BALANCE_ENTRIES, beKeep);
  (info.prev || []).forEach((p) => updateRecord(STORAGE_KEYS.CUSTOMERS, p.customerId, { openingBalance: p.openingBalance }));
  setSetting('customerZeroReset', null);
  logAudit('', 'تراجع عن تصفير المديونيات', `${info.count} عميل`);
  return { restored: (info.prev || []).length, removed: all.length - keep.length, balanceRowsRemoved: beRemoved };
}

/** تثبيت الرصيد الافتتاحي لمجموعة عملاء دفعة واحدة. الأعمدة: كود العميل | الرصيد الافتتاحي | بتاريخ (YYYY-MM-DD) */
function importOpeningBalances(text) {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const customerByCode = new Map(customers.filter((c) => c.code).map((c) => [String(c.code).trim(), c]));
  const res = { updated: 0, notFound: [], badDate: [] };
  parseRows(text).forEach(([code, balance, asOf]) => {
    if (!code || code.trim().toLowerCase() === 'كود العميل') return;
    code = code.trim();
    const customer = customerByCode.get(code);
    if (!customer) { res.notFound.push(code); return; }
    // نفس قاعدة التاريخ: القارئ الوحيد. لو التاريخ مش مفهوم بنقول ونحفظ الرصيد من غير تاريخ بدل ما نخترع تاريخ.
    const d0 = asOf ? parseSapDay(asOf) : '';
    if (asOf && !d0) res.badDate.push(`${code} (${asOf})`);
    updateRecord(STORAGE_KEYS.CUSTOMERS, customer.id, { openingBalance: toNum(balance), openingBalanceDate: d0 || null });
    // نفس الرقم بيتسجل كرصيد بداية متاريخ، عشان يبقى هو نقطة البداية اللي البرنامج بيحسب منها
    if (d0) addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: customer.id, amount: toNum(balance), date: d0, source: 'import', note: 'تثبيت أرصدة افتتاحية' });
    res.updated++;
  });
  return res;
}

/**
 * تقرير مطابقة: بيقارن رصيدنا المحسوب في تاريخ معيّن مقابل رقم جاهز عندك (من الساب مثلاً).
 * الأعمدة: كود العميل | اسم العميل (اختياري، للعرض بس) | الرصيد المتوقع | بتاريخ (YYYY-MM-DD)
 * بيرجّع الفروق مرتبة من الأكبر للأصغر، عشان تلاقي المشاكل بسرعة.
 */
function getReconciliationReport(text) {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const customerByCode = new Map(customers.filter((c) => c.code).map((c) => [String(c.code).trim(), c]));
  const rows = [];
  parseRows(text).forEach(([code, name, expected, asOf]) => {
    if (!code || code.trim().toLowerCase() === 'كود العميل') return;
    code = code.trim();
    const customer = customerByCode.get(code);
    const expectedNum = toNum(expected);
    if (!customer) { rows.push({ code, name: name || '?', found: false, expected: expectedNum, actual: null, diff: null, asOf }); return; }
    const actual = Math.round(getCustomerBalanceAsOf(customer.id, asOf) * 100) / 100;
    rows.push({ code, name: customer.name, found: true, expected: expectedNum, actual, diff: Math.round((actual - expectedNum) * 100) / 100, asOf });
  });
  return rows.sort((a, b) => Math.abs(b.diff || 0) - Math.abs(a.diff || 0));
}

/** الحالات المسموحة لأي طلبية أو صنف جواها */
const ORDER_STATUSES = ['unconfirmed', 'confirmed', 'release', 'delivered'];

/** تغيير حالة الطلبية ككل - براحتك في أي وقت */
/** بيختم الصنف بتاريخ التسليم لما يبقى Delivered (التارجت بيتحسب بتاريخ التسليم الفعلي) */
function applyDeliveryStamp(it, status, deliveredAt) {
  if (status === 'delivered') {
    // تاريخ مستحيل (2026-02-31) أو شكل غلط ما يتخزّنش: بيوقف الحفظ برسالة واضحة بدل ما يدخل في الأرصدة
    const given = deliveredAt === null || deliveredAt === undefined || deliveredAt === '' ? null : String(deliveredAt).trim();
    if (given && !isRealDay(given)) throw new Error(`تاريخ التسليم غير صحيح: ${given} — اكتب تاريخ موجود في التقويم بالشكل 2026-11-24`);
    const kept = localDay(it.deliveredAt);
    // مستحيل يتحفظ «تم التسليم» بتاريخ فاضي: الافتراضي تاريخ النهاردة، وأي تاريخ قديم متخزّن بيتحافظ عليه
    const day = given || (isRealDay(kept) ? kept : localToday());
    // العلامات بتتشال بس لما التاريخ يتحدد صراحةً من المستخدم (given).
    // لو بنحافظ على تاريخ محطوط أوتوماتيك، السطر يفضل في قايمة المراجعة لحد ما حد يراجعه.
    const rest = { ...it };
    if (given) { delete rest.deliveredAtAuto; delete rest.deliveredAtNoAuto; }
    else if (!isRealDay(kept)) delete rest.deliveredAtNoAuto;   // مفيش تاريخ محفوظ فحطينا النهاردة: العلامة القديمة مالها لازمة
    return { ...rest, status, deliveredAt: day };
  }
  const { deliveredAt: _dropped, deliveredAtAuto: _auto2, deliveredAtNoAuto: _noAuto3, ...rest } = it;
  return { ...rest, status };
}

function updateOrderStatus(orderId, status, deliveredAt = null) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return null;
  // أي حالة جديدة للطلبية = كل أصنافها تاخد نفس الحالة تلقائياً.
  // Delivered: الأصناف اللي لسه مش مسلَّمة بتتختم بتاريخ النهارده (والمسلَّمة قبل كده بتحتفظ بتاريخها).
  // أي حالة تانية: بيتشال تاريخ التسليم من كل الأصناف، فبتتشال من التارجت والمحقق.
  const items = order.items.map((it) => (status === 'delivered' && it.status === 'delivered' ? it : applyDeliveryStamp(it, status, deliveredAt)));
  // أول مرة الطلبية تتعلّم Confirmed بنختم وقتها: منه بيتحسب الخصم من المتاح بعد آخر ملف ATP (قاعدة 12/13).
  const patch = { status, items };
  // طلبية كانت متسلَّمة (وممكن تكون متقفولة في قسم «اتسلّم» — عرض بس) ورجعت لحالة مش مسلَّمة: ترجع تبان فوق تاني
  if (order.status !== status && status !== 'delivered') patch.filedDeliveredAt = null;
  if (status === 'unconfirmed') patch.confirmedAt = null;
  else if (!order.confirmedAt) patch.confirmedAt = new Date().toISOString();
  const r = updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, patch);
  if (r) syncCashSettlement(orderId);
  return r;
}

/** طلبيات حالتها مش مطابقة لحالة أصنافها (للمراجعة): مثلاً الطلبية مش Delivered وفيها أصناف Delivered محسوبة في المحقق */
function getStatusMismatchOrders(customerId = null) {
  return getReportOrders()
    // الطلبيات المستوردة من الساب (تاريخية) حالة أصنافها جاية من الساب وممكن تبقى تسليم جزئي بشكل طبيعي، فمش بتتحسب كتعارض
    .filter((o) => !o.historicalImport && (!customerId || o.customerId === customerId) && o.items.length)
    .filter((o) => {
      const del = o.items.filter((it) => it.status === 'delivered').length;
      return o.status === 'delivered' ? del < o.items.length : del > 0;
    })
    .map((o) => ({ id: o.id, invoiceNo: o.invoiceNo, orderNumber: o.orderNumber, status: o.status, date: o.date, deliveredItems: o.items.filter((it) => it.status === 'delivered').length, totalItems: o.items.length }));
}

/** قيمة الأصناف غير المسلَّمة للتاجر (مش داخلة في المحقق) مجمّعة بالحالة: unconfirmed / confirmed / release */
function getDealerNotCounted(customerId) {
  const out = { unconfirmed: 0, confirmed: 0, release: 0 };
  getReportOrders().filter((o) => o.customerId === customerId).forEach((o) => {
    const factor = 1 - (o.discountRate || 0) / 100;
    o.items.forEach((it) => {
      if (it.status === 'delivered') return;
      const k = it.status && it.status in out ? it.status : 'unconfirmed';
      out[k] += it.qty * it.unitPrice * factor;
    });
  });
  Object.keys(out).forEach((k) => { out[k] = Math.round(out[k] * 100) / 100; });
  return out;
}

/** تعديل تاريخ تسليم صنف مسلَّم فعلاً (YYYY-MM-DD) — لو سجّلت التسليم متأخر عن تاريخه الحقيقي */
function setOrderItemDeliveredAt(orderId, itemIndex, dateStr) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order || !dateStr) return null;
  if (!isRealDay(String(dateStr).trim())) throw new Error(`تاريخ التسليم غير صحيح: ${dateStr} — اكتب تاريخ موجود في التقويم بالشكل 2026-11-24`);
  const items = order.items.map((it, idx) => {
    if (idx !== itemIndex || it.status !== 'delivered') return it;
    // اتعدّل بإيد المستخدم: مش محتاج مراجعة تاني، ولو كان اتراجع عن إصلاحه قبل كده يبقى خلاص اتظبط
    const { deliveredAtAuto: _auto, deliveredAtNoAuto: _noAuto, ...rest } = it;
    return { ...rest, deliveredAt: dateStr };
  });
  const r = updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { items });
  if (r) syncCashSettlement(orderId);
  return r;
}

/** تغيير حالة صنف واحد جوه طلبية معيّنة (ممكن يختلف عن حالة باقي الأصناف/الطلبية) */
function updateOrderItemStatus(orderId, itemIndex, status, deliveredAt = null) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return null;
  const items = order.items.map((it, idx) => (idx === itemIndex ? applyDeliveryStamp(it, status, deliveredAt) : it));
  // حالة الطلبية بتتبع أصنافها: كلها Delivered <i class="ic" data-ic="left"></i> Delivered، وغير كده بعد ما كانت Delivered <i class="ic" data-ic="left"></i> Confirmed
  let orderStatus = order.status;
  if (items.every((it) => it.status === 'delivered')) orderStatus = 'delivered';
  else if (order.status === 'delivered') orderStatus = 'confirmed';
  // نفس قاعدة updateOrderStatus: طلبية رجعت من «تم التسليم» لحالة تانية ما تفضلش مقفولة في قسم «اتسلّم»
  const r = updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { items, status: orderStatus, ...(order.status !== orderStatus && orderStatus !== 'delivered' ? { filedDeliveredAt: null } : {}) });
  if (r) syncCashSettlement(orderId);
  return r;
}

// ------------------------------------------------------------
// رقم الطلبية على الساب + عد الـ 5 أيام لتجديد حجز الكمية
// ------------------------------------------------------------

/**
 * الساب بيسيب الكمية المحجوزة للطلبية بعد 5 أيام من غير تجديد.
 * كل مرة تدخل/تغيّر رقم الطلبية (يعني جددت الحجز)، العد بيبدأ من
 * جديد. الطلبية اللي وصلت أو قربت من الـ 5 أيام محتاجة رجوع للساب
 * تجديد الحجز فوراً.
 */
function updateOrderNumber(orderId, orderNumber) {
  const now = new Date().toISOString();
  const o = getAll(STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
  return updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, {
    orderNumber,
    orderNumberUpdatedAt: now,
    // تاريخ الحجز الأول بس: تجديد نفس الرقم ما بيغيّرش تاريخ الحجز (التاني بيتحسب مرتين في ATP)
    ...(o && !o.deferred ? { bookedAt: (o.orderNumber && String(o.orderNumber).trim() === String(orderNumber).trim() && (o.bookedAt || o.orderNumberUpdatedAt || o.createdAt)) || now } : {}),
    ...(o && o.deferred ? { deferred: false, bookedAt: now } : {}), // كتابة رقم الطلبية على مؤجَّلة = اتحجزت كلها
  });
}

/** كام يوم فاضل قبل ما الحجز يفضى (صفر أو سالب = فات المعاد) */
function getRenewalDaysLeft(order) {
  const updatedAt = new Date(order.orderNumberUpdatedAt || order.date);
  const diffDays = (Date.now() - updatedAt.getTime()) / (1000 * 60 * 60 * 24);
  return Math.ceil(5 - diffDays);
}

/** الطلبيات الشغالة (مش مؤرشفة ومش ملغاة) اللي محتاجة تجديد حجز خلال يوم أو فاتها المعاد */
function getOrdersNeedingRenewal() {
  return getActiveOrders()
        .filter((o) => !o.deferred && !['delivered', 'release'].includes(o.status))
    .map((o) => ({ ...o, daysLeft: getRenewalDaysLeft(o) }))
    .filter((o) => o.daysLeft <= 1)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

// ------------------------------------------------------------
// إقفال الشهر (أرشفة كل الطلبيات النشطة وبدء شهر جديد)
// ------------------------------------------------------------

/** الطلبيات النشطة (غير المؤرشفة وغير الملغاة) - دي اللي بتظهر في القوائم والتنبيهات والتقارير */
function getActiveOrders() {
  return getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => !o.archived && !o.voided);
}

/**
 * تعديل أصناف طلبية موجودة (كمية/سعر/إضافة أو حذف صنف)، مع إعادة حساب
 * الإجمالي والخصم من جديد، وتصحيح حركات المخزون تلقائياً (بيشيل
 * الحركات القديمة المرتبطة بالطلبية ويسجل حركات جديدة تعكس الأصناف
 * المحدّثة، فمايحصلش ازدواج أو نقص في رصيد المخزون).
 */
/** discountRate: undefined = سيب نسبة الطلبية زي ما هي، null/فاضي = خصم العميل الحالي، رقم = النسبة دي */
function updateOrderItems(orderId, newItems, { discountRate: requestedRate } = {}) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return null;

  // مينفعش كمية صنف تنزل لأقل من اللي اتسجّل عليه مرتجع (وإلا المرتجع يبقى أكبر من المباع). بنتحقق قبل ما نلمس أي حاجة
  {
    const returned = new Map(), want = new Map(), pn = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p.sku || p.name]));
    validReturns().filter((r) => r.orderId === orderId).forEach((r) => r.items.forEach((ri) => returned.set(ri.productId, (returned.get(ri.productId) || 0) + ri.qty)));
    newItems.forEach((it) => want.set(it.productId, (want.get(it.productId) || 0) + (Number(it.qty) || 0)));
    returned.forEach((q, pid) => { if ((want.get(pid) || 0) < q) throw new Error(`مينفعش كمية ${pn.get(pid) || 'الصنف'} تبقى أقل من المرتجع المسجّل عليها (${q} قطعة)`); });
  }

  // شيل حركات المخزون القديمة الخاصة بالطلبية دي بس (الطلبية المستوردة تاريخياً ما ليهاش حركات مخزون أصلاً)
  if (!order.historicalImport) {
    const remainingTx = getAll(STORAGE_KEYS.INVENTORY_TX)
      .filter((t) => !(t.refType === 'sales_order' && t.refId === orderId));
    saveAll(STORAGE_KEYS.INVENTORY_TX, remainingTx);
  }

  // حافظ على حالة كل صنف وسعر اللستة الأصلي لو نفس المنتج لسه موجود
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  // هوية السطر: رقم السطر اللي جاي من الشاشة (idx)، وبعده نفس المنتج بنفس السعر، وبعده نفس المنتج.
  // نفس المنتج ممكن يبقى على أكتر من سطر بسعرين مختلفين، فالمطابقة بالمنتج لوحده كانت بتخلي
  // السطر التاني ياخد حالة وتاريخ تسليم السطر الأول (رصيد ومبيعات من العدم).
  const claimed = new Set();
  const takePrev = (it) => {
    const idx = Number(it && it.idx);
    if (Number.isInteger(idx) && idx >= 0 && idx < order.items.length && !claimed.has(idx) && order.items[idx].productId === it.productId) {
      claimed.add(idx);
      return order.items[idx];
    }
    // من غير رقم سطر: السعر والكمية مع بعض بيفرّقوا السطرين قبل أي مطابقة أوسع،
    // فاللصق بترتيب مختلف ماينقلش حالة التسليم من سطر لسطر.
    let j = order.items.findIndex((p, k) => !claimed.has(k) && p.productId === it.productId && Number(p.unitPrice) === Number(it.unitPrice) && Number(p.qty) === Number(it.qty));
    if (j === -1) j = order.items.findIndex((p, k) => !claimed.has(k) && p.productId === it.productId && Number(p.unitPrice) === Number(it.unitPrice));
    if (j === -1) j = order.items.findIndex((p, k) => !claimed.has(k) && p.productId === it.productId && Number(p.qty) === Number(it.qty));
    if (j === -1) j = order.items.findIndex((p, k) => !claimed.has(k) && p.productId === it.productId);
    if (j === -1) return null;
    claimed.add(j);
    return order.items[j];
  };
  const itemsWithStatus = newItems.map((raw) => {
    const prev = takePrev(raw);
    const { idx: _lineIdx, ...it } = raw;   // رقم السطر للشاشة بس، مش جزء من البيانات المحفوظة
    const product = products.find((p) => p.id === it.productId);
    const status = prev?.status || 'confirmed'; // الصنف الجديد Confirmed تلقائياً
    return {
      ...it,
      status,
      ...(status === 'delivered' && prev?.deliveredAt ? { deliveredAt: prev.deliveredAt } : {}),
      listPriceAtSale: prev?.listPriceAtSale ?? (product ? product.basePrice : it.unitPrice) };
  });

  const subtotal = itemsWithStatus.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
  const discountRate = requestedRate === undefined ? (order.discountRate || 0) : resolveDiscountRate(order.customerId, requestedRate);
  const discountAmount = subtotal * (discountRate / 100);
  const total = subtotal - discountAmount;

  const updated = updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, {
    items: itemsWithStatus, subtotal, cashDiscount: discountRate > 0, discountRate, discountAmount, total,
    editedAt: new Date().toISOString() });
  if (!updated) throw new Error('تعذّر حفظ تعديل الفاتورة — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');

  if (!order.historicalImport) {
    itemsWithStatus.forEach((item) => {
      addInventoryTransaction({ productId: item.productId, type: 'out', qty: item.qty, refType: 'sales_order', refId: orderId });
    });
  }

  logAudit(orderId, 'تعديل الأصناف', `الإجمالي كان ${order.total.toLocaleString()} وبقى ${total.toLocaleString()}`);
  syncCashSettlement(orderId);

  return updated;
}

/**
 * إلغاء طلبية بالكامل: بيرجع كل كمياتها للمخزون (بيشيل حركات
 * الصادر المرتبطة بيها) وبيستبعدها من رصيد العميل وكشف حسابه
 * وكل التقارير. الطلبية بتفضل محفوظة (voided: true) للمراجعة بس
 * مالهاش أي أثر مالي أو مخزني بعد كده.
 */
function voidOrder(orderId) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return null;
  const remainingTx = getAll(STORAGE_KEYS.INVENTORY_TX)
    .filter((t) => !(t.refType === 'sales_order' && t.refId === orderId));
  const retIds = new Set(getAll(STORAGE_KEYS.RETURNS).filter((r) => r.orderId === orderId).map((r) => r.id));
  saveAll(STORAGE_KEYS.INVENTORY_TX, remainingTx.filter((t) => !(t.refType === 'sales_return' && retIds.has(t.refId))));
  // الأجزاء اللي اتقسمت من الطلبية دي (مؤجَّلة أو فاتورة بدون رقم) بتتلغي معاها، وإلا تفضل شغالة في الرصيد والمخزون
  const kids = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => !o.voided
    && ((o.deferredFrom === orderId && o.deferred) || (o.splitFrom === orderId && o.unconfirmedSplit)));
  logAudit(orderId, 'إلغاء الطلبية', `تم إلغاء الطلبية بالكامل (كانت بقيمة ${order.total.toLocaleString()})${kids.length ? ` واتلغى معاها ${kids.length} فاتورة مرتبطة` : ''}`);
  const done = updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { voided: true, voidedAt: new Date().toISOString() });
  syncCashSettlement(orderId);
  kids.forEach((k) => { logAudit(k.id, 'إلغاء الطلبية', 'اتلغت لأن الطلبية الأصلية اللي اتقسمت منها اتلغت'); voidOrder(k.id); });
  return done;
}

// ------------------------------------------------------------
// مرتجعات المبيعات (Sales Returns / Credit Note)
// ------------------------------------------------------------
/**
 * مرتجع جزئي أو كامل على فاتورة موجودة: بيرجع الكمية المرتجعة
 * للمخزون، وبيتسجل كمستند منفصل (زي إشعار دائن) بيقلل مديونية
 * العميل من غير ما يلمس الفاتورة الأصلية - فتفضل شايف "اتباع كذا،
 * ورجع منه كذا" بوضوح بدل ما تعدّل الفاتورة نفسها.
 * items: [{ productId, qty }] - السعر بيتاخد من نفس سعر الفاتورة الأصلية.
 */
/**
 * السعر الافتراضي لأي مرتجع، ومصدره:
 *   1) سعر القايمة الحالي للصنف (آخر سعر معروف في تاريخ أسعار القايمة)
 *   2) مفيش سعر قايمة ← آخر سعر اتباع بيه الصنف لنفس العميل (أحدث طلبية فيها الصنف، وآخر سطر ليه فيها)
 *   3) مفيش ← آخر سطر للصنف في الفاتورة دي
 * بيرجّع السعر قبل خصم الفاتورة، والشاشة بتضربه في نفس معامل الخصم اللي recordReturn بيستخدمه.
 */
function getReturnDefaultPrice({ orderId, productId }) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId) || null;
  const product = getAll(STORAGE_KEYS.PRODUCTS).find((p) => p.id === productId) || null;
  const model = product ? String(product.sku || '').trim() : '';
  if (model) {
    const listPrice = getListPrice(model);
    if (Number(listPrice) > 0) return { price: Number(listPrice), source: 'list', model };
  }
  const customerId = order ? order.customerId : '';
  const lastLinePrice = (o) => {
    const lines = (o.items || []).filter((it) => it.productId === productId && Number(it.unitPrice) > 0);
    return lines.length ? Number(lines[lines.length - 1].unitPrice) : 0;
  };
  const sales = getAll(STORAGE_KEYS.SALES_ORDERS)
    .filter((o) => o && !o.voided && o.customerId === customerId && (o.items || []).some((it) => it.productId === productId))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  for (let i = 0; i < sales.length; i++) {
    const p = lastLinePrice(sales[i]);
    if (p > 0) return { price: p, source: 'lastSold', orderId: sales[i].id, model };
  }
  return { price: 0, source: 'none', model };
}

/**
 * تشخيص للقراءة بس (ما بيعدّلش أي حاجة، وما بيصدّرش أي حاجة):
 *  - عملاء نسبة الخصم المخزّنة عندهم برّه 0..100 (بتعمل فواتير بالسالب)
 *  - فواتير الإجمالي المخزّن بتاعها سالب
 * بيرجّع القايمتين عشان الشاشة تعرضهم، ومفيش أي كتابة هنا.
 */
function findDataWarnings() {
  const all = getAll(STORAGE_KEYS.CUSTOMERS);
  const byId = new Map(all.map((c) => [c.id, c]));
  const customers = all.map((c) => {
    const raw = c.discountRate;
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0 && n <= 100) return null;
    return { id: c.id, name: String(c.name || ''), code: String(c.code || ''), rate: raw };
  }).filter(Boolean);
  const orders = getAll(STORAGE_KEYS.SALES_ORDERS)
    .filter((o) => o && !o.voided && Number(o.total) < 0)
    .map((o) => {
      const cust = byId.get(o.customerId);
      return {
        id: o.id,
        invoiceNo: String(o.invoiceNo || ''),
        orderNumber: String(o.orderNumber || ''),
        customerId: String(o.customerId || ''),
        customerName: cust ? String(cust.name || '') : '',
        date: String(o.date || ''),
        total: Number(o.total) };
    });
  // طلبية حالتها «تم التسليم» ومفيش فيها صنف واحد مسلَّم: الرصيد والكشف ما بيحسبوش مبيعاتها خالص
  // (المبيعات بتتحسب من الأصناف المسلَّمة بس)، فبتقلل مديونية التاجر من غير ما حد ياخد باله.
  const mismatch = getAll(STORAGE_KEYS.SALES_ORDERS)
    .filter((o) => {
      if (!o || o.voided) return false;
      const items = Array.isArray(o.items) ? o.items.filter((it) => it && typeof it === 'object') : [];
      if (!items.length) return false;                                   // فاتورة من غير أصناف: بتتحسب بإجماليها
      if (!items.some((it) => it.status)) return false;                  // بيانات قديمة من غير حالات: بتتحسب كمسلَّمة
      return (o.status || 'unconfirmed') === 'delivered' && !items.some((it) => it.status === 'delivered');
    })
    .map((o) => {
      const cust = byId.get(o.customerId);
      return {
        id: o.id,
        invoiceNo: String(o.invoiceNo || ''),
        orderNumber: String(o.orderNumber || ''),
        customerId: String(o.customerId || ''),
        customerName: cust ? String(cust.name || '') : '',
        date: String(o.date || ''),
        total: Number(o.total) };
    });
  let autoDates = [];
  try { autoDates = getAutoFilledDeliveredDates().map((o) => ({ ...o, customerName: String((byId.get(o.customerId) || {}).name || '') })); } catch (e) { autoDates = []; }
  return { customers, orders, mismatch, autoDates, count: customers.length + orders.length + mismatch.length + autoDates.length };
}

function recordReturn({ orderId, items, date = new Date().toISOString() }) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return null;

  // كل كمية لازم تكون رقم صحيح وأكبر من صفر — قبل التجميع وقبل أي كتابة،
  // عشان مايتسجلش مرتجع فاضي ولا حركة مخزون بصفر ولا مرتجع بالسالب.
  (items || []).forEach((it) => {
    const q = Number(it && it.qty);
    if (!Number.isFinite(q) || q <= 0) throw new Error(`كمية المرتجع لازم تكون رقم أكبر من صفر (جالك: ${it && it.qty})`);
  });

  const factor = 1 - (order.discountRate || 0) / 100; // المرتجع بنفس صافي الفاتورة بعد الخصم
  const prevReturns = getAll(STORAGE_KEYS.RETURNS).filter((r) => r.orderId === orderId);
  const pName = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p.sku || p.name]));
  // السطر المقصود: الشاشة بتبعت رقم السطر (idx). المرتجع على سطر لسه مش متسلّم مرفوض،
  // لأن المبيعات نفسها مش محسوبة عليه — كان بيعمل رصيد بالسالب ومخزون بالسالب.
  const lineOf = (it) => {
    const idx = Number(it && it.idx);
    if (Number.isInteger(idx) && idx >= 0 && idx < order.items.length && order.items[idx].productId === it.productId) return order.items[idx];
    return null;
  };
  (items || []).forEach((it) => {
    const line = lineOf(it);
    const name = pName.get(it && it.productId) || 'الصنف';
    if (line) {
      if (line.status !== 'delivered') throw new Error(`مينفعش مرتجع على ${name} قبل ما السطر يتسلّم — سجّل التسليم الأول`);
      return;
    }
    if (!order.items.some((oi) => oi.productId === it.productId && oi.status === 'delivered')) {
      throw new Error(`مينفعش مرتجع على ${name} قبل ما يتسلّم — سجّل التسليم الأول`);
    }
  });
  // التجميع بنفس الصنف وبنفس السعر: نفس الصنف ممكن يكون على سطرين بسعرين، فلو اتجمّع بالصنف
  // لوحده كان سعر آخر سطر هو اللي بيتطبّق على الكمية كلها.
  // المفتاح هو السطر نفسه (idx) لما يكون جاي من الشاشة، والسعر بس لما مفيش رقم سطر:
  // سطرين بسعر واحد مايتدمجوش في سطر واحد، عشان كل سطر ياخد سعره هو.
  const asked = new Map(); // مفتاح السطر -> { productId, qty, unitPrice }
  items.forEach((it) => {
    const raw = it.unitPrice === undefined || it.unitPrice === null || it.unitPrice === '' ? null : Number(it.unitPrice);
    const price = raw !== null && isFinite(raw) && raw >= 0 ? raw : null;
    const idx = Number(it && it.idx);
    const key = Number.isInteger(idx) && idx >= 0 ? `${it.productId}|i${idx}` : `${it.productId}|p${price === null ? '' : price}`;
    const cur = asked.get(key);
    if (cur) cur.qty += Number(it.qty) || 0;
    else asked.set(key, { productId: it.productId, qty: Number(it.qty) || 0, unitPrice: price });
  });
  // المقارنة بالمتاح لسه بالصنف ككل: المتاح = مجموع الكميات المسلَّمة − اللي رجع قبل كده.
  const soldBy = new Map(), doneBy = new Map();
  order.items.forEach((oi) => { if (oi.status === 'delivered') soldBy.set(oi.productId, (soldBy.get(oi.productId) || 0) + oi.qty); });
  prevReturns.forEach((r) => r.items.forEach((ri) => doneBy.set(ri.productId, (doneBy.get(ri.productId) || 0) + ri.qty)));
  const askedBy = new Map();
  asked.forEach((v) => askedBy.set(v.productId, (askedBy.get(v.productId) || 0) + v.qty));
  askedBy.forEach((qty, productId) => {
    const sold = soldBy.get(productId) || 0, done = doneBy.get(productId) || 0;
    if (qty > sold - done) throw new Error(`الكمية المرتجعة (${qty}) أكبر من المتاح للإرجاع (${sold - done})`);
  });
  const itemsWithPrice = [...asked.values()].map(({ productId, qty, unitPrice }) => {
    // سعر القطعة في المرتجع: اللي المستخدم كتبه في الشاشة هو النهائي زي ما هو،
    // ولو ما كتبش: سعر القايمة الحالي (أو آخر سعر بيع) × معامل خصم الفاتورة — نفس معامل اليوم.
    if (unitPrice !== null) return { productId, qty, unitPrice, priceSource: 'manual' };
    const def = getReturnDefaultPrice({ orderId, productId });
    return { productId, qty, unitPrice: Math.round(def.price * factor * 100) / 100, priceSource: def.source };
  });
  const totalValue = itemsWithPrice.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);

  const ret = addRecord(STORAGE_KEYS.RETURNS, {
    orderId, customerId: order.customerId, items: itemsWithPrice, totalValue, date });
  if (!ret) throw new Error('تعذّر حفظ المرتجع — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');

  itemsWithPrice.forEach((it) => {
    addInventoryTransaction({ productId: it.productId, type: 'in', qty: it.qty, refType: 'sales_return', refId: ret.id });
  });

  logAudit(orderId, 'مرتجع', `مرتجع بقيمة ${totalValue.toLocaleString()} (${itemsWithPrice.map((i) => i.qty).join('+')} قطعة)`);

  return ret;
}

/** كل المرتجعات المسجّلة على طلبية معيّنة */
function getOrderReturns(orderId) {
  return validReturns().filter((r) => r.orderId === orderId);
}

/**
 * بداية شهر جديد: الطلبيات المكتملة بس (Release / Delivered) بتتحول أرشيف
 * (مش بتتمسح، بتفضل موجودة في كشف حساب العميل وحساباته زي ما هي) وبتختفي
 * من القوائم والتنبيهات النشطة. الطلبيات اللي لسه Unconfirmed/Confirmed
 * بتفضل ظاهرة عشان محتاجة تجديد حجز على الساب أو تأكيد لسه.
 * force=true بيأرشف كل حاجة بغض النظر عن الحالة.
 */
function startNewMonth({ force = false } = {}) {
  const active = getActiveOrders();
  const toArchive = force ? active : active.filter((o) => ['release', 'delivered'].includes(o.status));
  toArchive.forEach((o) => updateRecord(STORAGE_KEYS.SALES_ORDERS, o.id, { archived: true, archivedAt: new Date().toISOString() }));
  return { archived: toArchive.length, skipped: active.length - toArchive.length };
}

/**
 * تسجيل تحصيل: ينشئ سند قبض دائماً (بيخصم من رصيد العميل فوراً).
 *
 * لو الطريقة "شيك": بيتسجل كمان في جدول الشيكات بحالة 'holding'
 * مع تاريخ الاستحقاق وموعد التسليم/الإيداع المطلوب، عشان تقدر
 * تتابع مساره لحد ما "يتحصّل" فعلياً أو "يرتد".
 */
function recordReceipt({ customerId, amount, method = 'cash', date = new Date().toISOString(), checkDetails = null }) {
  if (!(Number(amount) > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
  const receipt = addRecord(STORAGE_KEYS.RECEIPTS, { customerId, amount, method, date });
  if (!receipt) throw new Error('تعذّر حفظ التحصيل — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');

  if (method === 'check' && checkDetails) {
    const ck = addRecord(STORAGE_KEYS.CHECKS, {
      customerId,
      receiptId: receipt.id,
      amount,
      checkNumber: checkDetails.checkNumber || '',
      bankName: checkDetails.bankName || '',
      dueDate: checkDetails.dueDate || null,        // تاريخ استحقاق الشيك
      deliveryType: checkDetails.deliveryType || 'office', // 'office' | 'bank'
      deliveryDate: checkDetails.deliveryDate || null,      // موعد التسليم/الإيداع المقرر
      status: 'holding', // holding -> delivered_office / deposited_bank -> cleared | bounced
      receivedDate: date });
    if (!ck) { deleteRecord(STORAGE_KEYS.RECEIPTS, receipt.id); throw new Error('تعذّر حفظ الشيك — المساحة ممتلئة على الأرجح. التحصيل اتلغى. اعمل نسخة احتياطية وفرّغ مساحة.'); }
  }

  return receipt;
}

// ------------------------------------------------------------
// إدارة الشيكات (Checks) — الحيازة، التسليم/الإيداع، والتحصيل
// ------------------------------------------------------------

/** تحديث حالة تسليم الشيك (وصل للمكتب / اتودع في البنك) */
function updateCheckDelivery(checkId, { status, deliveryDate }) {
  const ck = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!ck) return null;
  const r = withCheckLifecycle(`تسليم شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, { status, actualDeliveryDate: new Date().toISOString(), ...(deliveryDate ? { deliveryDate } : {}) }));
  if (!r) throw new Error('تعذّر حفظ حالة تسليم الشيك — الشيك زي ما هو');
  if (status && status !== ck.status) logAudit(`check:${checkId}`, 'حركة شيك', `شيك ${ck.checkNumber || ''} — من ${ck.status} لـ ${status}`);
  return r;
}

/** تصحيح بيانات شيك (الرقم، البنك، المبلغ، تواريخ الاستحقاق والتسليم). تعديل المبلغ بيعدّل سند القبض المرتبط بيه */
/** صفوف سجل التدقيق الخاصة بشيك معيّن (الأحدث أولاً) — عشان أثر أي تغيير في الفلوس يفضل موجود */
function getCheckAuditLog(checkId) {
  return getAll(STORAGE_KEYS.AUDIT_LOG)
    .filter((a) => a.orderId === `check:${checkId}` || a.orderId === String(checkId)) // السجلات القديمة اتكتبت بالـid الخام
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

function updateCheckDetails(checkId, changes) {
  const ck = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!ck) return null;
  const patch = {};
  if ('checkNumber' in changes) patch.checkNumber = String(changes.checkNumber || '').trim();
  if ('bankName' in changes) patch.bankName = String(changes.bankName || '').trim();
  if ('dueDate' in changes) patch.dueDate = changes.dueDate || null;
  if ('deliveryDate' in changes) patch.deliveryDate = changes.deliveryDate || null;
  if ('deliveryType' in changes) patch.deliveryType = changes.deliveryType === 'bank' ? 'bank' : 'office';
  if ('notes' in changes) patch.notes = String(changes.notes || '').trim();
  if ('amount' in changes && Number(changes.amount) !== ck.amount) {
    const a = Number(changes.amount);
    if (!(a > 0)) throw new Error('المبلغ لازم يكون أكبر من صفر');
    if (ck.status === 'bounced') throw new Error('الشيك مرتد: مينفعش تعدّل مبلغه');
    patch.amount = Math.round(a * 100) / 100;
    if (ck.receiptId) {
      const rc = withCheckLifecycle('تعديل مبلغ سند قبض شيك', () => updateRecord(STORAGE_KEYS.RECEIPTS, ck.receiptId, { amount: patch.amount }));
      if (!rc) throw new Error('الحفظ مرفوض: مبلغ الشيك وسنده في سنة مقفولة مينفعش يتغيّروا — الحالة والملاحظات بس');
    }
  }
  const r = withCheckLifecycle(`تعديل شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, patch));
  // سنة مقفولة: الحالة والملاحظات بس — المبلغ وتاريخ الاستحقاق مرفوضين صراحةً
  if (!r) throw new Error('الحفظ مرفوض: في سنة مقفولة بيتعدّل حالة الشيك بس — المبلغ وتاريخ الاستحقاق مينفعش يتغيّروا');
  // أي تعديل على شيك بيتسجل في سجل التدقيق: المبلغ والتاريخ والحالة — عشان يبان مين غيّر إيه وامتى
  if (r && Object.keys(patch).length) {
    const what = Object.keys(patch).map((k) => `${CHECK_FIELD_NAMES[k] || k}: ${String(ck[k] === undefined ? '—' : ck[k])} ← ${String(patch[k] === undefined ? '—' : patch[k])}`).join(' · ');
    logAudit(`check:${checkId}`, 'تعديل شيك', `شيك ${ck.checkNumber || ''} — ${what}`);
  }
  return r;
}

/** أسماء الحقول اللي بتتسجل في سجل تعديل الشيك */
const CHECK_FIELD_NAMES = { checkNumber: 'رقم الشيك', bankName: 'البنك', dueDate: 'تاريخ الاستحقاق', deliveryDate: 'موعد التسليم', deliveryType: 'طريقة التسليم', amount: 'المبلغ', notes: 'ملاحظات' };

/** تحصيل الشيك فعلياً من البنك */
function markCheckCleared(checkId) {
  const check = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!check) return null;
  // الحراس في طبقة البيانات كمان، مش في الشاشة بس: شيك مقفول أو مرتد مايتحصلش تاني
  if (!CHECK_OPEN_STATUSES.includes(check.status)) throw new Error(`الشيك حالته «${check.status}» — التحصيل بيتم للشيكات المفتوحة بس`);
  const upd = withCheckLifecycle(`تحصيل شيك ${check.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, { status: 'cleared', clearedDate: new Date().toISOString(), clearedFrom: check.status }));
  if (!upd) throw new Error('تعذّر حفظ التحصيل — الشيك زي ما هو (الحفظ مرفوض)');
  logAudit(`check:${checkId}`, 'تحصيل شيك', `شيك ${check.checkNumber || ''} بقيمة ${(Number(check.amount) || 0).toLocaleString('en-US')} — من ${check.status} لـ cleared`);
  return check;
}

/** تراجع عن تحصيل اتسجل بالغلط: الشيك يرجع للحالة اللي كان عليها، والأثر في السجل */
function revertCheckClearance(checkId, { note = '' } = {}) {
  const ck = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!ck) throw new Error('الشيك مش موجود');
  if (ck.status !== 'cleared') throw new Error(`الشيك حالته «${checkStatusLabel(ck.status)}» — التراجع ده للشيكات المتحصّلة بس`);
  const back = CHECK_OPEN_STATUSES.includes(ck.clearedFrom) ? ck.clearedFrom : 'holding';
  const when = new Date().toISOString();
  const log = Array.isArray(ck.reopenLog) ? ck.reopenLog.slice() : [];
  log.push({ date: when, fromReason: 'cleared', note: String(note || '').trim() });
  const upd = withCheckLifecycle(`تراجع عن تحصيل شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, { status: back, clearedDate: null, clearedFrom: null, clearedRevertedAt: when, reopenLog: log }));
  if (!upd) throw new Error('تعذّر حفظ التراجع عن التحصيل — الشيك زي ما هو');
  logAudit(`check:${checkId}`, 'تراجع عن تحصيل شيك', `شيك ${ck.checkNumber || ''} بقيمة ${(Number(ck.amount) || 0).toLocaleString('en-US')} — رجع من cleared لـ ${back}` + (note ? ` — ${note}` : ''));
  return upd;
}

/** الشيك ارتد: يترجع كمديونية على العميل تاني (بإلغاء سند القبض الأصلي) */
function markCheckBounced(checkId) {
  const check = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!check) return null;
  // شيك متحصّل مايتحولش لمرتد من غير ما حد يعرف: ده بيلغي سند القبض ويرجّع المديونية
  if (!CHECK_OPEN_STATUSES.includes(check.status)) throw new Error(`الشيك حالته «${check.status}» — الارتداد بيتسجل للشيكات المفتوحة بس (لو لازم تتراجع، ارجع الشيك للأساس الأول)`);
  // الترتيب: سند القبض الأول (ده اللي بيرجّع المديونية)، وبعده حالة الشيك — ولو حالة الشيك فشلت بنرجّع السند
  if (check.receiptId) {
    const voided = withCheckLifecycle(`إلغاء سند قبض شيك مرتد ${check.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.RECEIPTS, check.receiptId, { voided: true }));
    if (!voided) throw new Error('تعذّر إلغاء سند القبض — الشيك ما اتغيرش خالص');
  }
  const bounced = withCheckLifecycle(`ارتداد شيك ${check.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, { status: 'bounced', bouncedDate: new Date().toISOString() }));
  if (!bounced) {
    if (check.receiptId) {
      _checkLifecycleRollback = true;
      try { withCheckLifecycle(`تراجع عن إلغاء سند قبض ${check.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.RECEIPTS, check.receiptId, { voided: false })); }
      finally { _checkLifecycleRollback = false; }
    }
    throw new Error('تعذّر حفظ ارتداد الشيك — رجع زي ما كان');
  }
  logAudit(`check:${checkId}`, 'شيك مرتد', `شيك ${check.checkNumber || ''} بقيمة ${(Number(check.amount) || 0).toLocaleString('en-US')} — سند القبض اتلغى والمديونية رجعت`);
  return check;
}

// ------------------------------------------------------------
// إخراج شيك من المفتوح بسبب متسجّل — من غير حذف أبداً.
// السبب هو اللي بيحدد الرصيد:
//  • «اتغطّى بإيداع»: الفلوس وصلت بإيداع. سند القبض بيفضل (أو بيتلغي لو الإيداع
//    اتسجل كسند قبض لوحده، عشان ما يتحسبش مرتين).
//  • «اتلغى» و«مترجع»: مفيش فلوس. سند القبض بيتلغي والمديونية بترجع للعميل.
// الشيك نفسه بيفضل في السجل بحالته وسببه وتاريخه وملاحظته.
// ------------------------------------------------------------
const CHECK_OPEN_STATUSES = ['holding', 'delivered_office', 'deposited_bank'];
const CHECK_CLOSE_REASONS = {
  covered_deposit: { label: 'اتغطّى بإيداع', moneyArrived: true },
  cancelled: { label: 'اتلغى', moneyArrived: false },
  returned: { label: 'مترجع', moneyArrived: false } };
const CHECK_CLOSE_STATUSES = Object.keys(CHECK_CLOSE_REASONS);
const CHECK_STATUS_LABELS = {
  holding: 'في الحيازة', delivered_office: 'تم التسليم للمكتب', deposited_bank: 'تم الإيداع بالبنك',
  cleared: 'تم التحصيل', bounced: 'مرتد',
  covered_deposit: 'اتغطّى بإيداع', cancelled: 'اتلغى', returned: 'مترجع' };
function checkStatusLabel(s) { return CHECK_STATUS_LABELS[s] || s; }
function isCheckOpen(c) { return !!c && CHECK_OPEN_STATUSES.includes(c.status); }
function getOpenChecks() { return getAll(STORAGE_KEYS.CHECKS).filter(isCheckOpen); }

/**
 * كل سند فلوس حقيقي للتاجر ممكن يكون هو اللي غطّى الشيك — مهما كانت طريقة الدفع (كاش، تحويل، إيداع، فيزا):
 * مش ملغي، مش سند عمله إغلاق شيك تاني، مش مربوط بشيك تاني، وبيغطي مبلغ الشيك.
 * الفايدة: شيك قديم مالوش سند مايعملش سند تاني لنفس الفلوس — حتى لو التاجر دفع كاش.
 */
const RECEIPT_METHOD_LABELS = { cash: 'نقدي', bank_transfer: 'تحويل بنكي', check: 'شيك', visa: 'فيزا / بطاقة' };
function depositCandidatesFor(ck) {
  const amt = Number(ck.amount) || 0;
  const linked = new Set(getAll(STORAGE_KEYS.CHECKS).filter((k) => k.id !== ck.id && k.receiptId).map((k) => k.receiptId));
  return getAll(STORAGE_KEYS.RECEIPTS)
    .filter((r) => r.customerId === ck.customerId && !r.voided && !r.fromCheckClose)
    .filter((r) => !linked.has(r.id))
    .filter((r) => (Number(r.amount) || 0) > 0)
    .map((r) => ({ id: r.id, amount: Number(r.amount) || 0, date: localDay(r.date), method: String(r.method || ''), methodLabel: RECEIPT_METHOD_LABELS[String(r.method || '')] || String(r.method || 'سند'), note: String(r.note || '') }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** معاينة أثر إغلاق الشيك على رصيد العميل قبل ما يتسجل حاجة */
function previewCloseCheck(checkId, { reason, keepReceipt = null } = {}) {
  const ck = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!ck) return null;
  const r = CHECK_CLOSE_REASONS[reason];
  if (!r) throw new Error('اختار سبب الإغلاق');
  const keep = keepReceipt === null ? r.moneyArrived : !!keepReceipt;
  const before = Math.round(getCustomerBalance(ck.customerId) * 100) / 100;
  const after = keep ? before : Math.round((before + (Number(ck.amount) || 0)) * 100) / 100;
  const noOwnReceipt = keep && !ck.receiptId;
  const deposits = noOwnReceipt ? depositCandidatesFor(ck) : [];
  return { before, after, keepReceipt: keep, label: r.label, open: isCheckOpen(ck), deposits, noOwnReceipt, amount: Number(ck.amount) || 0 };
}

/** يقفل الشيك بالسبب المتسجل ويرجّع الرصيد قبل وبعد */
function closeCheck(checkId, { reason, keepReceipt = null, date = null, note = '', linkReceiptIds = [], recordNewReceipt = false } = {}) {
  const ck = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!ck) throw new Error('الشيك مش موجود');
  const r = CHECK_CLOSE_REASONS[reason];
  if (!r) throw new Error('اختار سبب من التلاتة: اتغطّى بإيداع / اتلغى / مترجع');
  if (!isCheckOpen(ck)) throw new Error(`الشيك ده مش مفتوح (${checkStatusLabel(ck.status)}) — مينفعش يتقفل تاني`);
  const keep = keepReceipt === null ? r.moneyArrived : !!keepReceipt;
  const when = new Date().toISOString();
  const before = Math.round(getCustomerBalance(ck.customerId) * 100) / 100;
  const patch = {
    status: reason, closedReason: reason, closedAt: when,
    closedDate: date || localToday(), closedNote: String(note || '').trim(),
    receiptVoided: !keep, receiptKept: keep,
    closedFrom: ck.status, // الحالة اللي كان عليها قبل الإغلاق — التراجع بيرجّعه عليها
  };
  let moneyNote = '';
  if (ck.receiptId && !keep) {
    const v = withCheckLifecycle(`إغلاق شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.RECEIPTS, ck.receiptId, { voided: true, voidedReason: reason, voidedDate: when, voidedNote: patch.closedNote }));
    if (!v) throw new Error('تعذّر إلغاء سند القبض المرتبط بالشيك — الإغلاق ما اتحفظش');
  } else if (ck.receiptId && keep) {
    const v = withCheckLifecycle(`إغلاق شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.RECEIPTS, ck.receiptId, { settledBy: 'deposit', settledNote: patch.closedNote || 'اتغطّى بإيداع' }));
    if (!v) throw new Error('تعذّر ربط سند القبض بالإيداع — الإغلاق ما اتحفظش');
  } else if (!ck.receiptId && keep) {
    // شيك مستورد أو قديم من غير سند قبض: القرار بيتاخد بالسندات اللي اتختارت أو بسند جديد صريح — مفيش ربط صامت
    const cands = depositCandidatesFor(ck);
    const wantIds = (Array.isArray(linkReceiptIds) ? linkReceiptIds : []).filter(Boolean);
    if (!wantIds.length && !recordNewReceipt && cands.length) {
      throw new Error(`فيه ${cands.length} سند مسجّل للتاجر ممكن يكون غطّى الشيك — اختار السند (أو السندات) اللي غطّاه، أو اختار «سجّل سند جديد»`);
    }
    if (wantIds.length) {
      const picks = wantIds.map((id) => cands.find((c) => c.id === id)).filter(Boolean);
      if (picks.length !== wantIds.length) throw new Error('في سند مختار مش مسجّل للتاجر ده أو مربوط بشيك تاني');
      const sum = Math.round(picks.reduce((t, c) => t + c.amount, 0) * 100) / 100;
      const amt = Number(ck.amount) || 0;
      if (sum + 0.004 < amt) {
        throw new Error(`السندات المختارة مجموعها ${fmtNum(sum, { mode: 'fixed2' })} — ناقص ${fmtNum(amt - sum, { mode: 'fixed2' })} من مبلغ الشيك ${fmtNum(amt, { mode: 'fixed2' })}. اختار سندات تكمّل المبلغ أو اختار «سجّل سند جديد»`);
      }
      const all = getAll(STORAGE_KEYS.RECEIPTS);
      patch.receiptId = picks[0].id;
      patch.linkedExistingReceipt = true;
      patch.linkedReceiptIds = picks.map((c) => c.id);
      patch.linkedReceiptPrev = picks.map((c) => {
        const prev = all.find((r) => r.id === c.id) || {};
        return { id: c.id, settledBy: prev.settledBy || null, settledNote: prev.settledNote || null };
      });
      const linked = withCheckLifecycle(`ربط سندات بإغلاق شيك ${ck.checkNumber || ''}`, () => {
        let allOk = true;
        picks.forEach((c) => { if (!updateRecord(STORAGE_KEYS.RECEIPTS, c.id, { settledBy: 'deposit', settledNote: patch.closedNote || 'اتغطّى بإيداع' })) allOk = false; });
        return allOk;
      });
      if (!linked) throw new Error('تعذّر ربط السندات المختارة بالشيك — الإغلاق ما اتحفظش');
      const named = picks.map((c) => `${c.methodLabel} ${fmtNum(c.amount, { mode: 'fixed2' })} بتاريخ ${c.date}`).join(' + ');
      moneyNote = ` — ربط ${picks.length > 1 ? `${picks.length} سندات مسجّلة` : 'سند مسجّل'}: ${named} (المجموع ${fmtNum(sum, { mode: 'fixed2' })} — مفيش سند جديد)`;
    } else {
      const rc = withCheckLifecycle(`سند تغطية لإغلاق شيك ${ck.checkNumber || ''}`, () => addRecord(STORAGE_KEYS.RECEIPTS, {
      customerId: ck.customerId, amount: Number(ck.amount) || 0, method: 'bank_transfer',
      date: `${patch.closedDate}T12:00:00`, note: `اتغطّى بإيداع — شيك ${ck.checkNumber || '-'}${patch.closedNote ? ' — ' + patch.closedNote : ''}`,
      fromCheckClose: checkId }));
      if (!rc) throw new Error('تعذّر تسجيل سند التغطية — الإغلاق ما اتحفظش');
      patch.receiptId = rc.id;
      moneyNote = ' — سجّل سند تحويل جديد (مفيش إيداع مسجّل للتاجر)';
    }
  }
  const upd = withCheckLifecycle(`إغلاق شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, patch));
  if (!upd) throw new Error('تعذّر حفظ إغلاق الشيك — السندات اتعدّلت قبل الحفظ، فراجع الشيك قبل أي حركة تانية');
  const after = Math.round(getCustomerBalance(ck.customerId) * 100) / 100;
  addRecord(STORAGE_KEYS.AUDIT_LOG, {
    orderId: `check:${checkId}`, action: 'إغلاق شيك', date: when,
    details: `شيك ${ck.checkNumber || '-'} بمبلغ ${ck.amount} — ${r.label}`
      + (patch.closedNote ? ` — ${patch.closedNote}` : '')
      + (keep ? ' — سند القبض فضل (الفلوس وصلت)' : ' — سند القبض اتلغى والمديونية رجعت')
      + moneyNote });
  return { check: upd, before, after, keepReceipt: keep, label: r.label };
}

/** الحالة اللي كان عليها الشيك قبل الإغلاق. الإغلاقات الجديدة بتسجّلها في closedFrom،
 *  والشيكات اللي اتقفلت قبل كده مالهاش closedFrom — فبنستخرجها من آخر حركة في سجل تدقيق الشيك نفسه
 *  (التراجع بيكتب «رجع <الحالة>»)، وإلا نرجع «في الحيازة» زي الأول. */
function previousCheckStatus(ck) {
  if (CHECK_OPEN_STATUSES.includes(ck.closedFrom)) return ck.closedFrom;
  const labelToKey = (txt) => Object.keys(CHECK_STATUS_LABELS).find((k) => CHECK_STATUS_LABELS[k] === txt) || '';
  const log = getAll(STORAGE_KEYS.AUDIT_LOG).filter((a) => a.orderId === ck.id)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (let i = log.length - 1; i >= 0; i--) {
    if (log[i].action !== 'تراجع عن إغلاق شيك') continue;
    // نص التراجع: «... رجع مفتوح (كان: <المقفول>، رجع <الحالة>)» — بناخد آخر «رجع» لأنه هو الحالة اللي رجع عليها
    const hits = [...String(log[i].details || '').matchAll(/رجع\s+([^،)»]+)/g)].map((m) => m[1].trim()).reverse();
    for (const hit of hits) {
      const key = labelToKey(hit);
      if (CHECK_OPEN_STATUSES.includes(key)) return key;
    }
  }
  return 'holding';
}

/** تراجع عن إغلاق اتسجل بالغلط: الشيك يرجع مفتوح وسند القبض يرجع زي ما كان */
function reopenCheck(checkId, { note = '' } = {}) {
  const ck = getAll(STORAGE_KEYS.CHECKS).find((c) => c.id === checkId);
  if (!ck) throw new Error('الشيك مش موجود');
  if (!CHECK_CLOSE_STATUSES.includes(ck.status)) throw new Error('الشيك ده مش مقفول بسبب — التراجع للإغلاقات بالسبب بس');
  const when = new Date().toISOString();
  // السند اللي الإغلاق نفسه عمله (شيك من غير سند اتغطّى بإيداع): مالوش مالك تاني، فبيتشال مع التراجع —
  // وإلا الشيك يرجع مفتوح وسند التحويل يفضل مسجّل، فالمديونية تفضل مشطوبة وشيك حي مالوش دين.
  const ownReceipt = ck.receiptId ? getAll(STORAGE_KEYS.RECEIPTS).find((r) => r.id === ck.receiptId && r.fromCheckClose === checkId) : null;
  // إيداع كان مسجّل قبل الإغلاق واتربط بيه: مايتشالش ولا يتلغي — الشيك بس بيرجع من غيره
  const unlinkExisting = !!ck.linkedExistingReceipt;
  if (unlinkExisting) {
    const prevList = Array.isArray(ck.linkedReceiptPrev) ? ck.linkedReceiptPrev : (ck.linkedReceiptPrev ? [{ id: ck.receiptId, ...ck.linkedReceiptPrev }] : []);
    withCheckLifecycle(`تراجع عن إغلاق شيك ${ck.checkNumber || ''}`, () => {
      let ok = true;
      prevList.forEach((prev) => { if (prev && prev.id && !updateRecord(STORAGE_KEYS.RECEIPTS, prev.id, { settledBy: prev.settledBy || null, settledNote: prev.settledNote || null })) ok = false; });
      if (!ok) throw new Error('تعذّر فك ربط السندات — التراجع ما اتحفظش');
      return ok;
    });
  }
  let receiptNote = '';
  let clearReceiptId = false;
  if (ownReceipt) {
    const removed = withCheckLifecycle(`تراجع عن إغلاق شيك ${ck.checkNumber || ''}`, () => saveAll(STORAGE_KEYS.RECEIPTS, getAll(STORAGE_KEYS.RECEIPTS).filter((r) => r.id !== ownReceipt.id)));
    if (!removed) throw new Error('تعذّر شيل سند التحويل اللي الإغلاق عمله — التراجع ما اتحفظش');
    clearReceiptId = true;
    receiptNote = ` — سند التحويل اللي الإغلاق عمله اتشال (${Number(ownReceipt.amount) || 0})`;
  } else if (ck.receiptId && ck.receiptVoided) {
    const unvoid = withCheckLifecycle(`تراجع عن إغلاق شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.RECEIPTS, ck.receiptId, { voided: false, voidedReason: null, voidedDate: null, voidedNote: null }));
    if (!unvoid) throw new Error('مش هينفع ترجع الإغلاق ده: سند القبض اتلغى في سنة مقفولة، وإرجاعه تعديل على سنة مقفولة — سجّل التصحيح في سنة 2027');
    // سند قبض الشيك بيرجع مسجّل، وسند التغطية (كاش/إيداع) اللي قفل الشيك بيفضل زي ما هو —
    // ده اللي بيخلي الرصيد سالب (رصيد ليه عند التاجر) وده صح، مش خطأ
    receiptNote = ' — سند قبض الشيك رجع مسجّل، وأي سند تغطية (كاش/إيداع) على نفس الفاتورة فضل زي ما هو';
  } else if (unlinkExisting) {
    receiptNote = ' — الإيداع المسجّل اللي غطّى الشيك فضل زي ما هو، والشيك رجع من غير سند';
  } else if (ck.receiptKept) {
    receiptNote = ' — سند قبض الشيك كان فضل مسجّل وقت الإغلاق ومالوش تغيير';
  }
  const backTo = previousCheckStatus(ck);
  const log = Array.isArray(ck.reopenLog) ? ck.reopenLog.slice() : [];
  log.push({ date: when, fromReason: ck.status, note: String(note || '').trim() });
  const upd = withCheckLifecycle(`تراجع عن إغلاق شيك ${ck.checkNumber || ''}`, () => updateRecord(STORAGE_KEYS.CHECKS, checkId, {
    status: backTo, closedReason: null, closedAt: null, closedDate: null, closedNote: null, closedFrom: null,
    receiptVoided: false, receiptKept: false, reopenLog: log, linkedExistingReceipt: false, linkedReceiptPrev: null, linkedReceiptIds: null,
    ...(clearReceiptId || unlinkExisting ? { receiptId: null } : {}) }));
  if (!upd) throw new Error('تعذّر حفظ التراجع عن الإغلاق — الشيك زي ما هو');
  addRecord(STORAGE_KEYS.AUDIT_LOG, {
    orderId: `check:${checkId}`, action: 'تراجع عن إغلاق شيك', date: when,
    details: `شيك ${ck.checkNumber || '-'} رجع مفتوح (كان: ${checkStatusLabel(ck.status)}، رجع ${checkStatusLabel(backTo)})` + (note ? ` — ${note}` : '') + receiptNote });
  return upd;
}

/** الشيكات المستحقة خلال عدد أيام معيّن ولسه في الحيازة أو مودعة ومنتظرة التحصيل */
function getChecksDueSoon(days = 7) {
  const limit = new Date();
  limit.setDate(limit.getDate() + days);
  return getAll(STORAGE_KEYS.CHECKS)
    .filter((c) => ['holding', 'delivered_office', 'deposited_bank'].includes(c.status) && c.dueDate && new Date(c.dueDate) <= limit)
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
}

// ------------------------------------------------------------
// استيراد جماعي (لصق من إكسل): تجار ومنتجات
// ------------------------------------------------------------
function parseRows(text) {
  const rows = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const sep = l.includes('\t') ? '\t' : (l.includes(';') ? ';' : ',');
    return l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
  });
  if (rows.length && /^(الاسم|اسم|name|material|item|كود|code|sku|الوصف|description|product|الصنف)/i.test(rows[0][0])) rows.shift(); // تخطي صف العناوين
  return rows;
}
const toNum = (v) => {
  let s = String(v ?? '').trim();
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  s = s.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٬,\s\u00a0\u202f%]/g, '')
    .replace(/٫/g, '.')
    .replace(/(?:ج\.?م|EGP|LE)/gi, '')
    .replace(/[()]/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return neg && n > 0 ? -n : n;
};

/** الأعمدة: الاسم | الكود | التصنيف | الهاتف | الرصيد الافتتاحي | حد الائتمان | نسبة الخصم % — الاسم بس هو الإجباري.
 *  المكرر (بالكود أو الاسم) بيتخطى، ولو التاجر موجود من غير كود والكود جه دلوقتي بيتضاف له. */
function importCustomers(text) {
  const all = getAll(STORAGE_KEYS.CUSTOMERS);
  const byName = new Map(all.map((c) => [String(c.name).trim().toLowerCase(), c]));
  const byCode = new Map(all.filter((c) => c.code).map((c) => [String(c.code).trim().toLowerCase(), c]));
  const res = { added: 0, skipped: [], coded: 0 };
  parseRows(text).forEach(([name, code, category, phone, opening, limit, discount]) => {
    if (!name) return;
    const found = (code && byCode.get(code.toLowerCase())) || byName.get(name.toLowerCase());
    if (found) {
      if (code && !found.code) { updateRecord(STORAGE_KEYS.CUSTOMERS, found.id, { code }); res.coded++; }
      else res.skipped.push(name);
      return;
    }
    const c = addCustomer({ name, code: code || '', category: category || 'عام', phone: phone || '', openingBalance: toNum(opening), creditLimit: toNum(limit), discountRate: toNum(discount) });
    byName.set(name.toLowerCase(), c); if (code) byCode.set(code.toLowerCase(), c);
    res.added++;
  });
  return res;
}

/** الأعمدة: الاسم | الكود | التصنيف | السعر | الرصيد الافتتاحي | حد الطلب | الوحدة — المكرر (بالكود، أو بالاسم لو مفيش كود) بيتخطى */
/**
 * archivedOnly: وضع آمن لقوايم أسعار قديمة (سنة فاتت مثلاً) — بيحدّث بس المنتجات اللي اتسجلت تلقائياً من الاستيراد التاريخي
 * (الاسم والتصنيف/الفاميلي والوصف والسعر)، وبيشيل عنها علامة "مؤرشف" عشان تفضل بعد أي مسح. كتالوجك الحالي ما بيتلمسش
 * ومفيش إضافة منتجات جديدة، فالأسعار القديمة مستحيل تكتب فوق الجديدة.
 */
/** منتج مؤرشف/متوقف: بيتحسب في التقارير والمبيعات التاريخية بس، ومش بيظهر في قوايم اختيار الفواتير */
function isProductHidden(p) { return !!(p && (p.discontinued || p.historicalImport)); }
function getActiveProducts() { return getAll(STORAGE_KEYS.PRODUCTS).filter((p) => !isProductHidden(p)); }

// ------------------------------------------------------------
// شجرة التصنيف: القسم (بوتاجازات / MDA / SDA) <i class="ic" data-ic="left"></i> الفاميلي. بتتخزن في category بصيغة "قسم | فاميلي"
// (والبوتاجازات وحدها "بوتاجازات") وعلامة Traditional بتفضل علامة جانبية مش مستوى في الشجرة.
// أي مستوى في الشجرة بيشتغل كهدف أو KPI، لأن hasCat بيطابق أي وسم في المسار.
// ------------------------------------------------------------
const DIVISIONS = ['بوتاجازات', 'MDA', 'SDA'];

/** مسار التصنيف كاملاً بدون علامة Traditional، مثال: ['MDA','بيلت إن','مسطح'] */
function productPath(category) {
  const tags = String(category || '').split('|').map((x) => x.trim()).filter((x) => x && x !== 'Traditional');
  return tags.length ? tags : ['بدون تصنيف'];
}
function productDivision(category) { return productPath(category)[0]; }
/** المسار بعد القسم، مثال: "بيلت إن > مسطح" (فاضي للبوتاجازات) */
function productSubPath(category) { return productPath(category).slice(1).join(' > '); }
function isTraditional(category) { return String(category || '').split('|').map((x) => x.trim()).includes('Traditional'); }

/** القسم صالح لو من الأقسام المعتمدة (غير كده المنتج "غير مصنف" ومحتاج إعادة تصنيف) */
function isClassified(p) { return DIVISIONS.includes(productDivision(p.category)); }

/** بيبني category من القسم ومسار فرعي (نص بفواصل > أو › أو مصفوفة) */
function buildCategory(division, subPath, traditional) {
  const subs = (Array.isArray(subPath) ? subPath : String(subPath || '').split(/[>›]/)).map((x) => String(x).trim()).filter(Boolean);
  const parts = [division, ...subs.filter((x, i) => !(i === 0 && x === division))];
  if (traditional) parts.push('Traditional');
  return parts.join(' | ');
}

function setProductClassification(productId, division, subPath) {
  const p = getAll(STORAGE_KEYS.PRODUCTS).find((x) => x.id === productId);
  if (!p) return false;
  updateRecord(STORAGE_KEYS.PRODUCTS, productId, { category: buildCategory(division, subPath, isTraditional(p.category)) });
  return true;
}

/** تصنيف جماعي. الأعمدة: الكود | القسم | الفاميلي أو المسار (مثلاً: بيلت إن > مسطح). المطابقة بالكود وبتشمل المؤرشف */
function importClassification(text) {
  const bySku = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const res = { updated: 0, notFound: [], badDivision: [] };
  parseRows(text).forEach(([code, division, family]) => {
    if (!code || ['كود', 'code', 'sku'].includes(code.trim().toLowerCase())) return;
    const p = bySku.get(code.trim().toLowerCase());
    if (!p) { res.notFound.push(code); return; }
    const div = DIVISIONS.find((d) => d.toLowerCase() === String(division || '').trim().toLowerCase());
    if (!div) { res.badDivision.push(`${code} (${division || 'فاضي'})`); return; }
    setProductClassification(p.id, div, family);
    res.updated++;
  });
  return res;
}

/** المسار المقترح لمنتج: من تصنيفه الحالي لو معروف، وإلا من وصفه/اسمه. null لو مش قادر يحدد */
function suggestClassification(p) {
  const tags = productPath(p.category);
  const text = `${p.name || ''} ${p.description || ''}`.toLowerCase();
  const hasFridge = /ثلاجة|fridge|refrigerator/.test(text), hasFreezer = /فريزر|freezer/.test(text);
  if (DIVISIONS.includes(tags[0])) {
    if (tags[0] === 'بوتاجازات') return ['بوتاجازات'];
    if (tags[0] === 'SDA') return tags;
    if (tags[0] === 'MDA') {
      if (tags.includes('بيلت إن') || tags.includes('ديب فريزر')) return tags;
      const last = tags[tags.length - 1];
      if (last === 'ثلاجات') return hasFreezer && !hasFridge ? ['MDA', 'ديب فريزر'] : ['MDA', 'ثلاجات'];
      if (last === 'مواقد') return ['MDA', 'بيلت إن', 'مسطح'];
      if (last === 'أفران') return ['MDA', 'بيلت إن', 'فرن'];
      return tags;
    }
  }
  const rules = [
    [/microwave|ميكرو/, ['SDA', 'تحضير الطعام']],
    [/dishwasher|غسالة اطباق|غسالة أطباق/, ['MDA', 'غسالات أطباق']],
    [/washing machine|frontloader|غسالة/, ['MDA', 'غسالات ملابس']],
    [/chimney|hood|شفاط/, ['MDA', 'شفاطات']],
    [/gas range|range cooker|cooker|بوتاجاز/, ['بوتاجازات']],
    [/hob|cooktop|مسطح|موقد|مواقد/, ['MDA', 'بيلت إن', 'مسطح']],
    [/oven|فرن/, ['MDA', 'بيلت إن', 'فرن']],
    [/fridge|refrigerator|ثلاجة/, ['MDA', 'ثلاجات']],
    [/freezer|فريزر/, ['MDA', 'ديب فريزر']],
    [/vacuum|مكنسة/, ['SDA', 'مكانس']],
    [/coffee|kettle|juicer|قهوة|غلاية|عصارة/, ['SDA', 'مشروبات']],
    [/blender|mixer|mincer|processor|kitchen machine|grinder|مفرمة|خلاط|عجان/, ['SDA', 'تحضير الطعام']],
  ];
  const hit = rules.find(([re]) => re.test(text));
  return hit ? hit[1] : null;
}

/** إعادة تصنيف تلقائي لكل المنتجات (نشطة ومؤرشفة) حسب الشجرة. اللي مش قادر يحدده بيرجع في unresolved للتصنيف اليدوي */
function applyAutoClassification() {
  const res = { changed: 0, unchanged: 0, unresolved: [] };
  getAll(STORAGE_KEYS.PRODUCTS).forEach((p) => {
    const path = suggestClassification(p);
    if (!path) { res.unresolved.push(p.sku || p.name); return; }
    const category = buildCategory(path[0], path.slice(1), isTraditional(p.category));
    if (category === p.category) { res.unchanged++; return; }
    updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { category });
    res.changed++;
  });
  return res;
}

/** شجرة التصنيف متداخلة بأي عمق: [{name, count, children:[...], products:[...]}] (النشطة بس افتراضياً) */
function getCategoryTree({ includeHidden = false } = {}) {
  const root = new Map();
  getAll(STORAGE_KEYS.PRODUCTS).filter((p) => includeHidden || !isProductHidden(p)).forEach((p) => {
    let level = root, node = null;
    productPath(p.category).forEach((tag) => {
      if (!level.has(tag)) level.set(tag, { name: tag, count: 0, products: [], kids: new Map() });
      node = level.get(tag); node.count++; level = node.kids;
    });
    node.products.push(p);
  });
  const order = (d) => { const i = DIVISIONS.indexOf(d); return i === -1 ? 99 : i; };
  const toArr = (m, top) => [...m.values()]
    .sort((a, b) => (top ? order(a.name) - order(b.name) : 0) || a.name.localeCompare(b.name, 'ar'))
    .map((n) => ({ name: n.name, count: n.count, products: n.products, children: toArr(n.kids, false) }));
  return toArr(root, true);
}

/**
 * مسح قايمة الأسعار الحالية: المنتج اللي اتباع في أي فاتورة بيتأرشف (يتشال من الفواتير الجديدة ويفضل للتحليل بس)،
 * واللي عمره ما اتباع بيتمسح نهائياً. بعدها حمّل القايمة الجديدة، وأي كود مطابق بيرجع نشط بالاسم والسعر الجديد.
 */
function archiveOrDeleteCatalog() {
  const res = { archived: 0, deleted: 0 };
  getAll(STORAGE_KEYS.PRODUCTS).forEach((p) => {
    if (isProductUsed(p.id)) {
      if (!p.discontinued) { updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { discontinued: true }); res.archived++; }
    } else {
      deleteRecord(STORAGE_KEYS.PRODUCTS, p.id); res.deleted++;
    }
  });
  return res;
}

/**
 * مزامنة الكتالوج مع قايمة الأسعار الحالية: أي منتج (له كود) مش موجود في القايمة بيتأرشف (يختفي من الفواتير ويفضل في التحليل)،
 * واللي موجود فيها بيرجع نشط. refresh=true بيحدّث كمان الاسم والتصنيف والسعر من نفس القايمة (بيصلّح أي تغيير جه بالغلط من قايمة قديمة).
 * المنتجات من غير كود ما بتتلمسش.
 */
function syncCatalogToList(text, { refresh = true } = {}) {
  const res = { updated: 0, added: 0, hidden: 0, restored: 0, untouchedNoSku: 0, inListCount: 0 };
  const rows = parseRows(text).filter(([name]) => name);
  const inList = new Set(rows.map((r) => (r[1] || '').trim().toLowerCase()).filter(Boolean));
  res.inListCount = inList.size;
  if (refresh) { const r = importProducts(text, { update: true }); res.updated = r.updated; res.added = r.added; }
  getAll(STORAGE_KEYS.PRODUCTS).forEach((p) => {
    if (!p.sku) { res.untouchedNoSku++; return; }
    const listed = inList.has(p.sku.trim().toLowerCase());
    if (listed && (p.discontinued || p.historicalImport)) { updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { discontinued: false, historicalImport: false }); res.restored++; }
    else if (!listed && !p.discontinued) { updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { discontinued: true }); res.hidden++; }
  });
  return res;
}

function importProducts(text, { update = false, archivedOnly = false } = {}) {
  const map = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [(p.sku || p.name).trim().toLowerCase(), p]));
  const touched = new Set();
  const res = { added: 0, skipped: [], updated: 0, priceChanges: [], withOffer: [], missing: [], skippedCurrent: 0, notInSystem: 0, namedArchived: [] };
  parseRows(text).forEach(([name, sku, category, price, opening, reorder, unit, description]) => {
    if (!name) return;
    const k = (sku || name).trim().toLowerCase();
    const old = map.get(k);
    if (archivedOnly) {
      if (!old) { res.notInSystem++; return; }
      if (!old.historicalImport) { res.skippedCurrent++; return; }
      const priceGiven = String(price ?? '').trim() !== '';
      updateRecord(STORAGE_KEYS.PRODUCTS, old.id, { name, category: category || old.category, basePrice: priceGiven ? toNum(price) : old.basePrice, description: description || old.description, historicalImport: false, discontinued: true });
      touched.add(k); res.updated++; res.namedArchived.push(old.sku || name);
      return;
    }
    if (old) {
      const wasHidden = isProductHidden(old); // لو القايمة دي هي الحالية، المنتج المؤرشف بيرجع نشط بدل ما يتخطى
      if (!update && !wasHidden) { res.skipped.push(sku || name); return; }
      if (wasHidden) res.reactivated = (res.reactivated || 0) + 1;
      touched.add(k);
      // خانة السعر فاضية = سيب السعر القديم زي ما هو، متصفّرهوش
      const priceGiven = String(price ?? '').trim() !== '';
      const newPrice = priceGiven ? toNum(price) : old.basePrice;
      if (priceGiven && newPrice !== old.basePrice) res.priceChanges.push({ sku: old.sku || old.name, from: old.basePrice, to: newPrice });
      updateRecord(STORAGE_KEYS.PRODUCTS, old.id, { name, category: category || old.category, basePrice: newPrice, description: description || old.description, discontinued: false, historicalImport: false });
      if (old.offerPrice !== null && old.offerPrice !== undefined) res.withOffer.push(old.sku || old.name);
      res.updated++;
      return;
    }
    const p = addProduct({ name, sku: sku || '', category: category || '', basePrice: toNum(price), openingStock: toNum(opening), reorderLevel: toNum(reorder), unit: unit || 'قطعة', description: description || '' });
    map.set(k, p); touched.add(k); res.added++;
  });
  if (update && !archivedOnly) res.missing = [...map.entries()].filter(([k]) => !touched.has(k)).map(([, p]) => p.sku || p.name);
  return res;
}

// ------------------------------------------------------------
// مندوبو المبيعات (Sales Reps)
// ------------------------------------------------------------

// ------------------------------------------------------------
// الأهداف والعمولات (Targets & Commissions)
// ------------------------------------------------------------

// ------------------------------------------------------------
// التارجت الشهري الخاص بيك (KPIs متغيّرة كل شهر بأوزان مختلفة)
// ------------------------------------------------------------
/**
 * ده تارجتك إنت الشخصي (مش تارجت لكل ديلر). كل شهر بتحدد مجموعة
 * KPIs مختلفة، كل واحد بنسبة وزن مختلفة من الإجمالي (لازم يجمعوا
 * 100% تقريباً بس النظام مايجبركش على كده - المسؤولية عليك).
 *
 * metricType بيحدد إزاي "المحقق" بيتحسب تلقائياً من الفواتير الحقيقية:
 * - 'total_value'     : إجمالي قيمة كل الفواتير في الفترة
 * - 'category_value'  : إجمالي قيمة الأصناف من تصنيف معيّن (زي MDA)
 * - 'category_count'  : إجمالي عدد القطع من تصنيف معيّن (زي بوتاجازات)
 * - 'active_dealers'  : عدد العملاء اللي وصلتهم طلبية واحدة (Delivered) على الأقل
 *
 * vatRate (لأنواع القيمة بس، افتراضي 14): بيتخصم كاستخراج ضريبة حقيقي
 * (المحقق ÷ (1 + vatRate/100))، على اعتبار إن سعر اللست شامل الضريبة جواه.
 * سيبه 0 لو مش عايز أي استخراج ضريبة لهذا الـ KPI.
 * deductionPercent (اختياري، لأنواع القيمة بس، بيتطبق بعد الضريبة): خصم إضافي
 * بسيط بالنسبة المئوية فوق الصافي (زي خصم ترويجي أو تحفظي إضافي، مش ضريبة).
 * onlyDelivered (اختياري): يحسب بس من الطلبيات اللي حالتها Delivered.
 */
function addKpi({ period, name, metricType, category = null, weight, targetValue, deductionPercent = 0, onlyDelivered = false, minFamilies = 4, vatRate = VAT_PCT, manualPercent = null }) {
  return addRecord(STORAGE_KEYS.KPIS, { period, name, metricType, category, weight, targetValue, deductionPercent, onlyDelivered, minFamilies: Math.max(Math.floor(Number(minFamilies)) || 4, 1), vatRate: Number(vatRate) || 0, manualPercent });
}

/** التصنيف ممكن يكون أكتر من وسم بينهم | مثلاً: MDA | بوتاجازات — الـ KPI بيطابق أي وسم منهم */
function hasCat(cat, k) { return String(cat || '').split('|').map((x) => x.trim()).includes(String(k || '').trim()); }

/** أدق تصنيف فرعي (الفاميلي) من سلسلة التصنيف، مع تجاهل علامة "Traditional" */
function productFamily(category) {
  const parts = String(category || '').split('|').map((x) => x.trim()).filter((x) => x && x !== 'Traditional');
  return parts.length ? parts[parts.length - 1] : 'بدون تصنيف';
}

// ------------------------------------------------------------
// تحليل البيانات: فاميلي / منتج / عميل / نظرة عامة، شهري/ربعي/سنوي/إجمالي،
// مع اتجاه زمني ومقارنة بنفس الفترة في السنة اللي فاتت، وتنبيهات ذكية.
// كل الحسابات المالية بترجع صافي بعد استخراج الضريبة (القيمة ÷ (1+vatRate/100)).
// ------------------------------------------------------------

/** كل الفاميلي المميزة الموجودة في الكتالوج الحالي، مرتبة أبجدياً */
function getFamilies() {
  const fams = new Set(getAll(STORAGE_KEYS.PRODUCTS).map((p) => getModelFamily(p.sku, p.category)));
  return [...fams].sort((a, b) => a.localeCompare(b, 'ar'));
}

/** تسمية عرض مفهومة للمفتاح */
function periodLabel(key, granularity) {
  if (!key) return '-';
  if (granularity === 'month') {
    const [y, m] = key.split('-');
    const names = ['', ...MONTHS];
    return `${names[Number(m)]} ${y}`;
  }
  return key; // quarter/year/all أسمائهم واضحة زي ما هي
}

/**
 * بيحوّل كل الطلبيات (الحالية + المؤرشفة + التاريخية) لقايمة "أسطر" مسطّحة،
 * كل سطر فيه صنف واحد من طلبية، بالفاميلي والعميل والتاريخ وصافي القيمة بعد الضريبة.
 * أساس كل حسابات التحليل.
 */
function getAnalyticsLines(vatRate = VAT_PCT) {
  const basis = getAnalyticsDateBasis() === 'delivery' ? 'delivery' : 'order';
  return getSalesLines({ basis, includeReturns: true, vatRate }).map((l) => ({
    date: l.date, customerId: l.customerId, customerName: l.customer,
    productId: l.productId, productName: l.productName, family: l.family,
    qty: l.kind === 'return' ? -l.qty : l.qty,
    value: l.kind === 'return' ? -l.net : l.net }));
}

/**
 * مسح كل البيانات التاريخية المستوردة (أوردرات + حركات كشف + منتجات اتسجلت تلقائياً)
 * عشان تقدر تعيد الاستيراد من جديد لو محتاج ترجع لسنين أكتر ورا أو تصحّح حاجة.
 * الفواتير والبيانات اللي دخلتها إنت بنفسك يدوياً مش بتتأثر خالص.
 * الرصيد الافتتاحي بيترجع صفر للعملاء اللي كان متحط لهم من الاستيراد (اللي ليهم openingBalanceDate).
 */
function clearHistoricalImports() {
  const ordersBefore = getAll(STORAGE_KEYS.SALES_ORDERS);
  const remainingOrders = ordersBefore.filter((o) => !o.historicalImport);
  const removedOrders = ordersBefore.length - remainingOrders.length;
  saveAll(STORAGE_KEYS.SALES_ORDERS, remainingOrders);

  const adjBefore = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS);
  const remainingAdj = adjBefore.filter((a) => !a.historicalImport);
  const removedAdj = adjBefore.length - remainingAdj.length;
  saveAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS, remainingAdj);

  const prodBefore = getAll(STORAGE_KEYS.PRODUCTS);
  const remainingProd = prodBefore.filter((p) => !p.historicalImport);
  const removedProd = prodBefore.length - remainingProd.length;
  saveAll(STORAGE_KEYS.PRODUCTS, remainingProd);

  let resetBalances = 0;
  getAll(STORAGE_KEYS.CUSTOMERS).forEach((c) => {
    if (c.openingBalanceDate) { updateRecord(STORAGE_KEYS.CUSTOMERS, c.id, { openingBalance: 0, openingBalanceDate: null }); resetBalances++; }
  });

  return { removedOrders, removedAdj, removedProd, resetBalances };
}


// ------------------------------------------------------------
// التارجت الشهري: المحقق بيتحسب من المسلَّم فعلياً (Delivered) وبتاريخ التسليم
// ------------------------------------------------------------
function getSetting(name, fallback) {
  const st = getAll(STORAGE_KEYS.SETTINGS);
  return st && !Array.isArray(st) && name in st ? st[name] : fallback;
}
function setSetting(name, value) {
  const st = getAll(STORAGE_KEYS.SETTINGS);
  const obj = st && !Array.isArray(st) ? st : {};
  obj[name] = value;
  saveAll(STORAGE_KEYS.SETTINGS, obj);
}

/** أساس تاريخ تحليل المبيعات: 'delivery' (تاريخ التسليم، الافتراضي) أو 'order' (تاريخ الطلب) */
/** نطاق مخصص للتحليل: from/to (مدة حالية مخصصة) + مقارنة بسنة تانية (cmpYear) أو بمدة مخصصة (cmpFrom/cmpTo) */
let ANALYTICS_RANGE = {};
function setAnalyticsRange(o) { ANALYTICS_RANGE = o || {}; }
function getAnalyticsDateBasis() { return getSetting('analyticsDateBasis', 'delivery') === 'order' ? 'order' : 'delivery'; }
function setAnalyticsDateBasis(v) { setSetting('analyticsDateBasis', v === 'order' ? 'order' : 'delivery'); }

/** فاميلي الـ White Space: كل فاميلي ليها اسم وقايمة وسوم (من شجرة التصنيف) بتتحسب عليها. تتعدّل من صفحة الأهداف */
const DEFAULT_WHITESPACE_GROUPS = [
  { name: 'بوتاجازات', tags: ['بوتاجازات'] },
  { name: 'غسالات أطباق', tags: ['غسالات أطباق'] },
  { name: 'غسالات ملابس', tags: ['غسالات ملابس'] },
  { name: 'ثلاجات', tags: ['ثلاجات', 'ديب فريزر'] },
  { name: 'بيلت إن', tags: ['بيلت إن', 'شفاطات'] },
  { name: 'SDA', tags: ['SDA'] },
];
function getWhiteSpaceGroups() { return getSetting('whiteSpaceGroups', DEFAULT_WHITESPACE_GROUPS); }
function setWhiteSpaceGroups(groups) { setSetting('whiteSpaceGroups', groups); }
/** حد أقصى 100% للإنجاز في حساب السكور (افتراضي مُلغى: الإنجاز بيعدّي 100% عادي) */
function getTargetCap() { return getSetting('targetCap100', false); }
function setTargetCap(v) { setSetting('targetCap100', !!v); }

/**
 * الكود والوصف المعروضين لمنتج في الفواتير (نسخة العميل / إكسيل / تفاصيل الأصناف).
 * الوصف = اللي بعد "كود — " في اسم المنتج (عربي لو موجود وإلا إنجليزي Type + Description + Size زي ما اتستورد)،
 * ولو الاسم مفيهوش فاصل بنرجع لحقل الوصف (إلا الملاحظة التلقائية بتاعة الاستيراد التاريخي).
 */
function productCodeAndDesc(p) {
  const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!p) return { code: '', desc: '' };
  const name = clean(p.name), sku = clean(p.sku);
  const sepAt = name.indexOf(' — ');
  let code = sku, desc = name;
  if (sepAt > -1) { code = sku || name.slice(0, sepAt); desc = name.slice(sepAt + 3); }
  else if (sku && name.toLowerCase().startsWith(sku.toLowerCase())) desc = clean(name.slice(sku.length).replace(/^[\s—–-]+/, ''));
  const d = clean(p.description);
  if ((!desc || desc.toLowerCase() === sku.toLowerCase()) && d && !/نشأ تلقائياً/.test(d)) desc = d;
  return { code, desc: desc || name };
}

/** كل أسطر المبيعات المسلَّمة فعلياً (الصنف حالته Delivered) بتاريخ تسليمها، وقيمتها بعد خصم الطلبية (شاملة الضريبة) */
/** صنف اتباع بسعر عرض: سعر البيع أقل من سعر اللست وقت البيع (نفس منطق بادج "عرض") */
function isPromoItem(it) { return !!(it && it.listPriceAtSale && it.listPriceAtSale > it.unitPrice + 0.01); }

/** كاش لنتيجة حساب تقيل: بيتجدد لوحده لو أي جدول من اللي بيعتمد عليهم اتغيّر. النتيجة بترجع نسخة سطحية والعناصر ما بتتعدّلش في مكانها */
const _derived = new Map();
function memoRaw(name, keys, fn) {
  const raws = keys.map((k) => localStorage.getItem(k)), c = _derived.get(name);
  if (c && c.raws.every((r, i) => r === raws[i])) return c.val.slice();
  const val = fn();
  _derived.set(name, { raws, val });
  return val.slice();
}


// ------------------------------------------------------------
// محرك المبيعات الوحيد — كل صفحة وكل تقرير بيجمّع فوق الأسطر دي، مفيش حساب تاني في أي مكان.
// basis: 'delivery' = تاريخ تسليم الصنف (الأصناف المسلَّمة بس) · 'order' = تاريخ الأوردر (كل الأصناف)
// المرتجعات بتترجّع كسطر kind='return' بكمية وقيمة موجبة، وكل مستهو بيخصمها بنفسه.
// ------------------------------------------------------------
function getSalesLines({ basis = 'delivery', includeReturns = true, vatRate = VAT_PCT } = {}) {
  const div = 1 + (Number(vatRate) || 0) / 100;
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  const orders = getReportOrders();
  const oMap = new Map(orders.map((o) => [o.id, o]));
  const delivered = new Set(); // orderId|productId — اللي اتسلّم فعلاً في الأوردر
  orders.forEach((o) => o.items.forEach((it) => { if (it.status === 'delivered') delivered.add(`${o.id}|${it.productId}`); }));
  const line = (o, it, p, c, extra) => {
    const f = 1 - (o.discountRate || 0) / 100;
    const gross = (Number(extra && extra.gross != null ? extra.gross : it.qty * it.unitPrice) || 0) * (extra && extra.noDiscount ? 1 : f);
    return {
      orderId: o.id, customerId: o.customerId, repId: o.repId || null,
      customer: c ? c.name : '(محذوف)', code: c ? c.code || '' : '',
      productId: p ? p.id : it.productId, sku: p ? p.sku || '' : '', productName: p ? p.name : '(منتج محذوف)',
      category: p ? p.category || '' : '', division: p ? productDivision(p.category) : 'بدون تصنيف',
      family: p ? getModelFamily(o.code || p.sku, p.category) : 'بدون تصنيف',
      invoiceNo: o.invoiceNo || '', orderNumber: o.orderNumber || '', orderStatus: o.status || '',
      qty: Number(it.qty) || 0, gross, net: gross / div, date: '', kind: 'sale',
      itemStatus: it.status || 'unconfirmed', historical: false, promo: false, deferred: !!o.deferred };
  };
  const retsByOrder = new Map();
  if (includeReturns) validReturns().forEach((r) => { const a = retsByOrder.get(r.orderId) || []; a.push(r); retsByOrder.set(r.orderId, a); });
  const lines = [];
  orders.forEach((o) => {
    const c = cMap.get(o.customerId), f = 1 - (o.discountRate || 0) / 100;
    o.items.forEach((it) => {
      const isDel = it.status === 'delivered';
      if (basis === 'delivery' && !isDel) return;
      const p = pMap.get(it.productId);
      const l = line(o, it, p, c);
      const rawDay = basis === 'delivery' ? (it.deliveredAt || o.deliveredAt || o.date) : o.date;
      l.date = localDay(isRealDay(String(rawDay || '').trim()) ? rawDay : o.date); // تاريخ تسليم مستحيل قديم بيرجع لتاريخ الطلبية
      l.historical = !!o.historicalImport && (!it.deliveredAt || !!it.deliveredProxy);
      l.promo = isPromoItem(it);
      lines.push(l);
    });
    if (!includeReturns) return;
    const rets = retsByOrder.get(o.id) || [];
    rets.forEach((r) => r.items.forEach((ri) => {
      // في أساس التسليم: المرتجع بيتحسب للأصناف اللي اتسلّمت بس. في أساس الأوردر: كل المرتجعات.
      if (basis === 'delivery' && !delivered.has(`${o.id}|${ri.productId}`)) return;
      const p = pMap.get(ri.productId);
      // سطر المرتجع بياخد نفس علامة العرض من السطر اللي بيرجّعه: من غيره كان
      // مرتجع سطر عرض بيتخصم من المبيعات ومايتخصمش من البرومو، فيطلع البرومو أعلى من الحقيقة.
      const srcLine = (() => {
        const idx = Number(ri.idx);
        if (Number.isInteger(idx) && idx >= 0 && o.items[idx] && o.items[idx].productId === ri.productId) return o.items[idx];
        const same = o.items.filter((x) => x.productId === ri.productId);
        if (!same.length) return null;
        const del = same.filter((x) => x.status === 'delivered');
        return (del.length ? del : same)[0];
      })();
      const v = ri.qty * (ri.unitPrice || 0);
      lines.push({
        orderId: o.id, customerId: o.customerId, repId: o.repId || null,
        customer: c ? c.name : '(محذوف)', code: c ? c.code || '' : '',
        productId: ri.productId, sku: p ? p.sku || '' : '', productName: p ? p.name : '(منتج محذوف)',
        category: p ? p.category || '' : '', division: p ? productDivision(p.category) : 'بدون تصنيف',
        family: p ? getModelFamily(o.code || p.sku, p.category) : 'بدون تصنيف',
        invoiceNo: o.invoiceNo || '', orderNumber: o.orderNumber || '', orderStatus: o.status || '',
        qty: Number(ri.qty) || 0, gross: v, net: v / div, date: localDay(r.date), kind: 'return',
        itemStatus: 'returned', historical: false, promo: isPromoItem(srcLine), deferred: false });
    }));
  });
  return lines;
}

function getDeliveredLines() { return memoRaw('deliveredLines', [STORAGE_KEYS.SALES_ORDERS, STORAGE_KEYS.PRODUCTS], _deliveredLines); }
function _deliveredLines() {
  return getSalesLines({ basis: 'delivery', includeReturns: false, vatRate: 0 }).map((l) => ({ // القيمة قبل الضريبة
    orderId: l.orderId, customerId: l.customerId, repId: l.repId, productId: l.productId,
    productName: l.productName, category: l.category, qty: l.qty, value: l.gross,
    date: l.date, historical: l.historical, promo: l.promo }));
}

/** المرتجعات المرتبطة بأصناف مسلَّمة فعلاً، بتاريخ المرتجع */
function getDeliveredReturns() { return memoRaw('deliveredReturns', [STORAGE_KEYS.SALES_ORDERS, STORAGE_KEYS.RETURNS, STORAGE_KEYS.PRODUCTS], _deliveredReturns); }
function _deliveredReturns() {
  return getSalesLines({ basis: 'delivery', includeReturns: true, vatRate: 0 }).filter((l) => l.kind === 'return').map((l) => ({ // القيمة قبل الضريبة
    orderId: l.orderId, customerId: l.customerId, repId: l.repId, productId: l.productId,
    category: l.category, qty: l.qty, value: l.gross, date: l.date, promo: l.promo }));
}

function getKpiDetailsFor(kpi) {
  if (!kpi || kpi.metricType === 'manual_percent') return null;
  if (kpi.metricType === 'white_space_dealers') return { kind: 'whitespace', rows: getWhiteSpaceDetail(kpi) };
  const customers = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name]));
  const prodNames = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p.name]));
  const scoped = (x) => (kpi.metricType === 'promo_value' ? !!x.promo : kpi.metricType === 'nonpromo_value' ? !x.promo : kpiCatMatch(kpi, x.category));
  const lines = getDeliveredLines().filter((l) => inPeriod(l.date, kpi.period) && scoped(l));
  // نفس اللي بيحسبه computeKpiAchieved: المرتجعات بتتخصم من التفاصيل كمان،
  // وإلا الجدول اللي بيفتحه يتأكد من رقم الكارت بيوريه رقم تاني.
  const rets = getDeliveredReturns().filter((r) => inPeriod(r.date, kpi.period) && scoped(r));
  const vatDiv = 1 + (kpi.vatRate || 0) / 100;
  const agg = (keyFn, nameFn) => {
    const m = new Map();
    const add = (l, sign) => { const k = keyFn(l); const a = m.get(k) || { name: nameFn(l), value: 0, qty: 0 }; a.value += sign * l.value / vatDiv; a.qty += sign * l.qty; m.set(k, a); };
    lines.forEach((l) => add(l, 1));
    rets.forEach((l) => add(l, -1));
    return [...m.values()]
      .filter((a) => Math.abs(a.qty) > 1e-9 || Math.abs(a.value) > 0.004)
      .map((a) => ({ ...a, value: Math.round(a.value * 100) / 100 }))
      .sort((a, b) => (kpi.metricType === 'category_count' ? b.qty - a.qty : b.value - a.value));
  };
  return { kind: 'lines', byCustomer: agg((l) => l.customerId, (l) => customers.get(l.customerId) || '(محذوف)'), byProduct: agg((l) => l.productId, (l) => l.productName || prodNames.get(l.productId) || '(منتج محذوف)') };
}

/** إجمالي القيمة المسلَّمة صافي بعد الضريبة في شهر معيّن (للشريط العلوي) */
/** توزيع الشهر على حالات الأصناف — للعرض التراكمي في «تارجت الشهر».
 *  الحالات متبادلة (كل سطر له حالة واحدة بس): Unconfirmed → Confirmed → Release → Delivered.
 *  - المسلَّم بيتحسب بتاريخ التسليم (نفس قاعدة التارجت)، والمرتجعات بتتخصم منه.
 *  - التلاتة التانية (مش مسلَّمة) مالهاش تاريخ تسليم، فبتتحسب بتاريخ الطلبية.
 *  - القيم صافي بعد استخراج الضريبة، زي باقي الشاشة.
 *  - النسبة من هدف الشهر (مجموع أهداف مؤشرات القيمة)، وبتتقصّ عند السقف 150% للحساب والعرض،
 *    والرقم الخام (قبل القص) بيرجع في rawPct عشان يبان لو تعدى السقف فعلاً. */
const PCT_CAP = 150; // قاعدة إسلام: مفيش حاجة بتتحسب أكتر من 150%
const FUNNEL_PCT_CAP = PCT_CAP;
function getMonthStatusFunnel(period, { vatRate = VAT_PCT, cap = FUNNEL_PCT_CAP } = {}) {
  const inMonth = (d) => String(d || '').slice(0, 7) === String(period || '');
  const sum = (arr) => arr.reduce((t, l) => t + (l.kind === 'return' ? -l.net : l.net), 0);
  const qty = (arr) => arr.reduce((t, l) => t + (l.kind === 'return' ? -l.qty : l.qty), 0);
  const delLines = getSalesLines({ basis: 'delivery', includeReturns: true, vatRate }).filter((l) => inMonth(l.date));
  const ordLines = getSalesLines({ basis: 'order', includeReturns: false, vatRate }).filter((l) => inMonth(l.date));
  const byStatus = (st) => ordLines.filter((l) => l.itemStatus === st);
  const parts = {
    unconfirmed: sum(byStatus('unconfirmed')),
    confirmed: sum(byStatus('confirmed')),
    release: sum(byStatus('release')),
    delivered: sum(delLines),
  };
  const counts = {
    unconfirmed: qty(byStatus('unconfirmed')),
    confirmed: qty(byStatus('confirmed')),
    release: qty(byStatus('release')),
    delivered: qty(delLines),
  };
  // هدف الشهر للقيمة: لو فيه مؤشر «إجمالي القيمة» بناخده لوحده (هو إجمالي الشهر)،
  // وإلا بنجمع مؤشرات الفئات. الجمع بين الاتنين كان بيعدّ الهدف مرتين والنسبة تطلع أقل من الحقيقة.
  const allKpis = getAll(STORAGE_KEYS.KPIS).filter((k) => k && k.period === period);
  const totalKpis = allKpis.filter((k) => k.metricType === 'total_value');
  const valueKpis = totalKpis.length ? totalKpis : allKpis.filter((k) => k.metricType === 'category_value');
  const target = valueKpis.reduce((t, k) => t + (Number(k.targetValue) || 0), 0);
  const measured = (value, count) => {
    const raw = target > 0 ? (value / target) * 100 : null;
    return { value, qty: count, rawPct: raw, pct: raw === null ? null : Math.min(raw, cap), capped: raw !== null && raw > cap };
  };
  const rows = [
    { key: 'unconfirmed', label: 'إنكونفيرمد', ...measured(parts.unconfirmed, counts.unconfirmed) },
    { key: 'confirmed', label: 'كونفيرمد', ...measured(parts.confirmed, counts.confirmed) },
    { key: 'release', label: 'ريليزد', ...measured(parts.release, counts.release) },
    { key: 'delivered', label: 'مسلَّم', ...measured(parts.delivered, counts.delivered) },
  ];
  // إجمالي أي مجموعة حالات (المعلَّم عليها في الشاشة) — نفس دالة السقف والنسبة، مصدر واحد للحساب
  const totalOfStatuses = (keys) => {
    const want = Array.isArray(keys) ? keys : rows.map((r) => r.key);
    const picked = rows.filter((r) => want.includes(r.key));
    return measured(picked.reduce((t, r) => t + r.value, 0), picked.reduce((t, r) => t + r.qty, 0));
  };
  const allValue = parts.unconfirmed + parts.confirmed + parts.release + parts.delivered;
  const allQty = counts.unconfirmed + counts.confirmed + counts.release + counts.delivered;
  // قاعدة إسلام: كل مؤشر بيتقاس على تارجته هو، ومساهمته في الإجمالي = وزنه × نسبة تحقيقه.
  // السكور الموزون بيتحسب من نفس دالة السكور الشهرية، وبيتعرض جنب الكارت للمقارنة.
  let score = null;
  try { const sc = getMonthlyScorecard(period); score = { overall: sc.overallScore, weight: sc.totalWeight, normalized: sc.overallScoreNormalized, label: sc.scoreLabel }; } catch (e) { score = null; }
  return {
    period, target, cap, scoreCap: getTargetCap() ? 100 : PCT_CAP, targetSource: valueKpis.map((k) => k.name), score,
    parts, counts, rows, totalOfStatuses,
    total: { label: 'الإجمالي', ...measured(allValue, allQty) },
  };
}

function getPeriodTotalValue(period, vatRate = VAT_PCT) {
  return Math.round(computeKpiAchieved({ period, metricType: 'total_value', vatRate }) * 100) / 100;
}

// ------------------------------------------------------------
// تحليل المبيعات (Sales Analysis) — المرحلة 1: KPIs + نمو + تحليل زمني + فلاتر حقيقية
// مقارنة عادلة (YTD مقابل نفس الفترة بالظبط في السنة اللي فاتت)، مبني فوق getAnalyticsLines.
// ------------------------------------------------------------

/** كل السنين اللي فيها بيانات فعلاً، تصاعدياً */
function getSalesYears(vatRate = VAT_PCT) {
  const years = new Set(getAnalyticsLines(vatRate).map((l) => new Date(l.date).getFullYear()).filter((y) => !isNaN(y)));
  return [...years].sort();
}

/** آخر تاريخ فيه بيانات فعلياً لسنة معيّنة — أساس منطق YTD العادل */
function lastDataDateInYear(lines, year) {
  const inYear = lines.filter((l) => new Date(l.date).getFullYear() === year);
  if (inYear.length === 0) return null;
  return inYear.reduce((m, l) => (l.date > m ? l.date : m), inYear[0].date);
}

/**
 * بيحسب نطاق تاريخ (from/to) لفترة معيّنة من سنة، ونفس الفترة بالظبط في السنة اللي قبلها للمقارنة العادلة.
 * periodType: 'full' | 'ytd' | 'month' (months=[1..12]) | 'quarter' (quarters=[1..4]) | 'half' (halves=[1,2]) | 'custom' (from/to)
 */
function resolvePeriodRange(year, periodType, params, lines) {
  const pad = (n) => String(n).padStart(2, '0');
  let from, to, label;
  if (periodType === 'full') {
    from = `${year}-01-01`; to = `${year}-12-31`; label = `${year} (كامل السنة)`;
  } else if (periodType === 'ytd') {
    const last = lastDataDateInYear(lines, year);
    from = `${year}-01-01`; to = last ? last.slice(0, 10) : `${year}-01-01`;
    label = `${year} YTD (حتى ${to})`;
  } else if (periodType === 'month') {
    const months = (params.months && params.months.length) ? params.months : [...Array(12)].map((_, i) => i + 1);
    const minM = Math.min(...months), maxM = Math.max(...months);
    from = `${year}-${pad(minM)}-01`;
    const lastDay = new Date(year, maxM, 0).getDate();
    to = `${year}-${pad(maxM)}-${pad(lastDay)}`;
    label = months.length === 1 ? periodLabel(`${year}-${pad(minM)}`, 'month') : `${periodLabel(`${year}-${pad(minM)}`, 'month')}  ${periodLabel(`${year}-${pad(maxM)}`, 'month')}`;
  } else if (periodType === 'quarter') {
    const qs = (params.quarters && params.quarters.length) ? params.quarters : [1, 2, 3, 4];
    const minQ = Math.min(...qs), maxQ = Math.max(...qs);
    from = `${year}-${pad((minQ - 1) * 3 + 1)}-01`;
    const endMonth = maxQ * 3, lastDay = new Date(year, endMonth, 0).getDate();
    to = `${year}-${pad(endMonth)}-${pad(lastDay)}`;
    label = qs.length === 1 ? `Q${minQ} ${year}` : `Q${minQ}-Q${maxQ} ${year}`;
  } else if (periodType === 'half') {
    const hs = (params.halves && params.halves.length) ? params.halves : [1, 2];
    const minH = Math.min(...hs), maxH = Math.max(...hs);
    from = minH === 1 ? `${year}-01-01` : `${year}-07-01`;
    to = maxH === 1 ? `${year}-06-30` : `${year}-12-31`;
    label = hs.length === 1 ? `H${minH} ${year}` : `H1-H2 ${year}`;
  } else if (periodType === 'custom') {
    from = params.from || ANALYTICS_RANGE.from || `${year}-01-01`; to = params.to || ANALYTICS_RANGE.to || `${year}-12-31`;
    label = `${from} - ${to}`;
  } else {
    from = `${year}-01-01`; to = `${year}-12-31`; label = String(year);
  }

  // نفس الفترة بالظبط سنة قبل كده
  const shiftYear = (dateStr, delta) => { const [y, m, d] = dateStr.split('-'); return `${Number(y) + delta}-${m}-${d}`; };
  const o = ANALYTICS_RANGE;
  if (o.cmpFrom && o.cmpTo) return { from, to, label, prevFrom: o.cmpFrom, prevTo: o.cmpTo, prevYear: `${o.cmpFrom} - ${o.cmpTo}` };
  const delta = o.cmpYear ? Number(o.cmpYear) - Number(from.slice(0, 4)) : -1;
  return { from, to, label, prevFrom: shiftYear(from, delta), prevTo: shiftYear(to, delta), prevYear: Number(from.slice(0, 4)) + delta };
}

function inRange(dateStr, from, to) { return dateStr >= from && dateStr <= (to.length === 10 ? to + 'T23:59:59' : to); }

function filterLines(lines, { from, to, customerIds, familyNames, productIds }) {
  return lines.filter((l) =>
    inRange(l.date, from, to) &&
    (!customerIds || !customerIds.length || customerIds.includes(l.customerId)) &&
    (!familyNames || !familyNames.length || familyNames.includes(l.family)) &&
    (!productIds || !productIds.length || productIds.includes(l.productId))
  );
}

function aggregateLines(lines) {
  const customers = new Set(), products = new Set(), families = new Set();
  let value = 0, qty = 0;
  lines.forEach((l) => { value += l.value; qty += l.qty; customers.add(l.customerId); products.add(l.productId); families.add(l.family); });
  return { value: Math.round(value * 100) / 100, qty, customers: customers.size, products: products.size, families: families.size, customerIds: customers, productIds: products };
}

/** نسبة النمو، مع التعامل مع الصفر: N/A لو السابق صفر والحالي صفر، New لو السابق صفر والحالي فيه قيمة */
function growthOf(current, previous) {
  if (previous === 0) return current === 0 ? { pct: null, label: 'N/A' } : { pct: null, label: 'جديد' };
  const pct = Math.round(((current - previous) / previous) * 10000) / 100;
  return { pct, label: `${pct >= 0 ? '+' : ''}${pct}%` };
}

/**
 * نظرة عامة شاملة لفترة معيّنة: KPIs الحالية، مقارنة عادلة بنفس الفترة في السنة اللي فاتت،
 * جودة البيانات، وملخص تنفيذي مُولّد ديناميكياً من الأرقام الفعلية.
 */
function getSalesOverview({ year, periodType = 'ytd', months = [], quarters = [], halves = [], from = null, to = null, customerIds = [], familyNames = [], productIds = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const range = resolvePeriodRange(year, periodType, { months, quarters, halves, from, to }, allLines);

  const curLines = filterLines(allLines, { from: range.from, to: range.to, customerIds, familyNames, productIds });
  const prevLines = filterLines(allLines, { from: range.prevFrom, to: range.prevTo, customerIds, familyNames, productIds });

  const cur = aggregateLines(curLines);
  const prev = aggregateLines(prevLines);
  // الإجمالي المعروض = مجموع صفوف التجار المعروضة بالقرش. قبل كده كان تقريب مجموع خام، فالصفوف كانت
  // تجمع 714.92 والإجمالي يقول 714.91 — فرق قرش بيخلّي التقرير مش موثوق.
  const sumRows = (rows, k) => Math.round(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0) * 100) / 100;
  const curCustRows = aggregateBy(curLines, (l) => l.customerId, 'customer');
  const prevCustRows = aggregateBy(prevLines, (l) => l.customerId, 'customer');
  cur.value = sumRows(curCustRows, 'value');
  prev.value = sumRows(prevCustRows, 'value');

  const avgPerCustomer = cur.customers > 0 ? Math.round((cur.value / cur.customers) * 100) / 100 : 0;

  // تصنيف العملاء: جديد / فقدناه / مستمر (بالنسبة لنطاق الفلتر الحالي، بغض النظر عن فترة الفلتر الزمنية)
  const curCustSet = cur.customerIds, prevCustSet = prev.customerIds;
  const newCustomers = [...curCustSet].filter((id) => !prevCustSet.has(id));
  const lostCustomers = [...prevCustSet].filter((id) => !curCustSet.has(id));
  const existingCustomers = [...curCustSet].filter((id) => prevCustSet.has(id));

  // أكبر نمو/تراجع لإدراجه في الملخص التنفيذي
  const custGrowth = aggregateBy(curLines, (l) => l.customerId, 'customer').map((c) => {
    const prevVal = prevLines.filter((l) => l.customerId === c.key).reduce((s, l) => s + l.value, 0);
    return { ...c, g: growthOf(c.value, prevVal) };
  }).filter((c) => c.g.pct !== null).sort((a, b) => b.g.pct - a.g.pct);
  const famGrowth = aggregateBy(curLines, (l) => l.family, 'family').map((f) => {
    const prevVal = prevLines.filter((l) => l.family === f.key).reduce((s, l) => s + l.value, 0);
    return { ...f, g: growthOf(f.value, prevVal) };
  }).filter((f) => f.g.pct !== null).sort((a, b) => b.g.pct - a.g.pct);

  const valueGrowth = growthOf(cur.value, prev.value);
  const qtyGrowth = growthOf(cur.qty, prev.qty);
  const customersGrowth = growthOf(cur.customers, prev.customers);

  // ملخص تنفيذي ديناميكي
  const summary = [];
  if (valueGrowth.pct !== null) summary.push(`المبيعات ${valueGrowth.pct >= 0 ? 'زادت' : 'قلّت'} بنسبة ${Math.abs(valueGrowth.pct)}% عن ${range.prevYear} (نفس الفترة).`);
  if (qtyGrowth.pct !== null) summary.push(`الكمية ${qtyGrowth.pct >= 0 ? 'زادت' : 'قلّت'} بنسبة ${Math.abs(qtyGrowth.pct)}%.`);
  if (customersGrowth.pct !== null) summary.push(`عدد العملاء النشطين ${customersGrowth.pct >= 0 ? 'زاد' : 'قلّ'} بنسبة ${Math.abs(customersGrowth.pct)}%.`);
  if (famGrowth.length) summary.push(`أعلى فاميلي نمواً: ${famGrowth[0].name} (${famGrowth[0].g.label}).`);
  if (custGrowth.length) summary.push(`أعلى عميل نمواً: ${custGrowth[0].name} (${custGrowth[0].g.label}).`);
  if (newCustomers.length) summary.push(`${newCustomers.length} عميل جديد اشترى في الفترة دي ومكانش بيشتري في نفس الفترة السنة اللي فاتت.`);
  if (lostCustomers.length) summary.push(`${lostCustomers.length} عميل كان نشط السنة اللي فاتت وتوقف في نفس الفترة دي.`);

  // جودة البيانات
  const totalRecords = curLines.length;
  const missingFamily = curLines.filter((l) => l.family === 'بدون تصنيف').length;
  const missingProduct = curLines.filter((l) => l.productName === '(منتج محذوف)').length;

  return {
    range,
    current: { ...cur, avgPerCustomer },
    previous: prev,
    growth: { value: valueGrowth, qty: qtyGrowth, customers: customersGrowth },
    customerClassification: { new: newCustomers.length, lost: lostCustomers.length, existing: existingCustomers.length },
    topGrowth: { customers: custGrowth.slice(0, 5), families: famGrowth.slice(0, 5) },
    topDecline: { customers: custGrowth.slice(-5).reverse(), families: famGrowth.slice(-5).reverse() },
    summary,
    dataQuality: { totalRecords, missingFamily, missingProduct } };
}

// ------------------------------------------------------------
// تحليل المبيعات — المرحلة 2: جداول العملاء/الفاميلي/المنتج بالتفصيل + Ranking
// ------------------------------------------------------------

function periodRangeOnly(year, periodType, params, lines) { return resolvePeriodRange(year, periodType, params, lines); }

/** صفوف تحليل كل عميل (حتى لو مالوش بيع في الفترة الحالية، عشان العملاء المفقودين يظهروا) */
function getCustomerAnalysisRows({ year, periodType = 'ytd', months = [], quarters = [], halves = [], familyNames = [], productIds = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const range = periodRangeOnly(year, periodType, { months, quarters, halves }, allLines);
  const curLines = filterLines(allLines, { from: range.from, to: range.to, familyNames, productIds });
  const prevLines = filterLines(allLines, { from: range.prevFrom, to: range.prevTo, familyNames, productIds });
  const curAgg = aggregateBy(curLines, (l) => l.customerId, 'customer');
  const prevAgg = aggregateBy(prevLines, (l) => l.customerId, 'customer');
  const prevMap = new Map(prevAgg.map((c) => [c.key, c]));
  const curMap = new Map(curAgg.map((c) => [c.key, c]));
  const allIds = new Set([...curMap.keys(), ...prevMap.keys()]);
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const cMap = new Map(customers.map((c) => [c.id, c]));
  return [...allIds].map((id) => {
    const cur = curMap.get(id) || { value: 0, qty: 0 };
    const prev = prevMap.get(id) || { value: 0, qty: 0 };
    const customer = cMap.get(id);
    const status = cur.value > 0 && prev.value > 0 ? 'مستمر' : cur.value > 0 ? 'جديد' : 'فقدناه';
    return {
      customerId: id, name: customer ? customer.name : '(محذوف)', code: customer ? customer.code || '' : '',
      curValue: cur.value, prevValue: prev.value, curQty: cur.qty, prevQty: prev.qty,
      valueGrowth: growthOf(cur.value, prev.value), qtyGrowth: growthOf(cur.qty, prev.qty), status };
  });
}

/** صفوف تحليل كل فاميلي، شاملة عدد العملاء وعدد المنتجات داخل كل فاميلي في الفترة الحالية */
function getFamilyAnalysisRows({ year, periodType = 'ytd', months = [], quarters = [], halves = [], customerIds = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const range = periodRangeOnly(year, periodType, { months, quarters, halves }, allLines);
  const curLines = filterLines(allLines, { from: range.from, to: range.to, customerIds });
  const prevLines = filterLines(allLines, { from: range.prevFrom, to: range.prevTo, customerIds });
  const curAgg = aggregateBy(curLines, (l) => l.family, 'family');
  const prevMap = new Map(aggregateBy(prevLines, (l) => l.family, 'family').map((f) => [f.key, f]));
  const curMap = new Map(curAgg.map((f) => [f.key, f]));
  const allFams = new Set([...curMap.keys(), ...prevMap.keys()]);
  return [...allFams].map((fam) => {
    const cur = curMap.get(fam) || { value: 0, qty: 0 };
    const prev = prevMap.get(fam) || { value: 0, qty: 0 };
    const custCount = new Set(curLines.filter((l) => l.family === fam).map((l) => l.customerId)).size;
    const prodCount = new Set(curLines.filter((l) => l.family === fam).map((l) => l.productId)).size;
    return {
      family: fam, curValue: cur.value, prevValue: prev.value, curQty: cur.qty, prevQty: prev.qty,
      valueGrowth: growthOf(cur.value, prev.value), qtyGrowth: growthOf(cur.qty, prev.qty),
      customerCount: custCount, productCount: prodCount };
  });
}

/** صفوف تحليل كل منتج، مع ملاحظة (جديد / توقف بيعه / صفر مبيعات) */
function getProductAnalysisRows({ year, periodType = 'ytd', months = [], quarters = [], halves = [], customerIds = [], familyNames = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const range = periodRangeOnly(year, periodType, { months, quarters, halves }, allLines);
  const curLines = filterLines(allLines, { from: range.from, to: range.to, customerIds, familyNames });
  const prevLines = filterLines(allLines, { from: range.prevFrom, to: range.prevTo, customerIds, familyNames });
  const curAgg = aggregateBy(curLines, (l) => l.productId, 'product');
  const prevAgg = aggregateBy(prevLines, (l) => l.productId, 'product');
  const prevMap = new Map(prevAgg.map((p) => [p.key, p]));
  const curMap = new Map(curAgg.map((p) => [p.key, p]));
  const famOf = new Map([...curLines, ...prevLines].map((l) => [l.productId, l.family]));
  const allIds = new Set([...curMap.keys(), ...prevMap.keys()]);
  return [...allIds].map((id) => {
    const cur = curMap.get(id) || { value: 0, qty: 0, name: null };
    const prev = prevMap.get(id) || { value: 0, qty: 0, name: null };
    const note = cur.value > 0 && prev.value === 0 ? 'جديد' : cur.value === 0 && prev.value > 0 ? 'توقف بيعه' : cur.value === 0 && prev.value === 0 ? 'صفر مبيعات' : '';
    return {
      productId: id, name: cur.name || prev.name || '?', family: famOf.get(id) || 'بدون تصنيف',
      curValue: cur.value, prevValue: prev.value, curQty: cur.qty, prevQty: prev.qty,
      valueGrowth: growthOf(cur.value, prev.value), qtyGrowth: growthOf(cur.qty, prev.qty), note };
  });
}

// ------------------------------------------------------------
// تحليل المبيعات — المرحلة 3: Customer × Family Matrix + Drill Down
// ------------------------------------------------------------

/** مصفوفة عميل × فاميلي: لكل عميل عنده بيع في الفترة، قيمة/كمية/نمو كل فاميلي */
function getCustomerFamilyMatrix({ year, periodType = 'ytd', months = [], quarters = [], halves = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const range = periodRangeOnly(year, periodType, { months, quarters, halves }, allLines);
  const curLines = filterLines(allLines, { from: range.from, to: range.to });
  const prevLines = filterLines(allLines, { from: range.prevFrom, to: range.prevTo });
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);

  function buildMap(lines) {
    const map = new Map();
    lines.forEach((l) => {
      if (!map.has(l.customerId)) map.set(l.customerId, new Map());
      const fm = map.get(l.customerId);
      if (!fm.has(l.family)) fm.set(l.family, { value: 0, qty: 0 });
      const c = fm.get(l.family);
      c.value += l.value; c.qty += l.qty;
    });
    return map;
  }
  const curMap = buildMap(curLines), prevMap = buildMap(prevLines);
  // عائلات الفترة نفسها داخلة مع عائلات المنتجات الحالية: صنف اتشال من المنتجات بعد ما اتباع
  // كانت عائلته بتختفي من المصفوفة وقيمته ما تتجمعش، فالإجمالي يطلع أقل من التحليل.
  const famSet = new Set(getFamilies());
  const addFams = (map) => map.forEach((fm) => fm.forEach((v, fam) => famSet.add(fam)));
  addFams(curMap); addFams(prevMap);
  const families = [...famSet].sort((a, b) => a.localeCompare(b, 'ar'));

  const rows = [...curMap.keys()].map((cid) => {
    const customer = customers.find((c) => c.id === cid);
    const cells = {};
    families.forEach((fam) => {
      const cur = curMap.get(cid)?.get(fam) || { value: 0, qty: 0 };
      const prev = prevMap.get(cid)?.get(fam) || { value: 0, qty: 0 };
      cells[fam] = { curValue: Math.round(cur.value * 100) / 100, curQty: cur.qty, prevValue: Math.round(prev.value * 100) / 100, prevQty: prev.qty, growth: growthOf(cur.value, prev.value) };
    });
    const totalValue = families.reduce((s, f) => s + cells[f].curValue, 0);
    return { customerId: cid, name: customer ? customer.name : '(محذوف)', cells, totalValue: Math.round(totalValue * 100) / 100 };
  }).sort((a, b) => b.totalValue - a.totalValue);

  return { families, rows };
}

/** كل سطور المبيعات المفلترة بالفترة والفلاتر الحالية — أساس جدول البيانات التفصيلي والتصدير */
function getDetailedSalesLines({ year, periodType = 'ytd', months = [], quarters = [], halves = [], customerIds = [], familyNames = [], productIds = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const range = periodRangeOnly(year, periodType, { months, quarters, halves }, allLines);
  return filterLines(allLines, { from: range.from, to: range.to, customerIds, familyNames, productIds })
    .map((l) => ({ ...l, value: Math.round(l.value * 100) / 100 }));
}

/** جدول مقارنة شهر-بشهر بين سنتين لنفس الفلاتر (للرسم البياني والجدول الزمني) */
function getSalesTimeBreakdown({ year, granularity = 'month', customerIds = [], familyNames = [], productIds = [], vatRate = VAT_PCT } = {}) {
  const allLines = getAnalyticsLines(vatRate);
  const filtered = allLines.filter((l) =>
    (!customerIds || !customerIds.length || customerIds.includes(l.customerId)) &&
    (!familyNames || !familyNames.length || familyNames.includes(l.family)) &&
    (!productIds || !productIds.length || productIds.includes(l.productId))
  );
  const buckets = granularity === 'quarter' ? 4 : granularity === 'half' ? 2 : 12;
  const cmpY = ANALYTICS_RANGE.cmpYear ? Number(ANALYTICS_RANGE.cmpYear) : ANALYTICS_RANGE.cmpFrom ? Number(ANALYTICS_RANGE.cmpFrom.slice(0, 4)) : year - 1;
  const keyFor = (l) => {
    const d = new Date(l.date);
    if (granularity === 'month') return d.getMonth() + 1;
    if (granularity === 'quarter') return Math.ceil((d.getMonth() + 1) / 3);
    return d.getMonth() < 6 ? 1 : 2;
  };
  const rows = [];
  for (let b = 1; b <= buckets; b++) {
    const curB = filtered.filter((l) => new Date(l.date).getFullYear() === year && keyFor(l) === b);
    const prevB = filtered.filter((l) => new Date(l.date).getFullYear() === cmpY && keyFor(l) === b);
    const cur = aggregateLines(curB), prev = aggregateLines(prevB);
    const label = granularity === 'month' ? periodLabel(`${year}-${String(b).padStart(2, '0')}`, 'month').split(' ')[0] : granularity === 'quarter' ? `Q${b}` : `H${b}`;
    rows.push({ bucket: b, label, curValue: cur.value, prevValue: prev.value, curQty: cur.qty, prevQty: prev.qty, growth: growthOf(cur.value, prev.value) });
  }
  return rows;
}

function aggregateBy(lines, keyFn, kind) {
  const map = new Map();
  lines.forEach((l) => {
    const k = keyFn(l);
    if (k === null || k === undefined) return;
    if (!map.has(k)) {
      map.set(k, {
        key: k,
        name: kind === 'family' ? k : kind === 'product' ? l.productName : kind === 'customer' ? l.customerName : k,
        value: 0, qty: 0, families: new Set() });
    }
    const agg = map.get(k);
    agg.value += l.value;
    agg.qty += l.qty;
    agg.families.add(l.family);
  });
  return [...map.values()]
    .map((a) => ({ key: a.key, name: a.name, value: Math.round(a.value * 100) / 100, qty: a.qty, familyCount: a.families.size }))
    .sort((a, b) => b.value - a.value);
}

/**
 * White Space: العملاء اللي اشتروا من كذا فاميلي أو أكتر (kpi.minFamilies، أقل حد 4) في الفترة.
 * بيرجّع تفاصيل كل عميل (الاسم وعدد الفاميلي) مش رقم بس، عشان تقدر تشوف الأسماء تحت الـ KPI.
 */
function getWhiteSpaceDetail(kpi) {
  const groups = getWhiteSpaceGroups();
  const min = Math.max(Math.floor(Number(kpi.minFamilies)) || 4, 1);
  const byCustomer = new Map();
  getDeliveredLines().filter((l) => inPeriod(l.date, kpi.period)).forEach((l) => {
    groups.forEach((g) => {
      if (g.tags.some((t) => hasCat(l.category, t))) {
        if (!byCustomer.has(l.customerId)) byCustomer.set(l.customerId, new Set());
        byCustomer.get(l.customerId).add(g.name);
      }
    });
  });
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  return [...byCustomer.entries()]
    .filter(([, fams]) => fams.size >= min)
    .map(([customerId, fams]) => ({ customerId, name: customers.find((c) => c.id === customerId)?.name || '(محذوف)', familyCount: fams.size, families: [...fams] }))
    .sort((a, b) => b.familyCount - a.familyCount);
}

function computeKpiAchieved(kpi) {
  if (kpi.metricType === 'manual_percent') return kpi.manualPercent === undefined || kpi.manualPercent === null ? 100 : Number(kpi.manualPercent);
  const lines = getDeliveredLines().filter((l) => inPeriod(l.date, kpi.period));
  const rets = getDeliveredReturns().filter((r) => inPeriod(r.date, kpi.period));
  if (kpi.metricType === 'active_dealers') return new Set(lines.map((l) => l.customerId)).size;
  if (kpi.metricType === 'white_space_dealers') return getWhiteSpaceDetail(kpi).length;

  const promoType = kpi.metricType === 'promo_value' || kpi.metricType === 'nonpromo_value';
  const scoped = (x) => promoType ? (!!x.promo === (kpi.metricType === 'promo_value')) : kpiCatMatch(kpi, x.category);
  const sumValue = (arr) => arr.filter(scoped).reduce((s, x) => s + x.value, 0);
  const sumQty = (arr) => arr.filter(scoped).reduce((s, x) => s + x.qty, 0);
  const deduction = 1 - (kpi.deductionPercent || 0) / 100;

  // مؤشرات الفلوس بتتحسب بنفس أساس «مبيعات الشهر» بالحرف: المسلَّم فعلاً بتاريخ التسليم
  // ناقص المرتجعات بتاريخها، صافي بعد خصم التاجر ÷ (1+الضريبة). مفيش أساس تاني.
  if (kpi.metricType === 'total_value' || kpi.metricType === 'category_value') {
    const facts = getFactRows({ basis: 'delivery', vatRate: VAT_PCT }).filter((r) => inPeriod(r.date, kpi.period) && kpiCatMatch(kpi, r.category));
    return Math.round(facts.reduce((s, r) => s + r.net, 0) * deduction * 100) / 100;
  }
  // البرومو كمان بنفس أساس السيلز: ÷ ضريبة البرنامج (مش ضريبة المؤشر) عشان الأرقام تتفق
  if (promoType) return ((sumValue(lines) - sumValue(rets)) / (1 + VAT_PCT / 100)) * deduction;
  if (kpi.metricType === 'category_count') return sumQty(lines) - sumQty(rets);
  return 0;
}

function getKpiProgress(kpiId) {
  const kpi = getAll(STORAGE_KEYS.KPIS).find((k) => k.id === kpiId);
  if (!kpi) return null;
  const achieved = computeKpiAchieved(kpi);
  const percentage = kpi.targetValue > 0 ? (achieved / kpi.targetValue) * 100 : 0;
  // السكور بيتقصّ عند 150% دايمًا (أو 100% لو خيار «حد أقصى 100%» مفعّل) — مفيش حاجة بتتحسب فوق 150%
  const scoreCap = getTargetCap() ? 100 : PCT_CAP;
  const scoredPct = Math.min(percentage, scoreCap);
  const weightedScore = (scoredPct / 100) * kpi.weight;
  const whiteSpaceCustomers = kpi.metricType === 'white_space_dealers' ? getWhiteSpaceDetail(kpi) : null;
  return { ...kpi, achieved, percentage: Math.round(percentage * 100) / 100, weightedScore: Math.round(weightedScore * 100) / 100, whiteSpaceCustomers };
}

/** كل KPIs شهر معيّن + الدرجة الكلية المرجّحة (مجموع كل KPI × نسبة وزنه) */
function getMonthlyScorecard(period) {
  const kpis = getAll(STORAGE_KEYS.KPIS).filter((k) => k.period === period).map((k) => getKpiProgress(k.id)).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const overallScore = Math.round(kpis.reduce((sum, k) => sum + k.weightedScore, 0) * 100) / 100;
  // الأوزان بتتخزن أرقام، بس بنأمّنها هنا عشان أي سجل قديم فيه وزن نص ما يخرّبش المجموع
  const totalWeight = Math.round(kpis.reduce((sum, k) => sum + (Number(k.weight) || 0), 0) * 100) / 100;
  // الدرجة الخام = مجموع (نسبة الإنجاز × الوزن)، فأقصى درجة ممكنة = مجموع الأوزان. لو المجموع مش 100 لازم تتقرا "X من Y"
  const overallScoreNormalized = totalWeight > 0 ? Math.round((overallScore / totalWeight) * 1000) / 10 : 0;
  const scoreLabel = Math.abs(totalWeight - 100) < 0.01 ? `${overallScore}%` : `${overallScore}% من ${totalWeight}%`;
  return { period, kpis, overallScore, totalWeight, overallScoreNormalized, scoreLabel };
}

// ------------------------------------------------------------
// تارجت التجار: (1) قيمة إجمالية على 3 Slabs موزعة على 12 شهر — الـ Slabs صافية والمحقق بيتحسب صافي ÷1.14
// (المحقق = القيمة بعد خصم التاجر ÷1.14)، (2) البوتاجاز بالعدد: سنوي + 4 أرباع (من غير Slabs).
// المحقق من المسلَّم فعلياً (Delivered) بتاريخ التسليم، ناقص المرتجعات.
// ------------------------------------------------------------
const DEALER_SLAB_NAMES = ['Slab 1', 'Slab 2', 'Slab 3'];
const COOKER_TAG = 'بوتاجازات';
const DEALER_NET_DIV = NET_DIV; // المحقق في تارجت التجار صافي ÷1.14 (أرقام الـ Slabs صافية أصلاً)

/** توزيع رقم على n خانة بالتساوي، ومجموعهم يطلع مطابق للإجمالي بالظبط (الباقي في آخر خانة) */
function distributeEvenly(total, n = 12, decimals = 2) {
  const t = Number(total) || 0, f = 10 ** decimals;
  const base = Math.floor((t * f) / n) / f;
  const out = Array(n).fill(base);
  out[n - 1] = Math.round((t - base * (n - 1)) * f) / f;
  return out;
}
/** توزيع عدد صحيح (قطع) على أرباع: الباقي بيتوزع على أول الأرباع */
function distributeCount(total, n = 4) {
  const t = Math.max(Math.round(Number(total) || 0), 0), base = Math.floor(t / n), rem = t - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

function emptyDealerTarget(customerId, year) {
  return { customerId, year: Number(year), slabs: [0, 0, 0], monthly: [Array(12).fill(0), Array(12).fill(0), Array(12).fill(0)], cookersAnnual: 0, cookersQuarters: [0, 0, 0, 0], focusSlab: null, saved: false };
}
function getDealerTarget(customerId, year) {
  const rec = getAll(STORAGE_KEYS.DEALER_TARGETS).find((r) => r.customerId === customerId && Number(r.year) === Number(year));
  return rec ? { ...emptyDealerTarget(customerId, year), ...rec, saved: true } : emptyDealerTarget(customerId, year);
}
/** الـ Slab اللي شغال عليه: 0/1/2 أو null (تلقائي = أول Slab لسه ما اتحققش) */
function normFocus(f) { const n = f === null || f === undefined || f === '' ? NaN : Number(f); return Number.isInteger(n) && n >= 0 && n <= 2 ? n : null; }
/** تثبيت (أو إلغاء تثبيت) الـ Slab اللي شغال عليه لتاجر من غير ما تلمس باقي أرقامه */
function setDealerFocus(customerId, year, focus) {
  const existing = getAll(STORAGE_KEYS.DEALER_TARGETS).find((r) => r.customerId === customerId && Number(r.year) === Number(year));
  return existing ? updateRecord(STORAGE_KEYS.DEALER_TARGETS, existing.id, { focusSlab: normFocus(focus) }) : null;
}
function saveDealerTarget(customerId, year, data) {
  const num = (v) => Math.max(Number(v) || 0, 0);
  const rec = {
    customerId, year: Number(year),
    slabs: [0, 1, 2].map((i) => r2(num((data.slabs || [])[i]))),
    monthly: [0, 1, 2].map((i) => Array.from({ length: 12 }, (_, m) => r2(num(((data.monthly || [])[i] || [])[m])))),
    cookersAnnual: Math.round(num(data.cookersAnnual)),
    cookersQuarters: Array.from({ length: 4 }, (_, q) => Math.round(num((data.cookersQuarters || [])[q]))),
    focusSlab: normFocus(data.focusSlab) };
  const existing = getAll(STORAGE_KEYS.DEALER_TARGETS).find((r) => r.customerId === customerId && Number(r.year) === Number(year));
  return existing ? updateRecord(STORAGE_KEYS.DEALER_TARGETS, existing.id, rec) : addRecord(STORAGE_KEYS.DEALER_TARGETS, rec);
}
function deleteDealerTarget(customerId, year) {
  const existing = getAll(STORAGE_KEYS.DEALER_TARGETS).find((r) => r.customerId === customerId && Number(r.year) === Number(year));
  if (!existing) return false;
  saveAll(STORAGE_KEYS.DEALER_TARGETS, getAll(STORAGE_KEYS.DEALER_TARGETS).filter((r) => r.id !== existing.id));
  return true;
}

/** المحقق الفعلي للتاجر في سنة: قيمة شهرية (12) + بوتاجاز بالعدد على الأرباع (4) */
function getDealerAchieved(customerId, year) {
  const monthly = Array(12).fill(0), cookerQ = Array(4).fill(0);
  const add = (l, sign) => {
    const dd = localDay(l.date);
    if (!dd || Number(dd.slice(0, 4)) !== Number(year)) return;
    const m = Number(dd.slice(5, 7)) - 1;
    monthly[m] += (sign * l.value) / DEALER_NET_DIV;
    if (hasCat(l.category, COOKER_TAG)) cookerQ[Math.floor(m / 3)] += sign * l.qty;
  };
  getDeliveredLines().filter((l) => l.customerId === customerId).forEach((l) => add(l, 1));
  getDeliveredReturns().filter((l) => l.customerId === customerId).forEach((l) => add(l, -1));
  return { monthly: monthly.map(r2), cookerQ, cookersTotal: cookerQ.reduce((a, b) => a + b, 0), total: r2(monthly.reduce((a, b) => a + b, 0)) };
}

/** تقدّم التاجر: وصل لحد فين، الباقي لكل Slab، المطلوب شهرياً، والبوتاجاز (سنوي/ربع) */
function getDealerTargetProgress(customerId, year, now = new Date()) {
  const t = getDealerTarget(customerId, year), a = getDealerAchieved(customerId, year);
  const y = Number(year), ny = now.getFullYear();
  const curMonth = y < ny ? 12 : y > ny ? 0 : now.getMonth() + 1;
  const monthsLeft = y < ny ? 0 : y > ny ? 12 : 12 - curMonth + 1; // الشهر الحالي محسوب
  const cumAchieved = a.monthly.map((_, i) => r2(a.monthly.slice(0, i + 1).reduce((s, v) => s + v, 0)));
  const slabs = [0, 1, 2].map((i) => {
    const annual = t.slabs[i], ytdTarget = r2(t.monthly[i].slice(0, curMonth).reduce((s, v) => s + v, 0));
    const remaining = r2(Math.max(annual - a.total, 0));
    return {
      name: DEALER_SLAB_NAMES[i], annual, ytdTarget, remaining,
      reached: annual > 0 && a.total >= annual,
      pctAnnual: annual > 0 ? r2((a.total / annual) * 100) : null,
      pctYtd: ytdTarget > 0 ? r2((a.total / ytdTarget) * 100) : null,
      requiredPerMonth: annual > 0 && monthsLeft > 0 ? r2(remaining / monthsLeft) : null };
  });
  const reachedCount = slabs.filter((s) => s.reached).length;
  const next = slabs.find((s) => s.annual > 0 && !s.reached) || null;
  const pinned = t.focusSlab !== null && t.focusSlab !== undefined && slabs[t.focusSlab] && slabs[t.focusSlab].annual > 0 ? t.focusSlab : null;
  const focusIndex = pinned !== null ? pinned : (next ? slabs.indexOf(next) : null);
  const q = curMonth === 0 ? 0 : Math.ceil(curMonth / 3), quartersLeft = y < ny ? 0 : y > ny ? 4 : 4 - q + 1;
  const cRemaining = Math.max(t.cookersAnnual - a.cookersTotal, 0);
  return {
    target: t, achieved: a, curMonth, monthsLeft, cumAchieved,
    runRate: curMonth > 0 ? r2(a.total / curMonth) : 0,
    slabs, reachedCount, next, focus: { index: focusIndex, pinned: pinned !== null, slab: focusIndex !== null ? slabs[focusIndex] : null },
    hasTargets: t.saved && (t.slabs.some((v) => v > 0) || t.cookersAnnual > 0),
    behindSlab1: slabs[0].ytdTarget > 0 && a.total < slabs[0].ytdTarget,
    cookers: {
      annual: t.cookersAnnual, achieved: a.cookersTotal, remaining: cRemaining,
      pct: t.cookersAnnual > 0 ? r2((a.cookersTotal / t.cookersAnnual) * 100) : null,
      quarters: t.cookersQuarters.map((target, i) => ({ q: i + 1, target, achieved: a.cookerQ[i], remaining: Math.max(target - a.cookerQ[i], 0) })),
      currentQuarter: q, quartersLeft,
      requiredPerQuarter: t.cookersAnnual > 0 && quartersLeft > 0 ? Math.ceil(cRemaining / quartersLeft) : null } };
}

/** كل التجار اللي ليهم تارجت في السنة دي، ومعاهم تقدّمهم */
function getDealerTargetsOverview(year, now = new Date()) {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  return getAll(STORAGE_KEYS.DEALER_TARGETS).filter((r) => Number(r.year) === Number(year))
    .map((r) => ({ customer: customers.find((c) => c.id === r.customerId), progress: getDealerTargetProgress(r.customerId, year, now) }))
    .filter((x) => x.customer);
}

// ------------------------------------------------------------
// المحقق لأي شهر قديم (من غير ما يكون ليه تارجت محفوظ)
// ------------------------------------------------------------


// ------------------------------------------------------------
// KPIs مرنة كل شهر: إنت بتبني قايمة الشهر (نوع + فئات + هدف + وزن)، وتنسخ من شهر سابق. الضريبة ثابتة 14% لأنواع القيمة.
// ------------------------------------------------------------
const KPI_TYPES = [
  { key: 'category_value', label: 'قيمة قسم أو فاميلي (صافي)', cats: true, unit: 'ج.م' },
  { key: 'category_count', label: 'عدد قطع قسم أو فاميلي', cats: true, unit: 'قطعة' },
  { key: 'total_value', label: 'إجمالي القيمة (صافي)', unit: 'ج.م' },
  { key: 'promo_value', label: 'Promo (مبيعات بسعر عرض)', unit: 'ج.م' },
  { key: 'nonpromo_value', label: 'NonPromo (مبيعات بسعر عادي)', unit: 'ج.م' },
  { key: 'active_dealers', label: 'عدد التجار النشطين', unit: 'تاجر' },
  { key: 'white_space_dealers', label: 'White Space (تجار اشتروا من N فاميلي)', min: true, unit: 'تاجر' },
  { key: 'manual_percent', label: 'نسبة يدوية (زي OverDue)', manual: true, unit: '%' },
];
// أنواع الكروت اللي قيمتها بتتقسم على الضريبة — جدول واحد بيستخدمه الحفظ والمحقق-بس
const KPI_VALUE_TYPES = ['category_value', 'promo_value', 'nonpromo_value', 'total_value', 'active_dealers', 'white_space_dealers'];
/** إعدادات أي كارت KPI الافتراضية من نوعه — مصدر واحد للحفظ والمحقق-بس */
function kpiDefaults(metricType) {
  return { deductionPercent: 0, vatRate: KPI_VALUE_TYPES.includes(metricType) ? 14 : 0 };
}
const KPI_DEFAULT_TEMPLATE = [
  { name: 'Dealers', metricType: 'active_dealers', categories: [], weight: 10, targetValue: 0 },
  { name: 'FS90', metricType: 'category_count', categories: ['بوتاجازات'], weight: 20, targetValue: 0 },
  { name: 'Promo', metricType: 'promo_value', categories: [], weight: 35, targetValue: 0 },
  { name: 'NonPromo', metricType: 'nonpromo_value', categories: [], weight: 10, targetValue: 0 },
  { name: 'OverDue', metricType: 'manual_percent', categories: [], weight: 10, targetValue: 100, manualPercent: 100 },
  { name: 'WhiteSpace', metricType: 'white_space_dealers', categories: [], weight: 15, targetValue: 0, minFamilies: 4 },
];
/** الـKPI بيطابق الفئة لو أي وسم من فئاته موجود في تصنيف الصنف (من غير فئات = كله) */
function kpiCatMatch(kpi, category) {
  if (kpi.metricType === 'total_value') return true;
  const cats = Array.isArray(kpi.categories) && kpi.categories.length ? kpi.categories : (kpi.category ? [kpi.category] : []);
  return !cats.length || cats.some((c) => hasCat(category, c));
}
/** كل الوسوم المتاحة في شجرة التصنيف (الأقسام الأول) */
function getCategoryTags() {
  const set = new Set();
  getAll(STORAGE_KEYS.PRODUCTS).forEach((p) => String(p.category || '').split('|').map((x) => x.trim()).filter((x) => x && x !== 'Traditional').forEach((t) => set.add(t)));
  const rank = (t) => { const i = DIVISIONS.indexOf(t); return i === -1 ? 99 : i; };
  return [...set].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'ar'));
}
const kpiOrderFallback = (k) => { const i = KPI_DEFAULT_TEMPLATE.findIndex((t) => t.name === k.name); return i === -1 ? 99 : i; };
/** KPIs شهر معيّن للتعديل (مرتبة) */
function getMonthKpis(period) {
  return getAll(STORAGE_KEYS.KPIS).filter((k) => k.period === period).sort((a, b) => (a.order ?? kpiOrderFallback(a)) - (b.order ?? kpiOrderFallback(b)))
    .map((k) => ({ name: k.name, metricType: k.metricType, categories: Array.isArray(k.categories) && k.categories.length ? k.categories : (k.category ? [k.category] : []), weight: Number(k.weight) || 0, targetValue: Number(k.targetValue) || 0, minFamilies: Number(k.minFamilies) || 4, manualPercent: k.manualPercent === null || k.manualPercent === undefined ? 100 : Number(k.manualPercent) }));
}
/** آخر شهر قبل الشهر ده فيه KPIs محفوظة (للنسخ منه) */
function getPreviousKpis(period) {
  const ps = [...new Set(getAll(STORAGE_KEYS.KPIS).map((k) => k.period).filter((p) => p < period))].sort();
  const p = ps[ps.length - 1];
  return p ? { period: p, list: getMonthKpis(p) } : null;
}
/** بيحفظ قايمة الشهر (بيستبدل كل KPIs الشهر ده). الشهور التانية ما بتتأثرش */
function saveMonthKpis(period, list) {
  saveAll(STORAGE_KEYS.KPIS, getAll(STORAGE_KEYS.KPIS).filter((k) => k.period !== period));
  list.forEach((k, i) => {
    const cats = (k.categories || []).filter(Boolean);
    addRecord(STORAGE_KEYS.KPIS, {
      period, name: String(k.name || '').trim() || `KPI ${i + 1}`, metricType: k.metricType, category: cats[0] || null, categories: cats,
      weight: Number(k.weight) || 0, targetValue: k.metricType === 'manual_percent' ? 100 : Number(k.targetValue) || 0, onlyDelivered: false,
      ...kpiDefaults(k.metricType), minFamilies: Math.max(Math.floor(Number(k.minFamilies)) || 4, 1),
      manualPercent: k.metricType === 'manual_percent' ? (k.manualPercent === '' || k.manualPercent === undefined || k.manualPercent === null ? 100 : Number(k.manualPercent)) : null, order: i });
  });
  return list.length;
}

/** المحقق لشهر معيّن من غير ما يكون ليه KPIs محفوظة: كل الأنواع المفيدة من غير هدف ولا نسبة (OverDue يدوي فمش ظاهر) */
const ACHIEVED_VIEW = [
  { name: 'Dealers', metricType: 'active_dealers', unit: 'تاجر' },
  { name: 'FS90', metricType: 'category_count', categories: ['بوتاجازات'], unit: 'قطعة' },
  { name: 'MDA', metricType: 'category_value', categories: ['MDA'], unit: 'ج.م' },
  { name: 'SDA', metricType: 'category_value', categories: ['SDA'], unit: 'ج.م' },
  { name: 'Promo', metricType: 'promo_value', unit: 'ج.م' },
  { name: 'NonPromo', metricType: 'nonpromo_value', unit: 'ج.م' },
  { name: 'WhiteSpace', metricType: 'white_space_dealers', unit: 'تاجر' },
];
function getAchievedOnlyKpis(period, { vatRate = VAT_PCT } = {}) {
  return ACHIEVED_VIEW.map((t) => {
    const kpi = { id: null, period, name: t.name, metricType: t.metricType, category: null, categories: t.categories || [], weight: 0, targetValue: 0, manualPercent: null, ...kpiDefaults(t.metricType) };
    return { ...kpi, unit: t.unit, achieved: Math.round(computeKpiAchieved(kpi) * 100) / 100 };
  });
}

/** الشهر فيه أصناف مسلَّمة جاية من الأوردرات التاريخية (مفيهاش تاريخ تسليم فعلي، بتتحسب بتاريخ الطلب) = أرقامه تقريبية */
function isPeriodApproximate(period) {
  return getDeliveredLines().some((l) => l.historical && inPeriod(l.date, period));
}

// ------------------------------------------------------------
// مزامنة يدوية مع تقرير الساب: مقارنة التقرير بالأوردرات اللي عندك، وتطبيق الفروقات اللي تختارها بس
// الأعمدة: Document Date | Sales Document | Sold-to Party | Material | Material Description | Order Quantity | Net Price | Delivery Status
// المطابقة برقم Sales Document = رقم الطلبية (orderNumber). مفيش حاجة بتتغيّر في previewSapSync، التغيير كله في applySapSync.
// ------------------------------------------------------------
function normSapDate(s, mdy = false) {
  return parseSapDay(s, { monthFirst: mdy });
}
const sapFmt = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US');
const STATE_TXT = { delivered: 'مسلَّم', partial: 'تسليم جزئي', pending: 'مش مسلَّم' };

/** توحيد رقم الطلبية للمقارنة: بيشيل المسافات والفواصل و.0 والأصفار اللي في الأول */
const normDoc = (v) => String(v == null ? '' : v).trim().replace(/[\s,\u200e\u200f]/g, '').replace(/\.0+$/, '').replace(/^0+(?=\d)/, '').toLowerCase();
/** حالة أوردر الساب ككل من أسطره: delivered / partial / pending */
function sapDocState(lines) { const st = new Set(lines.map((l) => l.state)); return st.size === 1 ? [...st][0] : (st.has('delivered') || st.has('partial') ? 'partial' : 'pending'); }
/** حالة صنف عندك: حالته لو كلها واحدة، وإلا mixed */
function localItemState(l) { return l.statuses && l.statuses.size === 1 ? [...l.statuses][0] : 'mixed'; }

function previewSapSync(text, { vatRate = VAT_PCT, priceTolerancePct = 1, comparePrice = false, compareStatus = false, resolveConflicts = {} } = {}) {
  const vatDiv = 1 + (Number(vatRate) || 0) / 100;
  const tol = Math.max(Number(priceTolerancePct) || 0, 0);
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const cByCode = new Map(customers.filter((c) => c.code).map((c) => [normCode(c.code), c]));
  const cById = new Map(customers.map((c) => [c.id, c]));
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const out = { diffs: [], invoices: [], rawRows: 0, comparePrice: !!comparePrice, compareStatus: !!compareStatus, range: { from: null, to: null }, badRows: 0, counts: { sapDocs: 0, matchedClean: 0, withDiffs: 0 } };
  let seq = 0;
  const skippedDocs = new Map(), notRelDocs = new Set();
  // تكرار/تعارض السطور: التجميع بيحصل على سطور مفلترة بقاعدة إسلام (مستند + بند + تاريخ + قيمة)
  const rawByDoc = new Map(), conflicts = new Map();
  out.duplicates = 0;
  out.itemColumnFallback = false;
  const push = (d) => { const x = { id: `d${++seq}`, canApply: true, note: '', localText: '—', sapText: '—', ...d }; out.diffs.push(x); return x; };

  // 1) قراءة تقرير الساب وتجميعه في أوردرات
  const rowsIn = parseRows(text);
  // كشف صف العناوين: لو فيه أعمدة بأسماء الساب بنقرا بالاسم مش بالترتيب (بيتحمّل أي عدد أعمدة)
  const H = (rowsIn[0] || []).map((x) => String(x == null ? '' : x).trim().toLowerCase());
  const col = (...names) => {
    for (const n of names) { const i = H.findIndex((h) => h === n); if (i >= 0) return i; }
    for (const n of names) { const i = H.findIndex((h) => h.startsWith(n)); if (i >= 0) return i; }
    return -1;
  };
  const CI = (col('sales document') >= 0 && col('material') >= 0) ? {
    date: col('document date'), doc: col('sales document'), cust: col('sold-to party'), name: col('sold-to party name'),
    mat: col('material'), desc: col('material description'), qty: col('order quantity'),
    price: col('net price'), value: col('net value'), item: col('sales document item'), status: col('overall delivery'), rej: col('reason for rejection') } : null;
  out.itemColumnFallback = !(CI && CI.item >= 0);
  const body = CI ? rowsIn.slice(1) : rowsIn;
  // لو التواريخ بصيغة 12/31/2026 نعرف الترتيب من الأرقام اللي أكبر من 12
  const dateHint = sapSheetMonthFirst(body.map((r) => (CI ? r[CI.date] : r[0])));
  const docs = new Map();
  body.forEach((r) => {
    let dateStr, doc, custCode, custName, material, desc, qty, net, status, rej, itemNo = '', lineValue = 0;
    if (CI) {
      const g = (i) => (i >= 0 ? r[i] : '');
      dateStr = g(CI.date); doc = g(CI.doc); custCode = g(CI.cust); custName = g(CI.name);
      material = g(CI.mat); desc = g(CI.desc); qty = g(CI.qty); status = g(CI.status); rej = g(CI.rej);
      const unit = CI.price >= 0 ? toNum(g(CI.price)) : 0;
      const lineVal = CI.value >= 0 ? toNum(g(CI.value)) : 0;
      const q = toNum(qty);
      net = CI.price >= 0 ? unit : (q ? lineVal / q : lineVal);
      itemNo = CI.item >= 0 ? String(g(CI.item) || '').trim() : '';
      lineValue = lineVal;
      out.rawRows++;
    } else {
      const raw = r.length >= 14;
      if (raw) out.rawRows++;
      [dateStr, doc, custCode, custName, material, desc, qty, net, status, rej] = raw
        ? [r[0], r[2], r[4], r[5], r[7], r[8], r[9], r[10], r[13], r[14]]
        : [r[0], r[1], r[2], '', r[3], r[4], r[5], r[6], r[7], ''];
      lineValue = toNum(qty) * toNum(net);
    }
    const d = normSapDate(dateStr, CI ? dateHint : true);
    const docN = String(doc || '').trim();
    if (!docN || !d || !String(material || '').trim()) { if (docN && docN.toLowerCase() !== 'sales document') { out.badRows++; skippedDocs.set(normDoc(docN), !d ? `صف الرقم ده اتخطّى: التاريخ "${String(dateStr || '').trim()}" مش مفهوم` : 'صف الرقم ده اتخطّى: كود الصنف فاضي'); } return; }
    const st = String(status || '').trim().toLowerCase();
    if (st === 'not relevant' || String(rej || '').trim()) { notRelDocs.add(normDoc(docN)); return; }
    const state = st === 'completed' ? 'delivered' : st === 'partially delivered' ? 'partial' : 'pending';
    const k = normDoc(docN);
    if (!rawByDoc.has(k)) rawByDoc.set(k, { doc: docN, date: d, custCode: String(custCode || '').trim(), custName: String(custName || '').trim(), rows: [] });
    rawByDoc.get(k).rows.push({ item: itemNo, material: String(material).trim(), desc: String(desc || '').trim(), qty: toNum(qty), net: toNum(net), lineValue, state });
    if (!out.range.from || d < out.range.from) out.range.from = d;
    if (!out.range.to || d > out.range.to) out.range.to = d;
  });
  // إزالة التكرار بقاعدة إسلام: نفس المستند + نفس رقم البند + نفس التاريخ + نفس قيمة السطر = سطر واحد.
  // الحارس: رقم بند/مادة مختلفة = سطرين حقيقيين مش مكرر. ونفس البند بقيمتين مختلفتين = تعارض بيتعرض للمستخدم يختار.
  const resolveChoices = resolveConflicts || {};
  const pickOf = (ck) => {
    const raw = resolveChoices[ck];
    if (raw === '' || raw === null || raw === undefined) return null;   // مفيش اختيار — مش صفر
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : null;
  };
  const addConflict = (ck, doc, item, rows) => {
    if (!conflicts.has(ck)) conflicts.set(ck, { doc, item, rows: [], resolved: null });
    const c = conflicts.get(ck);
    rows.forEach((r) => { if (!c.rows.includes(r)) c.rows.push(r); });
    return c;
  };
  rawByDoc.forEach((sd, k) => {
    const seen = new Map(), firstByItem = new Map(), kept = [];
    sd.rows.forEach((r) => {
      const mat = String(r.material || '').toLowerCase();
      // رقم البند والمادة جزء من الهوية: مادة مختلفة بنفس رقم البند مش تكرار
      const dk = r.item ? `${r.item}|${mat}|${sd.date}|${r.lineValue}` : `noitem|${mat}|${r.qty}|${r.lineValue}|${sd.date}`;
      const ck = r.item ? `${k}|${r.item}|${mat}` : `noitem|${k}|${mat}`;
      const prev = seen.get(dk);
      if (prev) {
        // نفس السطر بالحرف: الحالة بس مختلفة؟ تبقى مشكلة قرار مش تكرار — تتعرض للمستخدم
        if (prev.state !== r.state) { addConflict(`${ck}|state`, sd.doc, r.item, [prev, r]); return; }
        if (!r.item) { addConflict(`${ck}|noitem`, sd.doc, '', [prev, r]); return; }   // من غير رقم بند ما نحذفش
        out.duplicates++;
        return;
      }
      seen.set(dk, r);
      if (!r.item) { kept.push(r); return; }
      const first = firstByItem.get(ck);
      if (!first) { firstByItem.set(ck, r); kept.push(r); return; }
      const same = Math.abs(first.lineValue - r.lineValue) <= 0.005 && Math.abs(first.qty - r.qty) <= 1e-9;
      if (same) { out.duplicates++; return; }
      const c = addConflict(ck, sd.doc, r.item, [first, r]);
      const pick = pickOf(ck);
      if (pick !== null && pick < c.rows.length) {
        c.resolved = pick;
        const idx = kept.indexOf(first);
        if (idx >= 0) kept[idx] = c.rows[pick];
      }
    });
    docs.set(k, { doc: sd.doc, date: sd.date, custCode: sd.custCode, custName: sd.custName, lines: kept });
  });
  out.conflicts = [...conflicts.entries()].map(([ckey, c]) => ({ key: ckey, doc: c.doc, item: c.item, resolved: c.resolved,
    rows: c.rows.map((r) => ({ material: r.material, desc: r.desc, qty: r.qty, value: r.lineValue, state: r.state })) }));
  out.counts.sapDocs = docs.size;
  if (!docs.size) return out;

  const aggSap = (lines) => {
    const m = new Map();
    lines.forEach((l) => {
      const k = l.material.toLowerCase();
      const a = m.get(k) || { key: k, material: l.material, desc: l.desc, qty: 0, value: 0, states: new Set() };
      a.qty += l.qty; a.value += l.qty * l.net; a.states.add(l.state); m.set(k, a);
    });
    m.forEach((a) => { a.net = a.qty ? a.value / a.qty : 0; a.state = a.states.size === 1 ? [...a.states][0] : (a.states.has('delivered') || a.states.has('partial') ? 'partial' : 'pending'); });
    return m;
  };
  const aggLocal = (o) => {
    const m = new Map(); let dup = false;
    o.items.forEach((it) => {
      const p = pMap.get(it.productId);
      const k = ((p && p.sku) || '').trim().toLowerCase() || `id:${it.productId}`;
      if (m.has(k)) dup = true;
      const a = m.get(k) || { key: k, productId: it.productId, product: p, qty: 0, gross: 0, allDelivered: true, statuses: new Set() };
      a.statuses.add(it.status || 'unconfirmed');
      a.qty += it.qty; a.gross += it.qty * it.unitPrice; if (it.status !== 'delivered') a.allDelivered = false; m.set(k, a);
    });
    const f = 1 - (o.discountRate || 0) / 100;
    m.forEach((a) => { a.net = a.qty ? (a.gross / a.qty) * f / vatDiv : 0; });
    return { map: m, dup };
  };

  // 2) الأوردرات اللي عندك
  const locals = getReportOrders();
  const docKeys = new Set(docs.keys());
  const byNum = new Map();
  locals.forEach((o) => { const n = normDoc(o.orderNumber); if (n) { if (!byNum.has(n)) byNum.set(n, []); byNum.get(n).push(o); } });
  const claimed = new Set();
  const dayMs = 86400000;

  docs.forEach((sd, key) => {
    const customer = cByCode.get(normCode(sd.custCode));
    const cname = customer ? customer.name : `كود ${sd.custCode}`;
    const sapAgg = aggSap(sd.lines);
    let local = null, linkedNow = false;
    const cands = byNum.get(key);
    if (cands && cands.length) local = cands.find((o) => customer && o.customerId === customer.id) || cands[0];
    if (!customer && !local) { const cu = push({ kind: 'customer_unknown', doc: sd.doc, customerName: cname, canApply: false, label: 'عميل مش مسجل', note: `أوردر ${sd.doc} (${sd.lines.length} صنف) اتخطى لأن كود العميل مش مسجل عندك` });
      out.invoices.push({ status: 'sap_only', unknownCustomer: true, doc: sd.doc, customerId: null, customerName: sd.custName || cname, customerCode: sd.custCode, sapCustomerName: sd.custName, orderId: null, invoiceNo: '', date: sd.date, localStatus: null, localDelivered: 0, localTotalItems: 0, sapStatus: sapDocState(sd.lines),
        diffIds: [cu.id], items: [...sapAgg.values()].map((a) => ({ key: a.key, sku: a.material, desc: a.desc, localQty: null, sapQty: a.qty, localNet: null, sapNet: a.net, localState: null, sapState: a.state, diffIds: [] })) });
      return; }

    // مفيش أوردر برقمه: دوّر على فاتورة ليك لنفس العميل (يمكن رقمها ناقص أو غلط).
    // قاعدة واحدة للربط — من غيرها بيتعمل نسخة تانية والأوردر الأصلي بيفضل مكانه (مبيعات وأرصدة مرتين).
    // الشروط كلها لازم تتحقق: نفس العميل · الأوردر من غير رقم طلبية خالص · التاريخ في حدود ٣٠ يوم ·
    // أكتر من نص الأصناف مشتركة · كمية كل صنف مشترك هي هي · الأصناف المشتركة تمثّل نص قيمة كل طرف على الأقل ·
    // مفيش غير مرشّح واحد · مستند الساب مش مرتجع (كمية سالبة).
    let linkTier = '';
    if (!local) {
      const sapKeys = [...sapAgg.keys()].sort().join('|'), t0 = new Date(sd.date).getTime();
      const near = (o) => Math.abs(new Date(o.date).getTime() - t0);
      const linkable = sd.lines.some((l) => l.qty < 0) ? [] : locals.filter((o) => {
        if (o.historicalImport || o.voided || claimed.has(o.id) || o.customerId !== customer.id) return false;
        if (String(o.orderNumber || '').trim()) return false; // عليه رقم طلبية = أوردر تاني، مش بنلمسه
        if (near(o) > 30 * dayMs) return false;
        const lm2 = aggLocal(o).map, ks = [...lm2.keys()], common = ks.filter((k) => sapAgg.has(k));
        if (!common.length) return false;
        if (common.length / (ks.length + sapAgg.size - common.length) < 0.5) return false;
        // نفس الصنف بكمية مختلفة غالباً أوردر تاني أو توريد جزئي — مش بنربطه
        if (common.some((k) => lm2.get(k).qty !== sapAgg.get(k).qty)) return false;
        const val = (m, keys) => keys.reduce((sum, k) => sum + m.get(k).qty * m.get(k).net, 0);
        const localVal = val(lm2, ks), sapVal = val(sapAgg, [...sapAgg.keys()]);
        return localVal > 0 && sapVal > 0 && val(lm2, common) >= 0.5 * localVal && val(sapAgg, common) >= 0.5 * sapVal;
      });
      if (linkable.length === 1) {
        local = linkable[0]; linkedNow = true;
        linkTier = [...aggLocal(local).map.keys()].sort().join('|') === sapKeys ? 'same' : 'partial';
      }
    }

    if (!local) {
      const total = sd.lines.reduce((s, l) => s + l.qty * l.net, 0);
      const md = push({ kind: 'missing_order', doc: sd.doc, customerName: cname, label: 'أوردر في الساب مش عندك', localText: '—', sapText: `${sapAgg.size} صنف — ${sapFmt(total)} ج.م صافي`,
        note: 'هيتضاف كفاتورة جديدة بسعر الساب ×ضريبة، من غير خصم تاجر (السعر صافي أصلاً)', date: sd.date, customerId: customer.id,
        lines: [...sapAgg.values()].map((a) => ({ material: a.material, desc: a.desc, qty: a.qty, net: a.net, state: a.state })) });
      out.invoices.push({ status: 'sap_only', doc: sd.doc, customerId: customer.id, customerName: cname, customerCode: customer.code || sd.custCode, sapCustomerName: sd.custName, orderId: null, invoiceNo: '', date: sd.date, localStatus: null, localDelivered: 0, localTotalItems: 0, sapStatus: sapDocState(sd.lines),
        diffIds: [md.id], items: [...sapAgg.values()].map((a) => ({ key: a.key, sku: a.material, desc: a.desc, localQty: null, sapQty: a.qty, localNet: null, sapNet: a.net, localState: null, sapState: a.state, diffIds: [] })) });
      return;
    }
    claimed.add(local.id);
    const before = out.diffs.length;
    const base = { doc: sd.doc, orderId: local.id, customerName: customer ? customer.name : cname };

    if (linkedNow) {
      // فرق الأيام ظاهر في البند: ربط بفرق أكتر من أسبوع بيتعرض بتاريخ الأوردر عشان إسلام يراجعه قبل التطبيق (أوردرات متكررة بنفس الأصناف)
      const gap = Math.round(Math.abs(new Date(local.date).getTime() - new Date(sd.date).getTime()) / dayMs);
      const gapTxt = gap > 7 ? ` — الأوردر بتاعك بتاريخ ${String(local.date).slice(0, 10)} (فرق ${gap} يوم)، راجعه قبل التطبيق` : '';
      push({ ...base, kind: 'link', label: linkTier === 'partial' ? 'ربط برقم الساب (الأصناف مختلفة)' : 'ربط برقم الساب', localText: `رقمك: ${local.orderNumber || 'فاضي'}`, sapText: sd.doc,
        note: (linkTier === 'partial'
          ? `نفس العميل وتاريخ قريب وأكتر من نص الأصناف مشتركة — بنربطهم بأوردر واحد بدل ما يتعمل نسخة تانية. راجع فروق الأصناف قبل التطبيق`
          : 'نفس العميل ونفس الأصناف في تاريخ قريب — غالباً نفس الأوردر') + gapTxt, sapDate: sd.date });
    }
    if (customer && local.customerId !== customer.id) push({ ...base, kind: 'customer', canApply: false, label: 'عميل مختلف', localText: (cById.get(local.customerId) || {}).name || '(محذوف)', sapText: customer.name });

    const { map: lm, dup } = aggLocal(local);
    const dupNote = dup ? 'الفاتورة فيها نفس الصنف في سطرين — عدّلها يدوي' : '';
    sapAgg.forEach((s, k) => {
      const l = lm.get(k);
      const item = { ...base, key: k, sku: s.material, desc: s.desc || (l && l.product ? l.product.name : '') };
      if (!l) { push({ ...item, kind: 'item_add', label: 'صنف ناقص عندك', localText: 'مش موجود', sapText: `${sapFmt(s.qty)} × ${sapFmt(s.net)}`, qty: s.qty, net: s.net, state: s.state }); return; }
      const canApply = !dup, note = dupNote;
      if (l.qty !== s.qty) push({ ...item, kind: 'qty', label: 'كمية مختلفة', localText: sapFmt(l.qty), sapText: sapFmt(s.qty), productId: l.productId, newQty: s.qty, canApply, note });
      if (comparePrice && Math.abs(l.net - s.net) > Math.max(0.5, (s.net * tol) / 100)) push({ ...item, kind: 'price', label: 'سعر مختلف', localText: `${sapFmt(l.net)} صافي/وحدة`, sapText: `${sapFmt(s.net)} صافي/وحدة`, productId: l.productId, newNet: s.net, canApply, note });
      if (compareStatus && s.state === 'delivered' && !l.allDelivered) push({ ...item, kind: 'status', label: 'حالة تسليم مختلفة', localText: STATE_TXT.pending, sapText: STATE_TXT.delivered, productId: l.productId, newState: 'delivered', canApply, note: note || 'هيتسجّل Delivered بتاريخ التسليم اللي تحدده تحت' });
      else if (compareStatus && s.state !== 'delivered' && l.allDelivered) push({ ...item, kind: 'status', label: 'حالة تسليم مختلفة', localText: STATE_TXT.delivered, sapText: STATE_TXT[s.state], productId: l.productId, newState: s.state === 'partial' ? 'release' : 'confirmed', canApply, note: note || ' تطبيقه بيشيل الصنف من التارجت والمحقق' });
    });
    lm.forEach((l, k) => {
      if (sapAgg.has(k)) return;
      push({ ...base, kind: 'item_remove', key: k, sku: (l.product && l.product.sku) || '', desc: l.product ? l.product.name : '(منتج محذوف)', label: 'صنف زيادة عندك', localText: sapFmt(l.qty), sapText: 'مش موجود', productId: l.productId, canApply: !dup, note: dupNote });
    });
    if (out.diffs.length > before) out.counts.withDiffs++; else out.counts.matchedClean++;
    const mine = out.diffs.slice(before);
    const itemRows = [...new Set([...sapAgg.keys(), ...lm.keys()])].map((k) => {
      const s = sapAgg.get(k), l = lm.get(k);
      return { key: k, sku: s ? s.material : ((l.product && l.product.sku) || ''), desc: (s && s.desc) || (l && l.product ? l.product.name : ''),
        localQty: l ? l.qty : null, sapQty: s ? s.qty : null, localNet: l ? l.net : null, sapNet: s ? s.net : null,
        localState: l ? localItemState(l) : null, sapState: s ? s.state : null, diffIds: mine.filter((d) => d.key === k).map((d) => d.id) };
    });
    out.invoices.push({ status: mine.length ? 'diff' : 'match', doc: sd.doc, customerId: local.customerId, customerName: base.customerName, customerCode: (customer && customer.code) || sd.custCode, sapCustomerName: sd.custName, localOrderNumber: local.orderNumber || '', orderId: local.id, invoiceNo: local.invoiceNo || '', date: sd.date,
      localStatus: local.status || 'unconfirmed', localDelivered: local.items.filter((it) => it.status === 'delivered').length, localTotalItems: local.items.length,
      sapStatus: sapDocState(sd.lines), diffIds: mine.filter((d) => !d.key).map((d) => d.id), items: itemRows });
  });

  // 3) فواتيرك داخل نطاق تواريخ التقرير ومش في الساب (للعلم بس، مفيش إجراء تلقائي)
  const { from, to } = out.range;
  locals.filter((o) => !o.historicalImport && !o.deferred && !claimed.has(o.id) && localDay(o.date) >= from && localDay(o.date) <= to).forEach((o) => {
    const num = String(o.orderNumber || '').trim();
    const cust = (cById.get(o.customerId) || {}).name || '(محذوف)';
    const ld = push({ kind: num ? 'local_only' : 'no_number', doc: num || `فاتورة #${o.invoiceNo || '-'}`, orderId: o.id, customerName: cust, canApply: false,
      label: num ? 'عندك ومش في الساب' : 'فاتورة من غير رقم طلبية', localText: `${sapFmt(o.total)} ج.م — ${localDay(o.date)}`, sapText: '—',
      note: num ? (skippedDocs.get(normDoc(num)) || (notRelDocs.has(normDoc(num)) ? 'كل أسطره في الساب Not Relevant فاتشال من المقارنة' : (String(text).includes(num) ? 'الرقم موجود في اللي الصقته بس مش في عمود Sales Document (الأعمدة ممكن تكون مزاحة)' : 'الرقم ده مش موجود خالص في اللي الصقته (التقرير ممكن يكون ناقص)'))) : 'مقدرتش أطابقها بأي أوردر في التقرير (العميل أو الأصناف مختلفة)' });
    out.invoices.push({ status: 'local_only', doc: num, customerId: o.customerId, customerName: cust, customerCode: (cById.get(o.customerId) || {}).code || '', orderId: o.id, invoiceNo: o.invoiceNo || '', date: localDay(o.date),
      localStatus: o.status || 'unconfirmed', localDelivered: o.items.filter((it) => it.status === 'delivered').length, localTotalItems: o.items.length, sapStatus: null, diffIds: [ld.id],
      items: [...aggLocal(o).map.values()].map((a) => ({ key: a.key, sku: (a.product && a.product.sku) || '', desc: a.product ? a.product.name : '(منتج محذوف)', localQty: a.qty, sapQty: null, localNet: a.net, sapNet: null, localState: localItemState(a), sapState: null, diffIds: [] })) });
  });

  // 4) التعارض: الأوردر المتعارض ما يتطبقش، والسطور المختلفة بتتعرض للمستخدم يختار بنفسه (مفيش اختيار تلقائي)
  const openConflicts = (out.conflicts || []).filter((c) => c.resolved === null);
  if (openConflicts.length) {
    const docsWithConflict = new Set(openConflicts.map((c) => normDoc(c.doc)));
    out.diffs.forEach((d) => { if (docsWithConflict.has(normDoc(d.doc))) d.canApply = false; });
    openConflicts.forEach((c) => {
      const id = `c${++seq}`;
      out.diffs.push({ id, kind: 'sap_conflict', doc: c.doc, item: c.item, canApply: false, label: 'سطر متعارض في الساب',
        localText: '—', sapText: '—', note: `البند ${c.item} جه بقيمتين مختلفتين — اختر السطر الصح`, rows: c.rows });
    });
  }
  return out;
}

function sapResolveProduct(material, desc, unitPrice, res) {
  const sku = String(material).trim().toLowerCase();
  let p = getAll(STORAGE_KEYS.PRODUCTS).find((x) => x.sku && x.sku.trim().toLowerCase() === sku);
  if (!p) {
    p = addProduct({ name: desc || material, sku: material, category: 'مؤرشف | غير موجود في القايمة الحالية', basePrice: unitPrice, openingStock: 0, reorderLevel: 0, description: 'نشأ تلقائياً من مزامنة الساب' });
    updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { discontinued: true });
    res.autoCreatedProducts.push(material);
  }
  return p;
}

/**
 * إصلاح لمرة واحدة: طلبيات مزامنة الساب القديمة اتسجلت بخصم 0% رغم إن العميل عليه خصم.
 * بترفع سعر الوحدة للسعر قبل الخصم وتثبت نسبة خصم العميل، والإجمالي بيفضل زي ما هو بالظبط
 * (عشان كشوف الحساب والساب مايتغيّروش). بتتنفذ مرة واحدة لكل طلبية (sapDiscFixed).
 */
function migrateSapOrderDiscounts() {
  const custById = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  let fixed = 0;
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    if (!o.sapSynced || o.voided || o.sapDiscFixed || (o.discountRate || 0) > 0) return;
    const disc = Number(custById.get(o.customerId)?.discountRate) || 0;
    if (!(disc > 0 && disc < 100)) return;
    const f = 1 - disc / 100;
    const items = o.items.map((it) => ({ ...it, unitPrice: r2(it.unitPrice / f), listPriceAtSale: r2(it.unitPrice / f) }));
    const subtotal = r2(items.reduce((s, i) => s + i.qty * i.unitPrice, 0));
    const total = r2(o.total);
    if (!updateRecord(STORAGE_KEYS.SALES_ORDERS, o.id, { items, subtotal, discountRate: disc, discountAmount: r2(subtotal - total), total, cashDiscount: true, sapDiscFixed: true })) return;
    fixed++;
  });
  return fixed;
}

/** بيطبّق الفروقات المختارة بس (من ناتج previewSapSync). deliveryDate: تاريخ التسليم للأصناف اللي هتتعلّم Delivered (التقرير مفيهوش Goods Issue) */
function applySapSync(diffs, { deliveryDate = null, vatRate = VAT_PCT, confirmZeroPrice = false } = {}) {
  const vatDiv = 1 + (Number(vatRate) || 0) / 100;
  // سطور بسعر صفر: التأكيد بيتطلب مرة واحدة قبل أول كتابة، والإلغاء ما بيغيّرش أي بيانات
  const zeroLines = [];
  (diffs || []).filter((d) => d.canApply).forEach((d) => {
    if (d.kind === 'missing_order') (d.lines || []).forEach((l) => { if (!(Number(l.net) > 0)) zeroLines.push(`${d.doc}: ${l.material}`); });
    else if (d.kind === 'item_add') { if (!(Number(d.net) > 0)) zeroLines.push(`${d.doc}: ${d.sku || d.key || ''}`); }
    else if (d.kind === 'price') { if (!(Number(d.newNet) > 0)) zeroLines.push(`${d.doc}: ${d.sku || d.key || ''}`); }
  });
  if (zeroLines.length && !confirmZeroPrice) {
    return { created: 0, linked: 0, updatedOrders: 0, applied: 0, skipped: [], autoCreatedProducts: [], needsZeroPriceConfirm: zeroLines };
  }
  const dDate = /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate || '') ? deliveryDate : localToday();
  const res = { created: 0, linked: 0, updatedOrders: 0, applied: 0, skipped: [], autoCreatedProducts: [] };
  const byOrder = new Map();
  const fresh = (id) => getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === id);

  diffs.filter((d) => d.canApply).forEach((d) => {
    if (d.kind === 'missing_order') {
      if (getAll(STORAGE_KEYS.SALES_ORDERS).some((o) => !o.voided && String(o.orderNumber || '').trim().toLowerCase() === String(d.doc).toLowerCase())) { res.skipped.push(`${d.doc}: اتضاف قبل كده`); return; }
      const disc = resolveDiscountRate(d.customerId, null);
      const discF = disc >= 100 ? 1 : 1 - disc / 100;
      const items = d.lines.map((l) => {
        const unitPrice = r2((l.net * vatDiv) / discF), p = sapResolveProduct(l.material, l.desc, unitPrice, res);
        const status = l.state === 'delivered' ? 'delivered' : l.state === 'partial' ? 'release' : 'confirmed';
        return { productId: p.id, qty: l.qty, unitPrice, listPriceAtSale: unitPrice, status, ...(status === 'delivered' ? { deliveredAt: dDate } : {}) };
      });
      const subtotal = r2(items.reduce((s, i) => s + i.qty * i.unitPrice, 0)), at = `${d.date}T12:00:00`;
      const discAmt = r2(subtotal * disc / 100), ordTotal = r2(subtotal - discAmt);
      const order = addRecord(STORAGE_KEYS.SALES_ORDERS, {
        customerId: d.customerId, repId: null, items, subtotal, cashDiscount: disc > 0, discountRate: disc, discountAmount: discAmt, total: ordTotal, date: at,
        invoiceNo: nextInvoiceNo(), orderNumber: d.doc, sentByEmail: false, orderNumberUpdatedAt: at,
        archived: false, status: items.every((i) => i.status === 'delivered') ? 'delivered' : 'confirmed', sapSynced: true });
      if (!order) { res.skipped.push(`${d.doc}: تعذّر الحفظ (المساحة؟)`); return; }
      items.forEach((i) => addInventoryTransaction({ productId: i.productId, type: 'out', qty: i.qty, refType: 'sales_order', refId: order.id }));
      syncCashSettlement(order.id);
      logAudit(order.id, 'مزامنة الساب', `اتضافت من تقرير الساب (رقم ${d.doc}) بقيمة ${subtotal.toLocaleString()}`);
      res.created++; res.applied++;
    } else if (d.orderId) {
      if (!byOrder.has(d.orderId)) byOrder.set(d.orderId, []);
      byOrder.get(d.orderId).push(d);
    }
  });

  byOrder.forEach((list, orderId) => {
    const order = fresh(orderId);
    if (!order || order.voided) { res.skipped.push(`${list[0].doc}: الفاتورة مبقتش موجودة`); return; }
    const disc = order.discountRate || 0, gross = (net) => r2((net * vatDiv) / (disc >= 100 ? 1 : 1 - disc / 100));
    const pidByKey = new Map(), structural = list.filter((d) => ['qty', 'price', 'item_add', 'item_remove'].includes(d.kind));
    if (structural.length) {
      let items = order.items.map((it) => ({ productId: it.productId, qty: it.qty, unitPrice: it.unitPrice }));
      structural.forEach((d) => {
        if (d.kind === 'item_remove') items = items.filter((x) => x.productId !== d.productId);
        else if (d.kind === 'item_add') { const p = sapResolveProduct(d.sku, d.desc, gross(d.net), res); pidByKey.set(d.key, p.id); const ex = items.find((x) => x.productId === p.id); if (ex) ex.qty += d.qty; else items.push({ productId: p.id, qty: d.qty, unitPrice: gross(d.net) }); }
        else { const it = items.find((x) => x.productId === d.productId); if (!it) return; if (d.kind === 'qty') it.qty = d.newQty; else it.unitPrice = gross(d.newNet); }
      });
      items = items.filter((x) => x.qty > 0);
      if (!items.length) { res.skipped.push(`${list[0].doc}: التطبيق كان هيفضّي الفاتورة (استخدم إلغاء الطلبية)`); return; }
      try { updateOrderItems(orderId, items); } catch (err) { res.skipped.push(`${list[0].doc}: ${err.message}`); return; }
    }
    // الحالات بعد تعديل الأصناف (الصنف الجديد بيتضاف Confirmed، وبعدين بنظبط حالته)
    list.forEach((d) => {
      const target = d.kind === 'status' ? d.newState : (d.kind === 'item_add' && d.state !== 'pending') ? (d.state === 'delivered' ? 'delivered' : 'release') : null;
      if (!target) return;
      const pid = d.kind === 'status' ? d.productId : pidByKey.get(d.key);
      (fresh(orderId).items || []).forEach((it, idx) => { if (it.productId === pid && it.status !== target) updateOrderItemStatus(orderId, idx, target, target === 'delivered' ? dDate : null); });
    });
    const link = list.find((d) => d.kind === 'link');
    if (link) { updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { orderNumber: link.doc, orderNumberUpdatedAt: `${link.sapDate}T12:00:00`, deferred: false }); res.linked++; }
    logAudit(orderId, 'مزامنة الساب', list.map((d) => `${d.label}${d.sku ? ' (' + d.sku + ')' : ''}: ${d.localText} - ${d.sapText}`).join(' | '));
    res.updatedOrders++; res.applied += list.length;
  });
  return res;
}

// ------------------------------------------------------------
// ATP والمتاح الفعلي: الـ Remaining من آخر ملف ساب ناقص أوردراتك اللي لسه مش داخلة فيه (من غير رقم طلبية، أو اتحجزت بعد الملف، ومش مؤجَّلة)
// ------------------------------------------------------------
const isFS90Product = (p, pxx) => !!p && (hasCat(p.category, 'بوتاجازات') || String(pxx || '').trim().toUpperCase() === 'FS90');

/**
 * آخر دفعة استيراد لملف ATP: تاريخها وعدد أصنافها.
 * آخر ملف هو المرجع: أي صنف مش موجود فيه مالوش ATP خالص، وسجله القديم بيفضل في اللوج للتاريخ بس.
 */
function getAtpBatch() {
  const stored = getSetting('atpLatestBatch', null);
  if (stored && stored.date) return stored;
  // توافق مع بيانات اتسجلت قبل ما نضيف علامة الدفعة: أحدث تاريخ مسجّل على أكتر من صف = آخر ملف اتستورد.
  const counts = new Map();
  getAll(STORAGE_KEYS.STOCK_STATUS).forEach((s) => counts.set(s.date, (counts.get(s.date) || 0) + 1));
  let date = '', count = 0;
  counts.forEach((n, d) => { if (n >= 2 && d > date) { date = d; count = n; } });
  return date ? { date, count, derived: true } : null;
}

/** آخر تحديث لكل صنف، من آخر دفعة استيراد بس — اللي مش في آخر ملف مابيظهرش كإن ليه ATP */
/** وقت آخر «بدء شهر جديد» للمخزون (تصفير المتاح والجاي). null = مفيش تصفير. */
function getAtpClearedAt() {
  const r = getSetting('atpReset', null);
  return r && r.clearedAt ? r.clearedAt : null;
}

/** بيانات آخر تصفير (للعرض والتراجع) */
function getAtpResetInfo() {
  return getSetting('atpReset', null);
}

/**
 * بدء شهر جديد للمخزون: المتاح والجاي بيبقوا صفر وكل الأصناف «مش في آخر ملف»،
 * لحد ما يتستورد ملف ATP الجديد. السجل ما بيتمسحش — بنحط علامة وقت بس، فكل الصفوف
 * القديمة بتتشال من العرض والملف الجديد (تاريخه بعد العلامة) بيبقى هو الفعّال.
 * قابل للتراجع بـ undoAtpReset().
 */
function resetAtpIncoming() {
  const live = getLatestAtpPerProduct();
  const count = live.size;
  const now = new Date().toISOString();
  // تصفير تاني قبل أي استيراد جديد: بنحافظ على prevBatch الأصلي، عشان التراجع يرجّع الشهر اللي قبله فعلًا.
  const prev = getSetting('atpReset', null);
  const batch = getSetting('atpLatestBatch', null);
  const noImportSince = prev && !(batch && batch.date && batch.date > prev.clearedAt);
  const prevBatch = noImportSince ? (prev.prevBatch || null) : batch;
  setSetting('atpReset', { clearedAt: now, count, prevBatch });
  setSetting('atpLatestBatch', null);
  logAudit('', 'بدء شهر جديد للمخزون', `اتصفّر المتاح والجاي لـ ${count} صنف (السجل محفوظ — قابل للتراجع)`);
  return { clearedAt: now, count };
}

/** تراجع عن التصفير: بيرجّع المتاح والجاي زي ما كانوا قبل «بدء شهر جديد». */
function undoAtpReset({ force = false } = {}) {
  const r = getSetting('atpReset', null);
  if (!r) return null;
  // لو اتحمّل ملف جديد بعد التصفير، التراجع هيرجّع صفوف الشهر القديم للأصناف اللي سقطت من الملف الجديد.
  const batch = getSetting('atpLatestBatch', null);
  if (!force && batch && batch.date && batch.date > r.clearedAt) return { blocked: true, batchDate: batch.date, clearedAt: r.clearedAt };
  setSetting('atpLatestBatch', r.prevBatch || null);
  setSetting('atpReset', null);
  logAudit('', 'تراجع عن بدء شهر جديد', `رجّع المتاح والجاي لـ ${r.count} صنف`);
  return { count: r.count, restoredAt: r.clearedAt };
}

function getLatestAtpPerProduct() {
  const batch = getAtpBatch(), cleared = getAtpClearedAt(), latest = new Map();
  getAll(STORAGE_KEYS.STOCK_STATUS).forEach((s) => {
    if (cleared && s.date <= cleared) return; // اتشال ببدء شهر جديد
    if (batch && s.date < batch.date) return; // سطر من ملف قديم
    const c = latest.get(s.productId);
    if (!c || s.date > c.date) latest.set(s.productId, s);
  });
  return latest;
}

/**
 * أصناف ليها سجل ATP قديم بس مش موجودة في آخر ملف من الشركة.
 * بتفضل في قايمة المنتجات بعلامة «مش في آخر ملف»، ومش بتدخل في التجاوزات ولا المتاح الفعلي.
 */
function getAtpDroppedProductIds() {
  const live = getLatestAtpPerProduct();
  const seen = new Set(getAll(STORAGE_KEYS.STOCK_STATUS).map((s) => s.productId));
  return new Set([...seen].filter((id) => !live.has(id))); // ليه سجل، ومش داخل في المتاح الحالي
}

/**
 * إضافة أكواد من ملف ATP كمنتجات بالسعر اللي يكتبه إسلام. rows: [{sku, price}].
 * اللي من غير سعر بيتساب (مفيش منتج بسعر 0 بيتعمل)، والموجود بالفعل بيتخطى — بنفس تطبيع الكود (trim + lowercase) اللي الاستيراد بيستخدمه.
 */
function addProductsFromAtpRows(rows) {
  const existing = new Set(getAll(STORAGE_KEYS.PRODUCTS).map((p) => String(p.sku || '').trim().toLowerCase()).filter(Boolean));
  const out = { added: 0, noPrice: [], existing: [] };
  (rows || []).forEach((r) => {
    const sku = String((r && r.sku) || '').trim(), key = sku.toLowerCase();
    if (!sku) return;
    const price = Number(r && r.price);
    if (!(price > 0)) { out.noPrice.push(sku); return; }
    if (existing.has(key)) { out.existing.push(sku); return; }
    const p = addProduct({ name: sku, sku, basePrice: price, description: '' });
    if (!p) { out.noPrice.push(sku); return; }
    existing.add(key);
    out.added++;
  });
  return out;
}

/** خريطة productId <i class="ic" data-ic="left"></i> {remaining, atp, incoming, pending, effective, date, pxxGroup} (الأصناف اللي ليها Remaining من الساب بس) */
function buildAtpMap() {
  const latest = getLatestAtpPerProduct();
  const pending = new Map(), unbooked = new Map();
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    if (o.voided || o.historicalImport || o.sapSynced || o.deferred || !o.createdAt) return;
    // قاعدة 12/13: أي طلبية اتأكدت (Confirmed) بعد تاريخ آخر ملف ATP بتتخصم من المتاح فوراً، والملف الجاي هو الحقيقة.
    // اللي لسه Unconfirmed بيظهر في عمود «لسه ما اتحجزش» ومش بيتخصم مهما كان فيها ختم قديم.
    // الأوردر اللي على الساب (ليه رقم طلبية) الساب نفسه بيحسبه في عمود Orders جوه ملف ATP، فمعياره يوم الحجز على
    // الساب مش وقت التأكيد في البرنامج: اتحجز في يوم الملف أو قبله → الملف حسبه خلاص (ده اللي كان بيتخصم مرتين
    // لما يتأكد بعد الملف، والمتاح كان بينزل سالب)، واتحجز بعد يوم الملف → بيتخصم هنا لحد ما الملف الجديد ينزل.
    // الأوردر اللي لسه مش على الساب (من غير رقم) مفيش حد بيحسبه غيرنا، فمعياره وقت التأكيد زي ما كان.
    const hasSapNo = !!(o.orderNumber && String(o.orderNumber).trim());
    const sapDay = hasSapNo ? String(o.bookedAt || o.orderNumberUpdatedAt || '').slice(0, 10) : '';
    const basis = o.status === 'unconfirmed' ? null : (o.bookedAt || o.orderNumberUpdatedAt || o.confirmedAt || o.createdAt || null);
    o.items.forEach((it) => {
      const st = latest.get(it.productId);
      if (!st) return;
      const fileDay = String(st.date || '').slice(0, 10);
      const counts = !!basis && (sapDay ? sapDay > fileDay : basis > st.date);
      if (!basis && it.status !== 'delivered') unbooked.set(it.productId, (unbooked.get(it.productId) || 0) + it.qty);
      if (counts) pending.set(it.productId, (pending.get(it.productId) || 0) + it.qty);
    });
  });
  const map = new Map();
  latest.forEach((st, pid) => {
    if (st.remaining === null || st.remaining === undefined) return;
    const pend = pending.get(pid) || 0;
    map.set(pid, { remaining: st.remaining, atp: st.atp, incoming: st.incoming, orders: st.orders, pxxGroup: st.pxxGroup || '', date: st.date, pending: pend, unbooked: unbooked.get(pid) || 0, effective: st.remaining - pend });
  });
  return map;
}

/**
 * فرق بين الـ Remaining الجاي من الداشبورد والمحسوب (ATP − Orders).
 * الرقم المعروض دايمًا هو رقم الداشبورد؛ ده فحص بس عشان لو الاتنين مش متساويين يبان.
 */
function atpRemainingMismatch(st) {
  if (!st) return null;
  const calc = (Number(st.atp) || 0) - (Number(st.orders) || 0), imported = Number(st.remaining);
  return imported === calc ? null : { imported, calc, diff: imported - calc };
}

/** كام يوم فات من آخر تحديث ATP (null لو لسه ما اتحدّثش خالص) */
function getAtpAgeDays() {
  const last = [...getLatestAtpPerProduct().values()].reduce((m, s) => (s.date > m ? s.date : m), '');
  return last ? Math.floor((Date.now() - new Date(last).getTime()) / 86400000) : null;
}

/**
 * فحص أصناف فاتورة (جديدة أو معدّلة) مقابل المتاح الفعلي. items: [{productId, qty}].
 * orderId (للتعديل): المطلوب = الزيادة عن الكمية القديمة بس. over = الرصيد بعد الأوردر هيبقى سالب.
 */
function checkSaleAgainstAtp(items, { orderId = null } = {}) {
  const map = buildAtpMap(), pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const old = new Map();
  if (orderId) { const o = getAll(STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId); if (o && o.deferred) return []; if (o) o.items.forEach((it) => old.set(it.productId, (old.get(it.productId) || 0) + it.qty)); }
  const want = new Map();
  items.forEach((it) => want.set(it.productId, (want.get(it.productId) || 0) + (Number(it.qty) || 0)));
  const out = [];
  want.forEach((qty, pid) => {
    const p = pMap.get(pid), a = map.get(pid), need = Math.max(qty - (old.get(pid) || 0), 0);
    const base = { productId: pid, sku: (p && p.sku) || '', name: p ? p.name : '?', qty, need };
    if (!a) { out.push({ ...base, hasAtp: false, over: false }); return; }
    const after = a.effective - need;
    out.push({ ...base, hasAtp: true, effective: a.effective, remaining: a.remaining, pending: a.pending, incoming: a.incoming, after, over: need > 0 && after < 0, fs90: isFS90Product(p, a.pxxGroup) });
  });
  return out;
}

/** أصناف في تجاوز (سالب) وأصناف قريبة من النفاد، ومعاها الفواتير الشغالة (غير المؤرشفة وغير المسلَّمة) اللي فيها الصنف */
function getAtpWatchlist({ watchMax = 2 } = {}) {
  const map = buildAtpMap();
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name]));
  const active = getActiveOrders();
  const ordersFor = (pid) => active.flatMap((o) => o.items.filter((it) => it.productId === pid && it.status !== 'delivered')
    .map((it) => ({ orderId: o.id, customerId: o.customerId, invoiceNo: o.invoiceNo, orderNumber: o.orderNumber, customerName: cMap.get(o.customerId) || '(محذوف)', qty: it.qty })));
  const negatives = [], covered = [], watch = [];
  map.forEach((a, pid) => {
    const p = pMap.get(pid);
    if (!p || isProductHidden(p)) return;
    const row = { productId: pid, sku: p.sku || '', name: p.name, remaining: a.remaining, effective: a.effective, pending: a.pending, unbooked: a.unbooked, incoming: a.incoming, fs90: isFS90Product(p, a.pxxGroup) };
    if (a.effective < 0 || a.remaining < 0) {
      // العجز = الناقص بعد كل الحجوزات، وبيتعرض جنبه الجاي. لو الجاي يغطيه بيتعلّم «متغطي بالجاي» (قاعدة إسلام).
      const shortfall = Math.max(-a.effective, 0) || Math.max(-a.remaining, 0);
      const cover = a.incoming || 0;
      const coveredByIncoming = cover > 0 && cover >= shortfall;
      if (coveredByIncoming) covered.push(pid);
      negatives.push({ ...row, orders: ordersFor(pid), shortfall, cover, coveredByIncoming });
    } else if (a.effective <= watchMax) watch.push(row);
  });
  negatives.sort((x, y) => Number(x.coveredByIncoming) - Number(y.coveredByIncoming) || Number(y.fs90) - Number(x.fs90) || x.effective - y.effective);
  watch.sort((x, y) => Number(y.fs90) - Number(x.fs90) || x.effective - y.effective);
  return { ageDays: getAtpAgeDays(), negatives, coveredCount: covered.length, watch, productsWithAtp: map.size };
}

// ------------------------------------------------------------
// الكميات المؤجَّلة: بتقسّم طلبية لجزء محجوز على الساب وجزء مؤجَّل (طلبية مؤجَّلة منفصلة من غير رقم طلبية)،
// لحد ما الكمية تتوفر وتتحجز. المؤجَّل مش بيتخصم من المتاح الفعلي ومش بيظهر في تنبيه تجديد الحجز ولا في المحقق (لأنه مش مسلَّم).
// ------------------------------------------------------------

/**
 * تقسيم طلبية: deferQty = { productId: الكمية اللي تتأجل }. الصنف المسلَّم ما بيتأجلش.
 * الطلبية الأصلية بتفضل بالباقي (نفس الرقم والحالة)، والمؤجَّل بيتعمل كطلبية جديدة لنفس العميل بنفس الأسعار والخصم ومربوطة بالأصلية.
 * إجمالي رصيد العميل ما بيتغيّرش (اللي اتشال من الأصلية اتضاف للمؤجَّلة).
 */
function splitOrder(orderId, deferQty) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order || order.voided) return null;
  const left = new Map(Object.entries(deferQty || {}).map(([k, v]) => [k, Math.max(Math.floor(Number(v) || 0), 0)]));
  const keep = [], defer = [];
  order.items.forEach((it) => {
    const want = it.status === 'delivered' ? 0 : Math.min(left.get(it.productId) || 0, it.qty);
    if (want > 0) left.set(it.productId, left.get(it.productId) - want);
    if (it.qty - want > 0) keep.push({ productId: it.productId, qty: it.qty - want, unitPrice: it.unitPrice });
    if (want > 0) defer.push({ productId: it.productId, qty: want, unitPrice: it.unitPrice, listPriceAtSale: it.listPriceAtSale ?? it.unitPrice, status: 'confirmed' });
  });
  if (!defer.length) return null;
  if (!keep.length) throw new Error('مينفعش تأجّل الطلبية كلها بالتقسيم — سيبها من غير رقم طلبية على الساب لحد ما تتوفر.');
  {
    const retQ = new Map(), keepQ = new Map();
    validReturns().filter((r) => r.orderId === orderId).forEach((r) => r.items.forEach((ri) => retQ.set(ri.productId, (retQ.get(ri.productId) || 0) + ri.qty)));
    keep.forEach((i) => keepQ.set(i.productId, (keepQ.get(i.productId) || 0) + i.qty));
    retQ.forEach((q, pid) => { if ((keepQ.get(pid) || 0) < q) throw new Error('مينفعش تأجّل كمية تخلّي الباقي في الطلبية أقل من المرتجع المسجّل عليها'); });
  }

  const discountRate = order.discountRate || 0;
  const subtotal = defer.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const discountAmount = subtotal * (discountRate / 100);
  const child = addRecord(STORAGE_KEYS.SALES_ORDERS, {
    customerId: order.customerId, repId: order.repId || null, items: defer, subtotal, cashDiscount: discountRate > 0, discountRate, discountAmount, total: subtotal - discountAmount,
    date: order.date, invoiceNo: nextInvoiceNo(), orderNumber: null, sentByEmail: false, orderNumberUpdatedAt: order.date,
    archived: false, status: 'unconfirmed', deferred: true, deferredFrom: order.id, deferredFromInvoice: order.invoiceNo || '',
    ...(order.cookerCredit ? { cookerCredit: true, creditDays: order.creditDays, creditSettled: !!order.creditSettled } : {}), // الجزء المؤجَّل يفضل ائتمان بوتاجاز بنفس المدة
  });
  if (!child) throw new Error('تعذّر حفظ الطلبية المؤجَّلة — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');
  defer.forEach((i) => addInventoryTransaction({ productId: i.productId, type: 'out', qty: i.qty, refType: 'sales_order', refId: child.id }));
  const parent = updateOrderItems(orderId, keep); // بيعيد حساب الإجمالي وحركات المخزون للباقي
  const pNames = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p.sku || p.name]));
  const txt = defer.map((i) => `${pNames.get(i.productId) || '?'} × ${i.qty}`).join('، ');
  logAudit(orderId, 'تأجيل كميات', `اتنقل لطلبية مؤجَّلة (فاتورة #${child.invoiceNo}): ${txt}`);
  logAudit(child.id, 'طلبية مؤجَّلة', `اتقسمت من فاتورة #${order.invoiceNo || '-'}: ${txt}`);
  return { parent, child };
}

/** تعليم طلبية كاملة كمؤجَّلة (لو كل أصنافها هتتأجل، فمفيش حاجة تفضل في الأصلية) */

/**
 * الفاتورة عليها أمر ساب (رقم طلبية)؟ معناه إن الفاتورة كلها بقت Sales Document على الساب،
 * فأي صنف فيها — حتى لو حالته المحلية confirmed — كميته محجوزة/مفوترة على الساب خلاص.
 */
function hasSapOrderNumber(order) {
  return !!(order && String(order.orderNumber || '').trim());
}

/**
 * سبب إن الفاتورة كلها مش هينفع يتفصل منها صنف. null = ينفع.
 * مصدر واحد للحقيقة للشاشة وللتنفيذ مع بعض.
 */
function splitBlockedReason(order) {
  if (!order) return 'الطلبية مش موجودة';
  if (order.voided) return 'الطلبية ملغية — مفيش حاجة تتفصل منها';
  if (order.unconfirmedSplit) return 'الفاتورة دي أصلاً بدون رقم — مفيش أصناف تتفصل منها';
  if (hasSapOrderNumber(order)) return `مفيش فصل من الفاتورة دي — عليها أمر ساب ${String(order.orderNumber).trim()}، وكل أصنافها محجوزة على الساب. لو اتفصلت هتتحجز تاني لنفس الكمية.`;
  return null;
}

/**
 * الصنف ينفع يتفصل في فاتورة بدون رقم؟
 * «لسه ما نزلش على الساب» = حالته مش release (صرف) ولا delivered (تسليم)، ومفيش عليه تاريخ تسليم مسجّل،
 * والفاتورة نفسها مش عليها أمر ساب (لو عليها أمر ساب، كل أصنافها محجوزة على الساب).
 * مصدر واحد للحقيقة: الشاشة بتستخدمه عشان توري مربع التحديد، وsplitUnconfirmedItems بيتحقق بيه قبل التنفيذ.
 * ملاحظة: الأصناف اللي بتتضاف لفاتورة جديدة بتتخزن confirmed افتراضياً — وده مش معناه إنها على الساب،
 * إلا لو الفاتورة عليها رقم طلبية ساب، ساعتها هي فعلاً على الساب.
 */
function isItemSplittable(item, order) {
  if (!item) return false;
  if (order && splitBlockedReason(order)) return false;
  const st = item.status || 'unconfirmed';
  if (st === 'release' || st === 'delivered') return false;
  if (item.deliveredAt) return false;
  return true;
}

/** بيفصل أصناف مش مؤكدة على الساب من الطلبية لفاتورة منفصلة من غير رقم فاتورة ولا رقم طلبية.
 *  الباقي بيفضل في الطلبية الأصلية. مفيش أي حساب بيتغيّر — نفس الكميات ونفس الأسعار، بس متوزعة على فاتورتين. */
function splitUnconfirmedItems(orderId, productIds) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order || order.voided) throw new Error('الطلبية مش موجودة أو ملغية');
  const blocked = splitBlockedReason(order); // فاتورة بدون رقم، ملغية، أو عليها أمر ساب = مفيش فصل خالص
  if (blocked) throw new Error(blocked);
  const ids = new Set((productIds || []).map(String));
  if (!ids.size) throw new Error('مفيش أصناف محددة');
  const move = order.items.filter((it) => ids.has(it.productId));
  if (!move.length) throw new Error('الأصناف المحددة مش في الطلبية');
  const bad = move.filter((it) => !isItemSplittable(it));
  if (bad.length) {
    const badNames = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p.sku || p.name]));
    throw new Error(`فيه أصناف اتصرفت أو اتسلّمت ضمن المحدد (${bad.map((it) => badNames.get(it.productId) || '?').join('، ')}) — دي مش هينفع تتنقل لفاتورة تانية`);
  }
  const keep = order.items.filter((it) => !ids.has(it.productId));
  if (!keep.length) throw new Error('مينفعش تفصل كل أصناف الطلبية — لازم يفضل صنف واحد على الأقل');
  const retQ = new Map();
  validReturns().filter((r) => r.orderId === orderId).forEach((r) => r.items.forEach((ri) => retQ.set(ri.productId, (retQ.get(ri.productId) || 0) + ri.qty)));
  if (move.some((it) => retQ.get(it.productId))) throw new Error('فيه مرتجع مسجّل على الأصناف دي — مش هينفع تتنقل');

  const discountRate = order.discountRate || 0;
  const subtotal = move.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const discountAmount = subtotal * (discountRate / 100);
  const child = addRecord(STORAGE_KEYS.SALES_ORDERS, {
    customerId: order.customerId, repId: order.repId || null,
    items: move.map((i) => ({
      productId: i.productId, qty: i.qty, unitPrice: i.unitPrice,
      ...(i.listPriceAtSale != null ? { listPriceAtSale: i.listPriceAtSale } : {}),
      status: 'unconfirmed' })),
    subtotal, cashDiscount: discountRate > 0, discountRate, discountAmount, total: subtotal - discountAmount,
    date: order.date, invoiceNo: null, orderNumber: null, sentByEmail: false, archived: false,
    status: 'unconfirmed', deferred: false,
    splitFrom: order.id, splitFromInvoice: order.invoiceNo || '', unconfirmedSplit: true,
    ...(order.cookerCredit ? { cookerCredit: true, creditDays: order.creditDays, creditSettled: !!order.cookerCredit && !!order.creditSettled } : {}) });
  if (!child) throw new Error('تعذّر حفظ الفاتورة الجديدة — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');
  // الطلبية المستوردة تاريخياً مالهاش حركات مخزون، فما نضيفش ليها حركة للجزء اللي اتفصل
  if (!order.historicalImport) move.forEach((i) => addInventoryTransaction({ productId: i.productId, type: 'out', qty: i.qty, refType: 'sales_order', refId: child.id }));
  const parent = updateOrderItems(orderId, keep);
  const pNames = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p.sku || p.name]));
  const txt = move.map((i) => `${pNames.get(i.productId) || '?'} × ${i.qty}`).join('، ');
  logAudit(orderId, 'فصل أصناف غير مؤكدة', `اتنقلت لفاتورة بدون رقم: ${txt}`);
  logAudit(child.id, 'فاتورة بدون رقم', `اتفصلت من ${order.invoiceNo ? `فاتورة #${order.invoiceNo}` : 'طلبية بدون رقم'}: ${txt}`);
  return { parent, child };
}

function markOrderDeferred(orderId) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return null;
  logAudit(orderId, 'طلبية مؤجَّلة', 'الكمية كلها اتأجلت لحد ما تتوفر');
  return updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { deferred: true, orderNumber: null });
}

/** المؤجَّلة: كل طلبية ومعاها المتاح الفعلي لكل صنف، والكمية اللي تنفع تتحجز دلوقتي (الأقدم الأول، من غير ما طلبيتين يحجزوا نفس الكمية) */
function getDeferredOrders() {
  const map = buildAtpMap();
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name]));
  const pool = new Map();
  map.forEach((a, pid) => pool.set(pid, Math.max(a.effective, 0)));
  const rank = { ready: 0, partial: 1, unknown: 2, wait: 3 };
  return getReportOrders().filter((o) => o.deferred).sort((a, b) => new Date(a.date) - new Date(b.date)).map((o) => {
    const items = o.items.map((it) => {
      const a = map.get(it.productId), p = pMap.get(it.productId);
      let canBook = it.qty, state = 'unknown';
      if (a) { const avail = pool.get(it.productId) || 0; canBook = Math.min(it.qty, avail); pool.set(it.productId, avail - canBook); state = canBook >= it.qty ? 'ready' : canBook > 0 ? 'partial' : 'wait'; }
      return { productId: it.productId, sku: (p && p.sku) || '', name: p ? p.name : '?', qty: it.qty, canBook, state, effective: a ? a.effective : null, incoming: a ? a.incoming : null, fs90: isFS90Product(p, a && a.pxxGroup) };
    });
    const known = items.filter((i) => i.state !== 'unknown');
    const state = !known.length ? 'unknown' : known.every((i) => i.state === 'ready') ? 'ready' : known.some((i) => i.canBook > 0) ? 'partial' : 'wait';
    return { order: o, customerName: cMap.get(o.customerId) || '(محذوف)', fromInvoice: o.deferredFromInvoice || '', items, state };
  }).sort((a, b) => rank[a.state] - rank[b.state]);
}

/**
 * بعد ما تحجز المؤجَّلة على الساب: بتاخد رقم الطلبية وتبقى طلبية عادية (بتدخل في المتاح الفعلي وعد تجديد الحجز).
 * bookQty = { productId: الكمية اللي اتحجزت فعلاً }. اللي ما اتحجزش بيتنقل لطلبية مؤجَّلة جديدة. من غير bookQty = كله اتحجز.
 */
function releaseDeferredOrder(orderId, orderNumber, bookQty = null) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  const num = String(orderNumber || '').trim();
  if (!order || !order.deferred) return null;
  if (!num) throw new Error('اكتب رقم الطلبية على الساب');
  const totals = new Map();
  order.items.forEach((it) => totals.set(it.productId, (totals.get(it.productId) || 0) + it.qty));
  const leftover = {};
  let booked = 0;
  totals.forEach((q, pid) => {
    const b = bookQty && bookQty[pid] !== undefined ? Math.min(Math.max(Math.floor(Number(bookQty[pid]) || 0), 0), q) : q;
    booked += b;
    if (q - b > 0) leftover[pid] = q - b;
  });
  if (booked <= 0) throw new Error('مفيش كمية محجوزة — اكتب كمية أكبر من صفر لصنف واحد على الأقل');
  let child = null;
  if (Object.keys(leftover).length) child = splitOrder(orderId, leftover).child;
  const now = new Date().toISOString();
  const updated = updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { deferred: false, orderNumber: num, orderNumberUpdatedAt: now, bookedAt: now });
  logAudit(orderId, 'تم الحجز على الساب', `رقم الطلبية ${num}${child ? ` — والباقي فضل مؤجَّل (فاتورة #${child.invoiceNo})` : ''}`);
  return { order: updated, leftover: child };
}

/** المتاح الفعلي لكل صنف في طلبية معيّنة (لتحديد الكمية اللي تفضل محجوزة عند التقسيم) */
function getOrderAtpAvailability(orderId) {
  const order = getAll(STORAGE_KEYS.SALES_ORDERS).find((o) => o.id === orderId);
  if (!order) return {};
  const map = buildAtpMap(), qty = new Map();
  order.items.forEach((it) => qty.set(it.productId, (qty.get(it.productId) || 0) + it.qty));
  const out = {};
  qty.forEach((q, pid) => { const a = map.get(pid); if (a) out[pid] = { effective: a.effective, availableForOrder: a.effective + q, incoming: a.incoming }; });
  return out;
}

// ------------------------------------------------------------
// أسعار العروض على أوردرات اتسلمت فعلاً: بتستبدل سعر اللست (RRP) بسعر العرض على الأصناف المسلَّمة من تاريخ معيّن.
// previewPromoPrices للقراءة بس، وapplyPromoPrices هو اللي بيغيّر. خصم التاجر بيفضل متطبق فوق سعر العرض، والإجمالي بيتعاد حسابه.
// ------------------------------------------------------------

/** text: سطر لكل صنف: الكود <i class="ic" data-ic="left"></i> RRP <i class="ic" data-ic="left"></i> سعر العرض (تاب أو مسافتين أو ;). fromDate: YYYY-MM-DD شامل. */
function previewPromoPrices(text, { fromDate = '', includeUndelivered = false, tolerance = 1 } = {}) {
  const promos = new Map();
  String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => {
    let t = l.split(/\t+|;|\s{2 }/).map((x) => x.trim()).filter(Boolean);
    if (t.length < 3) t = l.split(/\s+/);
    if (t.length < 3) return;
    const rrp = toNum(t[1]), promo = toNum(t[2]);
    if (!t[0] || !(promo > 0)) return; // صف العناوين أو سطر مش مفهوم
    promos.set(t[0].toLowerCase(), { sku: t[0], rrp, promo });
  });
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  const pMap = new Map(products.map((p) => [p.id, p]));
  const customers = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name]));
  const skuSeen = new Set(products.filter((p) => p.sku).map((p) => p.sku.trim().toLowerCase()));
  const returned = new Set();
  validReturns().forEach((r) => r.items.forEach((ri) => returned.add(`${r.orderId}|${ri.productId}`)));
  const rows = [], matched = new Set();
  let seq = 0;
  getReportOrders().forEach((o) => {
    const disc = o.discountRate || 0;
    o.items.forEach((it, idx) => {
      const p = pMap.get(it.productId);
      const pr = p && p.sku ? promos.get(p.sku.trim().toLowerCase()) : null;
      if (!pr) return;
      const delivered = it.status === 'delivered';
      const when = localDay(delivered ? (it.deliveredAt || o.deliveredAt || o.date) : o.date);
      if (delivered ? when < fromDate : !includeUndelivered) return;
      matched.add(pr.sku.toLowerCase());
      const old = it.unitPrice;
      const status = Math.abs(old - pr.promo) < 0.01 ? 'already' : Math.abs(old - pr.rrp) <= Math.max(Number(tolerance) || 0, 0) ? 'apply' : 'other';
      rows.push({
        id: `p${++seq}`, status, orderId: o.id, itemIdx: idx, productId: it.productId, sku: pr.sku, customerName: customers.get(o.customerId) || '(محذوف)',
        invoiceNo: o.invoiceNo || '', orderNumber: o.orderNumber || '', date: when, delivered, qty: it.qty, oldPrice: old, newPrice: pr.promo, rrp: pr.rrp, discountRate: disc,
        delta: Math.round(it.qty * (pr.promo - old) * (1 - disc / 100) * 100) / 100, hasReturn: returned.has(`${o.id}|${it.productId}`), historical: !!o.historicalImport });
    });
  });
  rows.sort((a, b) => a.customerName.localeCompare(b.customerName, 'ar') || a.date.localeCompare(b.date));
  const list = [...promos.values()];
  return {
    rows, promoCount: promos.size,
    notInCatalog: list.filter((x) => !skuSeen.has(x.sku.toLowerCase())).map((x) => x.sku),
    noItems: list.filter((x) => skuSeen.has(x.sku.toLowerCase()) && !matched.has(x.sku.toLowerCase())).map((x) => x.sku) };
}

/** بيطبّق الصفوف المختارة بس (من previewPromoPrices). أي صنف سعره اتغيّر من ساعة المعاينة بيتخطى. */
function applyPromoPrices(chosen) {
  const res = { orders: 0, items: 0, valueChange: 0, skipped: [] };
  const byOrder = new Map();
  chosen.forEach((r) => { if (!byOrder.has(r.orderId)) byOrder.set(r.orderId, []); byOrder.get(r.orderId).push(r); });
  byOrder.forEach((list, orderId) => {
    const o = getAll(STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
    if (!o || o.voided) { res.skipped.push(`فاتورة ${list[0].invoiceNo || '-'}: مبقتش موجودة`); return; }
    const items = o.items.map((it) => ({ ...it }));
    const done = [];
    list.forEach((r) => {
      const it = items[r.itemIdx];
      if (!it || it.productId !== r.productId || Math.abs(it.unitPrice - r.oldPrice) > 0.01) { res.skipped.push(`${r.sku} في فاتورة ${r.invoiceNo || '-'}: السعر اتغيّر من وقت المعاينة`); return; }
      it.promoPrevPrice = it.unitPrice;
      if (!(it.listPriceAtSale > r.newPrice)) it.listPriceAtSale = it.unitPrice; // عشان بادج "عرض" والنسخة للعميل يوضّحوا سعر اللست
      it.unitPrice = r.newPrice;
      done.push(r);
    });
    if (!done.length) return;
    const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
    const discountAmount = subtotal * ((o.discountRate || 0) / 100);
    const total = subtotal - discountAmount;
    if (!updateRecord(STORAGE_KEYS.SALES_ORDERS, orderId, { items, subtotal, discountAmount, total, editedAt: new Date().toISOString() })) { res.skipped.push(`فاتورة ${o.invoiceNo || '-'}: تعذّر الحفظ`); return; }
    syncCashSettlement(orderId);
    logAudit(orderId, 'تطبيق سعر عرض', `${done.map((r) => `${r.sku}: ${r.oldPrice.toLocaleString()} ${r.newPrice.toLocaleString()}`).join(' | ')} — الإجمالي كان ${o.total.toLocaleString()} وبقى ${total.toLocaleString()}`);
    res.orders++; res.items += done.length; res.valueChange += total - o.total;
  });
  res.valueChange = Math.round(res.valueChange * 100) / 100;
  return res;
}


// ------------------------------------------------------------
// جدول الحقائق (Fact Table): سطر لكل صنف مباع (والمرتجع بالسالب) بكل أبعاده، أساس المستكشف.
// net = بعد خصم التاجر ÷ (1+vat). basis: 'delivery' (Delivered بتاريخ التسليم) أو 'order' (كل الأصناف بتاريخ الطلب).
// ------------------------------------------------------------
function getFactRows({ basis = 'delivery', vatRate = VAT_PCT } = {}) {
  return getSalesLines({ basis, includeReturns: true, vatRate }).map((l) => ({
    customerId: l.customerId, customer: l.customer, code: l.code, productId: l.productId, sku: l.sku, product: l.productName,
    category: l.category, division: l.division, family: l.family, invoiceNo: l.invoiceNo, orderNumber: l.orderNumber, orderStatus: l.orderStatus,
    date: l.date, itemStatus: l.itemStatus, qty: l.kind === 'return' ? -l.qty : l.qty,
    gross: l.kind === 'return' ? -l.gross : l.gross, net: l.kind === 'return' ? -l.net : l.net,
    kind: l.kind === 'return' ? 'مرتجع' : 'بيع', deferred: l.deferred }));
}


// ------------------------------------------------------------
// تقرير فترة حرّة (صفحة التقارير): صفوف مجمّعة بالتاجر أو الفاميلي أو الصنف.
// نفس أساس المحقق بالحرف: المسلَّم فعلياً بتاريخ التسليم ناقص المرتجعات بتاريخها،
// والقيمة صافي بعد خصم التاجر ÷ (1 + الضريبة). مفيش أي مصدر تاني للأرقام.
// ------------------------------------------------------------
function getRangeReport({ from = '', to = '', family = '', productId = '', customerIds = [], groupBy = 'dealer', vatRate = VAT_PCT } = {}) {
  const div = 1 + (Number(vatRate) || 0) / 100;
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  const cidSet = customerIds && customerIds.length ? new Set(customerIds) : null;
  const g = groupBy === 'family' ? 'family' : groupBy === 'product' ? 'product' : 'dealer';
  const map = new Map();
  let historical = false, lines = 0;

  const add = (l, sign) => {
    const d = localDay(l.date);
    if (!d) return;
    if (from && d < from) return;
    if (to && d > to) return;
    if (cidSet && !cidSet.has(l.customerId)) return;
    if (productId && l.productId !== productId) return;
    const p = pMap.get(l.productId);
    const cat = l.category || (p ? p.category : '');
    const fam = getModelFamily(p ? p.sku : '', cat);
    if (family && fam !== family) return;
    const c = cMap.get(l.customerId);
    let key, code = '', name = '', famOut = '';
    if (g === 'family') { key = fam; name = fam; }
    else if (g === 'product') { key = l.productId || ('sku:' + (p ? p.sku : '')); code = p ? (p.sku || '') : ''; name = l.productName || (p ? p.name : '(منتج محذوف)'); famOut = fam; }
    else { key = l.customerId; code = c ? (c.code || '') : ''; name = c ? c.name : '(محذوف)'; }
    const r = map.get(key) || { key, code, name, family: famOut, qty: 0, gross: 0, net: 0, orderIds: new Set() };
    const v = Number(l.value) || 0;
    r.qty += sign * (Number(l.qty) || 0);
    r.gross += sign * v;
    r.net += sign * v / div;
    if (l.orderId) r.orderIds.add(l.orderId);
    map.set(key, r);
    if (l.historical) historical = true;
    lines += 1;
  };

  getDeliveredLines().forEach((l) => add(l, 1));
  getDeliveredReturns().forEach((l) => add(l, -1));

  const rows = [...map.values()].map((r) => ({
    key: r.key, code: r.code, name: r.name, family: r.family,
    qty: r2(r.qty), gross: r2(r.gross), net: r2(r.net), orders: r.orderIds.size }));
  const sum = (k) => r2(rows.reduce((s, r) => s + r[k], 0));
  return {
    rows, groupBy: g, historical, lines,
    from, to, family, productId, vatRate: Number(vatRate) || 0,
    totals: { rows: rows.length, qty: sum('qty'), gross: sum('gross'), net: sum('net'), orders: r2(rows.reduce((s, r) => s + r.orders, 0)) } };
}

// ------------------------------------------------------------
// تحليل الإمداد: الفرص الضايعة بسبب الإمداد (مؤجَّل، مفتوح غير مسلَّم، Backorder على الساب) ونسب التلبية.
// القيم صافي بعد خصم التاجر ÷ (1+ضريبة)؛ أعمدة "gross" شاملة الضريبة بعد الخصم (للمقارنة مع Slabs التجار).
// الفترة بتاريخ الطلب. requested = delivered + open + deferred.
// ------------------------------------------------------------
function getSupplyAnalysis({ from = '', to = '', vatRate = VAT_PCT } = {}) {
  const div = 1 + (Number(vatRate) || 0) / 100;
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p]));
  const cMap = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  const T = { requested: 0, delivered: 0, open: 0, deferred: 0, unconfirmed: 0, confirmed: 0, release: 0, reqQty: 0, delQty: 0, defQty: 0, openQty: 0 };
  const dealers = new Map(), prods = new Map();
  getReportOrders().forEach((o) => {
    const d = localDay(o.date);
    if ((from && d < from) || (to && d > to)) return;
    const f = 1 - (o.discountRate || 0) / 100, c = cMap.get(o.customerId) || {};
    const D = dealers.get(o.customerId) || { customerId: o.customerId, name: c.name || '(محذوف)', code: c.code || '', requested: 0, delivered: 0, open: 0, deferred: 0, grossPending: 0, netPending: 0 };
    o.items.forEach((it) => {
      const g = it.qty * it.unitPrice * f, n = g / div, k = o.deferred ? 'deferred' : it.status === 'delivered' ? 'delivered' : 'open';
      T.requested += n; T.reqQty += it.qty; D.requested += n; T[k] += n; D[k] += n;
      if (k === 'delivered') T.delQty += it.qty;
      if (k === 'deferred') T.defQty += it.qty;
      if (k === 'open') { T.openQty += it.qty; T[it.status && it.status in T ? it.status : 'unconfirmed'] += n; }
      if (k !== 'delivered') {
        D.grossPending += g; D.netPending += n;
        const p = pMap.get(it.productId), P = prods.get(it.productId) || { productId: it.productId, sku: (p && p.sku) || '', name: p ? p.name : '?', fs90: isFS90Product(p), qty: 0, net: 0, dealers: new Set() };
        P.qty += it.qty; P.net += n; P.dealers.add(o.customerId); prods.set(it.productId, P);
      }
    });
    dealers.set(o.customerId, D);
  });
  const rate = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
  const year = Number((from || new Date().toISOString()).slice(0, 4));
  const byDealer = [...dealers.values()].map((D) => {
    const pr = getDealerTargetProgress(D.customerId, year), fs = pr.hasTargets && pr.focus.slab ? pr.focus.slab : null;
    return { ...D, fillRate: rate(D.delivered, D.requested), targetSlab: fs ? fs.name : null, targetRemaining: fs ? fs.remaining : null, closesGap: fs && !fs.reached ? D.netPending >= fs.remaining : null };
  }).sort((a, b) => (b.deferred + b.open) - (a.deferred + a.open));
  const w = getAtpWatchlist();
  const backorders = w.negatives.map((r) => {
    const p = pMap.get(r.productId), short = Math.max(-r.effective, 0);
    return { sku: r.sku, name: r.name, fs90: r.fs90, effective: r.effective, incoming: r.incoming || 0, short, value: Math.round((short * ((p && p.basePrice) || 0)) / div), orders: r.orders };
  });
  return {
    totals: { ...T, fillRate: rate(T.delivered, T.requested), deferredShare: rate(T.deferred, T.requested), openShare: rate(T.open, T.requested), qtyFill: rate(T.delQty, T.reqQty) },
    byDealer, backorders, atpAgeDays: w.ageDays,
    products: [...prods.values()].map((P) => ({ ...P, dealers: P.dealers.size })).sort((a, b) => b.net - a.net).slice(0, 15) };
}

// ------------------------------------------------------------
// التاجر 360°: كل حاجة عن تاجر في سنة: مبيعات شهرية ومقارنة، فاميلي ومنتجات، White Space وفرصه، مخزونه، تارجته، والإمداد.
// ------------------------------------------------------------
function getDealer360(customerId, year, { vatRate = VAT_PCT, cmpYear = null } = {}) {
  year = Number(year);
  const cy = cmpYear ? Number(cmpYear) : year - 1;
  const all = getFactRows({ basis: 'delivery', vatRate }), mine = all.filter((r) => r.customerId === customerId);
  const yr = (rows, y) => rows.filter((r) => Number(r.date.slice(0, 4)) === y);
  const cur = yr(mine, year), prev = yr(mine, cy), sum = (rows) => rows.reduce((s, r) => s + r.net, 0);
  const monthly = (rows) => Array.from({ length: 12 }, (_, m) => rows.filter((r) => Number(r.date.slice(5, 7)) === m + 1).reduce((s, r) => s + r.net, 0));
  const curM = monthly(cur), prevM = monthly(prev);
  const lastM = cur.length ? Math.max(...cur.map((r) => Number(r.date.slice(5, 7)))) : 0;
  const ytdCur = curM.slice(0, lastM).reduce((a, b) => a + b, 0), ytdPrev = prevM.slice(0, lastM).reduce((a, b) => a + b, 0);
  const grp = (key, label) => { const m = new Map(); [...cur.map((r) => ['c', r]), ...prev.map((r) => ['p', r])].forEach(([k, r]) => { const x = m.get(key(r)) || { name: label(r), cur: 0, prev: 0, qty: 0 }; if (k === 'c') { x.cur += r.net; x.qty += r.qty; } else x.prev += r.net; m.set(key(r), x); }); return [...m.values()].sort((a, b) => b.cur - a.cur); };
  const families = grp((r) => r.family, (r) => r.family), products = grp((r) => r.productId, (r) => r.sku || r.product).slice(0, 10);
  const groups = getWhiteSpaceGroups(), has = (g, rows) => rows.some((r) => g.tags.some((tg) => hasCat(r.category, tg)));
  const bought = groups.filter((g) => has(g, cur)), missing = groups.filter((g) => !has(g, cur));
  const top3 = (g) => { const m = new Map(); yr(all, year).filter((r) => g.tags.some((tg) => hasCat(r.category, tg))).forEach((r) => m.set(r.sku || r.product, (m.get(r.sku || r.product) || 0) + r.qty)); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]); };
  const pMap = new Map(getAll(STORAGE_KEYS.PRODUCTS).map((p) => [p.id, p])), stock = getDealerStock(customerId);
  const orders = new Set(cur.filter((r) => r.kind === 'بيع').map((r) => r.invoiceNo || r.orderNumber)), lastDate = mine.reduce((m, r) => (r.date > m ? r.date : m), '');
  const pr = getDealerTargetProgress(customerId, year);
  const sup = getSupplyAnalysis({ from: `${year}-01-01`, to: `${year}-12-31`, vatRate }).byDealer.find((x) => x.customerId === customerId) || null;
  return {
    year, cmpYear: cy, vatRate, total: sum(cur), prevTotal: sum(prev), ytdCur, ytdPrev, lastMonth: lastM, curM, prevM, families, products,
    orders: orders.size, avgOrder: orders.size ? sum(cur) / orders.size : 0, lastDate, daysSince: lastDate ? Math.floor((Date.now() - new Date(lastDate).getTime()) / 86400000) : null,
    whiteSpace: { total: groups.length, bought: bought.map((g) => g.name), missing: missing.map((g) => ({ name: g.name, suggest: top3(g) })), need: Math.max(4 - bought.length, 0) },
    stock: { items: stock.length, units: stock.reduce((s, r) => s + r.qty, 0), lastDate: stock.reduce((m, r) => (!m || r.date > m ? r.date : m), null),
      zero: stock.filter((r) => r.qty === 0).map((r) => (pMap.get(r.productId) || {}).sku || '?') },
    target: { has: pr.hasTargets, achieved: pr.achieved.total, reached: pr.reachedCount, behindSlab1: pr.behindSlab1, focus: pr.focus.slab ? { name: pr.focus.slab.name, remaining: pr.focus.slab.remaining, perMonth: pr.focus.slab.requiredPerMonth, reached: pr.focus.slab.reached } : null },
    supply: sup };
}

// ------------------------------------------------------------
// سيل أوت البروموترز: عمليات add/void بتتلصق من شيت البروموتر. كل عملية بتتخزن مرة واحدة بالـ id (المكرر بيتخطى)،
// والـ void بيلغي الـ add اللي ref بتاعه. cc = كود التاجر (customer.code)، code = كود الصنف (product.sku).
// ------------------------------------------------------------
function importSellout(text) {
  const res = { added: 0, voids: 0, duplicate: 0, bad: 0, unknownDealers: [], unknownSkus: [], range: { from: null, to: null } };
  const rows = parseRows(text);
  const hi = rows.findIndex((r) => { const h = r.map((c) => c.trim().toLowerCase()); return h.includes('id') && h.includes('cc') && h.includes('code') && h.includes('qty'); });
  const H = hi === -1 ? ['seq', 'id', 'date', 'promoter', 'cc', 'code', 'qty', 'type', 'ref'] : rows[hi].map((c) => c.trim().toLowerCase());
  const g = (r, k) => { const i = H.indexOf(k); return i === -1 ? '' : String(r[i] ?? '').trim(); };
  const list = getAll(STORAGE_KEYS.SELLOUT), have = new Set(list.map((o) => o.id)), now = new Date().toISOString();
  const cBy = new Set(getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => c.code).map((c) => normCode(c.code)));
  const pBy = new Set(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => p.sku.trim().toLowerCase()));
  const uc = new Set(), us = new Set();
  (hi === -1 ? rows : rows.slice(hi + 1)).forEach((r) => {
    const id = g(r, 'id'), cc = g(r, 'cc'), code = g(r, 'code'), qty = toNum(g(r, 'qty')), type = (g(r, 'type') || 'add').toLowerCase(), date = normSapDate(g(r, 'date'), true);
    if (!id || !cc || !code || !date || !(qty > 0) || !['add', 'void'].includes(type)) { if (r.some((c) => c)) res.bad++; return; }
    if (have.has(id)) { res.duplicate++; return; }
    have.add(id);
    list.push({ id, createdAt: now, date, promoter: g(r, 'promoter'), cc, code, qty, type, ref: g(r, 'ref') });
    if (type === 'void') { res.voids++; return; }
    res.added++;
    if (!cBy.has(normCode(cc))) uc.add(cc);
    if (!pBy.has(code.toLowerCase())) us.add(code);
    if (!res.range.from || date < res.range.from) res.range.from = date;
    if (!res.range.to || date > res.range.to) res.range.to = date;
  });
  if ((res.added || res.voids) && !saveAll(STORAGE_KEYS.SELLOUT, list)) throw new Error('تعذّر الحفظ — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.');
  res.unknownDealers = [...uc]; res.unknownSkus = [...us];
  return res;
}
/** سحب تلقائي من شيت البروموتر (Apps Script): بيجيب العمليات الجديدة بس بعد آخر seq متخزن (أو الكل لو full). الإعداد (رابط السكربت + مفتاح القراءة) متخزن محلي في الإعدادات بس */
async function pullSellout({ full = false } = {}) {
  const cfg = getSetting('selloutCfg', {}) || {};
  if (!cfg.url || !cfg.rkey) return { ok: false, reason: 'not_configured' };
  let after = full ? 0 : Number(getSetting('selloutSeq', 0)) || 0, ops = [];
  try {
    for (let i = 0; i < 50; i++) {
      const r = await fetch(`${cfg.url}?key=${encodeURIComponent(cfg.rkey)}&after=${after}&limit=2000`);
      const d = await r.json();
      if (!d.ok) throw new Error(d.error || 'pull_failed');
      const got = d.ops || [];
      ops = ops.concat(got);
      if (!d.more || !got.length) break;
      after = got[got.length - 1].seq;
    }
  } catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
  const p2 = (x) => String(x).padStart(2, '0');
  const dstr = (v) => { const s = String(v ?? ''); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; const d = new Date(v); return isNaN(d) ? s : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
  const cl = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const text = ['seq\tid\tdate\tpromoter\tcc\tcode\tqty\ttype\tref'].concat(ops.map((o) => [o.seq, o.id, dstr(o.date), o.promoter, o.cc, o.code, o.qty, o.type || 'add', o.ref].map(cl).join('\t'))).join('\n');
  const res = ops.length ? importSellout(text) : { added: 0, voids: 0, duplicate: 0, bad: 0 };
  const maxSeq = ops.reduce((m, o) => Math.max(m, Number(o.seq) || 0), full ? 0 : Number(getSetting('selloutSeq', 0)) || 0);
  setSetting('selloutSeq', maxSeq);
  setSetting('selloutLastPull', new Date().toISOString());
  return { ok: true, fetched: ops.length, ...res };
}
/** عمليات البيع الفعلية: الـ add اللي ما اتلغاش بـ void */
function getSelloutEffective() {
  const all = getAll(STORAGE_KEYS.SELLOUT), voided = new Set(all.filter((o) => o.type === 'void').map((o) => o.ref));
  return all.filter((o) => o.type === 'add' && !voided.has(o.id));
}
/** تحليل سيل أوت لفترة (بتاريخ تسجيل البروموتر). القيمة تقديرية بسعر اللست الحالي ÷ (1+ضريبة). sellIn = المسلَّم للتاجر (صافي المرتجعات) في نفس الفترة بالقطع */
function getSelloutAnalysis({ from = '', to = '', vatRate = VAT_PCT } = {}) {
  const div = 1 + (Number(vatRate) || 0) / 100;
  const cBy = new Map(getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => c.code).map((c) => [normCode(c.code), c]));
  const pBy = new Map(getAll(STORAGE_KEYS.PRODUCTS).filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const rows = getSelloutEffective().filter((o) => (!from || o.date >= from) && (!to || o.date <= to)).map((o) => {
    const c = cBy.get(normCode(o.cc)), p = pBy.get(String(o.code).trim().toLowerCase());
    return { ...o, customerId: c ? c.id : null, dealer: c ? c.name : `كود ${o.cc}`, name: p ? p.name : o.code, family: p ? getModelFamily(p.sku, p.category) : 'بدون تصنيف', value: p ? (o.qty * p.basePrice) / div : 0, dealerKnown: !!c, skuKnown: !!p };
  });
  const inR = (d) => { const x = localDay(d); return (!from || x >= from) && (!to || x <= to); };
  const sin = new Map();
  getDeliveredLines().filter((l) => inR(l.date)).forEach((l) => sin.set(l.customerId, (sin.get(l.customerId) || 0) + l.qty));
  getDeliveredReturns().filter((l) => inR(l.date)).forEach((l) => sin.set(l.customerId, (sin.get(l.customerId) || 0) - l.qty));
  const grp = (key, init) => { const m = new Map(); rows.forEach((r) => { const k = key(r), x = m.get(k) || init(r); x.units += r.qty; x.value += r.value; m.set(k, x); }); return [...m.values()].sort((a, b) => b.units - a.units); };
  const byDealer = grp((r) => r.customerId || r.cc, (r) => ({ customerId: r.customerId, name: r.dealer, cc: r.cc, units: 0, value: 0 }));
  byDealer.forEach((d) => {
    d.promoters = [...new Set(rows.filter((r) => (r.customerId || r.cc) === (d.customerId || d.cc)).map((r) => r.promoter).filter(Boolean))];
    d.sellIn = d.customerId ? (sin.get(d.customerId) || 0) : null; d.diff = d.sellIn === null ? null : d.sellIn - d.units;
  });
  return {
    rows, totals: { units: rows.reduce((s, r) => s + r.qty, 0), value: rows.reduce((s, r) => s + r.value, 0), dealers: byDealer.length, promoters: new Set(rows.map((r) => r.promoter)).size, skus: new Set(rows.map((r) => r.code)).size },
    byDealer, byFamily: grp((r) => r.family, (r) => ({ family: r.family, units: 0, value: 0 })), bySku: grp((r) => r.code, (r) => ({ sku: r.code, name: r.name, units: 0, value: 0 })).slice(0, 15),
    byDate: grp((r) => r.date, (r) => ({ date: r.date, units: 0, value: 0 })).sort((a, b) => a.date.localeCompare(b.date)),
    unknown: { dealers: [...new Set(rows.filter((r) => !r.dealerKnown).map((r) => r.cc))], skus: [...new Set(rows.filter((r) => !r.skuKnown).map((r) => r.code))] } };
}

/**
 * تفاصيل سيل أوت تاجر واحد: كل عملية (add) بتاريخها والبروموتر والصنف والكمية (والمُلغاة بتتعلّم voided)،
 * وملخص لكل صنف (عدد العمليات، الكمية، أول/آخر بيع، المتوسط الأسبوعي، سيل إن المسلَّم، آخر عدّ، المخزون التقديري، نسبة البيع للتوريد)، ويومي.
 * القيمة تقديرية بسعر اللست الحالي ÷ (1+ضريبة). الفترة بتاريخ تسجيل البروموتر.
 */
function getSelloutDetail(customerId, { from = '', to = '', vatRate = VAT_PCT } = {}) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) return null;
  const div = 1 + (Number(vatRate) || 0) / 100, key = normCode(c.code);
  const prods = getAll(STORAGE_KEYS.PRODUCTS), bySku = new Map(prods.filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const all = getAll(STORAGE_KEYS.SELLOUT), voidOf = new Map(all.filter((o) => o.type === 'void').map((o) => [o.ref, o]));
  const inR = (d) => (!from || d >= from) && (!to || d <= to);
  const ops = all.filter((o) => o.type === 'add' && normCode(o.cc) === key && inR(o.date)).map((o) => {
    const p = bySku.get(String(o.code).trim().toLowerCase()), v = voidOf.get(o.id);
    return { id: o.id, date: o.date, promoter: o.promoter || '', sku: o.code, name: p ? p.name : o.code, family: p ? getModelFamily(p.sku, p.category) : 'بدون تصنيف', qty: o.qty, value: p ? (o.qty * p.basePrice) / div : 0, known: !!p, voided: !!v, voidDate: v ? v.date : '', ref: o.ref || '' };
  }).sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
  const st = new Map(getDealerSellThrough(customerId, { from, to }).map((r) => [r.productId, r]));
  const items = new Map(), daily = new Map();
  ops.filter((o) => !o.voided).forEach((o) => {
    const k = String(o.sku).trim().toLowerCase();
    const it = items.get(k) || { sku: o.sku, name: o.name, family: o.family, known: o.known, productId: (bySku.get(k) || {}).id || null, ops: 0, qty: 0, value: 0, first: o.date, last: o.date, promoters: new Set() };
    it.ops++; it.qty += o.qty; it.value += o.value; if (o.date < it.first) it.first = o.date; if (o.date > it.last) it.last = o.date; if (o.promoter) it.promoters.add(o.promoter);
    items.set(k, it);
    const d = daily.get(o.date) || { date: o.date, qty: 0, value: 0, ops: 0 }; d.qty += o.qty; d.value += o.value; d.ops++; daily.set(o.date, d);
  });
  st.forEach((r, pid) => { // أصناف اتورّدت أو اتعدّت ومتباعتش في الفترة (مهمة للتحليل)
    const p = prods.find((x) => x.id === pid), k = String((p && p.sku) || '').trim().toLowerCase();
    if (k && !items.has(k) && (r.sellIn || r.count !== null)) items.set(k, { sku: p.sku, name: p.name, family: getModelFamily(p.sku, p.category), known: true, productId: pid, ops: 0, qty: 0, value: 0, first: '', last: '', promoters: new Set() });
  });
  const dayMs = 86400000;
  const rows = [...items.values()].map((it) => {
    const r = it.productId ? st.get(it.productId) : null;
    const span = from && to ? Math.max(1, Math.round((new Date(to) - new Date(from)) / dayMs) + 1) : (it.first && it.last ? Math.max(1, Math.round((new Date(it.last) - new Date(it.first)) / dayMs) + 1) : 0);
    const sellIn = r ? r.sellIn : 0;
    const unitPrice = it.productId ? Number((getAll(STORAGE_KEYS.PRODUCTS).find((x) => x.id === it.productId) || {}).basePrice) || 0 : 0;
    return { ...it, promoters: [...it.promoters], price: unitPrice, zeroPrice: !(unitPrice > 0), value: Math.round(it.value), perWeek: span ? Math.round((it.qty / span) * 7 * 10) / 10 : 0, sellIn, sellThrough: sellIn > 0 ? Math.round((it.qty / sellIn) * 100) : null, count: r ? r.count : null, countDate: r ? r.countDate : null, est: r ? r.est : null };
  }).sort((a, b) => b.qty - a.qty || b.sellIn - a.sellIn);
  const live = ops.filter((o) => !o.voided);
  return {
    customer: c, ops, items: rows, daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
    totals: { qty: live.reduce((s, o) => s + o.qty, 0), value: Math.round(live.reduce((s, o) => s + o.value, 0)), ops: live.length, voidedOps: ops.length - live.length, voidedQty: ops.filter((o) => o.voided).reduce((s, o) => s + o.qty, 0), items: rows.filter((r) => r.qty > 0).length, days: daily.size, promoters: [...new Set(live.map((o) => o.promoter).filter(Boolean))] },
    unknownSkus: [...new Set(ops.filter((o) => !o.known).map((o) => o.sku))] };
}

/** لتاجر واحد وصنف صنف: سيل إن (مسلَّم) وسيل أوت في الفترة، وآخر عدّ مخزون عنده، والمخزون التقديري = آخر عدّ + المسلَّم بعده − سيل أوت بعده (من اليوم اللي بعد العدّ) */
function getDealerSellThrough(customerId, { from = '', to = '' } = {}) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) return [];
  const prods = getAll(STORAGE_KEYS.PRODUCTS), pMap = new Map(prods.map((p) => [p.id, p])), sku = new Map(prods.filter((p) => p.sku).map((p) => [p.sku.trim().toLowerCase(), p]));
  const day = (d) => localDay(d), inR = (d) => (!from || day(d) >= from) && (!to || day(d) <= to);
  const counts = new Map(getDealerStock(customerId).map((r) => [r.productId, r])), out = new Map();
  const get = (pid) => { if (!out.has(pid)) out.set(pid, { sellIn: 0, sellOut: 0, inAfter: 0, outAfter: 0 }); return out.get(pid); };
  const after = (pid, d) => { const k = counts.get(pid); return !!k && day(d) > day(k.date); };
  // الوارد بيتحسب من فواتير الساب المسلَّمة بس (الأوردرات اللي لها رقم طلبية ساب) — مش من أي فاتورة برنامج
  const sapOrderIds = new Set(getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => String(o.orderNumber || '').trim()).map((o) => o.id));
  [[getDeliveredLines(), 1], [getDeliveredReturns(), -1]].forEach(([arr, sg]) => arr.filter((l) => l.customerId === customerId && sapOrderIds.has(l.orderId)).forEach((l) => { const x = get(l.productId); if (inR(l.date)) x.sellIn += sg * l.qty; if (after(l.productId, l.date)) x.inAfter += sg * l.qty; }));
  getSelloutEffective().filter((o) => normCode(o.cc) === normCode(c.code)).forEach((o) => { const p = sku.get(String(o.code).trim().toLowerCase()); if (!p) return; const x = get(p.id); if (inR(o.date)) x.sellOut += o.qty; if (after(p.id, o.date)) x.outAfter += o.qty; });
  counts.forEach((_, pid) => get(pid));
  return [...out.entries()].map(([pid, x]) => { const p = pMap.get(pid), k = counts.get(pid); return { productId: pid, sku: p ? p.sku || '' : '', name: p ? p.name : '?', sellIn: x.sellIn, sellOut: x.sellOut, count: k ? k.qty : null, countDate: k ? day(k.date) : null, est: k ? k.qty + x.inAfter - x.outAfter : null }; })
    .filter((r) => r.sellIn || r.sellOut || r.count !== null).sort((a, b) => b.sellOut - a.sellOut || b.sellIn - a.sellIn);
}

// ------------------------------------------------------------
// قفل السنة (قراءة فقط) و«ابدأ سنة جديدة»
// قاعدة إسلام (17 ديسمبر 2026، فويس): مفيش فصل 2026/2027 في حساب العميل — الحساب بيترحّل زي ما هو.
// فزرار «ابدأ سنة جديدة» مبيعملش صفوف افتتاحية: أي صف افتتاحي بتاريخ 1/1 بيخفّي كل حركة قبله من الرصيد
// (afterOpen بيقصّ كل حاجة ≤ تاريخ الافتتاحي)، وكمان الشهر/السنة لسه بتتحسب من التواريخ.
// اللي بيعمله: نسخة احتياطية إجبارية ← فحص ← معاينة أرصدة ختامية لكل تاجر ← تأكيد مكتوب
// ← لقطة أرصدة ختامية للسجل + قفل السنة القديمة للقراءة. والتراجع متاح لحد أول مستند في السنة الجديدة.
// ------------------------------------------------------------
let _yearLocksCache = { raw: null, val: {} };
function getYearLocks() {
  const raw = localStorage.getItem(STORAGE_KEYS.YEAR_LOCK);
  if (!raw) { _yearLocksCache = { raw: null, val: {} }; return {}; }
  if (_yearLocksCache.raw === raw) return _yearLocksCache.val;
  try {
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object' || Array.isArray(o)) { noteCorrupt(STORAGE_KEYS.YEAR_LOCK, raw); return {}; }
    _yearLocksCache = { raw, val: o };
    return o;
  } catch (e) { noteCorrupt(STORAGE_KEYS.YEAR_LOCK, raw); return {}; }
}
function yearLockOf(year) { const l = getYearLocks()[String(year)]; return l && l.locked ? l : null; }
function isYearLocked(year) { return !!yearLockOf(year); }
function lockedYears() { const l = getYearLocks(); return Object.keys(l).filter((y) => l[y] && l[y].locked).map(Number).sort((a, b) => a - b); }

/** الجداول اللي ليها سنة، وإزاي نطلع السنة من الصف */
const YEAR_SCOPED = new Map([
  [STORAGE_KEYS.SALES_ORDERS, (r) => localDay(r.date)],
  [STORAGE_KEYS.RETURNS, (r) => localDay(r.date)],
  [STORAGE_KEYS.RECEIPTS, (r) => localDay(r.date)],
  [STORAGE_KEYS.CHECKS, (r) => localDay(r.receivedDate || r.date || r.createdAt)],
  [STORAGE_KEYS.LEDGER_ADJUSTMENTS, (r) => localDay(r.date)],
  [STORAGE_KEYS.BALANCE_ENTRIES, (r) => localDay(r.date)],
  [STORAGE_KEYS.KPIS, (r) => (r.period ? String(r.period) : '')],
  [STORAGE_KEYS.DEALER_TARGETS, (r) => (r.year === undefined || r.year === null || r.year === '' ? '' : String(r.year))],
]);
function recordYearOf(key, rec) {
  const f = YEAR_SCOPED.get(key);
  if (!f || !rec) return null;
  const v = f(rec);
  if (!v) return null;
  const y = Number(String(v).slice(0, 4));
  return Number.isFinite(y) ? y : null;
}

let _yearLockBypass = 0;
/** كتابة مسموحة على سنة مقفولة (استعادة نسخة، تصحيح إداري مسجّل) — بتتنفذ في بلوك محدود بس */
function withYearLockBypass(fn) { _yearLockBypass++; try { return fn(); } finally { _yearLockBypass--; } }
/* ------------------------------------------------------------------
 * استثناء محصور لدورة حياة الشيك على سنة مقفولة.
 * الشيك اللي اتستلم في 2026 بيتحصّل أو بيرتد في 2027 — ده مش تعديل على حركة 2026،
 * ده تغيير حالة. المسموح: حقول الحالة بس (تحصيل/ارتداد/تسليم/إغلاق/ملاحظات) وإلغاء
 * سند القبض المرتبط بيه. الممنوع: أي مبلغ أو تاريخ حركة، وأي صف جديد أو محذوف في سنة مقفولة.
 * ------------------------------------------------------------------ */
let _checkLifecycleDepth = 0;
let _checkLifecycleRollback = false;   // تراجع داخلي عن كتابة الشيك نفسها لو الخطوة اللي بعدها فشلت
const CHECK_LIFECYCLE_FIELDS = new Set([
  'status', 'clearedDate', 'clearedFrom', 'clearedRevertedAt', 'bouncedDate',
  'deliveryDate', 'actualDeliveryDate', 'bankDate', 'deliveryType',
  'notes', 'note', 'reopenLog', 'updatedAt',
  'closedReason', 'closedAt', 'closedDate', 'closedNote', 'closedFrom',
  'receiptVoided', 'receiptKept', 'receiptId',
  'linkedExistingReceipt', 'linkedReceiptIds', 'linkedReceiptPrev',
]);
const RECEIPT_LIFECYCLE_FIELDS = new Set(['voided', 'voidedReason', 'voidedDate', 'voidedNote', 'settledBy', 'settledNote', 'updatedAt']);

function changedFieldsOf(prev, next) {
  const keys = new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]);
  return [...keys].filter((k) => JSON.stringify((prev || {})[k]) !== JSON.stringify((next || {})[k]));
}

/** فحص دقيق وقت استثناء دورة حياة الشيك — بيرجّع سبب الرفض أو null */
function checkLifecycleViolation(key, next) {
  if (!YEAR_SCOPED.has(key)) return null;              // جداول مالهاش سنة (سجل التدقيق مثلاً)
  if (!Array.isArray(next)) return null;
  if (key !== STORAGE_KEYS.CHECKS && key !== STORAGE_KEYS.RECEIPTS) return { key, reason: 'الجدول ده مش من دورة حياة الشيك' };
  const locks = getYearLocks();
  if (!Object.keys(locks).some((y) => locks[y] && locks[y].locked)) return null;
  let prev = [];
  try { prev = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { prev = []; }
  if (!Array.isArray(prev)) prev = [];
  const allowed = key === STORAGE_KEYS.CHECKS ? CHECK_LIFECYCLE_FIELDS : RECEIPT_LIFECYCLE_FIELDS;
  const lockedYear = (r) => { const y = recordYearOf(key, r); return y !== null && locks[y] && locks[y].locked ? y : null; };
  // المقارنة بالترتيب (زي updateRecord: أول تطابق بالـ id) — صف من غير id بيتفحص برضه
  const prevById = new Map();
  prev.forEach((r) => { if (r && r.id != null && !prevById.has(r.id)) prevById.set(r.id, r); });
  const nextById = new Map();
  next.forEach((r) => { if (r && r.id != null && !nextById.has(r.id)) nextById.set(r.id, r); });
  const added = next.filter((r) => !r || r.id == null || !prevById.has(r.id));
  for (const r of added) {
    const y = lockedYear(r || {});
    if (y !== null) return { key, id: r && r.id, year: y, reason: 'صف جديد في سنة مقفولة' };
  }
  for (const r of prev) {
    if (!r || r.id == null || !nextById.has(r.id)) {
      const y = lockedYear(r || {});
      if (y !== null) return { key, id: r && r.id, year: y, reason: 'حذف صف من سنة مقفولة' };
    }
  }
  for (let i = 0; i < next.length; i++) {
    const n = next[i], p = n && n.id != null ? prevById.get(n.id) : prev[i];
    if (!n || !p) continue;
    if (JSON.stringify(p) === JSON.stringify(n)) continue;
    const y = lockedYear(n) || lockedYear(p);
    if (y === null) continue;                           // صف في سنة مفتوحة: عادي
    const bad = changedFieldsOf(p, n).filter((f) => !allowed.has(f));
    if (bad.length) return { key, id: n.id, year: y, reason: `حقول ممنوعة في سنة مقفولة: ${bad.join('، ')}` };
    if (!_checkLifecycleRollback && key === STORAGE_KEYS.RECEIPTS && p.voided === true && n.voided !== true) return { key, id: n.id, year: y, reason: 'ما ينفعش نرجّع سند قبض اتلغى في سنة مقفولة' };
  }
  return null;
}

/** صفوف الشيكات والسندات اللي في سنين مقفولة — للمقارنة قبل/بعد التغيير */
function lockedLifecycleRows() {
  const snap = {};
  [STORAGE_KEYS.CHECKS, STORAGE_KEYS.RECEIPTS].forEach((k) => {
    try {
      snap[k] = JSON.stringify(getAll(k).filter((r) => { const y = recordYearOf(k, r); return y !== null && !!yearLockOf(y); }));
    } catch (e) { snap[k] = ''; }
  });
  return snap;
}

/** تنفيذ تغيير حالة شيك — مسموح على سنة مقفولة، وبيتسجل في سجل التدقيق بس لو الحفظ نجح وصف سنة مقفولة اتغيّر فعلًا */
function withCheckLifecycle(label, fn) {
  const before = lockedLifecycleRows();
  _checkLifecycleDepth++;
  let result;
  try {
    result = withYearLockBypass(fn);
  } finally {
    _checkLifecycleDepth--;
  }
  try {
    const after = lockedLifecycleRows();
    const changed = before[STORAGE_KEYS.CHECKS] !== after[STORAGE_KEYS.CHECKS] || before[STORAGE_KEYS.RECEIPTS] !== after[STORAGE_KEYS.RECEIPTS];
    if (result && changed) logAudit('year-lock', 'تعديل على سنة مقفولة', `${label} — تغيير حالة شيك مسموح على سنة مقفولة (مفيش مبالغ ولا تواريخ اتغيرت)`);
  } catch (e) { console.error('audit (check lifecycle):', e); }
  return result;
}

let _lastYearLockBlock = null;
let _lastYearLockAlertAt = 0;
function getYearLockBlock() { return _lastYearLockBlock; }
function clearYearLockBlock() { _lastYearLockBlock = null; }

/** هل الكتابة دي بتلمس صف في سنة مقفولة؟ بيرجّع تفاصيل المخالفة أو null */
function yearLockViolation(key, next) {
  if (!YEAR_SCOPED.has(key)) return null;
  if (!Array.isArray(next)) return null;
  const locks = getYearLocks();
  if (isCorrupt(STORAGE_KEYS.YEAR_LOCK)) return { year: null, key, id: null, corruptLock: true };
  if (!Object.keys(locks).some((y) => locks[y] && locks[y].locked)) return null;
  const raw = localStorage.getItem(key);
  let nextStr = '';
  try { nextStr = JSON.stringify(next); } catch (e) { return null; }
  if ((raw || '[]') === nextStr) return null; // مسار سريع: مفيش تغيير أصلاً
  let prev = [];
  try { prev = raw ? JSON.parse(raw) : []; } catch (e) { return null; }
  if (!Array.isArray(prev)) return null;
  const anyLocked = Object.keys(locks).filter((y) => locks[y] && locks[y].locked).sort();
  const hit = (r, isNew = false) => {
    const y = recordYearOf(key, r);
    if (y === null) {
      // صف جديد أو معدَّل من غير تاريخ مفهوم: بعد القفل مفيش حركة تتضاف بلا تاريخ (الفحص بيمنعها قبل القفل)
      return isNew && anyLocked.length ? { year: Number(anyLocked[anyLocked.length - 1]), key, id: r && r.id, undated: true } : null;
    }
    return (locks[y] && locks[y].locked) ? { year: y, key, id: r && r.id } : null;
  };
  const prevById = new Map(), nextById = new Map();
  prev.forEach((r) => { if (r && r.id != null) prevById.set(r.id, r); });
  next.forEach((r) => { if (r && r.id != null) nextById.set(r.id, r); });
  for (const [id, r] of nextById) {
    const p = prevById.get(id);
    if (p && JSON.stringify(p) === JSON.stringify(r)) continue;
    // الصف الجديد والمعدَّل: الاتنين بيتفحصوا، عشان تغيير تاريخ من سنة مقفولة لسنة مفتوحة ما يهرّبش الصف
    const v = hit(r, !p) || (p ? hit(p) : null);
    if (v) return v;
  }
  for (const [id, r] of prevById) if (!nextById.has(id)) { const v = hit(r); if (v) return v; }
  return null;
}

/** آخر سنة فيها أي حركة مسجّلة */
function latestMovementYear() {
  // مستندات بس — جداول التخطيط (شهر KPI وتارجت التجار) فيها 2027 من دلوقتي ومش أساس للسنة اللي تتقفل
  const docs = [STORAGE_KEYS.SALES_ORDERS, STORAGE_KEYS.RETURNS, STORAGE_KEYS.RECEIPTS, STORAGE_KEYS.CHECKS, STORAGE_KEYS.LEDGER_ADJUSTMENTS, STORAGE_KEYS.BALANCE_ENTRIES];
  let max = null;
  docs.forEach((key) => {
    getAll(key).forEach((r) => { const y = recordYearOf(key, r); if (y !== null && (max === null || y > max)) max = y; });
  });
  return max === null ? new Date().getFullYear() : max;
}

/** الطلبية اتسلّمت بالكامل؟ (كل بند مسلَّم) */
function orderFullyDelivered(o) {
  if (!o || o.voided) return false;
  if (o.status === 'delivered') return true;
  const items = Array.isArray(o.items) ? o.items : [];
  return items.length > 0 && items.every((it) => it.status === 'delivered');
}

/**
 * فحص قبل «ابدأ سنة جديدة». بيرجّع { blocking, warnings } — أي blocking بيوقف العملية.
 */
function yearStartPrecheck({ year } = {}) {
  const y = Number(year) || latestMovementYear();
  const blocking = [], warnings = [];
  if (isYearLocked(y)) blocking.push({ code: 'locked', text: `سنة ${y} مقفولة بالفعل` });
  // السنة لسه شغّالة: تحذير مش منع — إسلام ممكن يقفلها بقراره (بشرط تأكيد زيادة)
  const today = localToday();
  if (today <= `${y}-12-31`) {
    const left = Math.round((new Date(`${y}-12-31`) - new Date(today)) / 86400000);
    warnings.push({ code: 'year_not_finished', daysLeft: left, text: `سنة ${y} لسه ما خلصتش (فاضل ${left} يوم) — لو قفلتها دلوقتي، أي حركة بتاريخ باقي الشهر هتترفض` });
  }
  if (hasAnyCorrupt()) blocking.push({ code: 'corrupt', text: 'فيه جدول مش مقروء: ' + getCorruptTables().map((x) => labelOfKey(x.key)).join('، ') + ' — استعيده الأول' });

  // ١) حركات من غير تاريخ حقيقي (شهر KPI ليه صيغة سنة-شهر، وتارجت التجار ليه سنة بس)
  const undated = [];
  const dateOk = (key, d) => {
    if (key === STORAGE_KEYS.KPIS) return /^\d{4}-\d{2}$/.test(String(d));
    if (key === STORAGE_KEYS.DEALER_TARGETS) return /^\d{4}$/.test(String(d));
    return /^\d{4}-\d{2}-\d{2}$/.test(String(d)) && isRealDay(String(d).slice(0, 10));
  };
  YEAR_SCOPED.forEach((f, key) => {
    getAll(key).forEach((r) => {
      const d = f(r);
      if (!d || !dateOk(key, d)) undated.push({ key, label: labelOfKey(key), id: r && r.id, value: d || '' });
    });
  });
  if (undated.length) blocking.push({ code: 'undated', text: `${undated.length} حركة من غير تاريخ حقيقي`, items: undated.slice(0, 20) });

  // ٢) أوردرات السنة لسه مفتوحة (مش مسلَّمة ولا ملغية)
  const openOrders = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => !o.voided && recordYearOf(STORAGE_KEYS.SALES_ORDERS, o) === y && !orderFullyDelivered(o));
  if (openOrders.length) {
    blocking.push({
      code: 'open_orders',
      text: `${openOrders.length} أوردر لسه مفتوح في ${y} — سلّمهم أو امسحهم بنفسك الأول (الزرار مش بيمسح ولا بيلغي حاجة)`,
      items: openOrders.map((o) => ({ id: o.id, invoiceNo: o.invoiceNo, date: localDay(o.date), total: o.total, customerId: o.customerId })),
    });
  }

  // ٣) أوردر في السنة دي متسلَّم بتاريخ بعد نهايتها
  const nextYearStart = `${y + 1}-01-01`;
  const spilled = [];
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    if (recordYearOf(STORAGE_KEYS.SALES_ORDERS, o) !== y) return;
    (Array.isArray(o.items) ? o.items : []).forEach((it) => {
      const d = localDay(it.deliveredAt || '');
      if (it.status === 'delivered' && d && d >= nextYearStart) spilled.push({ id: o.id, invoiceNo: o.invoiceNo, deliveredAt: d });
    });
  });
  if (spilled.length) blocking.push({ code: 'delivered_next_year', text: `${spilled.length} بند متسلَّم بتاريخ ${y + 1} جوه أوردر ${y}`, items: spilled.slice(0, 20) });

  // ٤) صف افتتاحي بتاريخ 1/1 من السنة الجديدة — بيكسر الأرصدة التاريخية
  const badOpening = getAll(STORAGE_KEYS.BALANCE_ENTRIES).filter((r) => localDay(r.date) === nextYearStart);
  if (badOpening.length) blocking.push({ code: 'opening_next_year', text: `فيه ${badOpening.length} صف افتتاحي بتاريخ ${nextYearStart} — بيلغي حركات ${y} من الرصيد، لازم يتشال`, items: badOpening.slice(0, 20) });

  // ٥) تحذيرات (مش موقفة)
  const chqOpen = getAll(STORAGE_KEYS.CHECKS).filter((c) => ['holding', 'delivered_office', 'deposited_bank'].includes(c.status));
  if (chqOpen.length) warnings.push({ code: 'open_checks', text: `${chqOpen.length} شيك لسه مفتوح — هيكمل في ${y + 1} بمواعيده زي ما هي` });
  if (!getYearLocks()[String(y)]) warnings.push({ code: 'no_backup_note', text: 'الزرار بياخد نسخة احتياطية إجبارية قبل أي كتابة' });

  return { year: y, nextYear: y + 1, blocking, warnings, ok: blocking.length === 0 };
}

/**
 * معاينة: أرصدة كل تاجر آخر يوم في السنة (نفس دالة كشف الحساب) + عدد حركاته.
 * قراءة بس — مفيش أي كتابة.
 */
function yearStartPreview({ year } = {}) {
  const y = Number(year) || latestMovementYear();
  const end = `${y}-12-31`;
  const cutoff = new Date(y, 11, 31, 23, 59, 59, 999);
  const customers = getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => !c.deleted);
  const balances = computeBalances(customers.map((c) => c.id), cutoff);
  const rows = customers.map((c) => {
    const st = getCustomerStatementDetailed(c.id, { to: end });
    return { id: c.id, name: c.name || '(بدون اسم)', code: c.code || '', closing: Math.round((balances.get(c.id) || 0) * 100) / 100, movements: st ? st.rows.length : 0 };
  }).sort((a, b) => Math.abs(b.closing) - Math.abs(a.closing));
  // أكواد التجار المسجلة في الإعدادات مقابل اللي ليهم حساب فعلاً — عشان «23 تاجر» ما تطلعش «22» من غير تفسير
  let tradeCodes = [];
  try { tradeCodes = getTradeDealers().map((c) => String(c).trim()).filter(Boolean); } catch (e) { tradeCodes = []; }
  const byCode = new Map(customers.map((c) => [String(c.code || '').trim(), c]));
  const missingCodes = tradeCodes.filter((code) => !byCode.has(code));
  const extraCustomers = customers.filter((c) => !tradeCodes.length || !tradeCodes.includes(String(c.code || '').trim())).length;
  const totals = {
    closing: Math.round(rows.reduce((s, r) => s + r.closing, 0) * 100) / 100,
    movements: rows.reduce((s, r) => s + r.movements, 0),
    customers: rows.length,
    tradeCodes: tradeCodes.length,
    missingCodes,
    extraCustomers,
  };
  return { year: y, nextYear: y + 1, rows, totals };
}

/** أول مستند مسجّل في سنة معيّنة — الحد اللي بعده التراجع بيتقفل */
function firstDocumentInYear(year) {
  const y = Number(year);
  const keys = [STORAGE_KEYS.SALES_ORDERS, STORAGE_KEYS.RETURNS, STORAGE_KEYS.RECEIPTS, STORAGE_KEYS.CHECKS, STORAGE_KEYS.LEDGER_ADJUSTMENTS];
  let first = null;
  keys.forEach((key) => {
    getAll(key).forEach((r) => {
      if (recordYearOf(key, r) !== y) return;
      const d = YEAR_SCOPED.get(key)(r);
      if (!first || String(d) < String(first.date)) first = { key, label: labelOfKey(key), date: String(d).slice(0, 10), id: r.id };
    });
  });
  return first;
}

/**
 * تنفيذ «ابدأ سنة جديدة»: نسخة احتياطية إجبارية ← فحص ← لقطة أرصدة ختامية ← قفل السنة للقراءة.
 * مفيش أي صف بيتكتب على حسابات التجار.
 */
function startNewYear({ year, confirm, cancelOpen = false, allowUnfinished = false } = {}) {
  const y = Number(year) || latestMovementYear();
  const typed = String(confirm || '').trim();
  if (typed !== 'سنة جديدة' && typed !== String(y + 1) && typed !== `سنة ${y + 1}`) throw new Error(`التأكيد لازم يكون بكتابة «${y + 1}» أو «سنة جديدة»`);
  if (localToday() <= `${y}-12-31` && !allowUnfinished) {
    throw new Error(`سنة ${y} لسه ما خلصتش — لو عايز تقفلها دلوقتي لازم تأكيد زيادة (المستند بيتقفل للقراءة من غير رجوع بعد أول مستند ${y + 1})`);
  }
  const pre = yearStartPrecheck({ year: y });
  if (!pre.ok) {
    const err = new Error('العملية متوقفة: ' + pre.blocking.map((b) => b.text).join(' | '));
    err.precheck = pre;
    throw err;
  }
  downloadBackup();
  if (!backupIsFresh(20000)) throw new Error('النسخة الاحتياطية ما اتسجلتش — العملية اتوقفت والبيانات زي ما هي');
  const snap = yearStartPreview({ year: y });
  const daysLeft = Math.max(0, Math.round((new Date(`${y}-12-31`) - new Date(localToday())) / 86400000));
  const early = daysLeft > 0;
  const locks = { ...getYearLocks() };
  locks[String(y)] = {
    locked: true,
    early,
    daysLeft,
    lockedAt: new Date().toISOString(),
    totals: snap.totals,
    snapshot: snap.rows.map((r) => ({ id: r.id, code: r.code, name: r.name, closing: r.closing, movements: r.movements })),
  };
  if (!saveAll(STORAGE_KEYS.YEAR_LOCK, locks)) throw new Error('تعذّر حفظ قفل السنة — اعمل نسخة احتياطية وفرّغ مساحة');
  logAudit('', 'بدء سنة جديدة', `قفلت سنة ${y} للقراءة${early ? ` (قفل مبكر قبل نهاية السنة — كان فاضل ${daysLeft} يوم)` : ''}: ${snap.totals.customers} تاجر، إجمالي أرصدة ${snap.totals.closing}، ${snap.totals.movements} حركة`);
  return { year: y, nextYear: y + 1, snapshot: snap, lock: locks[String(y)] };
}

/** تراجع عن «ابدأ سنة جديدة» — متاح طول ما مفيش أي مستند في السنة الجديدة */
function undoNewYear({ year } = {}) {
  const y = Number(year) || lockedYears()[lockedYears().length - 1];
  const lock = yearLockOf(y);
  if (!lock) throw new Error(`سنة ${y} مش مقفولة — مفيش حاجة تترجع`);
  const doc = firstDocumentInYear(y + 1);
  if (doc) throw new Error(`مش هينفع ترجع: فيه مستند في ${y + 1} اتسجل (${doc.label} بتاريخ ${doc.date}) — التصحيح بيبقى بتصحيح الحركة نفسها`);
  const locks = { ...getYearLocks() };
  delete locks[String(y)];
  if (!saveAll(STORAGE_KEYS.YEAR_LOCK, locks)) throw new Error('تعذّر حفظ التراجع — اعمل نسخة احتياطية وفرّغ مساحة');
  logAudit('', 'تراجع عن بدء سنة جديدة', `فتحت سنة ${y} تاني (اللقطة اللي كانت محفوظة اتشالت)`);
  return { year: y, undone: true };
}

// ------------------------------------------------------------
// النسخ الاحتياطي والاستيراد (Backup / Restore) - إجباري
// ------------------------------------------------------------

function exportAllData({ allowCorrupt = false } = {}) {
  const dump = { _format: 2 };
  backupKeys().forEach((key) => {
    const raw = localStorage.getItem(key);
    if (raw === null) return;                 // مفيش بيانات: ما نكتبش صف فاضي مضلل
    dump[key] = getAll(key);                  // المصفوفات والكائنات (زي الإعدادات وسيل أوت الساب) زي ما هي
  });
  // الفحص بعد القراءة: التلف اللي بيتكشف أثناء التصدير نفسه ما يخرجش في ملف شكله سليم
  const corrupt = getCorruptTables();
  if (corrupt.length) {
    if (!allowCorrupt) {
      const names = corrupt.map((x) => labelOfKey(x.key)).join('، ');
      throw new Error(`التصدير متوقف: الجدول التالي تالف (${names}). استعيد نسخة احتياطية أو صفّره الأول، عشان ما تاخدش نسخة فاضية على إنها سليمة.`);
    }
    // نسخة الأمان: النص الخام للتالف بيتحفظ زي ما هو في حقل منفصل (مش [] مكانه)
    const rawMap = {};
    corrupt.forEach((x) => { const raw = localStorage.getItem(x.key); if (raw !== null) rawMap[x.key] = raw; });
    dump.__corruptRaw = rawMap;
  }
  dump.exportedAt = new Date().toISOString();
  return dump;
}

function downloadBackup(allowCorrupt = false) {
  const data = exportAllData({ allowCorrupt });
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `erp-backup-${localToday()}.json`;
  a.rel = 'noopener';
  a.style.display = 'none';
  // لازم يبقى في الصفحة، والرابط يفضل حي: إلغاء الـURL فورًا بعد الكليك بيلغي التنزيل في متصفحات كتير
  document.body.appendChild(a);
  try { a.click(); } finally {
    setTimeout(() => { try { a.remove(); URL.revokeObjectURL(url); } catch (e) { /* تجاهل */ } }, 60000);
  }
  localStorage.setItem('erp_last_backup_at', new Date().toISOString());
  return true;
}

/** النسخة الاحتياطية اتسجلت دلوقتي؟ حرس قبل أي تطبيق بيغيّر أرقام */
function backupIsFresh(withinMs = 15000) {
  const t = Date.parse(localStorage.getItem('erp_last_backup_at') || '');
  return !!t && Date.now() - t <= (Number(withinMs) || 15000);
}

/** كام يوم فات من آخر نسخة احتياطية (null لو لسه معملتش نسخة خالص) */
function getDaysSinceLastBackup() {
  const last = localStorage.getItem('erp_last_backup_at');
  if (!last) return null;
  return Math.floor((Date.now() - new Date(last).getTime()) / (1000 * 60 * 60 * 24));
}

/** حفظ جدول كامل (مصفوفة) من خلال الطبقة — الميتا بتتحدّث ومفيش كتابة مباشرة في localStorage من الصفحات */
function saveTable(key, rows) {
  if (OBJECT_KEYS.has(key)) throw new Error('مفتاح كائن مش جدول: ' + key);
  if (!Array.isArray(rows)) throw new Error('القيمة لازم تكون مصفوفة');
  if (!saveAll(key, rows)) throw new Error('تعذّر الحفظ — المساحة ممتلئة على الأرجح');
  return true;
}

/** حفظ كائن كامل من خلال الطبقة (الميتا والكاش يتحدّثوا معاه) — للحاجات اللي بتتحفظ كائن زي سيل أوت الساب */
function saveStoredObject(key, obj) {
  if (!OBJECT_KEYS.has(key)) throw new Error('مفتاح مش كائن: ' + key);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('القيمة لازم تكون كائن');
  if (!saveAll(key, obj)) throw new Error('تعذّر الحفظ — المساحة ممتلئة على الأرجح');
  return true;
}

/**
 * الملف اللي بييجي من الاستعادة ممكن يكون بأكتر من شكل:
 *  - نسخة البرنامج الحالية: { _format: 2, erp_*: قيمة جاهزة }
 *  - نسخة قديمة من البرنامج: { erp_*: قيمة, exportedAt }
 *  - نسخة «ما قبل التحديث» اللي صفحة الاستعادة القديمة بتنزّلها: { takenAt, stamp, data: { erp_*: نص JSON } }
 * كلهم بيتحوّلوا لخريطة واحدة مفاتيحها erp_* وقيمها جاهزة.
 */
function normalizeBackup(jsonData) {
  if (!jsonData || typeof jsonData !== 'object' || Array.isArray(jsonData)) return null;
  let src = jsonData;
  if (src.data && typeof src.data === 'object' && !Array.isArray(src.data)) src = src.data;
  const out = {};
  Object.keys(src).forEach((k) => {
    if (k.indexOf('erp_') !== 0) return;
    let v = src[k];
    if (typeof v === 'string') {
      try { v = JSON.parse(v); } catch (e) { /* نص مش JSON: نسيبه زي ما هو */ }
    }
    out[k] = v;
  });
  return out;
}

/** اسم مقروء لمفتاح، لرسائل الاستعادة */
const BACKUP_LABELS = {
  erp_customers: 'العملاء', erp_products: 'الأصناف', erp_sales_orders: 'الفواتير', erp_sales_returns: 'المرتجعات',
  erp_receipts: 'التحصيلات', erp_checks: 'الشيكات', erp_dealer_stock: 'مخزون التجار', erp_stock_status_log: 'ملفات ATP',
  erp_sap_statements: 'كشوف الساب', erp_followups: 'سجل المتابعة', erp_visit_notes: 'ملاحظات الزيارات',
  erp_dealer_targets: 'تارجتات التجار', erp_sellout: 'سيل أوت', erp_sap_sellout: 'سيل أوت الساب',
  erp_target_2027: 'خطة 2027', erp_balance_entries: 'أرصدة البداية', erp_ledger_adjustments: 'تسويات الحساب', erp_monthly_kpis: 'مؤشرات الشهر',
  erp_year_lock: 'قفل السنوات', erp_inventory_transactions: 'حركات المخزون', erp_audit_log: 'سجل التدقيق', erp_settings: 'الإعدادات', erp_meta: 'بيانات النسخة' };
const labelOfKey = (k) => BACKUP_LABELS[k] || k;
/** الجداول اللي من غيرها الملف مش نسخة كاملة، ومينفعش نستعيده */
const CORE_BACKUP_KEYS = [STORAGE_KEYS.CUSTOMERS, STORAGE_KEYS.PRODUCTS, STORAGE_KEYS.SALES_ORDERS];

function importBackup(jsonData, { allowUnlock = false } = {}) {
  const src = normalizeBackup(jsonData);
  if (!src) throw new Error('الملف مش نسخة احتياطية صالحة');
  const marked = !!(jsonData && (Number(jsonData._format) >= 2 || jsonData.exportedAt || jsonData.takenAt || (jsonData.data && jsonData.stamp)));
  if (!marked) throw new Error('الملف مش نسخة احتياطية من البرنامج — نزّل النسخة من صفحة «النسخة الاحتياطية»');
  const keys = backupKeys();
  const incoming = keys.filter((k) => Object.prototype.hasOwnProperty.call(src, k));
  // القفل: نسخة قديمة (قبل ما السنة تتقفل) ما تفتحش سنة مقفولة من غير قرار صريح
  const nowLocked = Object.keys(getYearLocks()).filter((y) => getYearLocks()[y] && getYearLocks()[y].locked);
  const incomingLocks = (incoming.includes(STORAGE_KEYS.YEAR_LOCK) && src[STORAGE_KEYS.YEAR_LOCK] && typeof src[STORAGE_KEYS.YEAR_LOCK] === 'object') ? src[STORAGE_KEYS.YEAR_LOCK] : {};
  const wouldUnlock = nowLocked.filter((y) => !(incomingLocks[y] && incomingLocks[y].locked));
  if (wouldUnlock.length && !allowUnlock) {
    throw new Error('النسخة دي هتفتح سنة مقفولة: ' + wouldUnlock.join('، ') + ' — لو ده المقصود أعد الاستعادة مع تأكيد فتح السنة.');
  }
  const corruptKeys = getCorruptTables().map((x) => x.key);
  const missingCorrupt = corruptKeys.filter((k) => !incoming.includes(k));
  if (missingCorrupt.length) {
    throw new Error('النسخة دي مفيهاش: ' + missingCorrupt.map(labelOfKey).join('، ') + ' — الجدول التالف لازم يترجع من نسخة فيها بياناته، عشان الحفظ ما يفضلش مقفول.');
  }
  if (!incoming.length) throw new Error('الملف مفيهوش أي بيانات معروفة');
  const missingCore = CORE_BACKUP_KEYS.filter((k) => !incoming.includes(k));
  if (missingCore.length) throw new Error('النسخة ناقصة: ' + missingCore.map(labelOfKey).join('، '));

  // 1) تحقق كامل قبل أي كتابة: مفيش null، الجداول مصفوفات، والكائنات كائنات
  const plan = [];
  for (const k of incoming) {
    const v = src[k];
    if (v === null || v === undefined) throw new Error('نسخة غير صالحة: ' + labelOfKey(k) + ' فاضي (null)');
    if (OBJECT_KEYS.has(k)) {
      if (typeof v !== 'object' || Array.isArray(v)) throw new Error('نسخة غير صالحة: ' + labelOfKey(k) + ' المفروض كائن مش جدول');
    } else if (!Array.isArray(v)) {
      throw new Error('نسخة غير صالحة: ' + labelOfKey(k) + ' المفروض جدول مش ' + (typeof v === 'object' ? 'كائن' : typeof v));
    }
    let str;
    try { str = JSON.stringify(v); } catch (e) { throw new Error('نسخة غير صالحة: ' + labelOfKey(k)); }
    if (typeof str !== 'string') throw new Error('نسخة غير صالحة: ' + labelOfKey(k));
    plan.push([k, str]);
  }

  // اللي هيتشال: جداول فيها بيانات دلوقتي ومش موجودة في الملف
  const willClear = keys.filter((k) => !incoming.includes(k) && (localStorage.getItem(k) || '[]') !== '[]');
  if (typeof confirm === 'function') {
    if (!confirm('الاستعادة هتستبدل بيانات البرنامج كلها باللي في الملف (أي حاجة مش في الملف هتتشال). هنعمل نسخة احتياطية من وضعك الحالي أول، احتياطاً. متأكد إنك عايز تكمل؟')) return false;
    if (willClear.length && !confirm('الملف مش فيه: ' + willClear.map(labelOfKey).join('، ') + '. البيانات دي هتتشال من البرنامج. تكمل؟')) return false;
  }

  // 2) نسخة أمان إجبارية قبل أي كتابة — لو مش نزلت، الاستعادة بتتلغي
  // نسخة الأمان دي لازم تتنزل حتى لو فيه جدول تالف — هي طريق الخروج من الحالة دي
  try { downloadBackup(true); } catch (e) { throw new Error('تعذّر تنزيل نسخة الأمان — الاستعادة اتلغت والبيانات زي ما هي'); }

  // 3) كتابة متحقَّق منها: نحفظ القديم، ونكتب، ولو أي كتابة فشلت نرجّع ونتأكد إن الرجوع نجح
  const before = new Map();
  keys.forEach((k) => before.set(k, localStorage.getItem(k)));
  const sameAs = (map) => keys.every((k) => (localStorage.getItem(k) || null) === (map.get(k) || null));
  const restoreBefore = () => {
    // نمسح الأول عشان نفكّ المساحة، وبعد كده نكتب القديم — لو كتبنا فوقه على طول ممكن نقع في نفس مشكلة المساحة
    keys.forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* بنتأكد بعدين بالقراءة */ } });
    before.forEach((v, k) => { if (v === null) return; try { localStorage.setItem(k, v); } catch (e) { /* بنتأكد بعدين بالقراءة */ } });
    _readCache.clear();
    return sameAs(before);
  };
  try {
    plan.forEach(([k, str]) => {
      localStorage.setItem(k, str);
      if (localStorage.getItem(k) !== str) throw new Error('كتابة فشلت: ' + k);
    });
    // استبدال مش دمج: أي جدول مش موجود في الملف بيتشال عشان ما يحصلش خلط نسختين
    keys.filter((k) => !incoming.includes(k)).forEach((k) => localStorage.removeItem(k));
    _readCache.clear();
  } catch (e) {
    const rolledBack = restoreBefore();
    if (!rolledBack) throw new Error('الاستعادة فشلت، والرجوع ما كملش — البيانات ممكن تكون ناقصة. استخدم نسخة الأمان اللي اتنزلت على جهازك');
    throw new Error('الاستعادة فشلت (المساحة مش كافية؟) — البيانات رجعت زي ما كانت');
  }
  incoming.forEach((k) => clearCorrupt(k));
  try { migrateDeliveredOrders(); migrateCashLegacy(); } catch (e) { console.error('migrate after restore', e); }
  return true;
}

// ------------------------------------------------------------
// التصدير (Exports)
// ------------------------------------------------------------

/** ملاحظات زيارات التجار — نص حر بعد الزيارة، الأحدث الأول */
function getVisitNotes(customerId) {
  return getAll(STORAGE_KEYS.VISIT_NOTES)
    .filter((n) => !customerId || n.customerId === customerId)
    .sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')));
}

/** يحفظ ملاحظة زيارة لتاجر. بيرمي خطأ لو النص فاضي أو المساحة ممتلئة */
function addVisitNote(customerId, text, date) {
  const body = String(text || '').trim();
  if (!body) throw new Error('اكتب ملاحظة الأول');
  const rec = addRecord(STORAGE_KEYS.VISIT_NOTES, { customerId, text: body, date: /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : localToday() });
  if (!rec) throw new Error('تعذّر الحفظ — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية.');
  return rec;
}

// ------------------------------------------------------------
// قايمة الأسعار الشهرية
// القاعدة الأساسية: الفاتورة القديمة ما بتتغيّرش — كل سطر فاتورة شايل سعره وقت البيع،
// والقايمة بتحدّث سعر الصنف الحالي بس. وبنحتفظ بتاريخ سعر لكل موديل عشان المقارنة
// مع الساب وتقرير البرومو يستخدموا القايمة اللي كانت سارية وقت الأوردر.
// مطابقة الأكواد بالظبط: BGS412234 و BGS412234A صنفين مختلفين.
// ------------------------------------------------------------
const PRICE_LIST_KEY = STORAGE_KEYS.PRICE_LIST; // { listDate, appliedAt, source, counts, models: [..] }
const PRICE_HISTORY_KEY = STORAGE_KEYS.PRICE_HISTORY; // { models: { CODE: [{ d: 'YYYY-MM-DD', p: 12999 }] } }

function getPriceListInfo() { return getSetting(PRICE_LIST_KEY, null); }

/** أولوية السعر لما الموديل يبقى في أكتر من شيت: big = القايمة الكبيرة تكسب، trade = قايمة التجارة (MDA-SDA) تكسب على المسحوب */
function getPriceListPrecedence() { return getSetting('priceListPrecedence', 'trade') === 'big' ? 'big' : 'trade'; }
function setPriceListPrecedence(v) { setSetting('priceListPrecedence', v === 'trade' ? 'trade' : 'big'); }

function getPriceHistory() {
  const h = getSetting(PRICE_HISTORY_KEY, null);
  return h && h.models && typeof h.models === 'object' ? h : { models: {} };
}

/** سعر القايمة السارية لموديل في تاريخ معيّن (آخر سعر تاريخه ≤ التاريخ، وإلا أقدم سعر معروف) */
function getListPriceAt(model, date) {
  const h = getPriceHistory().models[String(model || '').trim()];
  if (!h || !h.length) return null;
  const d = localDay(date) || '';
  const sorted = h.slice().sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  let pick = null;
  sorted.forEach((x) => { if (!d || x.d <= d) pick = x; });
  return (pick || sorted[0]).p;
}

/** سعر القايمة في تاريخ + تاريخ القايمة اللي السعر جاي منها + هل ده سعر قايمة تانية (مفيش سعر في تاريخ المستند) */
function getListPriceInfo(model, date) {
  const h = getPriceHistory().models[String(model || '').trim()];
  if (!h || !h.length) return null;
  const d = localDay(date) || '';
  const sorted = h.slice().sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  let pick = null;
  sorted.forEach((x) => { if (!d || x.d <= d) pick = x; });
  const fallback = !pick;                 // مفيش سعر ساري في تاريخ المستند <i class="ic" data-ic="right"></i> بنستخدم أقدم سعر معروف
  const p = pick || sorted[0];
  return { price: p.p, from: p.d, fallback };
}

/** سعر القايمة الحالي لموديل (آخر سعر معروف) */
function getListPrice(model) {
  const h = getPriceHistory().models[String(model || '').trim()];
  if (!h || !h.length) return null;
  return h.slice().sort((a, b) => (a.d < b.d ? -1 : 1))[h.length - 1].p;
}

/** المنتج بكوده بالظبط (trim بس، مفيش lowercase) */
/** مفتاح مقارنة الكود: من غير مسافات وبحروف صغيرة — الكود نفسه بيتخزن زي ما هو */
const skuKeyOf = (s) => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, '').trim();

function getProductBySku(sku) {
  const k = String(sku || '').trim();
  if (!k) return null;
  const all = getAll(STORAGE_KEYS.PRODUCTS);
  const exact = all.find((p) => String(p.sku || '').trim() === k);
  if (exact) return exact;
  // نفس الكود بحالة حروف أو مسافات مختلفة (ملفات القوايم بتختلف من ملف لملف): يتطابق مش يتكرر
  const key = skuKeyOf(k);
  return all.find((p) => p.sku && skuKeyOf(p.sku) === key) || null;
}

/** معاينة قبل الحفظ: الجديد، تغيّرات السعر، اللي اتشال، والمسحوب مفصول لوحده (مطابق لصنف موجود / مش في الكتالوج) */
function previewPriceList(entries, { listDate = '' } = {}) {
  const list = (entries || []).filter((e) => e && String(e.model || '').trim() && Number(e.price) > 0);
  const seen = new Set(), added = [], changes = [], discMatched = [], discNew = [];
  let unchanged = 0;
  list.forEach((e) => {
    const model = String(e.model).trim(); seen.add(model);
    let p = getProductBySku(model);
    if (p && isProductHidden(p)) {
      // في نسخة تانية نشطة بنفس الكود (حالة حروف/مسافات مختلفة): نحدّثها هي بدل ما نصحّي المكرر
      const active = getAll(STORAGE_KEYS.PRODUCTS).find((x) => x.sku && skuKeyOf(x.sku) === skuKeyOf(model) && !isProductHidden(x));
      if (active) p = active;
    }
    if (e.discontinued) {
      // المسحوب عمره ما بيتعمل منتج جديد. لو موجود في كتالوجه بيتوسم بس، ولو مش موجود بيتسجل في التاريخ بس
      if (p) discMatched.push({ model, name: p.name || '', price: Number(e.price), currentPrice: Number(p.basePrice) || 0, description: e.description || '', sheet: e.sheet || '', already: !!p.listDiscontinued });
      else discNew.push({ model, price: Number(e.price), description: e.description || '', sheet: e.sheet || '' });
      return;
    }
    if (!p) { added.push({ model, price: Number(e.price), description: e.description || '', sheet: e.sheet || '', discontinued: false }); return; }
    const old = Number(p.basePrice) || 0;
    if (Math.abs(old - Number(e.price)) > 0.009) changes.push({ model, name: p.name || '', from: old, to: Number(e.price), diff: Math.round((Number(e.price) - old) * 100) / 100, pct: old ? Math.round(((Number(e.price) - old) / old) * 1000) / 10 : null, sheet: e.sheet || '', discontinued: false });
    else unchanged++;
  });
  const info = getPriceListInfo();
  const prevModels = info && Array.isArray(info.models) ? info.models : [];
  const gone = prevModels.filter((m) => !seen.has(m)).map((m) => { const p = getProductBySku(m); return { model: m, name: p ? p.name : '', price: p ? Number(p.basePrice) || 0 : null }; });
  // حارس الرفع الجزئي: قايمة أصغر بكتير من اللي قبلها (زي رفع MDA-SDA لوحده) هيبان كل الباقي «اتشال»
  const currentCount = added.length + changes.length + unchanged;
  const sizeRatio = prevModels.length ? Math.round((currentCount / prevModels.length) * 1000) / 10 : null;
  // حارس التاريخ: قايمة تاريخها أقدم من المسجّلة (رفع ملف شهر فات بالغلط) بترجّع الأسعار لورا
  const prevDate = info ? String(info.listDate || '') : '';
  const olderThanPrev = !!(prevDate && listDate && localDay(listDate) < localDay(prevDate));
  const dateWarning = olderThanPrev
    ? `تاريخ القايمة دي ${localDay(listDate)}، والمسجّل عندك ${localDay(prevDate)} — دي قايمة أقدم. تطبيقها هيرجّع الأسعار وتاريخ القايمة لورا، فالتطبيق مرفوض.` : '';
  const sizeWarning = prevModels.length >= 10 && currentCount > 0 && sizeRatio < SIZE_GUARD_PCT
    ? `القايمة الجديدة فيها ${currentCount} موديل حالي = ${sizeRatio}% من اللي قبلها (${prevModels.length} موديل)، وأقل من حد الحماية ${SIZE_GUARD_PCT}%. لو الملف جزء من القايمة (زي MDA-SDA لوحده) التطبيق هيخلي الباقي يبان «مش في القايمة».` : '';
  return { added, changes, unchanged, gone, discMatched, discNew, currentCount, total: list.length, hasPrev: !!info, prevDate: info ? info.listDate : '', sizeWarning, sizeRatio, sizeGuardPct: SIZE_GUARD_PCT, olderThanPrev, dateWarning };
}

/** تطبيق القايمة. mode: current = الموديلات الحالية (إنشاء/تحديث سعر)، discontinued = المسحوب (وسم + تاريخ بس، مفيش إنشاء) */
function applyPriceList(entries, { listDate = '', source = '', mode = 'current' } = {}) {
  const list = (entries || []).filter((e) => e && String(e.model || '').trim() && Number(e.price) > 0);
  const date = localDay(listDate) || localToday();
  const prevInfo = getPriceListInfo();
  const prevListDate = prevInfo ? localDay(prevInfo.listDate) : '';
  if (listDate && prevListDate && date < prevListDate) {
    throw new Error(`تاريخ القايمة دي (${date}) أقدم من القايمة المسجّلة (${prevListDate}). التطبيق مرفوض — لو ده ملف شهر فات بالغلط، متطبّقهوش.`);
  }
  const hist = getPriceHistory();
  const out = { added: 0, updated: 0, unchanged: 0, flagged: 0, historyOnly: 0, restored: 0, changes: [], models: [] };
  rememberFamilyMap(list);
  list.forEach((e) => {
    const model = String(e.model).trim(), price = Math.round(Number(e.price) * 100) / 100;
    if (!(price > 0)) return;
    const disc = !!e.discontinued;
    if (mode === 'current' && disc) return;      // المسحوب ليه تطبيق لوحده
    if (mode === 'discontinued' && !disc) return;
    // تاريخ السعر: بنكتب/بنحدّث سعر نفس اليوم، وبنحتفظ بالقديم
    const h = Array.isArray(hist.models[model]) ? hist.models[model].slice() : [];
    const same = h.findIndex((x) => x.d === date);
    if (same >= 0) h[same] = { d: date, p: price };
    else h.push({ d: date, p: price });
    hist.models[model] = h.sort((a, b) => (a.d < b.d ? -1 : 1));
    let p = getProductBySku(model);
    if (p && isProductHidden(p)) {
      // في نسخة تانية نشطة بنفس الكود: نحدّثها هي بدل ما نصحّي المكرر ونعمل صنفين نشطين
      const active = getAll(STORAGE_KEYS.PRODUCTS).find((x) => x.sku && skuKeyOf(x.sku) === skuKeyOf(model) && !isProductHidden(x));
      if (active) p = active;
    }
    const meta = { listPrice: price, listDate: date, listModel: model, listOrigin: e.origin || '', listBarcode: e.barcode || '', listPromo: e.promo || '', listSheet: e.sheet || '', listDiscontinued: disc };
    if (disc) {
      // موجود في كتالوجه: يتوسم مسحوب ويفضل شغال بسعره (ممكن يكون بيبيع باقي المخزون). مش موجود: تاريخ بس
      if (p) { updateRecord(STORAGE_KEYS.PRODUCTS, p.id, meta); out.flagged++; out.models.push(model); }
      else out.historyOnly++;
      return;
    }
    if (mode === 'discontinued') return;
    out.models.push(model);
    if (!p) {
      const created = addProduct({ name: String(e.description || model).trim() || model, sku: model, basePrice: price, description: String(e.description || '').trim(), category: '' });
      if (created) { updateRecord(STORAGE_KEYS.PRODUCTS, created.id, meta); out.added++; }
      return;
    }
    const old = Number(p.basePrice) || 0;
    if (Math.abs(old - price) > 0.009) {
      updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { ...meta, basePrice: price });
      out.changes.push({ model, from: old, to: price });
      out.updated++;
    } else {
      updateRecord(STORAGE_KEYS.PRODUCTS, p.id, meta);
      out.unchanged++;
    }
    // الصنف رجع في قايمة الشهر الحالية: وسم «مسحوب/مؤرشف» يتشال، وإلا كان بيفضل مستخبّي عن البحث والفواتير
    if (isProductHidden(p)) { updateRecord(STORAGE_KEYS.PRODUCTS, p.id, { discontinued: false, historicalImport: false }); out.restored = (out.restored || 0) + 1; }
  });
  setSetting(PRICE_HISTORY_KEY, hist);
  if (mode === 'current') setSetting(PRICE_LIST_KEY, { listDate: date, appliedAt: new Date().toISOString(), source: String(source || ''), counts: { total: list.length, added: out.added, updated: out.updated, unchanged: out.unchanged }, models: out.models });
  return out;
}

/** موديلات في البرنامج مش في قايمة الشهر الحالية (حالة «مش في القايمة»، مش سعر صفر) */
function getProductsNotInList() {
  const info = getPriceListInfo();
  const set = new Set((info && info.models) || []);
  return getAll(STORAGE_KEYS.PRODUCTS).filter((p) => { const k = String(p.sku || '').trim(); return k && !isProductHidden(p) && !set.has(k); });
}

// ------------------------------------------------------------
// تاريخ المبيعات المجمّع (من ملف JSON جاهز) — مفيش صفوف خام، تجميعات بس
// ------------------------------------------------------------
const SALES_HISTORY_KEY = STORAGE_KEYS.SALES_HISTORY;
const TRADE_DEALERS_KEY = 'tradeDealers';
const HISTORY_SAFE_BYTES = 4 * 1024 * 1024;   // سقف آمن لإجمالي تخزين البرنامج من أصل ~5 ميجا (مش للتاريخ لوحده)
const SALES_HISTORY_PREV_KEY = 'erp_sales_history__prev';   // نسخة اللي قبل آخر استيراد — بتترجّع بزرار
const SIZE_GUARD_PCT = 70;   // حارس القايمة الأصغر: أقل من 70% من عدد موديلات القايمة اللي قبلها

/** إجمالي اللي متخزن فعلًا في المتصفح (بايت تقريبي) */
function storageUsage() {
  let n = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += (k || '').length + String(localStorage.getItem(k) || '').length; } } catch (e) { return 0; }
  return n * 2; // UTF-16
}
function getSalesHistory() { const h = getSetting(SALES_HISTORY_KEY, null); return h && h.dealerMonth ? h : null; }

/** فاليديت ملف التاريخ: بيرجّع الإحصائيات والأخطاء من غير ما يكتب حاجة */
function validateSalesHistory(json) {
  const out = { ok: false, errors: [], badKeys: [], counts: { dealers: 0, dealerMonth: 0, modelMonth: 0, dealerModelMonth: 0 }, months: [], range: null, bytes: 0, dealerCodes: [] };
  if (!json || typeof json !== 'object') { out.errors.push('الملف مش JSON كائن'); return out; }
  const maps = ['dealerMonth', 'modelMonth', 'dealerModelMonth'];
  maps.forEach((k) => { if (json[k] && typeof json[k] !== 'object') out.errors.push(`${k} مش كائن`); });
  const dealers = json.dealers && typeof json.dealers === 'object' ? json.dealers : {};
  out.dealerCodes = Object.keys(dealers);
  out.counts.dealers = out.dealerCodes.length;
  const monthSet = new Set();
  maps.forEach((k) => {
    const m = json[k]; if (!m || typeof m !== 'object') return;
    Object.entries(m).forEach(([key, val]) => {
      const parts = String(key).split('|');
      const ym = parts[parts.length - 1];
      const okKey = parts.length >= 2 && /^\d{4}-\d{2}$/.test(ym) && parts.slice(0, -1).every((x) => String(x).trim() !== '');
      const okVal = Array.isArray(val) && val.length >= 2 && Number.isFinite(Number(val[0])) && Number.isFinite(Number(val[1]));
      if (!okKey || !okVal) { if (out.badKeys.length < 50) out.badKeys.push({ map: k, key, val }); return; }
      out.counts[k]++; monthSet.add(ym);
    });
  });
  out.months = [...monthSet].sort();
  out.range = Array.isArray(json.range) && json.range.length === 2 ? json.range : (out.months.length ? [out.months[0], out.months[out.months.length - 1]] : null);
  out.bytes = JSON.stringify(json).length * 2;
  if (!out.counts.dealerMonth && !out.counts.modelMonth && !out.counts.dealerModelMonth) out.errors.push('مفيش أي بيانات صالحة في الملف');
  out.ok = out.errors.length === 0;
  return out;
}

/** حفظ تاريخ المبيعات: تقدير حجم الأول، ورفض لو هيعدّي السقف الآمن، وكتابة على مفتاح مؤقت وبعدها تبديل */
function applySalesHistory(json, { safeBytes = HISTORY_SAFE_BYTES } = {}) {
  const v = validateSalesHistory(json);
  if (!v.ok) throw new Error(v.errors.join(' — '));
  const payload = { source: String(json.source || ''), range: v.range, months: v.months, dealers: json.dealers || {}, dealerMonth: json.dealerMonth || {}, modelMonth: json.modelMonth || {}, dealerModelMonth: json.dealerModelMonth || {}, importedAt: new Date().toISOString(), counts: v.counts };
  const prev = getSalesHistory();
  const prevSize = prev ? JSON.stringify(prev).length * 2 : 0;
  payload.prevBytes = prevSize;   // عشان الصفحة تعرض «قبل <i class="ic" data-ic="left"></i> بعد» بعد كده من غير ما تحتاج النسخة
  const size = JSON.stringify(payload).length * 2;
  const projected = storageUsage() - prevSize + size;
  if (projected > safeBytes) {
    const err = new Error(`الملف كبير على المساحة: إجمالي تخزين البرنامج هيبقى ${Math.round(projected / 1024)} كيلو (التاريخ لوحده ${Math.round(size / 1024)} كيلو)، والسقف الآمن ${Math.round(safeBytes / 1024)} كيلو لإجمالي الـlocalStorage. البيانات القديمة زي ما هي.`);
    err.code = 'QUOTA';
    throw err;
  }
  // نسخة من اللي قبل الاستيراد بتتحفظ الأول، عشان الاستيراد يبقى رجوعه ممكن في أي وقت
  if (prev) setSetting(SALES_HISTORY_PREV_KEY, { at: prev.importedAt || new Date().toISOString(), bytes: prevSize, data: prev });
  const tmpKey = `${SALES_HISTORY_KEY}__pending`;
  setSetting(tmpKey, payload);
  const back = getSetting(tmpKey, null);
  if (!back || !back.dealerMonth) { try { setSetting(tmpKey, null); } catch (e0) {} throw new Error('الكتابة ما اتمّتش — البيانات القديمة زي ما هي'); }
  try {
    setSetting(SALES_HISTORY_KEY, payload);
  } catch (err) {
    // التبديل فشل في النص: بنرجّع القديم من النسخة، والمفتاح المؤقت بيتشال
    let restored = false;
    if (prev) { try { setSetting(SALES_HISTORY_KEY, prev); restored = true; } catch (e1) {} }
    try { setSetting(tmpKey, null); } catch (e2) {}
    const e = new Error(`التبديل فشل في النص${restored ? ' — البيانات القديمة اترجعت زي ما كانت' : ' — القديم لسه في مكانه'}. جرّب تاني.`);
    e.code = 'SWAP_FAILED';
    throw e;
  }
  try { setSetting(tmpKey, null); } catch (e3) {}
  return { ...v, bytes: size, prevBytes: prevSize, storedBytes: storageUsage() };
}

/** نسخة اللي قبل آخر استيراد (تاريخ المبيعات) — موجودة؟ */
function getSalesHistorySnapshot() { const s = getSetting(SALES_HISTORY_PREV_KEY, null); return s && s.data && s.data.dealerMonth ? s : null; }

/** رجوع لنسخة اللي قبل آخر استيراد — بنفس أسلوب الكتابة الآمنة */
function restoreSalesHistory() {
  const s = getSalesHistorySnapshot();
  if (!s) throw new Error('مفيش نسخة محفوظة من اللي قبل آخر استيراد');
  const tmpKey = `${SALES_HISTORY_KEY}__pending`;
  setSetting(tmpKey, s.data);
  const back = getSetting(tmpKey, null);
  if (!back || !back.dealerMonth) { try { setSetting(tmpKey, null); } catch (e) {} throw new Error('الكتابة ما اتمّتش — البيانات الحالية زي ما هي'); }
  setSetting(SALES_HISTORY_KEY, s.data);
  try { setSetting(tmpKey, null); } catch (e) {}
  return { at: s.at, range: s.data.range || null, bytes: JSON.stringify(s.data).length * 2, storedBytes: storageUsage() };
}

/** تجار البرنامج (التجارة بس) — لستة أكواد، بتيجي من ملف التاريخ ومش مكتوبة في الكود */
function getTradeDealers() { const a = getSetting(TRADE_DEALERS_KEY, null); return Array.isArray(a) ? a.map((x) => String(x).trim()).filter(Boolean) : []; }
function setTradeDealers(codes) { setSetting(TRADE_DEALERS_KEY, [...new Set((codes || []).map((x) => String(x).trim()).filter(Boolean))]); return getTradeDealers(); }
function isTradeDealer(code) { const list = getTradeDealers(); return !list.length || list.includes(String(code || '').trim()); }

/**
 * كود التاجر بعد التطبيع: لو الكود فيه رقم الساب (٦ أرقام أو أكتر) بنقارن الأرقام بدون أصفار بادئة،
 * وأي كود تاني بيتقارن زي ما هو بحروف صغيرة (نفس قاعدة مطابقة الساب).
 */
function normDealerCode(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  const num = /^\d+(\.0+)?$/.test(s) ? s.replace(/\.0+$/, '') : '';   // كود رقمي بحت (وأحيانًا بييجي 1234567.0 من قارئ الإكسل)
  const digits = num || (s.replace(/\D/g, '').length >= 6 && /^[\d\s-]+$/.test(s) ? s.replace(/\D/g, '') : '');
  if (digits) return digits.replace(/^0+/, '') || '0';
  return s.toLowerCase();
}
/**
 * أكواد تجار إسلام بس — عشان أي قائمة أو بحث في ملفات الساب ما يعرضش عملاء الشركة كلها.
 * الأساس: لستة التجارة لو متسجلة، وإلا أكواد العملاء اللي في البرنامج (البرنامج فيه تجار إسلام بس).
 */
function getMyDealerCodes() {
  const list = getTradeDealers();
  const src = list.length ? list : getAll(STORAGE_KEYS.CUSTOMERS).flatMap((c) => [c.code, c.sapAccount]);
  return new Set(src.map(normDealerCode).filter(Boolean));
}
/** true = مفيش أي كود معروف لتجار إسلام، فممنوع نعرض ملف الشركة كله (الفشل بيقفل مش بيفتح) */
function noDealerCodes() { return getMyDealerCodes().size === 0; }


// ------------------------------------------------------------
// عائلات الأصناف: خريطة الموديل ← العائلة، وتفصيل التاجر
// ------------------------------------------------------------
/** خريطة الموديل ← العائلة: المولّدة من قوايم الأسعار + أي استيراد قايمة جديد (بيتغلب عليها) */
let _famMapCache = { raw: null, val: null };
function getFamilyMap() {
  const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS) || '';
  if (_famMapCache.raw === raw) return _famMapCache.val;
  const extra = getSetting('familyByModel', null);
  const out = {};
  if (extra && typeof extra === 'object') Object.keys(extra).forEach((k) => { if (extra[k]) out[k] = extra[k]; });
  // الخريطة المولّدة من قوايم الأسعار الحقيقية هي الحاكمة للموديلات اللي فيها،
  // عشان أي استيراد قديم اتسجل بعائلة غلط ما يفضلش ماسك الشاشة
  Object.keys(FAMILY_MAP).forEach((k) => { out[k] = FAMILY_MAP[k]; });
  _famMapCache = { raw, val: out };
  return out;
}
/** بيسجل عائلات القايمة وقت الاستيراد، عشان العائلات تتحل من غير أي تصنيف يدوي */
function rememberFamilyMap(entries) {
  const map = getSetting('familyByModel', null);
  const out = map && typeof map === 'object' ? Object.assign({}, map) : {};
  let added = 0;
  (entries || []).forEach((e) => {
    const m = String((e && e.model) || '').trim(); if (!m) return;
    const fam = normFamily(e.section, e.type, e.description, e.sheet);
    if (fam && fam !== 'غير مصنف' && out[m] !== fam) { out[m] = fam; added++; }
  });
  if (added) setSetting('familyByModel', out);
  return added;
}
/** عائلة موديل: تصنيف الصنف لو موجود، وإلا خريطة القايمة، وإلا «غير مصنف» بصراحة */
function getModelFamily(sku, category) {
  const fam = getFamilyMap();
  const key = String(sku || '').trim();
  if (key && fam[key]) return fam[key];
  const fromCat = productFamily(category);
  if (fromCat && fromCat !== 'بدون تصنيف') { const n = normFamily(fromCat); if (n !== 'غير مصنف') return n; }
  return 'غير مصنف';
}
function monthsBetween(from, to) {
  const out = [];
  const a = String(from || '').slice(0, 7), b = String(to || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b) || a > b) return out;
  let y = Number(a.slice(0, 4)), m = Number(a.slice(5, 7));
  for (let i = 0; i < 240; i++) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    out.push(ym);
    if (ym >= b) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}
/**
 * تجميع المبيعات: تاريخ المبيعات (شهري) هو الأساس، وأي شهر مالوش صفوف في التاريخ
 * بيتحسب من الفواتير المسلَّمة ناقص المرتجعات. القيمة شامل الضريبة بعد خصم التاجر.
 */
function _salesByMonth({ from = '', to = '', customerIds = [], family = '', productId = '', vatRate = VAT_PCT } = {}) {
  const div = 1 + (Number(vatRate) || 0) / 100;
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const byCode = new Map(customers.filter((c) => c.code).map((c) => [String(c.code).trim(), c]));
  const byId = new Map(customers.map((c) => [c.id, c]));
  const products = getAll(STORAGE_KEYS.PRODUCTS);
  const pBySku = new Map(products.filter((p) => p.sku).map((p) => [String(p.sku).trim().toLowerCase(), p]));
  const pById = new Map(products.map((p) => [p.id, p]));
  const cidSet = customerIds && customerIds.length ? new Set(customerIds) : null;
  // عميل اتحذف وسجلاته لسه موجودة: بيفضل ظاهر باسم «(محذوف)» بدل ما سطوره تختفي
  // والتقرير يقول صفر في حين إن التحليل بيقول رقم تاني.
  const ghost = (id) => ({ id: String(id), code: '', name: '(محذوف)' });
  const custOf = (id) => byId.get(id) || ghost(id);
  const famOk = (sku, cat) => (!family || getModelFamily(sku, cat) === family);
  const pidOk = (sku) => { if (!productId) return true; const p = pBySku.get(String(sku || '').trim().toLowerCase()); return !!p && p.id === productId; };
  const hist = getSalesHistory();
  const inPeriod = (d) => (!from || d >= from) && (!to || d <= to);

  const histByMonth = new Map();
  if (hist) {
    Object.entries(hist.dealerModelMonth || {}).forEach(([k, v]) => {
      const parts = String(k).split('|'); const code = parts[0], mod = parts[1], ym = parts[2];
      const cust = byCode.get(String(code).trim()) || { id: `code:${String(code).trim()}`, code: String(code).trim(), name: '(محذوف)' };
      if (cidSet && !cidSet.has(cust.id)) return;
      const p = pBySku.get(String(mod).trim().toLowerCase());
      const cat = p ? p.category : '';
      if (!famOk(mod, cat) || !pidOk(mod)) return;
      const b = histByMonth.get(ym) || []; b.push({ cust, mod, p, qty: Number(v[0]) || 0, value: Number(v[1]) || 0 }); histByMonth.set(ym, b);
    });
  }
  const orderByMonth = new Map();
  getDeliveredLines().forEach((l) => {
    if (!inPeriod(l.date)) return;
    if (cidSet && !cidSet.has(l.customerId)) return;
    const p = pById.get(l.productId); const sku = p ? (p.sku || '') : '';
    if (!famOk(sku, p ? p.category : '') || !pidOk(sku)) return;
    const ym = String(l.date).slice(0, 7);
    const b = orderByMonth.get(ym) || []; b.push(l); orderByMonth.set(ym, b);
  });
  const retByMonth = new Map();
  getDeliveredReturns().forEach((r) => {
    if (!inPeriod(r.date)) return;
    if (cidSet && !cidSet.has(r.customerId)) return;
    const p = pById.get(r.productId); const sku = p ? (p.sku || '') : '';
    if (!famOk(sku, p ? p.category : '') || !pidOk(sku)) return;
    const ym = String(r.date).slice(0, 7);
    const b = retByMonth.get(ym) || []; b.push(r); retByMonth.set(ym, b);
  });

  // شهور الملف التاريخي كانت ناقصة من القايمة، فالشهر اللي فيه تاريخ بس (من غير أوردرات ولا مرتجعات) كان بيختفي
  const inRangeYm = (ym) => (!from || ym >= String(from).slice(0, 7)) && (!to || ym <= String(to).slice(0, 7));
  const histMonths = [...histByMonth.keys()].filter(inRangeYm);
  const months = [...new Set([...monthsBetween(from, to), ...orderByMonth.keys(), ...retByMonth.keys(), ...histMonths])].sort();
  const perDealer = new Map();
  const get = (cust) => {
    let r = perDealer.get(cust.id);
    if (!r) { r = { cust, qty: 0, gross: 0, items: new Map(), histMonths: [], orderMonths: [] }; perDealer.set(cust.id, r); }
    return r;
  };
  const addLine = (cust, sku, name, familyName, qty, gross, kind, ym) => {
    if (!cust) return;
    if (!qty && !gross) return;
    const r = get(cust);
    r.qty += qty; r.gross += gross;
    const k = sku || name || '—';
    const it = r.items.get(k) || { key: k, name: name || k, family: familyName, qty: 0, gross: 0 };
    it.qty += qty; it.gross += gross; r.items.set(k, it);
    const arr = kind === 'h' ? r.histMonths : r.orderMonths;
    if (arr[arr.length - 1] !== ym) arr.push(ym);
  };
  months.forEach((ym) => {
    const h = histByMonth.get(ym);
    if (h && h.length) {
      h.forEach((x) => addLine(x.cust, x.p ? x.p.sku : x.mod, x.p ? x.p.name : x.mod, getModelFamily(x.mod, x.p ? x.p.category : ''), x.qty, x.value, 'h', ym));
      return;
    }
    (orderByMonth.get(ym) || []).forEach((l) => {
      const p = pById.get(l.productId); const sku = p ? (p.sku || '') : '';
      addLine(custOf(l.customerId), sku, p ? p.name : l.productName, getModelFamily(sku, p ? p.category : ''), l.qty, l.value, 'o', ym);
    });
    (retByMonth.get(ym) || []).forEach((r) => {
      const p = pById.get(r.productId); const sku = p ? (p.sku || '') : '';
      addLine(custOf(r.customerId), sku, p ? p.name : '', getModelFamily(sku, p ? p.category : ''), -r.qty, -r.value, 'o', ym);
    });
  });
  return { perDealer, div };
}

/** إجماليات كل تاجر على نفس أساس التفصيل — القائمة والتفصيل من نفس الحساب */
function getDealerTotals({ from = '', to = '', customerIds = [], family = '', productId = '', vatRate = VAT_PCT } = {}) {
  const { perDealer, div } = _salesByMonth({ from, to, customerIds, family, productId, vatRate });
  const rows = [...perDealer.values()].map((r) => ({
    key: r.cust.id, code: r.cust.code || '', name: r.cust.name || '',
    qty: r2(r.qty), gross: r2(r.gross), net: r2(r.gross / div), orders: 0 })).filter((r) => r.qty !== 0 || r.gross !== 0);
  return {
    rows,
    totals: { qty: r2(rows.reduce((s, r) => s + r.qty, 0)), gross: r2(rows.reduce((s, r) => s + r.gross, 0)), net: r2(rows.reduce((s, r) => s + r.net, 0)), rows: rows.length } };
}

/** تفصيل العائلات لكل تاجر في الفترة — مرة واحدة، ونفس أساس القائمة والتفصيل */
function getDealersFamilyDetail({ customerIds = [], from = '', to = '', family = '', productId = '', vatRate = VAT_PCT } = {}) {
  const { perDealer, div } = _salesByMonth({ from, to, customerIds, family, productId, vatRate });
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const byId = new Map(customers.map((c) => [c.id, c]));
  const ids = customerIds && customerIds.length ? customerIds : [...perDealer.keys()];
  return ids.map((id) => {
    const r = perDealer.get(id);
    const customer = byId.get(id) || null;
    const fams = new Map();
    if (r) {
      r.items.forEach((it) => {
        const f = fams.get(it.family) || { family: it.family, qty: 0, gross: 0, items: [] };
        f.qty += it.qty; f.gross += it.gross;
        f.items.push({ key: it.key, name: it.name, qty: r2(it.qty), gross: r2(it.gross), net: r2(it.gross / div) });
        fams.set(it.family, f);
      });
    }
    const rows = [...fams.values()].map((f) => ({
      family: f.family, qty: r2(f.qty), gross: r2(f.gross), net: r2(f.gross / div),
      items: f.items.sort((a, b) => b.gross - a.gross) })).sort((a, b) => b.gross - a.gross);
    const totals = { qty: r2(rows.reduce((s, x) => s + x.qty, 0)), gross: r2(rows.reduce((s, x) => s + x.gross, 0)), net: r2(rows.reduce((s, x) => s + x.net, 0)) };
    // نسبة كل صنف من إجمالي التاجر = قيمته هو، مش قيمة عائلته (كانت بتطلع 100% لكل صنف)
    rows.forEach((x) => { x.share = totals.gross ? x.gross / totals.gross : 0; x.items.forEach((i) => { i.share = totals.gross ? i.gross / totals.gross : 0; }); });
    const unclassified = rows.filter((x) => x.family === 'غير مصنف').reduce((s, x) => s + x.gross, 0);
    return {
      dealer: customer ? { id: customer.id, code: customer.code || '', name: customer.name || '' } : { id, code: '', name: '' },
      from, to, rows, totals, unclassified, unclassifiedShare: totals.gross ? unclassified / totals.gross : 0,
      historyMonths: r ? r.histMonths : [], orderMonths: r ? r.orderMonths : [], granularity: 'month' };
  });
}

/** تفصيل تاجر واحد: العائلات والأصناف، بنفس أساس القائمة */
function getDealerFamilyDetail({ customerId = '', from = '', to = '', vatRate = VAT_PCT } = {}) {
  const empty = { dealer: { id: customerId, code: '', name: '' }, from, to, rows: [], totals: { qty: 0, gross: 0, net: 0 }, unclassified: 0, unclassifiedShare: 0, historyMonths: [], orderMonths: [], granularity: 'month' };
  if (!customerId) return empty;
  return getDealersFamilyDetail({ customerIds: [customerId], from, to, vatRate })[0] || empty;
}


/* ============================================================
   مزامنة التابات: تاب تاني غيّر الداتا → الصفحة دي بتحدّث نفسها.
   - مش بنعيد الرسم لو المستخدم واقف في خانة بيكتب فيها أو فيه خانة فيها كتابة لسه ما اتحفظتش.
   - مفيش أي رسالة أو تنبيه: الصفحة بتتحدّث في مكانها.
   ============================================================ */
let _tabSyncOn = false;
let _tabSyncReset = null;
/** بعد حفظ ناجح: نبدأ لقطة جديدة للمزامنة بدل ما نعتمد على إن السطر الجديد طلع بنفس بصمة التحميل بالظبط */
export function resetTabSyncBaseline() {
  if (typeof _tabSyncReset !== 'function') return false;
  try { _tabSyncReset(); return true; } catch (e) { return false; }
}

export function installTabSync() {
  if (_tabSyncOn || typeof window === 'undefined' || !window.addEventListener) return false;
  _tabSyncOn = true;
  // عدّاد للتشخيص بس: لو الملف اتحمّل مرتين في الصفحة، بيتحسب مرتين (الاختبار بيمسك ده)
  try { window.__tabSyncInstalls = (window.__tabSyncInstalls || 0) + 1; } catch (e) { /* مش مهم */ }
  const LOOP_KEY = '__tsync';
  const loadedAt = Date.now();
  let pending = false, timer = 0;
  // عدّاد الريلود محفوظ في sessionStorage (لكل تاب لوحده) عشان يفضل شغال بعد الريلود نفسه،
  // ويرجع من الأول بعد دقيقة هدوء.
  const readLoop = () => {
    try { const raw = sessionStorage.getItem(LOOP_KEY); const o = raw ? JSON.parse(raw) : null; if (o && typeof o.t === 'number') return { t: o.t, n: o.n | 0 }; } catch (e) { /* متصفح منع التخزين */ }
    return { t: 0, n: 0 };
  };
  const writeLoop = (o) => { try { sessionStorage.setItem(LOOP_KEY, JSON.stringify(o)); } catch (e) { /* عادي */ } };
  // «المستخدم بيكتب» بنقيسه من اللي هو عمله بنفسه (input/change)، مش من الفرق عن قيمة افتراضية،
  // عشان الصفحات اللي بتحط قيم في الخانات لوحدها (زي الفاتورة) ما تتحسبش كتابة منه.
  const base = new WeakMap(), touched = new WeakSet();
  let interacted = false, rowBase = null;
  const val = (el) => (el.type === 'checkbox' || el.type === 'radio') ? (el.checked ? '1' : '') : String(el.value == null ? '' : el.value);
  // سطور بنود الفاتورة (#lineItems): السطور اللي بتتضاف بالكود (استيراد أصناف من إكسل/شيت، أو تكرار أوردر)
  // مالهاش حدث كتابة من المستخدم، فبنقارن محتوى السطور بلقطة وقت التحميل:
  // أي سطر زيادة أو سطر اتغيّر = شغل لسه ما اتحفظش، والصفحة ما تتلمسش.
  const rowSig = () => {
    const box = document.getElementById('lineItems');
    if (!box) return '';
    const rows = box.querySelectorAll('.line-item');
    let out = '';
    for (let i = 0; i < rows.length; i++) {
      const f = rows[i].querySelectorAll('input,select');
      for (let j = 0; j < f.length; j++) out += val(f[j]) + '|';
      out += '#';
    }
    return out;
  };
  const snap = () => {
    // اللقطة بتتحدّث للخانات اللي المستخدم لسه ما لمسهاش (عشان اللي الصفحة بتعبّيه لوحدها، زي قايمة العملاء)
    // وبتتجمّد أول ما يلمسها، فكتابته هي اللي بتحجب التحديث.
    document.querySelectorAll('input,select,textarea').forEach((el) => { if (!touched.has(el)) base.set(el, val(el)); });
    if (!interacted || rowBase === null) rowBase = rowSig();   // اللقطة بتتجمّد أول ما المستخدم يعمل أي حاجة
  };
  // الحفظ بينضّف الصفحة، فلازم نبدأ لقطة جديدة: لو قايمة الأصناف اتغيّرت والصفحة مفتوحة،
  // السطر الفاضي الجديد بيطلع بسعر مختلف عن بصمة التحميل، وكان التاب يفضل «مش نضيف» ويسكت عن التحديث.
  _tabSyncReset = () => { interacted = false; rowBase = null; snap(); };
  const mark = (e) => {
    interacted = true;
    const el = e && e.target;
    if (el && el.tagName && /^(input|select|textarea)$/i.test(el.tagName)) touched.add(el);
  };
  const dirty = () => {
    // سطور اتضافت أو اتغيّرت بالكود — بشرط يكون فيه سطور أصلاً:
    // بعد الحفظ الصفحة بتفضّي البنود، وفورم فاضي مفيش فيه حاجة تتضيّع.
    if (rowBase !== null && document.querySelectorAll('#lineItems .line-item').length && rowSig() !== rowBase) return true;
    const els = document.querySelectorAll('input,select,textarea');
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!touched.has(el)) continue;
      // خانة بحث/فلتر مش بيانات: بتحجب التحديث وهي متحددة (المستخدم بيكتب فيها) وبس،
      // عشان صفحة الفواتير ما تفضلش «مش نضيفة» للأبد بسبب كلمة بحث قديمة.
      if (el.type === 'search' && document.activeElement !== el) continue;
      const v = val(el);
      if (base.has(el)) { if (v !== base.get(el)) return true; }
      else if (v !== '') return true;
    }
    return false;
  };
  snap();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(snap, 50));
  else setTimeout(snap, 50);
  setTimeout(snap, 1500);
  document.addEventListener('input', mark, true);
  document.addEventListener('change', mark, true);
  document.addEventListener('click', mark, true);   // أي كليك بيجمّد اللقطة قبل ما الكود يضيف سطور
  const go = () => {
    const now = Date.now();
    let st = readLoop();
    if (now - st.t > 60000) st = { t: 0, n: 0 };          // هدوء دقيقة → العداد يرجع من الأول
    if (now - st.t < 4000 || st.n >= 5) { writeLoop(st); return; }   // مش أسرع من 4 ثواني ولا أكتر من 5 ريلودات
    if (dirty()) { pending = true; return; }               // فيه خانة المستخدم كتب فيها ولسه ما حفظش: ما نلمسهاش
    writeLoop({ t: now, n: st.n + 1 });
    window.location.reload();
  };
  window.addEventListener('storage', (e) => {
    if (e && e.key && String(e.key).indexOf('erp_') !== 0) return;   // مفتاح مش بتاع البرنامج
    if (Date.now() - loadedAt < 700) return;                         // ترحيلات أول تحميل مش تغيير من تاب تاني
    clearTimeout(timer); timer = setTimeout(go, 500);                // تجميع كذا مفتاح في تحديث واحد
  });
  document.addEventListener('focusout', () => {
    if (!pending) return;
    setTimeout(() => { pending = false; go(); }, 600);
  });
  return true;
}
try { installTabSync(); } catch (e) { /* لو المتصفح مش مدعوم: مفيش مزامنة، والباقي شغال */ }

// ------------------------------------------------------------
// تطبيع تواريخ قديمة اتخزّنت خام — مرة واحدة على الجهاز
// ------------------------------------------------------------
/** الحقول اللي ممكن تكون اتخزّنت بتاريخ خام (زي «15/03/2026») في كل مخزن */
const RAW_DATE_FIELDS = [
  [STORAGE_KEYS.LEDGER_ADJUSTMENTS, ['date']],
  [STORAGE_KEYS.RECEIPTS, ['date']],
  [STORAGE_KEYS.SALES_ORDERS, ['date']],
  [STORAGE_KEYS.RETURNS, ['date']],
  [STORAGE_KEYS.CHECKS, ['dueDate', 'deliveryDate', 'receivedDate', 'closedDate', 'bouncedDate']],
  [STORAGE_KEYS.BALANCE_ENTRIES, ['date']],
  [STORAGE_KEYS.CUSTOMERS, ['openingBalanceDate']],
];

/**
 * تطبيع تواريخ قديمة اتخزّنت خام: الاستيراد القديم كان بيحفظ التاريخ زي ما هو، فالحركة نفسها
 * لو اترفعت تاني ما تتقريش كتكرار والرصيد يتحرك مرتين. كل تاريخ بيتطبع بالقارئ الوحيد (parseSapDay)،
 * وأي تاريخ مش مقروء بيتسيب زي ما هو — مفيش تخمين. اللي متخزّن ISO أصلاً مابيتلمسش.
 * بتشتغل مرة واحدة على الجهاز، جوّه المتصفح، والنتيجة بتتعرض على الشاشة.
 */
function normaliseStoredDatesOnce() {
  if (getSetting('storedDatesNormalisedV1')) return { changed: 0, unreadable: 0, skipped: true };
  const res = { changed: 0, unreadable: 0, skipped: false };
  RAW_DATE_FIELDS.forEach(([key, fields]) => {
    const rows = getAll(key);
    let touched = false;
    rows.forEach((row) => {
      fields.forEach((f) => {
        const v = row[f];
        if (v === null || v === undefined || v === '') return;
        const str = String(v).trim();
        if (/^\d{4}-\d{1,2}-\d{1,2}/.test(str)) return; // ISO جاهز (أو ISO بوقت): كل القارّين فاهمينه
        const day = parseSapDay(str);
        if (!day) { res.unreadable++; return; }
        if (day !== str) { row[f] = day; res.changed++; touched = true; }
      });
    });
    if (touched && !saveAll(key, rows)) res.blocked = (res.blocked || 0) + 1;
  });
  // لو أي جدول اترفض (سنة مقفولة/تالف) ما بنعلّمش العملية كخلاص — تتحاول تاني بعد ما القفل يتفك
  if (!res.blocked) setSetting('storedDatesNormalisedV1', true);
  setSetting('storedDatesNormalisedReport', { changed: res.changed, unreadable: res.unreadable, blocked: res.blocked || 0, at: new Date().toISOString() });
  if (res.changed) logAudit('', 'تطبيع تواريخ قديمة', `${res.changed} تاريخ اتطبّع${res.unreadable ? `، و${res.unreadable} تاريخ مش مقروء اتساب زي ما هو` : ''}`);
  try { window.dispatchEvent(new CustomEvent('erp:dates-normalised', { detail: res })); } catch (e) { /* مش متصفح */ }
  return res;
}
/** أي سطر معلَّم «تم التسليم» وتاريخ تسليمه فاضي/مش مفهوم بياخد أقرب تاريخ معروف:
 *  تاريخ التسليم على الطلبية، وإلا تاريخ الفاتورة، وإلا تاريخ إنشائها، وإلا النهاردة. بيتعلم deliveredAtAuto
 *  عشان يظهر في «مسلَّم من غير تاريخ تسليم» ويعدّله لو حابب، والعلامة بتتشال أول ما يتعدّل بإيده.
 *  بيتشغّل مع كل تحميل (مش مرة واحدة) عشان أي استيراد/استعادة/مزامنة بعد كده ما تدخّلش سطور من غير تاريخ،
 *  ومش بيكتب حاجة لو مفيش سطر محتاج إصلاح. */
function repairDeliveredDates() {
  // جدول الطلبيات التالف أو اللي مش مقروء مايتلمسش: بنستنى معالجة الفساد الأول بدل ما نكتب فوقه
  if (isCorrupt(STORAGE_KEYS.SALES_ORDERS)) return { changed: 0, orders: 0, skipped: 'corrupt' };
  let rows;
  try { rows = getAll(STORAGE_KEYS.SALES_ORDERS); } catch (e) { return { changed: 0, orders: 0, skipped: 'unreadable' }; }
  if (!Array.isArray(rows)) return { changed: 0, orders: 0, skipped: 'unreadable' };
  // قراية فاشلة بتسجّل الجدول كتالف — ما نكتبش فوقه في نفس التحميل
  if (isCorrupt(STORAGE_KEYS.SALES_ORDERS)) return { changed: 0, orders: 0, skipped: 'corrupt' };
  const changes = [];
  const valueByOrder = new Map();
  rows.forEach((o) => {
    if (!o || o.voided || !Array.isArray(o.items)) return;
    // سنة مقفولة للقراءة: الإصلاح التلقائي ما بيلمسهاش (ولا تنبيه — القفل مش خطأ)
    const oy = recordYearOf(STORAGE_KEYS.SALES_ORDERS, o);
    if (oy !== null && isYearLocked(oy)) return;
    // بنكتب تاريخ من عندنا بس لما يكون فيه تاريخ حقيقي على الطلبية نفسها.
    // لو مفيش، ما بنخترعش تاريخ (تاريخ النهاردة ممكن يبقى غلط): الكشف هيعرضه بعلامة «تاريخ ناقص» وقايمة المراجعة بتبيّنه.
    const day = [realDayOf(o.deliveredAt), realDayOf(o.date)].find(Boolean) || '';
    if (!day) return;

    const factor = 1 - (Number(o.discountRate) || 0) / 100;
    let touched = false;
    o.items.forEach((it, idx) => {
      if (!it || it.status !== 'delivered') return;
      if (realDayOf(it.deliveredAt)) return;
      if (it.deliveredAtNoAuto) return;   // إسلام تراجع عن الإصلاح للسطر ده — ما نرجعش نكتبه كل تحميل
      changes.push({ orderId: o.id, customerId: String(o.customerId || ''), invoiceNo: String(o.invoiceNo || ''), idx, productId: String(it.productId || ''), was: String(it.deliveredAt || ''), to: day });
      it.deliveredAt = day;
      it.deliveredAtAuto = true;
      touched = true;
      valueByOrder.set(o.id, (valueByOrder.get(o.id) || 0) + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0) * factor);
    });
    if (touched) o.deliveredDatesRepairedAt = new Date().toISOString();
  });
  if (!changes.length) return { changed: 0, orders: 0 };
  // لو الحفظ اترفض (قفل/تالف) ما نسجّلش تدقيق ولا سجل تراجع كإن الكتابة حصلت
  if (!saveAll(STORAGE_KEYS.SALES_ORDERS, rows)) return { changed: 0, orders: 0, skipped: 'blocked' };
  const byOrder = new Map();
  changes.forEach((c) => { const k = c.orderId; if (!byOrder.has(k)) byOrder.set(k, { invoiceNo: c.invoiceNo, n: 0, to: c.to }); const e = byOrder.get(k); e.n += 1; });
  byOrder.forEach((e, orderId) => {
    const v = valueByOrder.get(orderId) || 0;
    logAudit(orderId, 'إصلاح تاريخ تسليم', `${e.n} سطر مسلَّم كان من غير تاريخ تسليم — اتحط ${e.to} (تاريخ الطلبية/الفاتورة) بقيمة ${fmtNum(v)} — راجعه وعدّله لو مش صح`);
  });
  // سجل التراجع تراكمي (مش بيستبدل اللي قبله)، ومحتفظ بأحدث 2000 سطر — الأقدم بيتشال
  const prev = getSetting('deliveredDatesRepairUndo', null);
  const kept = prev && Array.isArray(prev.changes) ? prev.changes : [];
  const all = [...kept, ...changes];
  if (all.length > 2000) logAudit('', 'سجل تراجع تواريخ التسليم', `السجل وصل ${all.length} سطر، فاتشال ${all.length - 2000} سطر أقدم (الحد 2000)`);
  setSetting('deliveredDatesRepairUndo', { at: new Date().toISOString(), changes: all.slice(-2000) });
  return { changed: changes.length, orders: byOrder.size };
}

/** تراجع عن إصلاح تواريخ التسليم اللي اتعمل أوتوماتيك (بيرجّع القيم القديمة زي ما كانت) */
function undoDeliveredDatesRepair() {
  const undo = getSetting('deliveredDatesRepairUndo', null);
  if (!undo || !Array.isArray(undo.changes) || !undo.changes.length) return { reverted: 0 };
  const rows = getAll(STORAGE_KEYS.SALES_ORDERS);
  let reverted = 0;
  undo.changes.forEach((c) => {
    const o = rows.find((x) => x && x.id === c.orderId);
    if (!o) return;
    if (c.customerId && String(o.customerId || '') !== String(c.customerId)) return;   // طلبية نفس الرقم لعميل تاني؟ ما نلمسهاش
    const items = Array.isArray(o.items) ? o.items : [];
    // السطر ممكن يكون اتحرك (فصل أصناف/حذف سطر): بنطابق الصنف الأول، وبعدها رقم السطر
    const byIdx = items[c.idx];
    const it = byIdx && (!c.productId || String(byIdx.productId || '') === c.productId) ? byIdx : items.find((x) => x && c.productId && String(x.productId || '') === c.productId && x.deliveredAt === c.to);
    // ما نرجّعش سطر إسلام عدّله بإيده بعد الإصلاح (العلامة اتشالت أو التاريخ اتغيّر)
    if (!it || !it.deliveredAtAuto || it.deliveredAt !== c.to) return;
    if (c.was) it.deliveredAt = c.was; else delete it.deliveredAt;
    delete it.deliveredAtAuto;
    it.deliveredAtNoAuto = true;   // عشان الإصلاح ما يرجعش يكتبه في التحميل الجاي
    reverted += 1;
  });
  if (reverted) saveAll(STORAGE_KEYS.SALES_ORDERS, rows);
  setSetting('deliveredDatesRepairUndo', null);
  logAudit('', 'تراجع عن إصلاح تواريخ التسليم', `${reverted} سطر رجع زي ما كان`);
  return { reverted };
}

/** سطور اتعبّى تاريخ تسليمها أوتوماتيك (للمراجعة): فاتورة + تاريخ الفاتورة + تاريخ التسليم اللي اتحط */
function getAutoFilledDeliveredDates() {
  // قايمة المراجعة بتبني على نفس حساب الرصيد (deliveredPartsOf): أي طلبية فيها جزء مسلَّم
  // تاريخه مش حقيقي (estimated) — سواء الإصلاح كتب لها تاريخ (deliveredAtAuto) أو ما قدرش
  // لأن الطلبية نفسها من غير أي تاريخ (missing)، وكمان الفواتير القديمة اللي أصنافها من غير حالات.
  const out = [];
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    if (!o || o.voided || !Array.isArray(o.items)) return;
    const est = deliveredPartsOf(o).filter((p) => p.estimated);
    const factor = 1 - (Number(o.discountRate) || 0) / 100;
    const rows = o.items.filter((it) => it && it.status === 'delivered' && (Number(it.qty) || 0) * (Number(it.unitPrice) || 0) * factor > 0.004);
    const autoRows = rows.filter((it) => it.deliveredAtAuto);
    const orderHasDate = !!(realDayOf(o.deliveredAt) || realDayOf(o.date));   // الطلبية نفسها ليها تاريخ حقيقي؟
    // السطر محتاج مراجعة لو مالوش تاريخ تسليم مكتوب بنفسه. (قبل ما الإصلاح يشتغل، أو لو الجدول تالف،
    // السطور اللي بتورث تاريخ تسليم الطلبية بتظهر هنا كمان — بعد الإصلاح بتبقى autoRows.)
    const need = rows.filter((it) => !realDayOf(it.deliveredAt));
    const undoneRows = need.filter((it) => it.deliveredAtNoAuto);
    if (!est.length && !autoRows.length && !undoneRows.length) return;   // مفيش حاجة محتاجة مراجعة
    // السطور المحتاجة مراجعة: الناقصة + اللي اتعبّى تاريخها أوتوماتيك (من غير تكرار)
    const review = [...new Set([...need, ...autoRows])];
    const shown = autoRows[0] || need[0] || null;
    const usedDays = [...new Set(est.map((p) => p.day))];
    out.push({
      id: o.id,
      invoiceNo: String(o.invoiceNo || ''),
      orderNumber: String(o.orderNumber || ''),
      customerId: String(o.customerId || ''),
      date: String(o.date || ''),
      count: review.length || 1,
      deliveredAt: String((shown && shown.deliveredAt) || ''),
      missing: !orderHasDate,
      undone: undoneRows.length > 0,
      usedDay: usedDays.length ? usedDays.join(' / ') : String((autoRows[0] && autoRows[0].deliveredAt) || orderFallbackDay(o)),
      // مصدر التاريخ اللي اتحط فعلًا على السطر (مش حالة الطلبية دلوقتي): تسليم الطلبية ولا تاريخ الفاتورة
      source: (() => {
        const d = realDayOf(shown && shown.deliveredAt);
        if (!d) return '';
        if (d === realDayOf(o.deliveredAt)) return 'order';
        if (d === realDayOf(o.date)) return 'invoice';
        return '';
      })(),
      value: review.length
        ? review.reduce((t, it) => t + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0) * factor, 0)
        : est.reduce((t, p) => t + p.value, 0),
    });
  });
  return out;
}

normaliseStoredDatesOnce();
repairDeliveredDates();

export {
  STORAGE_KEYS,
  getPriceListInfo, getPriceListPrecedence, setPriceListPrecedence, getPriceHistory, getListPriceAt, getListPriceInfo, getListPrice, previewPriceList, applyPriceList, getProductsNotInList,
  getCheckAuditLog,
  getSalesHistory, validateSalesHistory, applySalesHistory, getSalesHistorySnapshot, restoreSalesHistory, getTradeDealers, getReturnDefaultPrice, findDataWarnings,
  addBalanceEntry, getBalanceOverview, getBalanceHistory, importBalanceEntries, setTradeDealers, isTradeDealer, normDealerCode, getMyDealerCodes, noDealerCodes, storageUsage, openingDateOf, openingAmountOf, getAutoFilledDeliveredDates, repairDeliveredDates, undoDeliveredDatesRepair,
  initStorage, localDay, localToday, fmtNum, isRealDay, getCashLegacyPreview, applyCashSettlement, updateCheckDetails,
  getDefaultWorkDay, setDefaultWorkDay, defaultMovementDay, defaultWorkDayStatus,
  // عام
  getAll, addRecord, updateRecord, deleteRecord, zeroPriceTag, getCorruptTables, isCorrupt, clearCorrupt, withCorruptBypass,
  // عملاء
  addCustomer, getCustomerBalance, getAllCustomerBalances, getCustomerStatement,
  getOverCreditLimitCustomers, getCustomerAging, getAgingReport, customerPayType, updateCustomer, getChecksOverdue, getCustomerStatementDetailed, createCookerCreditOrder, settleCookerCredit, getCookerCreditOrders, parseSoaWorkbook, previewSoaSync, applySoaSync,

  // مندوبين
  importCustomers, importProducts,
  // منتجات ومخزون
  addProduct, isProductUsed,
  clearAllManualOffers, getEffectivePrice, setProductOffer,
  importStockStatus, getDealerStock, getDealerStockLive, importDealerStock, detectImportKind, previewSelloutImport, previewStockImport, getStockReconcile, saveStockReconcileDecision, getDealerSapDiff, mapCompanySalesRows, saveCompanySales, getCompanySales, getCompanySalesSummary, getYearStatement, companySalesSizeKb, getStockReconcileLog, getStockReconcilePending, isCookerProduct, getCookerSkuList,
  // عمليات مركّبة
  recordSale, recordReceipt,
  // حالات الطلبية والأصناف
  ORDER_STATUSES, updateOrderStatus, updateOrderItemStatus,
  // رقم الطلبية والتجديد + إقفال الشهر
  updateOrderNumber, getRenewalDaysLeft, getOrdersNeedingRenewal,
  updateOrderItems, voidOrder,
  recordReturn, getOrderReturns,
  getOrderAuditLog, logAudit,
  getActiveOrders, getReportOrders, startNewMonth, esc, inPeriod, importHistoricalOrders,
  importLedgerAdjustments, importOpeningBalances, getReconciliationReport, getCustomerBalanceAsOf,
  // شيكات
  updateCheckDelivery, markCheckCleared, markCheckBounced, getChecksDueSoon,
  closeCheck, previewCloseCheck, depositCandidatesFor, reopenCheck, revertCheckClearance, checkStatusLabel,
  CHECK_CLOSE_REASONS, CHECK_CLOSE_STATUSES,
  // أهداف
  // التارجت الشهري (KPIs)
  addKpi, getKpiProgress, getMonthlyScorecard, productFamily,
  getFamilies, isProductHidden, getActiveProducts, syncCatalogToList,
  getSetting, setSetting, getWhiteSpaceGroups, setWhiteSpaceGroups, getTargetCap, setTargetCap, getSalesLines, getDeliveredLines, getDeliveredReturns, getPeriodTotalValue, getMonthStatusFunnel, setOrderItemDeliveredAt,
  DIVISIONS, productDivision, productPath, productSubPath, isClassified, setProductClassification, getCategoryTree, applyAutoClassification, archiveOrDeleteCatalog,
  getSalesYears, getSalesOverview, getSalesTimeBreakdown, clearHistoricalImports,
  getCustomerAnalysisRows, getFamilyAnalysisRows, getProductAnalysisRows, getCustomerFamilyMatrix,
  // تارجت التجار + أساس تاريخ التحليل
  getStatusMismatchOrders, getDealerNotCounted,
  DEALER_SLAB_NAMES, distributeEvenly, distributeCount, getDealerTarget, saveDealerTarget, setDealerFocus, deleteDealerTarget, getDealerTargetProgress, getDealerTargetsOverview,
  getAnalyticsDateBasis, setAnalyticsDateBasis, productCodeAndDesc,
  // المحقق لشهر قديم + مزامنة الساب
  zeroCustomerBalances, undoCustomerZero, getCustomerZeroInfo,
  resetDealerStock, undoDealerStockReset, getDealerStockResetInfo,
  getVisitNotes, addVisitNote,
  normaliseStoredDatesOnce, getAchievedOnlyKpis, KPI_TYPES, KPI_DEFAULT_TEMPLATE, getCategoryTags, getMonthKpis, getPreviousKpis, saveMonthKpis, isPeriodApproximate, getKpiDetailsFor, previewSapSync, applySapSync,
  buildAtpMap, getAtpAgeDays, checkSaleAgainstAtp,
  resetAtpIncoming, undoAtpReset, getAtpResetInfo, getAtpWatchlist, getAtpBatch, getLatestAtpPerProduct, getAtpDroppedProductIds, addProductsFromAtpRows, atpRemainingMismatch,
  splitOrder, splitUnconfirmedItems, isItemSplittable, splitBlockedReason, markOrderDeferred, getDeferredOrders, releaseDeferredOrder, getOrderAtpAvailability,
  previewPromoPrices, applyPromoPrices,
  getFactRows, getSupplyAnalysis, getDealer360, getRangeReport,
  getModelFamily, getDealerFamilyDetail, getDealersFamilyDetail, getDealerTotals,
  importSellout, pullSellout, getSelloutEffective, getSelloutAnalysis, getDealerSellThrough, getSelloutDetail,
  getPromos, importPromos, deletePromo, getPromoPerformance,
  // نسخ احتياطي
  exportAllData, downloadBackup, importBackup, saveStoredObject, saveTable, getDaysSinceLastBackup, backupIsFresh,
  // قفل السنة و«ابدأ سنة جديدة»
  getYearLocks, yearLockOf, isYearLocked, lockedYears, latestMovementYear, yearStartPrecheck, yearStartPreview,
  startNewYear, undoNewYear, firstDocumentInYear, getYearLockBlock, clearYearLockBlock, withYearLockBypass, orderFullyDelivered,
  soaDefaultFrom };
