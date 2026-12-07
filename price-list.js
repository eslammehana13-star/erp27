/**
 * قارئ قايمة الأسعار الشهرية (xlsx <i class="ic" data-ic="right"></i> أصناف بسعر).
 *
 * الفكرة: شيتات القايمة مش متساوية — فيها صفوف عناوين أقسام مدمجة، وصفوف هيدر بتتكرر
 * بأعمدة مختلفة (Size / Capacity / Gross Litre …)، وشيت المسحوب فيه عمود PXX زيادة.
 * فبنكتشف صف الهيدر من وجود خلية اسمها Model، ونربط الأعمدة بالاسم مش بالترتيب،
 * وأي عمود زيادة بنتجاهله. مفيش أي خرائط أعمدة يدوية.
 *
 * parseWorkbook(sheets, {fileName}) <i class="ic" data-ic="left"></i> {
 *   fileName, listDate, entries: [...], sheets: [{ name, entries, skipped, sections }], warnings
 * }
 * مطابقة الأكواد بالظبط: مفيش lowercase ولا قص حروف ولا أقرب موديل. كود مالوش مثيل = «مش في القايمة».
 * entry = { model, price, description, origin, barcode, promo, type, pxx, section, sheet, file, discontinued }
 */

const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';

/** خلية سعر: بترجّع الرقم، أو بتقول إن فيها أكتر من رقم (زي «12999 بدل 11999») فمينفعش تتجمع */
function priceParts(v) {
  if (typeof v === 'number') return { n: v > 0 ? v : null, multi: false };
  if (isBlank(v)) return { n: null, multi: false };
  const nums = String(v).replace(/ج\.?م/g, ' ').match(/\d[\d,]*(?:\.\d+)?/g) || [];
  if (nums.length > 1) return { n: null, multi: true, nums };
  if (!nums.length) return { n: null, multi: false };
  const n = Number(nums[0].replace(/,/g, ''));
  return { n: Number.isFinite(n) && n > 0 ? n : null, multi: false };
}
function toPrice(v) { return priceParts(v).n; }

