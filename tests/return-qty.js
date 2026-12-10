// مرتجع أكبر من اللي اتباع لما نفس الصنف على سطرين في نفس الفاتورة:
// 2×100 + 3×200 = 5 قطع. طلب 3+3 كان بيتقبل (6 قطع والمخزون +1) لأن كل سطر بيتقارن لوحده.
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
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);

  const res = await p.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const K = m.STORAGE_KEYS;
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 2, unitPrice: 100 }, { productId: 'p1', qty: 3, unitPrice: 200 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
    m.updateOrderItemStatus(o.id, 1, 'delivered', d);
    const out = { orderId: o.id };
    const qty = () => m.getAll(K.RETURNS).filter((r) => r.orderId === o.id).reduce((s, r) => s + r.items.reduce((a, i) => a + i.qty, 0), 0);
    const stockIn = () => m.getAll(K.INVENTORY_TX).filter((t) => t.refType === 'sales_return').reduce((s, t) => s + t.qty, 0);
    // 1) 3 + 3 على فاتورة 5 قطع
    try { m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 3 }, { productId: 'p1', qty: 3 }], date: d }); out.over = 'ACCEPTED'; }
    catch (e) { out.over = e.message; }
    out.qtyAfterOver = qty(); out.stockAfterOver = stockIn();
    // 2) 2 + 2 = 4 (مسموح) — لازم يتسجل سطر واحد بكمية 4
    try { const r = m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 2 }, { productId: 'p1', qty: 2 }], date: d }); out.ok = { entries: r.items.length, qty: r.items.reduce((a, i) => a + i.qty, 0) }; }
    catch (e) { out.ok = 'ERR: ' + e.message; }
    // 3) بعد كده باقي 1 بس: طلب 3 تاني لازم يترفض
    try { m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 3 }], date: d }); out.after = 'ACCEPTED'; }
    catch (e) { out.after = e.message; }
    out.qtyFinal = qty(); out.stockFinal = stockIn();
    return out;
  }, today);

  ok(String(res.over).includes('أكبر من المتاح'), 'مرتجع 3+3 على 5 قطع اترفض', res.over);
  ok(res.qtyAfterOver === 0 && res.stockAfterOver === 0, 'المرتجع المرفوض ما سابش أي أثر (لا مرتجع ولا حركة مخزون)', { qty: res.qtyAfterOver, stock: res.stockAfterOver });
  ok(res.ok && res.ok.entries === 1 && res.ok.qty === 4, 'مرتجع 2+2 = 4 قطع اتسجل سطر واحد', res.ok);
  ok(String(res.after).includes('أكبر من المتاح'), 'بعد مرتجع 4، طلب 3 كمان اترفض (الباقي 1)', res.after);
  ok(res.qtyFinal === 4 && res.stockFinal === 4, 'إجمالي المرتجع والمخزون = 4 قطع بس', { qty: res.qtyFinal, stock: res.stockFinal });

  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
