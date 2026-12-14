/**
 * سيل أوت الساب — العائلات لكل عميل.
 * بيقرا شيت السيل أوت زي اللي بينزل من الساب (39 عمود، أول صف عناوين) من غير أي تجهيز من ناحية التاجر،
 * ويجمّعه بالعائلات لكل عميل على نفس خريطة العائلات بتاعة البرنامج (family-map.js).
 *
 * القياس: القطع = Total Quantity · القيمة = Net T/O (صافي القيمة بعد البونص) بالجنيه.
 * الكود بيتطابق لوحده بالظبط زي ما هو في الخريطة (مفيش تشابه ولا حروف صغيرة).
 */

import { FAMILY_MAP } from './family-map.js?v=r2';

export const LS_KEY = 'erp_sap_sellout'; // نفس STORAGE_KEYS.SAP_SELLOUT — متسجل في النسخة الاحتياطية
export const UNMAPPED = 'غير مصنف';
import { MONTHS, r2 } from './erp-constants.js?v=r2';
import { saveStoredObject, fmtNum as fmtNumShared, getMyDealerCodes, noDealerCodes, normDealerCode } from './erp-data-layer.js?v=rz1';
import { parseSapMonth } from './sap-dates.js?v=r1';

const norm = (h) => String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, ' ');
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const cleanName = (v) => String(v == null ? '' : v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

/* أعمدة الملف: بالاسم مش بالترتيب، عشان لو الساب غيّر ترتيب الأعمدة مايتكسرش */
const COLS = {
  customer: ['customer'],
  name: ['customer text', 'customer name'],
  vib: ['exact vib'],
  product: ['product'],
  qty: ['total quantity', 'quantity'],
  net: ['net t/o', 'net to', 'net turnover'],
  gross: ['gross t/o'],
  period: ['period/year', 'period'],
  quarter: ['quarter'],
  posting: ['posting date'] };

function colIndex(head, aliases) {
  const H = head.map(norm);
  for (const a of aliases) { const i = H.indexOf(a); if (i >= 0) return i; }
  for (const a of aliases) { const i = H.findIndex((h) => h.startsWith(a)); if (i >= 0) return i; }
  return -1;
}

function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const H = (rows[i] || []).map(norm);
    if (H.includes('customer') && (H.includes('net t/o') || H.includes('net to'))) return i;
  }
  return -1;
}

/** الشهر من تاريخ أو من 'YYYY-MM' — من القارئ الموحّد */
const monthOf = (v) => parseSapMonth(v);
const monthName = (ym) => { const [y, m] = ym.split('-'); return MONTHS[Number(m) - 1] + ' ' + y; };

