// المرتجع بيتجمّع على السطر نفسه (مش على الصنف)، واللصق من غير رقم سطر ماينقلش حالة التسليم لسطر تاني.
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
  const seed = async () => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
      localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 200, category: 'عام' }]));
      localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
    });
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  };

  // أ) السطرين بيرجعوا بكمية 1 لكل سطر — لازم يتسجلوا سطرين، مش سطر واحد بكمية 2
  await seed();
  const a = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 2, unitPrice: 100 }, { productId: 'p1', qty: 3, unitPrice: 200 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    m.updateOrderItemStatus(o.id, 1, 'delivered', '2026-03-05');
    const r = m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 1, unitPrice: 200, idx: 0 }, { productId: 'p1', qty: 1, unitPrice: 200, idx: 1 }] });
    return { entries: r.items.map((i) => ({ qty: i.qty, unitPrice: i.unitPrice })), total: r.totalValue, balance: Math.round(m.getCustomerBalance('c1') * 100) / 100 };
  });
  ok(a.entries.length === 2, 'مرتجع سطرين اتسجل سطرين (مش اتدمجوا في سطر واحد)', a.entries);
  ok(a.total === 400, 'كل سطر بكميته × السعر اللي في الشاشة = 400', a.total);

  // ب) لصق بترتيب مختلف ومن غير رقم سطر: حالة التسليم لازم تفضل على سطرها
  await seed();
  const bb = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 2, unitPrice: 100 }, { productId: 'p1', qty: 5, unitPrice: 100 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    // نفس السطرين بالعكس ومن غير idx
    m.updateOrderItems(o.id, [{ productId: 'p1', qty: 5, unitPrice: 100 }, { productId: 'p1', qty: 2, unitPrice: 100 }]);
    const o2 = m.getAll(m.STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === o.id);
    return o2.items.map((it) => ({ qty: it.qty, status: it.status, date: it.deliveredAt || null }));
  });
  const del = bb.find((x) => x.status === 'delivered');
  ok(bb.filter((x) => x.status === 'delivered').length === 1, 'سطر واحد بس مسلّم بعد اللصق', bb);
  ok(del && del.qty === 2, 'السطر المسلّم هو اللي كان مسلّم (كمية 2) مش الكمية 5', bb);

  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 2));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
