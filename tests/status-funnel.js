// التراكمي بالحالات في «تارجت الشهر»: مسلَّم + كونفيرمد + إنكونفيرمد + ريليزد، ونسبهم من هدف الشهر.
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

const seed = () => {
  localStorage.clear();
  const now = new Date().toISOString();
  localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'المملوك', code: '8200100014', createdAt: '2026-11-01T10:00:00.000Z', category: 'تجارة', payType: 'credit', discountRate: 0, changeLog: [] }]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: now, name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'MDA | بوتاجازات' }]));
  const o = (id, st, date, extra = {}) => ({ id, createdAt: now, customerId: 'c1', date, invoiceNo: id, orderNumber: '', status: st === 'delivered' ? 'delivered' : 'confirmed', discountRate: 0, total: 11400, items: [{ productId: 'p1', qty: 1, unitPrice: 11400, status: st, ...(st === 'delivered' ? { deliveredAt: date } : {}) }], ...extra });
  localStorage.setItem('erp_sales_orders', JSON.stringify([
    o('o1', 'delivered', '2026-12-05'),
    o('o2', 'confirmed', '2026-12-10'),
    o('o3', 'unconfirmed', '2026-12-11'),
    o('o4', 'release', '2026-12-12'),
    o('o5', 'delivered', '2026-11-20'),   // شهر تاني: مايتحسبش
  ]));
  localStorage.setItem('erp_monthly_kpis', JSON.stringify([{ id: 'k1', period: '2026-12', name: 'Total Value', metricType: 'total_value', category: null, weight: 100, targetValue: 40000, deductionPercent: 0, onlyDelivered: true, minFamilies: 4, vatRate: 14, manualPercent: null }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014'] }));
};

(async () => {
  const b = await pp.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => await d.accept());
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(seed);
  await p.goto(BASE + '/targets-month.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => { const el = document.getElementById('dash_period'); if (el) { el.value = '2026-12'; el.dispatchEvent(new Event('change', { bubbles: true })); } });
  await new Promise((r) => setTimeout(r, 900));

  const data = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    return { parts: f.parts, target: f.target, stages: f.stages.map((s) => ({ value: Math.round(s.value), pct: s.pct === null ? null : Math.round(s.pct), qty: s.qty })), box: (document.getElementById('statusFunnel') || {}).innerText || '' };
  });
  ok(Math.round(data.parts.delivered) === 10000 && Math.round(data.parts.confirmed) === 10000 && Math.round(data.parts.unconfirmed) === 10000 && Math.round(data.parts.release) === 10000, 'كل حالة بتتحسب لوحدها (صافي بعد الضريبة، والشهر التاني مش داخل)', data.parts);
  ok(data.target === 40000, 'هدف الشهر = مجموع أهداف مؤشرات القيمة', data.target);
  ok(data.stages[0].value === 20000 && data.stages[0].pct === 50, 'كونفيرمد + مسلَّم = 20,000 (50%)', data.stages[0]);
  ok(data.stages[1].value === 30000 && data.stages[1].pct === 75, '+ إنكونفيرمد = 30,000 (75%)', data.stages[1]);
  ok(data.stages[2].value === 40000 && data.stages[2].pct === 100, '+ ريليزد = 40,000 (100%)', data.stages[2]);
  ok(data.box.includes('كونفيرمد') && data.box.includes('50%') && data.box.includes('100%'), 'الكارت ظاهر في اللوحة بالأرقام', data.box.slice(0, 200));
  ok(!errs.length, 'مفيش أخطاء JS', errs);
  await p.evaluate(() => { const el = document.getElementById('statusFunnel'); el.closest('.card').scrollIntoView(); });
  await new Promise((r) => setTimeout(r, 400));
  await p.screenshot({ path: '/tmp/funnel.png', clip: await p.evaluate(() => { const r = document.getElementById('statusFunnel').closest('.card').getBoundingClientRect(); return { x: Math.max(r.x - 8, 0), y: Math.max(r.y - 8, 0), width: Math.min(r.width + 16, 1400), height: Math.min(r.height + 16, 900) }; }) });
  await b.close();
  console.log((fail ? 'FAILURES' : 'ALL PASS') + ` — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
