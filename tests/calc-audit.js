// فحص الحسابات: مدة تحصيل الشيك مقصوصة على القراءة كمان مش على الحفظ بس.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  const old = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  await p.evaluate((old) => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, checkDays: 500, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر تاني', code: 'T02', payType: 'credit', openingBalance: 0, checkDays: -7, createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem('erp_checks', JSON.stringify([
      { id: 'k1', customerId: 'c1', checkNumber: 'CH-1', bankName: 'بنك', amount: 1000, dueDate: '2026-12-20', deliveryType: 'office', status: 'delivered_office', deliveryDate: old },
      { id: 'k2', customerId: 'c2', checkNumber: 'CH-2', bankName: 'بنك', amount: 500, dueDate: '2026-12-20', deliveryType: 'office', status: 'delivered_office', deliveryDate: old },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'M1', name: 'موديل', basePrice: 100, category: 'عام' }]));
    // تاريخ مبيعات في شهر مالوش أوردرات ولا مرتجعات (2026-01)
    localStorage.setItem('erp_sales_history', JSON.stringify({ dealerMonth: {}, dealerModelMonth: { 'T01|M1|2026-01': [7, 700] } }));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02'] }));
  }, old);
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(800);
  const out = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const late = m.getChecksOverdue();
    const byId = new Map(late.map((x) => [x.id, x]));
    const tot = m.getDealerTotals({ from: '2026-01-01', to: '2026-03-31' });
    const jan = tot.rows.find((r) => r.code === 'T01');
    return {
      c1: byId.get('k1') ? { allowedDays: byId.get('k1').allowedDays, lateDays: byId.get('k1').lateDays } : null,
      c2: byId.get('k2') ? { allowedDays: byId.get('k2').allowedDays } : null,
      jan: jan ? { qty: jan.qty, gross: jan.gross } : null,
      totals: tot.totals,
    };
  });
  ok(out.c1 && out.c1.allowedDays === 365, 'مدة التحصيل 500 بتتقص على 365 على الشاشة', out.c1);
  ok(!out.c2, 'ومدة سالبة (-7) بتتقص على صفر فمفيش تأخير', out.c2);
  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
