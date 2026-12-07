/**
 * سيل أوت الساب — العائلات لكل عميل.
 * بيقرا شيت السيل أوت زي اللي بينزل من الساب (39 عمود، أول صف عناوين) من غير أي تجهيز من ناحية التاجر،
 * ويجمّعه بالعائلات لكل عميل على نفس خريطة العائلات بتاعة البرنامج (family-map.js).
 *
 * القياس: القطع = Total Quantity · القيمة = Net T/O (صافي القيمة بعد البونص) بالجنيه.
 * الكود بيتطابق لوحده بالظبط زي ما هو في الخريطة (مفيش تشابه ولا حروف صغيرة).
 */

import { FAMILY_MAP } from './family-map.js?v=6';

export const LS_KEY = 'erp_sap_sellout';
export const UNMAPPED = 'غير مصنف';
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const norm = (h) => String(h == null ? '' : h).trim().toLowerCase().replace(/\s+/g, ' ');
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const cleanName = (v) => String(v == null ? '' : v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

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
  posting: ['posting date'],
};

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

const monthOf = (v) => {
  const s = String(v == null ? '' : v).trim();
  const m = /^(\d{4})-(\d{2})/.exec(s);
  if (m) return m[1] + '-' + m[2];
  const d = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/.exec(s);
  if (d) return d[3] + '-' + String(Number(d[1])).padStart(2, '0');
  return '';
};
const monthName = (ym) => { const [y, m] = ym.split('-'); return MONTHS[Number(m) - 1] + ' ' + y; };

