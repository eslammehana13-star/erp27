/* =========================================================
   dash-manager.js — خط «اتجاه المبيعات الشهرية» في لوحة المدير
   نفس أساس أرقام الصفحة: getFactRows بتاريخ التسليم وصافي ÷ الضريبة.
   عرض بس — مفيش أي حساب جديد.
   ========================================================= */
import { getFactRows } from './erp-data-layer.js?v=rz2';
import { VAT_PCT as VAT } from './erp-constants.js?v=r3';
import { lineChart, watch } from './dash-charts.js?v=r1';

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const canvas = document.getElementById('mgrTrend');
const yearSel = document.getElementById('yr');
const vatInput = document.getElementById('vat');

function draw() {
  if (!canvas) return;
  const now = new Date();
  const year = Number((yearSel && yearSel.value) || now.getFullYear());
  const vatRate = Number((vatInput && vatInput.value) || VAT);

  const limit = year === now.getFullYear() ? now.getMonth() + 1 : 12;
  const labels = MONTHS.slice(0, limit);
  const values = new Array(limit).fill(0);
  try {
    const rows = getFactRows({ basis: 'delivery', vatRate });
    rows.forEach((r) => {
      const d = String(r.date || '');
      if (Number(d.slice(0, 4)) !== year) return;
      const m = Number(d.slice(5, 7)) - 1;
      if (m >= 0 && m < limit) values[m] += Number(r.net) || 0;
    });
  } catch (e) {
    /* الشكل بس: لو القراءة فشلت الخط يفضل فاضي */
  }
  lineChart(canvas, { labels, values: values.map((v) => Math.round(v)) });
}

if (canvas) {
  draw();
  watch(canvas, draw);
  if (yearSel) yearSel.addEventListener('change', draw);
  if (vatInput) vatInput.addEventListener('change', draw);
}
