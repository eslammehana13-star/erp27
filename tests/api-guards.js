// حراس طبقة البيانات: كمية مرتجع لازم رقم > 0، ونسبة خصم 0..100 (ومهلة الشيك 0..365).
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
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);

  const res = await p.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const K = m.STORAGE_KEYS;
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 5, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
    const state = () => ({
      returns: m.getAll(K.RETURNS).length,
      stockTx: m.getAll(K.INVENTORY_TX).filter((t) => t.refType === 'sales_return').length,
      stockIn: m.getAll(K.INVENTORY_TX).filter((t) => t.refType === 'sales_return').reduce((s, t) => s + (Number(t.qty) || 0), 0),
      balance: m.getCustomerBalance('c1'),
    });
    const out = { before: state(), cases: {} };
    const tryReturn = (items, key) => {
      try { const r = m.recordReturn({ orderId: o.id, items, date: d }); out.cases[key] = { ok: true, value: r.totalValue, qty: r.items.map((i) => i.qty) }; }
      catch (e) { out.cases[key] = { ok: false, msg: e.message }; }
      out.cases[key].state = state();
    };
    tryReturn([{ productId: 'p1', qty: 0 }], 'zero');
    tryReturn([{ productId: 'p1', qty: 'abc' }], 'text');
    tryReturn([{ productId: 'p1', qty: -2 }], 'negative');
    tryReturn([{ productId: 'p1', qty: 5 }], 'valid');   // كمية سليمة لسه شغالة
    out.after = state();

    // نِسب الخصم
    const cNew = m.addCustomer({ name: 'تاجر فوق', discountRate: 150, checkDays: 900 });
    out.addHigh = { rate: cNew.discountRate, days: cNew.checkDays };
    const cNeg = m.addCustomer({ name: 'تاجر تحت', discountRate: -5, checkDays: -3 });
    out.addLow = { rate: cNeg.discountRate, days: cNeg.checkDays };
    const upd = m.updateCustomer(cNew.id, { discountRate: 150, checkDays: 900 });
    out.updHigh = { rate: upd.discountRate, days: upd.checkDays };
    const upd2 = m.updateCustomer(cNew.id, { discountRate: -20, checkDays: -1 });
    out.updLow = { rate: upd2.discountRate, days: upd2.checkDays };
    m.importCustomers('اسم,كود,تصنيف,تليفون,افتتاحي,حد,خصم\nتاجر مستورد,M01,عام,,0,0,150');
    out.imported = (m.getAll(K.CUSTOMERS).find((c) => c.code === 'M01') || {}).discountRate;
    // عميل قديم متخزّن بـ150 في التخزين مباشرة: الفاتورة ما تطلعش بالسالب
    m.updateRecord(K.CUSTOMERS, 'c1', { discountRate: 150 });
    const o2 = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 100 }], date: d });
    out.oldData = { discountRate: o2.discountRate, discountAmount: o2.discountAmount, total: o2.total, stored: (m.getAll(K.CUSTOMERS).find((c) => c.id === 'c1') || {}).discountRate };
    return out;
  }, today);

  ok(!res.cases.zero.ok && res.cases.zero.state.returns === 0 && res.cases.zero.state.stockTx === 0, 'كمية 0 اترفضت من غير أي أثر', res.cases.zero);
  ok(!res.cases.text.ok && res.cases.text.state.returns === 0 && res.cases.text.state.stockTx === 0, 'كمية مش رقم اترفضت من غير أي أثر', res.cases.text);
  ok(!res.cases.negative.ok && res.cases.negative.state.returns === 0 && res.cases.negative.state.stockTx === 0
    && res.cases.negative.state.balance === res.before.balance, 'كمية سالبة اترفضت والرصيد ما اتغيّرش', { case: res.cases.negative, before: res.before.balance });
  ok(res.cases.valid.ok && res.after.stockIn === 5 && res.after.returns === 1, 'الكمية السليمة (5) لسه بتتسجل عادي', { valid: res.cases.valid, after: res.after });
  ok(res.addHigh.rate === 100 && res.addLow.rate === 0, 'عميل جديد: 150 ← 100 و -5 ← 0', { addHigh: res.addHigh, addLow: res.addLow });
  ok(res.addHigh.days === 365 && res.addLow.days === 0, 'مهلة الشيك على العميل الجديد: 900 ← 365 و -3 ← 0', { addHigh: res.addHigh, addLow: res.addLow });
  ok(res.updHigh.rate === 100 && res.updLow.rate === 0 && res.updHigh.days === 365 && res.updLow.days === 0, 'التعديل بيقص النسبة والمهلة', { updHigh: res.updHigh, updLow: res.updLow });
  ok(res.imported === 100, 'الاستيراد بيقص نسبة الخصم', res.imported);
  ok(res.oldData.discountRate === 100 && res.oldData.total === 0 && res.oldData.stored === 150, 'عميل قديم متخزّن بـ150: الفاتورة بخصم 100% (صافي 0) والتخزين ما اتغيّرش', res.oldData);

  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