/**
 * بيحوّل ملف الـxlsx (ناتج readXlsx) لموديل جاهز للعرض والتصدير.
 * بيرمي أي صف مالوش كود عميل أو مالوش قيمة (سطور الإجمالي في الملف مثلاً).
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

  const cust = new Map(); // code → { code, name, fams: Map(fam → {qty, net}), qty, net }
  const unmapped = new Map(); // model → { qty, net, rows }
  const months = new Set(); const quarters = new Set();
  let rows = 0, sumQty = 0, sumNet = 0, skipped = 0, lastMonth = '';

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
    const fam = FAMILY_MAP[vib] || FAMILY_MAP[prod] || UNMAPPED;
    const model = vib || prod;
    if (fam === UNMAPPED) {
      const u = unmapped.get(model) || { model, qty: 0, net: 0, rows: 0 };
      u.qty += q; u.net += n; u.rows += 1; unmapped.set(model, u);
    }

    let c = cust.get(code);
    if (!c) { c = { code, name: '', fams: new Map(), qty: 0, net: 0, qtyR: 0, netR: 0 }; cust.set(code, c); }
    if (!c.name && ix.name >= 0) c.name = cleanName(row[ix.name]);
    const f = c.fams.get(fam) || { qty: 0, net: 0, qtyR: 0, netR: 0 };
    f.qty += q; f.net += n; f.qtyR += q; f.netR += n; c.fams.set(fam, f);
    c.qty += q; c.net += n; c.qtyR += q; c.netR += n;

    rows++; sumQty += q; sumNet += n;
    if (ix.period >= 0) { const m = monthOf(row[ix.period]); if (m) { months.add(m); lastMonth = m; } }
    else if (ix.posting >= 0) { const m = monthOf(row[ix.posting]); if (m) { months.add(m); lastMonth = m; } }
    if (ix.quarter >= 0) { const q2 = String(row[ix.quarter] == null ? '' : row[ix.quarter]).trim(); if (q2) quarters.add(q2); }
  }
  if (!rows) throw new Error('مفيش صفوف فيها كود عميل وقيمة — راجع إن ده شيت السيل أوت الصح');

  const customers = [...cust.values()].map((c) => ({
    code: c.code,
    name: c.name || c.code,
    qty: r2(c.qty),
    net: r2(c.net),
    qtyR: c.qtyR,
    netR: c.netR,
    fams: [...c.fams.entries()]
      .map(([fam, v]) => ({ fam, qty: r2(v.qty), net: r2(v.net), qtyR: v.qtyR, netR: v.netR, share: c.net ? v.net / c.net : 0 }))
      .sort((a, b) => b.net - a.net),
  })).sort((a, b) => b.net - a.net);

  const famTot = new Map();
  customers.forEach((c) => c.fams.forEach((f) => {
    const t = famTot.get(f.fam) || { fam: f.fam, qty: 0, net: 0, qtyR: 0, netR: 0 };
    t.qty += f.qty; t.net += f.net; t.qtyR += f.qtyR; t.netR += f.netR; famTot.set(f.fam, t);
  }));
  // مجاميع التحقق من غير تقريب: صفوف الملف مقابل التجار مقابل العائلات
  const raw = { custQty: 0, custNet: 0, famQty: 0, famNet: 0 };
  [...cust.values()].forEach((c) => { raw.custQty += c.qty; raw.custNet += c.net; });
  [...cust.values()].forEach((c) => c.fams.forEach((f) => { raw.famQty += f.qty; raw.famNet += f.net; }));
  const families = [...famTot.values()]
    .map((f) => ({ fam: f.fam, qty: r2(f.qty), net: r2(f.net), qtyR: f.qtyR, netR: f.netR, share: sumNet ? f.net / sumNet : 0 }))
    .sort((a, b) => b.net - a.net);

  const { custQty, custNet, famQty, famNet } = raw;

  const ms = [...months].sort();
  const qs = [...quarters].sort();
  const span = !ms.length ? 'الفترة مش مكتوبة في الملف'
    : ms.length === 1 ? monthName(ms[0])
      : 'من ' + monthName(ms[0]) + ' إلى ' + monthName(ms[ms.length - 1]);
  const qspan = !qs.length ? '' : qs.length === 1 ? qs[0] : qs[0] + '–' + qs[qs.length - 1];

  return {
    fileName: String(fileName || ''),
    importedAt: new Date().toISOString(),
    sheetName: sheet.name,
    headerRow: hi + 1,
    period: { from: ms[0] || '', to: lastMonth || '', months: ms.length, label: span, quarters: qspan },
    rows, skipped,
    customers, families,
    grand: { qty: r2(sumQty), net: r2(sumNet) },
    unmapped: [...unmapped.values()].map((u) => ({ ...u, net: r2(u.net), qty: r2(u.qty) })).sort((a, b) => b.net - a.net),
    // التحقق: صفوف الملف الخام مقابل مجموع التجار مقابل مجموع العائلات — لازم التلاتة يتطابقوا
    ties: {
      rowsQty: r2(sumQty), rowsNet: r2(sumNet),
      custQty: r2(custQty), custNet: r2(custNet),
      famQty: r2(famQty), famNet: r2(famNet),
      okQty: Math.abs(sumQty - custQty) < 0.005 && Math.abs(sumQty - famQty) < 0.005,
      okNet: Math.abs(sumNet - custNet) < 0.005 && Math.abs(sumNet - famNet) < 0.005,
    },
  };
}

/* ---------------- التصدير: نفس الشكل اللي اتعمل قبل كده ---------------- */
const MONEY_COLS = 5;

function headLines(m, extra) {
  const per = 'الفترة: ' + m.period.label + (m.period.quarters ? ' (' + m.period.quarters + ')' : '')
    + ' · ' + m.period.months + ' شهر · ' + m.rows.toLocaleString('en-US') + ' صف · ' + m.customers.length + ' تاجر';
  return {
    per,
    note: per + ' · القطع = Total Quantity · القيمة = صافي القيمة Net T/O (بعد البونص) بالجنيه' + (extra ? ' · ' + extra : ''),
  };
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
    moneyCols: [4], widths: [14, 44, 15, 12, 18, 20], fitPage: true,
  };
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
    widths,
  };
}

/* ---------------- التخزين: على الجهاز بس ---------------- */
export function saveSellout(m) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(m)); return true; }
  catch (e) { return false; }
}
export function loadSellout() {
  try { const raw = localStorage.getItem(LS_KEY); if (!raw) return null; const m = JSON.parse(raw); return m && m.customers ? m : null; }
  catch (e) { return null; }
}
export function clearSellout() { try { localStorage.removeItem(LS_KEY); } catch (e) { /* مفيش حاجة */ } }

export const fmtNum = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const fmtInt = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
export const fmtPct = (p) => (Number(p || 0) * 100).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';
