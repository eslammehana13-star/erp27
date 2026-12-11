/**
 * قارئ تواريخ الساب الوحيد — كل صفحة وكل قارئ بيمر من هنا (مفيش نسخة تانية في البرنامج).
 *
 * القواعد:
 *  1) سنة 4 أرقام في الأول = ISO جاهز: 2026-02-01 أو 2026-02-01T... — مفيش تخمين.
 *  2) الفاصل هو اللي بيحدد الترتيب (زي ملفات الساب اللي بياخدها: فيها 1/15/2025 و 28.02.2024):
 *     • شرطة مائلة «/»: شهر/يوم/سنة — 1/2/2026 = 2 يناير.
 *     • نقطة «.»: يوم/شهر/سنة — 1.2.2026 = 1 فبراير.
 *     • أي فاصل وفيه رقم أكبر من 12: القيمة هي اللي تحكم.
 *     • الاتنين أكبر من 12 = تاريخ مستحيل ويترفض.
 *  3) التاريخ لازم يكون موجود في التقويم فعلًا: 31/02 و13/13 و29/02 في سنة مش كبيسة كلها مرفوضة.
 *  4) monthFirst للشيت اللي الساب بيطلعه شهر/يوم (شيت البروموتر) بس — سلوك محفوظ زي ما كان.
 *  5) excelSerial للخلايا الرقمية (رقم إكسل) في المسارات اللي كانت بتقراها قبل كده.
 */
const pad = (n) => String(n).padStart(2, '0');
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

function makeDay(y, m, d) {
  const yy = Number(y), mm = Number(m), dd = Number(d);
  if (!(yy >= 1900 && yy <= 2100)) return '';
  if (!(mm >= 1 && mm <= 12)) return '';
  const max = mm === 2 && isLeap(yy) ? 29 : DAYS[mm - 1];
  if (!(dd >= 1 && dd <= max)) return '';
  return `${yy}-${pad(mm)}-${pad(dd)}`;
}

/** تاريخ صحيح في التقويم؟ 'YYYY-MM-DD' بالظبط (نفس قاعدة makeDay، مش نسخة تانية) */
export function isRealDay(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && makeDay(m[1], m[2], m[3]) === s;
}

/** تاريخ كامل 'YYYY-MM-DD'، أو '' لو مش مفهوم أو مستحيل */
export function parseSapDay(v, { monthFirst = false, excelSerial = false } = {}) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (!excelSerial) return '';
    if (!(v > 20000 && v < 80000)) return '';
    return new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86400000)).toISOString().slice(0, 10);
  }
  const t = String(v).trim();
  if (!t) return '';
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return makeDay(m[1], m[2], m[3]);
  m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t);
  if (!m) return '';
  const a = Number(m[1]), b = Number(m[2]);
  if (a > 12 && b > 12) return '';
  const sep = (String(m[0]).match(/[./-]/) || [''])[0];
  let day, month;
  if (a > 12) { day = a; month = b; }
  else if (b > 12) { day = b; month = a; }
  else if (monthFirst || sep === '/') { month = a; day = b; } // الشيت اللي شهر/يوم، والشرطة المائلة في الساب
  else { day = a; month = b; }
  return makeDay(m[3], month, day);
}

/** شهر 'YYYY-MM' من تاريخ كامل أو من 'YYYY-MM' جاهز، أو '' لو مش مفهوم */
export function parseSapMonth(v, opts) {
  const s = String(v == null ? '' : v).trim();
  const ym = /^(\d{4})-(\d{1,2})(?!\d)/.exec(s);
  if (ym) {
    const mo = Number(ym[2]);
    return mo >= 1 && mo <= 12 ? `${ym[1]}-${pad(mo)}` : '';
  }
  const d = parseSapDay(v, opts);
  return d ? d.slice(0, 7) : '';
}

/**
 * الشيت ده شهر/يوم ولا يوم/شهر؟ بنستنتج من الأرقام اللي أكبر من 12 في أول 300 سطر.
 * بترجع true لو الشيت شهر/يوم (شهر الأول)، وfalse لو يوم/شهر أو مفيش دليل.
 */
export function sapSheetMonthFirst(values) {
  let aBig = 0, bBig = 0;
  (values || []).slice(0, 300).forEach((v) => {
    const t = String(v == null ? '' : v).trim();
    const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t);
    if (!m) return;
    if (Number(m[1]) > 12) aBig++;
    if (Number(m[2]) > 12) bBig++;
  });
  return bBig > aBig;
}
