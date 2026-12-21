// جدول تفاصيل الـKPI لازم يطابق رقم الكارت: المرتجعات بتتخصم من الاتنين.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => { try { await d.accept(); } catch (e) {} });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أ', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  const r = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 10, unitPrice: 100 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 2, unitPrice: 100, idx: 0 }], date: '2026-03-20' });
    const saved = m.addKpi({ period: '2026-03', name: 'إجمالي الشهر', metricType: 'total_value', weight: 100, targetValue: 1000, vatRate: 14 });
    const prog = m.getKpiProgress(saved.id);
    const d = m.getKpiDetailsFor(saved);   // نفس الكائن المحفوظ اللي الكارت بيتحسب منه
    return { achieved: Math.round(prog.achieved * 100) / 100, byCustomer: d.byCustomer, byProduct: d.byProduct };
  });
  ok(r.achieved === 701.75, 'الكارت 701.75 (800 صافي 8 قطع بعد مرتجع قطعتين)', r.achieved);
  ok(r.byCustomer.length === 1 && r.byCustomer[0].value === 701.75, 'التفاصيل بالتاجر 701.75 زي الكارت', r.byCustomer);
  ok(r.byCustomer[0].qty === 8, 'التفاصيل بالقطع 8 مش 10', r.byCustomer);
  ok(r.byProduct.length === 1 && r.byProduct[0].value === 701.75 && r.byProduct[0].qty === 8, 'التفاصيل بالصنف 701.75 و8 قطع', r.byProduct);
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 3));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