/** بصمة خريطة العائلات: لو اتغيرت بعد الرفع، العائلات بتتحسب من جديد من الصفوف المحفوظة */
export function mapFingerprint() {
  const keys = Object.keys(FAMILY_MAP).sort();
  let h = 2166136261;
  for (const k of keys) {
    const t = k + '=' + FAMILY_MAP[k] + ';';
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  return keys.length + '.' + (h >>> 0).toString(36);
}

/**
 * بيقرا ملف الـxlsx (ناتج readXlsx) ويحفظ الصفوف مجمّعة لكل تاجر × موديل،
 * وبعدها بيحسب العائلات من الخريطة الحالية. العائلات مش متجمدة وقت الرفع.
 */
export function parseSellout(wb, fileName = '') {
  const sheets = (wb && wb.sheets) || [];
  if (!sheets.length) throw new Error('الملف مفيهوش شيتات');
  let sheet = sheets.find((s) => /^sheet1$/i.test(String(s.name || '').trim()));
  let hi = sheet ? findHeaderRow(sheet.rows) : -1;
  if (hi < 0) {
    for (const s of sheets) { const i = findHeaderRow(s.rows); if (i >= 0) { sheet = s; hi = i; break; } }
  }
  if (!sheet || hi < 0) throw new Error('مفيش صف عناوين فيه Customer و Net T/O — الملف ده مش شيت سيل أوت الساب');

  const head = sheet.rows[hi] || [];
  const ix = {};
  Object.keys(COLS).forEach((k) => { ix[k] = colIndex(head, COLS[k]); });
  if (ix.customer < 0 || ix.net < 0) throw new Error('الملف ناقص عمود Customer أو Net T/O');

  const cust = new Map(); // كود التاجر → { code, name, items: Map(موديل → {qty, net}) }
  const months = new Set();
  const quarters = new Set();
  let rows = 0, skipped = 0, lastMonth = '', rawQty = 0, rawNet = 0;

  for (let r = hi + 1; r < sheet.rows.length; r++) {
    const row = sheet.rows[r] || [];
    const rawCode = row[ix.customer];
    let code = '';
    if (typeof rawCode === 'number' && Number.isFinite(rawCode)) code = String(Math.trunc(rawCode));
    else { const s = String(rawCode == null ? '' : rawCode).trim(); if (/^\d+$/.test(s)) code = s; }
    if (!code) { if (row.some((c) => c !== '' && c != null)) skipped++; continue; }
    const q = num(row[ix.qty]);
    const n = num(row[ix.net]);
    if (!q && !n) { skipped++; continue; }

    const vib = ix.vib >= 0 ? String(row[ix.vib] == null ? '' : row[ix.vib]).trim() : '';
    const prod = ix.product >= 0 ? String(row[ix.product] == null ? '' : row[ix.product]).trim() : '';
    const model = vib || prod;

    let c = cust.get(code);
    if (!c) { c = { code, name: '', items: new Map() }; cust.set(code, c); }
    if (!c.name && ix.name >= 0) c.name = cleanName(row[ix.name]);
    const it = c.items.get(model) || { qty: 0, net: 0 };
    it.qty += q; it.net += n; c.items.set(model, it);

    rows++; rawQty += q; rawNet += n;
    if (ix.period >= 0) { const m = monthOf(row[ix.period]); if (m) { months.add(m); lastMonth = m; } }
    else if (ix.posting >= 0) { const m = monthOf(row[ix.posting]); if (m) { months.add(m); lastMonth = m; } }
    if (ix.quarter >= 0) { const q2 = String(row[ix.quarter] == null ? '' : row[ix.quarter]).trim(); if (q2) quarters.add(q2); }
  }
  if (!rows) throw new Error('مفيش صفوف فيها كود عميل وقيمة — راجع إن ده شيت السيل أوت الصح');

  const stored = {
    v: 2,
    fileName: String(fileName || ''),
    importedAt: new Date().toISOString(),
    sheetName: sheet.name,
    headerRow: hi + 1,
    rows, skipped,
    rawQty: r2(rawQty), rawNet: r2(rawNet),
    lastMonth,
    period: { months: [...months].sort(), quarters: [...quarters].sort() },
    mapHash: mapFingerprint(),
    customers: [...cust.values()].map((c) => ({
      code: c.code,
      name: c.name || c.code,
      items: [...c.items.entries()].map(([m, v]) => [m, v.qty, v.net]), // من غير تقريب: الجمع لازم يطلع زي صفوف الملف بالظبط
    })) };
  const m = computeModel(stored);
  m.mapChanged = false;
  return m;
}

/**
 * بيحسب العرض من الصفوف المحفوظة على الخريطة الحالية — يعني لو الخريطة اتصلحت بعد الرفع،
 * الأرقام بتتصلح لوحدها من غير ما يرفع الملف تاني.
 */
export function computeModel(stored) {
  if (!stored || stored.v !== 2 || !Array.isArray(stored.customers)) return null;
  // تجار إسلام بس: ملف السيل أوت بييجي بقائمة عملاء الشركة كلها، والقوايم والإجمالي والتصدير هنا لتجارك المعتمدين بس
  const mine = getMyDealerCodes();
  const noCodes = noDealerCodes();
  const filterActive = !noCodes;
  // مفيش أكواد تجار معروفة: ممنوع نعرض ملف الشركة كله — بنعرض ولا حاجة والواجهة بتقول له يسجّل أكواده
  const keptStored = noCodes ? [] : stored.customers.filter((c) => mine.has(normDealerCode(c.code)));
  let hiddenQty = 0, hiddenNet = 0;
  if (filterActive) {
    stored.customers.forEach((c) => {
      if (mine.has(normDealerCode(c.code))) return;
      (c.items || []).forEach(([, q, n]) => { hiddenQty += q; hiddenNet += n; });
    });
  }

  const customers = [];
  const unmapped = new Map();
  const famTot = new Map();
  let sumQty = 0, sumNet = 0;

  keptStored.forEach((c) => {
    const fams = new Map();
    let cq = 0, cn = 0;
    (c.items || []).forEach(([model, q, n]) => {
      const fam = FAMILY_MAP[model] || UNMAPPED;
      if (fam === UNMAPPED) {
        const u = unmapped.get(model) || { model, qty: 0, net: 0, rows: 0 };
        u.qty += q; u.net += n; u.rows += 1; unmapped.set(model, u);
      }
      const f = fams.get(fam) || { qty: 0, net: 0 };
      f.qty += q; f.net += n; fams.set(fam, f);
      const t = famTot.get(fam) || { fam, qty: 0, net: 0 };
      t.qty += q; t.net += n; famTot.set(fam, t);
      cq += q; cn += n; sumQty += q; sumNet += n;
    });
    customers.push({
      code: c.code,
      name: c.name || c.code,
      qty: r2(cq), net: r2(cn), qtyR: cq, netR: cn,
      fams: [...fams.entries()]
        .map(([fam, v]) => ({ fam, qty: r2(v.qty), net: r2(v.net), qtyR: v.qty, netR: v.net, share: cn ? v.net / cn : 0 }))
        .sort((a, b) => b.net - a.net) });
  });
  customers.sort((a, b) => b.net - a.net);

  const families = [...famTot.values()]
    .map((f) => ({ fam: f.fam, qty: r2(f.qty), net: r2(f.net), qtyR: f.qty, netR: f.net, share: sumNet ? f.net / sumNet : 0 }))
    .sort((a, b) => b.net - a.net);

  const ms = (stored.period && stored.period.months) || [];
  const qs = (stored.period && stored.period.quarters) || [];
  const span = !ms.length ? 'الفترة مش مكتوبة في الملف'
    : ms.length === 1 ? monthName(ms[0])
      : 'من ' + monthName(ms[0]) + ' إلى ' + monthName(ms[ms.length - 1]);
  const qspan = !qs.length ? '' : qs.length === 1 ? qs[0] : qs[0] + '–' + qs[qs.length - 1];

  const rawQty = Number(stored.rawQty != null ? stored.rawQty : sumQty + hiddenQty);
  const rawNet = Number(stored.rawNet != null ? stored.rawNet : sumNet + hiddenNet);
  return {
    stored,
    fileName: stored.fileName || '',
    importedAt: stored.importedAt,
    sheetName: stored.sheetName,
    headerRow: stored.headerRow,
    mapHash: stored.mapHash,
    mapChanged: !!stored.mapHash && stored.mapHash !== mapFingerprint(),
    period: { from: ms[0] || '', to: stored.lastMonth || '', months: ms.length, label: span, quarters: qspan },
    rows: stored.rows, skipped: stored.skipped,
    customers, families,
    grand: { qty: r2(sumQty), net: r2(sumNet) },
    unmapped: [...unmapped.values()].map((u) => ({ ...u, net: r2(u.net), qty: r2(u.qty) })).sort((a, b) => b.net - a.net),
    ties: {
      rowsQty: r2(rawQty), rowsNet: r2(rawNet),
      custQty: r2(sumQty + hiddenQty), custNet: r2(sumNet + hiddenNet),  // كل عملاء الملف — للتحقق من صحة القراءة
      famQty: r2(sumQty), famNet: r2(sumNet),                           // تجارك المعروضين
      okQty: Math.abs(rawQty - (sumQty + hiddenQty)) < 0.005,
      okNet: Math.abs(rawNet - (sumNet + hiddenNet)) < 0.005 },
    filter: { active: filterActive, noCodes, codes: mine.size, shown: customers.length,
      hiddenCustomers: stored.customers.length - keptStored.length, hiddenQty: r2(hiddenQty), hiddenNet: r2(hiddenNet) } };
}

/* ---------------- التصدير: نفس الشكل اللي اتعمل قبل كده ---------------- */
const MONEY_COLS = 5;

function headLines(m, extra) {
  const per = 'الفترة: ' + m.period.label + (m.period.quarters ? ' (' + m.period.quarters + ')' : '')
    + ' · ' + m.period.months + ' شهر · ' + m.rows.toLocaleString('en-US') + ' صف · ' + m.customers.length + ' تاجر';
  const hid = m.filter && m.filter.hiddenCustomers ? ' · ' + m.filter.hiddenCustomers + ' عميل تاني في الملف مش من تجارك (متخفي)' : '';
  return {
    per,
    note: per + ' · القطع = Total Quantity · القيمة = صافي القيمة Net T/O (بعد البونص) بالجنيه' + (extra ? ' · ' + extra : '') + hid };
}

/** شيت «العائلات لكل عميل» — زي ملف الإكسل بالظبط: عنوان، سطر الفترة، عناوين، صفوف، إجمالي كل عميل، الإجمالي العام */
export function sheetFamilies(m, only = null) {
  const list = only ? [only] : m.customers;
  const { note } = headLines(m);
  const rows = [
    [only ? 'عائلات التاجر ' + only.name + ' (' + only.code + ')' : 'كل تاجر بعائلاته: القطع وصافي القيمة ونسبة كل عائلة من التاجر'],
    [note],
    [],
    ['كود التاجر', 'اسم التاجر', 'العائلة', 'القطع', 'صافي القيمة (ج.م)', 'نسبة العائلة من التاجر'],
  ];
  const bold = [];
  let tq = 0, tn = 0;
  list.forEach((c) => {
    c.fams.forEach((f) => rows.push([c.code, c.name, f.fam, f.qty, f.net, f.share]));
    rows.push(['', 'إجمالي ' + c.name, c.code, r2(c.qtyR), r2(c.netR), 1]);
    bold.push(rows.length - 1);
    tq += c.qtyR; tn += c.netR;
  });
  rows.push(['', 'الإجمالي العام', '', r2(tq), r2(tn), 1]);
  bold.push(rows.length - 1);
  return {
    name: only ? 'عائلات ' + (only.name || only.code).slice(0, 22) : 'العائلات لكل عميل',
    rows, headerRow: 3, totalRow: rows.length - 1, boldRows: bold,
    moneyCols: [4], widths: [14, 44, 15, 12, 18, 20], fitPage: true };
}

function matrixBlock(rows, bold, label, measure, field, famList, customers, fmtCols) {
  rows.push([label], [measure]);
  const hr = rows.length; // عنوان الأعمدة
  rows.push(['العائلة', 'إجمالي العائلة'].concat(customers.map((c) => c.name || c.code)));
  rows.push(['', ''].concat(customers.map((c) => c.code)));
  const first = rows.length;
  const rawField = field === 'net' ? 'netR' : 'qtyR';
  famList.forEach((f) => {
    const line = [f.fam, r2(f[rawField])];
    customers.forEach((c) => {
      const hit = c.fams.find((x) => x.fam === f.fam);
      line.push(hit ? r2(hit[rawField]) : '');
    });
    rows.push(line);
  });
  const totalRow = rows.length;
  rows.push(['إجمالي التاجر', r2(famList.reduce((s, f) => s + f[rawField], 0))].concat(customers.map((c) => r2(c[rawField]))));
  bold.push(totalRow);
  rows.push([]);
  return { headerRow: hr, first, totalRow };
}

/** شيت «إجمالي» — العائلات في الصفوف والتجار في الأعمدة، صافي القيمة وتحته نفس الجدول بالقطع */
export function sheetMatrix(m) {
  const { note } = headLines(m, m.families.length + ' عائلة × ' + m.customers.length + ' تاجر');
  const rows = [
    ['الإجمالي: التجار بالفاميلي — صافي القيمة والقطع'],
    [note],
    [],
  ];
  const bold = [];
  const netBlock = matrixBlock(rows, bold, 'صافي القيمة (Net T/O) بالجنيه المصري — عائلات في الصفوف، تجار في الأعمدة', 'القياس: صافي القيمة بعد البونص', 'net', m.families, m.customers);
  const qtyBlock = matrixBlock(rows, bold, 'القطع (Total Quantity) — نفس الترتيب', 'القياس: عدد القطع', 'qty', m.families, m.customers);
  const widths = [17, 17].concat(m.customers.map(() => 16));
  return {
    name: 'إجمالي',
    rows, headerRow: netBlock.headerRow, totalRow: qtyBlock.totalRow, boldRows: bold,
    moneyCols: Array.from({ length: m.customers.length + 1 }, (_, i) => i + 1),
    widths };
}

/* ---------------- التخزين: على الجهاز بس ---------------- */
export function saveSellout(m) {
  try {
    const st = { ...(m.stored || {}), mapHash: mapFingerprint() };
    saveStoredObject(LS_KEY, st);          // من خلال الطبقة: الميتا والكاش بيتحدّثوا مع الحفظ
    if (m.stored) m.stored.mapHash = st.mapHash;
    return true;
  } catch (e) { return false; }
}
/** بيقرا المحفوظ ويعيد حساب العائلات على الخريطة الحالية (مش متجمدة وقت الرفع) */
export function loadSellout() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    const m = computeModel(stored);
    if (!m) return null;
    if (m.mapChanged) { saveSellout(m); m.mapChanged = true; }  // بنحدّث البصمة بعد إعادة الحساب
    return m;
  } catch (e) { return null; }
}
export function clearSellout() { try { localStorage.removeItem(LS_KEY); } catch (e) { /* مفيش حاجة */ } }

export const fmtNum = (n) => fmtNumShared(n, { mode: 'max2' });
export const fmtInt = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
export const fmtPct = (p) => (Number(p || 0) * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
