import {
  localToday, getSalesOverview, getCustomerAnalysisRows, getFamilyAnalysisRows, getProductAnalysisRows, getSalesTimeBreakdown,
} from './erp-data-layer.js?v=r9';
import { VAT_PCT } from './erp-constants.js?v=r2';

const rd = (n) => Math.round((Number(n) || 0) * 100) / 100;
const today = () => localToday();

/** بيحوّل اختيارات الصفحة لباراميترات دوال التحليل الموجودة في erp-data-layer.js */
export function periodParams({ year, periodType, sub }) {
  const p = { year: Number(year), periodType, vatRate: VAT_PCT };
  if (periodType === 'month') p.months = [Number(sub)];
  if (periodType === 'quarter') p.quarters = [Number(sub)];
  if (periodType === 'half') p.halves = [Number(sub)];
  return p;
}

/** كل بيانات الصفحة في استدعاء واحد */
export function loadAnalytics(ui) {
  const p = periodParams(ui);
  return {
    ov: getSalesOverview(p),
    customers: getCustomerAnalysisRows(p).sort((a, b) => b.curValue - a.curValue),
    families: getFamilyAnalysisRows(p).sort((a, b) => b.curValue - a.curValue),
    products: getProductAnalysisRows(p).sort((a, b) => b.curValue - a.curValue),
    time: getSalesTimeBreakdown({ year: p.year, granularity: ui.periodType === 'quarter' ? 'quarter' : ui.periodType === 'half' ? 'half' : 'month', vatRate: VAT_PCT }),
  };
}

/** { sheets, fileName } لملف Excel (أرقام صافي بعد خصم الضريبة) */
export function buildAnalyticsReport(d) {
  const r = d.ov.range, g = (x) => x.label;
  const head = [['تقرير تحليل المبيعات', r.label], ['المقارنة بـ', `${r.prevFrom} - ${r.prevTo}`], ['أساس القيم', `صافي بعد خصم التاجر ÷ ${VAT_PCT / 100 + 1}`], ['تاريخ السحب', today()], []];
  const c = d.ov.current, p = d.ov.previous;
  const sum = [...head, ['المؤشر', 'الفترة الحالية', 'الفترة المقارنة', 'النمو'],
    ['المبيعات (صافي)', c.value, p.value, g(d.ov.growth.value)], ['الكمية (قطع)', c.qty, p.qty, g(d.ov.growth.qty)], ['تجار نشطين', c.customers, p.customers, g(d.ov.growth.customers)],
    ['متوسط البيع للتاجر', c.avgPerCustomer, p.customers ? rd(p.value / p.customers) : '', ''], ['تجار جدد', d.ov.customerClassification.new, '', ''], ['تجار وقفوا', d.ov.customerClassification.lost, '', ''], [], ...d.ov.summary.map((s) => [s])];
  const hr = head.length;
  const cust = [...head, ['التاجر', 'الكود', 'الحالي', 'المقارن', 'نمو القيمة', 'كمية حالية', 'كمية مقارنة', 'الحالة'], ...d.customers.map((x) => [x.name, x.code, x.curValue, x.prevValue, g(x.valueGrowth), x.curQty, x.prevQty, x.status])];
  const fam = [...head, ['الفاميلي', 'الحالي', 'المقارن', 'نمو القيمة', 'كمية حالية', 'كمية مقارنة', 'عدد التجار', 'عدد الأصناف'], ...d.families.map((x) => [x.family, x.curValue, x.prevValue, g(x.valueGrowth), x.curQty, x.prevQty, x.customerCount, x.productCount])];
  const prod = [...head, ['الصنف', 'الفاميلي', 'الحالي', 'المقارن', 'نمو القيمة', 'كمية حالية', 'كمية مقارنة', 'ملاحظة'], ...d.products.map((x) => [x.name, x.family, x.curValue, x.prevValue, g(x.valueGrowth), x.curQty, x.prevQty, x.note])];
  const time = [...head, ['الفترة', 'الحالي', 'المقارن', 'النمو', 'كمية حالية', 'كمية مقارنة'], ...d.time.map((x) => [x.label, x.curValue, x.prevValue, g(x.growth), x.curQty, x.prevQty])];
  return {
    sheets: [
      { name: 'الملخص', rows: sum, headerRow: hr, moneyCols: [1, 2], widths: [30, 18, 18, 12] },
      { name: 'التجار', rows: cust, headerRow: hr, moneyCols: [2, 3], widths: [28, 14, 16, 16, 12, 12, 12, 10] },
      { name: 'الفاميلي', rows: fam, headerRow: hr, moneyCols: [1, 2], widths: [24, 16, 16, 12, 12, 12, 10, 10] },
      { name: 'المنتجات', rows: prod, headerRow: hr, moneyCols: [2, 3], widths: [40, 20, 16, 16, 12, 12, 12, 12] },
      { name: 'الزمني', rows: time, headerRow: hr, moneyCols: [1, 2], widths: [14, 16, 16, 12, 12, 12] },
    ],
    fileName: `تحليل-${String(r.label).replace(/[\\/:*?"<>|\s]+/g, '-')}.xlsx`,
  };
}
