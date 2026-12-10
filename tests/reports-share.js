// نسبة كل صنف من إجمالي التاجر: كانت بتاخد نسبة العائلة كلها (100% لكل صنف).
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
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 1000, category: 'عام' },
      { id: 'p2', sku: 'P2', name: 'صنف تاني', basePrice: 100, category: 'عام' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);

  const res = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 1000 }, { productId: 'p2', qty: 1, unitPrice: 100 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    m.updateOrderItemStatus(o.id, 1, 'delivered', '2026-03-05');
    const d = m.getDealersFamilyDetail({ customerIds: ['c1'], from: '2026-03-01', to: '2026-03-31' })[0];
    const fam = d.rows[0];
    return {
      total: d.totals.gross,
      famShare: Math.round(fam.share * 10000) / 100,
      items: fam.items.map((i) => ({ name: i.name, gross: i.gross, share: Math.round(i.share * 10000) / 100 })),
    };
  });
  ok(res.total === 1100, 'إجمالي التاجر 1100', res.total);
  ok(res.famShare === 100, 'العائلة نسبة 100% من التاجر (زي ما هي)', res.famShare);
  const p1 = res.items.find((i) => i.gross === 1000), p2 = res.items.find((i) => i.gross === 100);
  ok(p1 && p1.share === 90.91, 'الصنف 1000 نسبته 90.91%', res.items);
  ok(p2 && p2.share === 9.09, 'الصنف 100 نسبته 9.09%', res.items);

  // الصفحة نفسها بتعرض النسب من نفس المصدر
  await p.goto(BASE + '/reports.html', { waitUntil: 'domcontentloaded' }); await sleep(1500);
  const shown = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const d = m.getDealersFamilyDetail({ customerIds: ['c1'], from: '2026-03-01', to: '2026-03-31' })[0];
    return d.rows[0].items.map((i) => (i.share * 100).toFixed(1) + '%');
  });
  ok(JSON.stringify(shown) === JSON.stringify(['90.9%', '9.1%']), 'اللي بيتعرض في الجدول 90.9% و9.1%', shown);
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 2));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
