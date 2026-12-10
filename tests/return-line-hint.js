// جنب سعر المرتجع، سعر البيع اللي في السطر نفسه ظاهر للقراءة بس (عشان يبان الفرق قبل ما يسجّل).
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
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 200, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  const id = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 2, unitPrice: 100 }, { productId: 'p1', qty: 3, unitPrice: 200 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    m.updateOrderItemStatus(o.id, 1, 'delivered', '2026-03-05');
    return o.id;
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1500);
  await p.evaluate((oid) => { const btn = document.querySelector(`[data-toggle="${oid}"]`); if (btn) btn.click(); }, id);
  await sleep(900);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#itemsModalBody .inv-row')].map((r) => ({
    sold: (r.querySelector('.item-sold-price') || {}).textContent || '',
    def: (r.querySelector('.item-return-price') || {}).value || '',
  })));
  ok(rows.length === 2 && /100/.test(rows[0].sold) && /200/.test(rows[1].sold), 'كل سطر بيوري سعر بيعه هو', rows);
  ok(rows.every((r) => /200/.test(r.def)), 'سعر المرتجع الافتراضي لسه سعر القايمة (200) زي ما هو', rows);
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 2));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
