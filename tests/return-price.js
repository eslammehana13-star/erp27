// سعر المرتجع: افتراضي = سعر القايمة الحالي، ولو مفيش = آخر سعر اتباع بيه الصنف لنفس العميل،
// والمستخدم يقدر يعدّله من الشاشة والسعر اللي في الشاشة هو اللي بيتسجل.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 900 });
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر تاني', code: 'T02', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', sku: 'P1', name: 'صنف بقايمة', basePrice: 100, category: 'عام' },
      { id: 'p2', sku: 'P2', name: 'صنف من غير قايمة', basePrice: 400, category: 'عام' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);

  const res = await p.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const K = m.STORAGE_KEYS;
    m.applyPriceList([{ model: 'P1', price: 250 }]);   // سعر القايمة الحالي 250، والفاتورة اتباعت بـ100
    const out = {};
    const mkOrder = (customerId, productId, price, discountRate = null) => {
      const o = m.recordSale({ customerId, items: [{ productId, qty: 3, unitPrice: price }], discountRate, date: d });
      m.updateOrderItemStatus(o.id, 0, 'delivered', d);
      return o.id;
    };
    const A = mkOrder('c1', 'p1', 100);                 // p1 ليه سعر قايمة 250
    const B = mkOrder('c2', 'p2', 400);                 // p2 مالوش قايمة → آخر سعر بيع
    const C = mkOrder('c1', 'p1', 100, 10);             // خصم 10% على الفاتورة

    const defOf = (o, pr) => (m.getReturnDefaultPrice ? m.getReturnDefaultPrice({ orderId: o, productId: pr }) : { price: null, source: 'missing' });
    out.defA = defOf(A, 'p1');
    out.defB = defOf(B, 'p2');
    out.defC = defOf(C, 'p1');

    const rA = m.recordReturn({ orderId: A, items: [{ productId: 'p1', qty: 2 }], date: d });          // افتراضي
    out.A = { unitPrice: rA.items[0].unitPrice, totalValue: rA.totalValue, source: rA.items[0].priceSource };
    const rM = m.recordReturn({ orderId: A, items: [{ productId: 'p1', qty: 1, unitPrice: 333 }], date: d }); // يدوي
    out.M = { unitPrice: rM.items[0].unitPrice, totalValue: rM.totalValue, source: rM.items[0].priceSource };
    const rB = m.recordReturn({ orderId: B, items: [{ productId: 'p2', qty: 1 }], date: d });
    out.B = { unitPrice: rB.items[0].unitPrice, source: rB.items[0].priceSource };
    const rC = m.recordReturn({ orderId: C, items: [{ productId: 'p1', qty: 1 }], date: d });
    out.C = { unitPrice: rC.items[0].unitPrice, source: rC.items[0].priceSource };
    out.stored = m.getAll(K.RETURNS).find((r) => r.id === rM.id).items[0];
    return out;
  }, today);

  ok(res.defA.price === 250 && res.defA.source === 'list', 'الافتراضي = سعر القايمة الحالي (250) مش سعر الفاتورة (100)', res.defA);
  ok(res.A.unitPrice === 250 && res.A.totalValue === 500, 'مرتجع 2 قطعة بالسعر الافتراضي = 500', res.A);
  ok(res.M.unitPrice === 333 && res.M.totalValue === 333 && res.M.source === 'manual', 'السعر اللي المستخدم كتبه (333) بيتسجل زي ما هو', res.M);
  ok(res.B.unitPrice === 400 && res.B.source === 'lastSold', 'صنف من غير سعر قايمة → آخر سعر بيع (400)', res.B);
  ok(res.C.unitPrice === 225, 'خصم الفاتورة 10% بيفضل شغال على الافتراضي: 250 × 0.9 = 225', res.C);
  ok(res.stored && res.stored.unitPrice === 333 && res.stored.priceSource === 'manual', 'المرتجع المحفوظ فيه السعر المستخدم ومصدره', res.stored);

  // الأرقام العربية في خانة السعر: ٣٣٣ لازم تتسجل 333 (مش الافتراضي 250)
  const dId = await p.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 3, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
    return o.id;
  }, today);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1600);
  await p.evaluate((id) => { const btn = document.querySelector(`[data-toggle="${id}"]`); if (btn) btn.click(); }, dId);
  await sleep(600);
  await p.evaluate(() => {
    const row = document.querySelector('#itemsBody-' + document.querySelector('.inv-row[data-product-id]').closest('[id^="itemsBody-"]').id.replace('itemsBody-', '') + ' .inv-row[data-product-id]') || document.querySelector('.inv-row[data-product-id]');
    const q = row.querySelector('.item-return-qty'); q.value = '1';
    const pr = row.querySelector('.item-return-price'); pr.value = '٣٣٣';
    document.querySelector('[data-record-return]').click();
  });
  await sleep(900);
  const arabic = await p.evaluate(async (id) => {
    const m = await import('/erp-data-layer.js');
    const r = m.getAll(m.STORAGE_KEYS.RETURNS).filter((x) => x.orderId === id).pop();
    return r ? { unitPrice: r.items[0].unitPrice, totalValue: r.totalValue } : null;
  }, dId);
  ok(arabic && arabic.unitPrice === 333 && arabic.totalValue === 333, 'السعر بالأرقام العربية (٣٣٣) بيتسجل 333', arabic);

  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
