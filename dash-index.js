/* =========================================================
   dash-index.js — كارت «مبيعات آخر ٦ شهور» في الرئيسية
   الأرقام من نفس دوال البرنامج (getFactRows + loadMyNumbers) — عرض بس.
   ========================================================= */
import { loadMyNumbers } from './index.js?v=r3';
import { getFactRows } from './erp-data-layer.js?v=r9';
import { VAT_PCT as VAT } from './erp-constants.js?v=r3';
import { barChart, watch } from './dash-charts.js?v=r1';

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');

const canvas = document.getElementById('trendChart');
const statsBox = document.getElementById('trendStats');
const monthInput = document.getElementById('f_month');

function monthKeys(period, count) {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  const keys = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    keys.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  }
  return keys;
}

function label(key) {
  return MONTHS[Number(key.slice(5, 7)) - 1] || key;
}

function draw() {
  if (!canvas) return;
  const now = new Date();
  const period = (monthInput && monthInput.value) || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let byMonth = new Map();
  let M = null;
  try {
    const rows = getFactRows({ basis: 'delivery', vatRate: VAT });
    rows.forEach((r) => {
      const k = String(r.date || '').slice(0, 7);
      byMonth.set(k, (byMonth.get(k) || 0) + r.net);
    });
  } catch (e) {
    byMonth = new Map();
  }
  try {
    M = loadMyNumbers(period);
  } catch (e) {
    M = null;
  }

  const keys = monthKeys(period, 6);
  const values = keys.map((k) => Math.round(byMonth.get(k) || 0));
  barChart(canvas, { labels: keys.map(label), values, highlightLast: true });

  if (statsBox) {
    const cell = (k, v) => `<div class="dash-stat"><div class="k">${k}</div><div class="v">${v}</div></div>`;
    const prev = M && M.prevMonth ? M.prevMonth.value : null;
    const ly = M && M.lastYear ? M.lastYear.value : null;
    statsBox.innerHTML =
      cell('الشهر المختار', fmt(M ? M.sales : byMonth.get(period) || 0)) +
      cell('الشهر اللي فات', prev === null || prev === undefined ? '-' : fmt(prev)) +
      cell('نفس الشهر السنة اللي فاتت', ly === null || ly === undefined ? '-' : fmt(ly));
  }
}

if (canvas) {
  draw();
  watch(canvas, draw);
  if (monthInput) monthInput.addEventListener('change', draw);
}
