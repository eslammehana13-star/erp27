/**
 * قارئ قايمة الأسعار الشهرية (xlsx → أصناف بسعر).
 *
 * الفكرة: شيتات القايمة مش متساوية — فيها صفوف عناوين أقسام مدمجة، وصفوف هيدر بتتكرر
 * بأعمدة مختلفة (Size / Capacity / Gross Litre …)، وشيت المسحوب فيه عمود PXX زيادة.
 * فبنكتشف صف الهيدر من وجود خلية اسمها Model، ونربط الأعمدة بالاسم مش بالترتيب،
 * وأي عمود زيادة بنتجاهله. مفيش أي خرائط أعمدة يدوية.
 *
 * parseWorkbook(sheets, {fileName}) ← {
 *   fileName, listDate, entries: [...], sheets: [{ name, entries, skipped, sections }], warnings
 * }
 * مطابقة الأكواد بالظبط: مفيش lowercase ولا قص حروف ولا أقرب موديل. كود مالوش مثيل = «مش في القايمة».
 * entry = { model, price, description, origin, barcode, promo, type, pxx, section, sheet, file, discontinued }
 */

const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';

/** رقم من خلية: رقم، أو نص فيه فواصل/مسافات/ج.م */
function toPrice(v) {
  if (typeof v === 'number') return v > 0 ? v : null;
  if (isBlank(v)) return null;
  const t = String(v).replace(/[,\s]/g, '').replace(/ج\.?م/g, '').replace(/[^\d.\-]/g, '');
  if (!/\d/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** تاريخ من خلية: 'YYYY-MM-DD' من القارئ، أو نص/رقم إكسل */
function toDate(v) {
  if (isBlank(v)) return '';
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(s);
  if (m) { const a = +m[1], b = +m[2], y = m[3]; const mo = a > 12 ? b : a, d = a > 12 ? a : b; return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
  return '';
}

const HEADERS = [
  ['model', (h) => h === 'model' || h === 'model code' || h === 'كود' || h === 'الكود'],
  ['description', (h) => h.startsWith('desc') || h === 'الوصف'],
  ['origin', (h) => h.startsWith('origin') || h === 'بلد المنشأ'],
  ['price', (h) => h.startsWith('price') || h === 'السعر'],
  ['promotion', (h) => h.startsWith('promo') || h === 'العرض'],
  ['barcode', (h) => h.startsWith('barcode') || h.startsWith('bar code')],
  ['type', (h) => h === 'type' || h === 'النوع'],
  ['pxx', (h) => h === 'pxx'],
];

function mapHeader(cells) {
  const map = {};
  cells.forEach((c, i) => {
    const h = String(c || '').trim().toLowerCase();
    if (!h) return;
    const hit = HEADERS.find(([, test]) => test(h));
    if (hit && map[hit[0]] === undefined) map[hit[0]] = i;
  });
  return map.model !== undefined ? map : null;
}

/** صف عنوان قسم؟ (خلية واحدة أو اتنين نص، من غير سعر) */
function looksLikeSection(cells) {
  const filled = cells.filter((c) => !isBlank(c));
  if (filled.length > 3) return false;
  return filled.some((c) => /[a-z\u0600-\u06FF]/i.test(String(c)) && String(c).trim().length > 3);
}

export function parseWorkbook(sheets, { fileName = '' } = {}) {
  const out = { fileName, listDate: '', entries: [], sheets: [], warnings: [] };
  (sheets || []).forEach((sh) => {
    const rows = sh.rows || [];
    const res = { name: sh.name, entries: [], skipped: [], sections: [] };
    const discontinued = /discontin|مسحوب|موقوف/i.test(sh.name);
    let header = null, section = '', type = '', pxx = '', seen = new Map();
    rows.forEach((r, ri) => {
      const cells = (r || []).map((c) => (typeof c === 'string' ? c.trim() : c));
      if (!cells.some((c) => !isBlank(c))) return;
      const h = mapHeader(cells);
      if (h) { header = h; return; }
      if (!header) {
        // قبل أول هيدر: بنلمّ تاريخ القايمة لو موجود
        cells.forEach((c) => { if (!out.listDate) { const d = toDate(c); if (d) out.listDate = d; } });
        if (looksLikeSection(cells)) { section = String(cells.find((c) => !isBlank(c)) || '').trim(); res.sections.push(section); }
        return;
      }
      const cell = (k) => (header[k] !== undefined ? cells[header[k]] : '');
      const model = String(cell('model') || '').trim();
      const price = toPrice(cell('price'));
      if (!model) {
        if (looksLikeSection(cells)) section = String(cells.find((c) => !isBlank(c)) || '').trim();
        return;
      }
      if (!price) {
        // سطر نص في عمود الموديل من غير سعر = عنوان قسم (زي «Beverages - مشروبات»)
        if (looksLikeSection(cells)) { section = model; res.sections.push(model); return; }
        res.skipped.push({ row: ri + 1, model, reason: 'مفيش سعر' });
        return;
      }
      if (cell('type') && !isBlank(cell('type'))) type = String(cell('type')).trim();
      if (cell('pxx') && !isBlank(cell('pxx'))) pxx = String(cell('pxx')).trim();
      const key = model; // مطابقة الكود بالظبط: BGS412234 و BGS412234A صنفين مختلفين
      if (seen.has(key)) { res.skipped.push({ row: ri + 1, model, reason: `مكرر في نفس الشيت (أول سطر ${seen.get(key)})` }); return; }
      seen.set(key, ri + 1);
      const barcode = cell('barcode');
      res.entries.push({
        model, price,
        description: String(cell('description') || '').trim(),
        origin: String(cell('origin') || '').trim(),
        barcode: isBlank(barcode) ? '' : String(barcode).replace(/\.0+$/, ''),
        promo: isBlank(cell('promotion')) ? '' : String(cell('promotion')).trim(),
        type: discontinued ? type : type,
        pxx, section, sheet: sh.name, file: fileName, discontinued,
      });
    });
    out.sheets.push(res);
    out.entries.push(...res.entries);
  });
  if (!out.listDate) {
    // تاريخ القايمة ممكن يكون في أول صفوف الشيت (خلية تاريخ جنب العنوان)
    (sheets || []).forEach((sh) => (sh.rows || []).slice(0, 3).forEach((r) => (r || []).forEach((c) => {
      if (!out.listDate) { const d = toDate(c); if (d) out.listDate = d; }
    })));
  }
  return out;
}

/**
 * دمج أكتر من ملف في قايمة واحدة.
 * base = الملف الكبير (Major ثم Small ثم Discontinued)، والباقي (MDA-SDA) بيكمّل الناقص بس.
 * precedence: 'big' (القاعدة الحالية: الكبير يكسب) أو 'trade' (الموديل المسحوب متغلبش سعر قايمة التجارة)
 */
export function mergePriceLists(files, { precedence = 'big' } = {}) {
  const primary = [], fill = [];
  const scored = (files || []).map((f) => ({ f, n: f.entries.length, disc: f.sheets.filter((s) => /discontin|مسحوب/i.test(s.name)).reduce((a, s) => a + s.entries.length, 0) }));
  scored.sort((a, b) => (b.n - b.disc) - (a.n - a.disc));
  scored.forEach((x, i) => (i === 0 ? primary : fill).push(x.f));

  const byModel = new Map(), conflicts = [], order = [];
  const push = (e, priority) => {
    const k = e.model; // الكود بالظبط، مفيش تطبيع
    const cur = byModel.get(k);
    if (!cur) { byModel.set(k, { ...e, priority }); order.push(k); return; }
    if (cur.price !== e.price) conflicts.push({ model: e.model, a: { price: cur.price, sheet: cur.sheet, file: cur.file }, b: { price: e.price, sheet: e.sheet, file: e.file } });
    // نفس الموديل بسعرين: القاعدة بتحدد مين يكسب
    const curDisc = cur.discontinued, newDisc = e.discontinued;
    if (precedence === 'trade' && curDisc && !newDisc && priority > cur.priority) byModel.set(k, { ...e, priority });
  };
  primary.forEach((f) => f.entries.forEach((e) => push(e, 0)));
  fill.forEach((f) => f.entries.forEach((e) => push(e, 1)));

  const entries = order.map((k) => byModel.get(k));
  const stats = {
    bySheet: (files || []).flatMap((f) => f.sheets.map((s) => ({ file: f.fileName, sheet: s.name, count: s.entries.length, skipped: s.skipped.length }))),
    skipped: (files || []).flatMap((f) => f.sheets.flatMap((s) => s.skipped.map((k) => ({ ...k, file: f.fileName, sheet: s.name })))),
    conflicts,
    primary: primary.map((f) => f.fileName),
    fill: fill.map((f) => f.fileName),
  };
  return { entries, stats, listDate: (primary[0] && primary[0].listDate) || (files[0] && files[0].listDate) || '' };
}