/** الكود شكله كود صنف (حروف وأرقام، من غير مسافات) — مايتعاملش أبدًا كعنوان قسم */
function looksLikeCode(s) {
  const t = String(s || '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9._\/-]{3,}$/.test(t) && /\d/.test(t);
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

const REQUIRED = ['model', 'price'];   // الأعمدة الإلزامية بأسمائها، مفيش اعتماد على كلمة واحدة

function mapHeader(cells) {
  const map = {};
  cells.forEach((c, i) => {
    const h = String(c || '').trim().toLowerCase();
    if (!h) return;
    const hit = HEADERS.find(([, test]) => test(h));
    if (hit && map[hit[0]] === undefined) map[hit[0]] = i;
  });
  if (map.model === undefined && map.price === undefined) return null;
  return map;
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
    const res = { name: sh.name, entries: [], skipped: [], sections: [], conflicts: [] };
    const discontinued = /discontin|مسحوب|موقوف/i.test(sh.name);
    let header = null, section = '', type = '', pxx = '', seen = new Map();
    rows.forEach((r, ri) => {
      const cells = (r || []).map((c) => (typeof c === 'string' ? c.trim() : c));
      if (!cells.some((c) => !isBlank(c))) return;
      const h = mapHeader(cells);
      if (h) {
        // صف هيدر لازم يكون فيه عمود الموديل وعمود السعر، وإلا بنرفض بصوت عالي
        const missing = REQUIRED.filter((k) => h[k] === undefined);
        if (missing.length) {
          res.badHeaders = (res.badHeaders || []).concat([{ row: ri + 1, missing: missing.map((k) => (k === 'model' ? 'Model' : 'Price')), cells: cells.filter((c) => !isBlank(c)).slice(0, 6).map(String) }]);
          header = null;
          return;
        }
        header = h; return;
      }
      if (!header) {
        // قبل أول هيدر: بنلمّ تاريخ القايمة لو موجود
        cells.forEach((c) => { if (!out.listDate) { const d = toDate(c); if (d) out.listDate = d; } });
        if (looksLikeSection(cells)) { section = String(cells.find((c) => !isBlank(c)) || '').trim(); res.sections.push(section); }
        return;
      }
      const cell = (k) => (header[k] !== undefined ? cells[header[k]] : '');
      const model = String(cell('model') || '').trim();
      const parts = priceParts(cell('price'));
      const price = parts.n;
      if (!model) {
        if (looksLikeSection(cells)) section = String(cells.find((c) => !isBlank(c)) || '').trim();
        return;
      }
      if (!price) {
        // خلية السعر فيها أكتر من رقم: تعارض بيتعرض، مفيش جمع
        if (parts.multi) { res.skipped.push({ row: ri + 1, model, reason: `السعر فيه أكتر من رقم (${parts.nums.join(' / ')}) — راجعه` }); return; }
        // سطر شكله كود صنف وعنده سعر فاضي = سطر حقيقي لازم يتعرض، مش عنوان قسم
        if (looksLikeCode(model)) { res.skipped.push({ row: ri + 1, model, reason: 'مفيش سعر' }); return; }
        // سطر نص في عمود الموديل من غير سعر = عنوان قسم (زي «Beverages - مشروبات»)
        if (looksLikeSection(cells)) { section = model; res.sections.push(model); return; }
        res.skipped.push({ row: ri + 1, model, reason: 'مفيش سعر' });
        return;
      }
      if (cell('type') && !isBlank(cell('type'))) type = String(cell('type')).trim();
      if (cell('pxx') && !isBlank(cell('pxx'))) pxx = String(cell('pxx')).trim();
      const key = model; // مطابقة الكود بالظبط: BGS412234 و BGS412234A صنفين مختلفين
      if (seen.has(key)) {
        const first = seen.get(key);
        // نفس الموديل مرتين في نفس الشيت بسعرين مختلفين = تعارض سعر، مش «مكرر» يتخطى
        if (Math.abs(first.price - price) > 0.009) {
          res.conflicts.push({ model, a: { price: first.price, sheet: sh.name, row: first.row, file: fileName }, b: { price, sheet: sh.name, row: ri + 1, file: fileName }, sameSheet: true });
          res.skipped.push({ row: ri + 1, model, reason: `نفس الموديل بسعر مختلف في نفس الشيت (أول سطر ${first.row} بـ${first.price})` });
        } else res.skipped.push({ row: ri + 1, model, reason: `مكرر في نفس الشيت (أول سطر ${first.row})` });
        return;
      }
      seen.set(key, { row: ri + 1, price });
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
  const bad = (out.sheets || []).flatMap((sh) => (sh.badHeaders || []).map((b) => ({ sheet: sh.name, ...b })));
  if (bad.length) out.warnings.push(...bad.map((b) => `${b.sheet} سطر ${b.row}: هيدر ناقص (${b.missing.join(' + ')})`));
  if (!out.entries.length) {
    const why = bad.length ? `فيه ${bad.length} صف هيدر ناقص الأعمدة الإلزامية (Model + Price)` : 'مفيش شيت فيه صف هيدر بأعمدة Model + Price';
    throw new Error(`مفيش قايمة اتقرأت — ${why}. الملف مش مقروء كقايمة أسعار، مش هيتم أي تطبيق.`);
  }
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
    conflicts: conflicts.concat((files || []).flatMap((f) => f.sheets.flatMap((s) => (s.conflicts || []).map((c) => ({ ...c, file: f.fileName }))))),
    primary: primary.map((f) => f.fileName),
    fill: fill.map((f) => f.fileName),
  };
  return { entries, stats, listDate: (primary[0] && primary[0].listDate) || (files[0] && files[0].listDate) || '' };
}

// ------------------------------------------------------------
// عائلات الأصناف: أسماء واحدة ثابتة للبرنامج كله.
// شيتات القايمة بتسمّي القسم بأشكال مختلفة ("Cooking | Hoods"، "Vacuum Cleaners - مكانس كهربائية"…)،
// وبنوحّدها هنا من القسم أو نوع الصنف أو وصفه. أي حاجة مش معروفة بترجع «غير مصنف» وبتتعرض بصراحة، مش بتندمج.
// ------------------------------------------------------------
export const FAMILIES = ['بوتاجازات', 'شفاطات', 'أسطح طبخ', 'أفران', 'ميكروويف', 'ثلاجات', 'غسالات أطباق', 'غسالات', 'مكانس', 'تحضير الطعام', 'مشروبات', 'مكاوي', 'غير مصنف'];
export function normFamily(...parts) {
  const t = parts.filter((x) => x != null && String(x).trim() !== '').join(' ').toLowerCase();
  if (!t) return 'غير مصنف';
  const has = (...w) => w.some((x) => t.includes(x));
  // بادئات موديلات بوش: الغسالات وغسالات الأطباق لازم تتقري من الموديل نفسه،
  // لأن وصفها في القايمة بيبدأ بـ Freestanding وكان بيوديها على البوتاجازات.
  const sku = String(parts[0] == null ? '' : parts[0]).trim().toUpperCase();
  if (/^(SMS|SMI|SMV|SBE|SBV|SCV)\d/.test(sku)) return 'غسالات أطباق';
  if (/^(WGA|WGB|WGK|WGG|WAK|WAT|WAU|WAN|WAB|WAJ)\d/.test(sku)) return 'غسالات';
  // أسطح الطبخ والمكاوي كمان من الموديل: PCP/PCQ/PCR/PPM/PPQ/PPS… = سطح طبخ غاز، TDA/TDI = مكواة
  if (/^(PCP|PCQ|PCR|PPM|PPQ|PPS|PGP|PRY|PKE|PKF|PKN|PIV|PUE)\d/.test(sku)) return 'أسطح طبخ';
  if (/^(TDA|TDI)\d/.test(sku)) return 'مكاوي';
  if (has('hood', 'شفاط')) return 'شفاطات';
  if (has('dishwash', 'غسالة أطباق', 'غسالات أطباق', 'غسيل أطباق')) return 'غسالات أطباق';
  if (has('frontloader', 'front loader', 'washing machine', 'غسالة ملابس', 'غسالات ملابس')) return 'غسالات';
  if (has('microwave', 'ميكروويف')) return 'ميكروويف';
  if (has('cooker', 'range cooker', 'gas range', 'بوتاجاز')) return 'بوتاجازات';
  if (has('cooktop', 'hob', 'سطح طبخ', 'سطوح')) return 'أسطح طبخ';
  // الأجهزة الصغيرة بكلماتها الألمانية/الإنجليزية الصريحة قبل قاعدة «oven»:
  // قسم القايمة عند التاجر اسمه "Cooking | Ovens" فكان بيودي الخلاطات وماكينات القهوة على «أفران».
  if (has('dampfstation', 'steam station', 'bügeleisen', 'buggeleisen')) return 'مكاوي';
  if (has('kaffeevollautomat', 'kaffeemühle', 'kaffeemuehle', 'coffee machine', 'espresso machine', 'tea maker', 'wasserkocher')) return 'مشروبات';
  if (has('standmixer', 'stabmixer', 'handrührer', 'handruhrer', 'hand mixer', 'universalzerkleinerer', 'fleischwolf', 'meat mincer', 'küchenmaschine', 'kuchenmaschine', 'kitchen machine', 'food processor', 'foodprocessor', 'blender', 'air fryer', 'heißluftfritteuse', 'heissluftfritteuse', 'citrus press', 'juicer', 'toaster')) return 'تحضير الطعام';
  if (has('oven', 'فرن', 'أفران')) return 'أفران';
  if (has('refrigerat', 'fridge', 'freezer', 'ثلاج', 'ديب فريزر')) return 'ثلاجات';
  if (has('washing machine', 'washer', 'غسالة ملابس', 'غسالات')) return 'غسالات';
  if (has('vacuum', 'مكنس', 'مكانس')) return 'مكانس';
  // «cast iron» (شبكة حديد) مش مكواة — كانت بتودي أسطح الطبخ على المكاوي
  if (has('مكوا', 'كاوي') || /\biron(s)?\b/.test(t.replace(/cast[\s-]*iron/g, ' '))) return 'مكاوي';
  if (has('kettle', 'coffee', 'beverage', 'مشروب', 'غلاي', 'قهوة')) return 'مشروبات';
  if (has('blender', 'food prep', 'kitchen machine', 'air fryer', 'toaster', 'grill', 'تحضير الطعام', 'خلاط', 'محضر', 'مفرمة', 'عصارة')) return 'تحضير الطعام';
  return 'غير مصنف';
}
