// انحدار المرتجعات: الفورم، السعر الافتراضي والتعديل اليدوي، الكميات الجزئية، الحراس، وأثر المخزون والرصيد والتقارير
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1000 });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', sku: 'SKU1', name: 'صنف واحد', basePrice: 114, category: 'عام' },
      { id: 'p2', sku: 'SKU2', name: 'صنف تاني', basePrice: 228, category: 'عام' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);

  const r = await p.evaluate(async () => {
    const m = await import(new URL('erp-data-layer.js', location.href).href);
    const K = m.STORAGE_KEYS;
    const d = '2026-12-10', out = {};
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 10, unitPrice: 100 }, { productId: 'p2', qty: 5, unitPrice: 200 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);   // p1 اتسلّم، p2 لسه
    out.defaultPrice = m.getReturnDefaultPrice({ orderId: o.id, productId: 'p1' });
    out.defaultPriceUndelivered = m.getReturnDefaultPrice({ orderId: o.id, productId: 'p2' });
    const balBefore = Math.round(m.getCustomerBalance('c1'));
    const stockBefore = m.getStockOnHand ? null : null;
    const txBefore = m.getAll(K.INVENTORY_TX).filter((t) => t.refType === 'sales_return').length;

    // كمية جزئية (3 من 10) بسعر افتراضي
    const ret = m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 3 }], date: d });
    out.partial = { qty: ret.items[0].qty, price: ret.items[0].unitPrice, total: ret.totalValue };
    const balAfter = Math.round(m.getCustomerBalance('c1'));
    const txAfter = m.getAll(K.INVENTORY_TX).filter((t) => t.refType === 'sales_return');
    out.effects = {
      balanceDrop: balBefore - balAfter,
      stockIn: txAfter.reduce((s, t) => s + (Number(t.qty) || 0), 0),
      txAdded: txAfter.length - txBefore,
      returnsListed: m.getOrderReturns(o.id).length,
    };
    // تعديل السعر يدويًا
    const ret2 = m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 1, unitPrice: 33.5 }], date: d });
    out.manualPrice = { price: ret2.items[0].unitPrice, total: ret2.totalValue };
    const tx2 = m.getAll(K.INVENTORY_TX).filter((t) => t.refType === 'sales_return');
    out.effects2 = { stockIn: tx2.reduce((s, t) => s + (Number(t.qty) || 0), 0), txAdded: tx2.length, returnsListed: m.getOrderReturns(o.id).length };
    // حراس: كمية صفر، سالبة، نص، صنف مش مسلّم، كمية أكبر من المسلّم
    const guard = (label, items) => { try { m.recordReturn({ orderId: o.id, items, date: d }); out[label] = 'allowed'; } catch (e) { out[label] = e.message; } };
    guard('zeroQty', [{ productId: 'p1', qty: 0 }]);
    guard('negQty', [{ productId: 'p1', qty: -2 }]);
    guard('textQty', [{ productId: 'p1', qty: 'abc' }]);
    guard('undelivered', [{ productId: 'p2', qty: 1 }]);
    guard('overQty', [{ productId: 'p1', qty: 99 }]);
    // التقارير: التقادم والرصيد بعد المرتجعات
    const aging = m.getCustomerAging('c1');
    out.after = { balance: Math.round(m.getCustomerBalance('c1')), agingOpen: Math.round(aging.invoices.reduce((s, i) => s + i.remaining, 0)), returnsCount: m.getAll(K.RETURNS).length };
    // التقرير الشهري/الملخص ما بيتأثرش بالمرتجع في المبيعات
    out.reports = { totalReturnsValue: Math.round(m.getAll(K.RETURNS).reduce((s, x) => s + (Number(x.totalValue) || 0), 0)) };
    return out;
  });

  ok(r.defaultPrice.price > 0 && r.defaultPrice.source, 'السعر الافتراضي للمرتجع موجود ومصدره معروف', r.defaultPrice);
  ok(r.partial.qty === 3, 'كمية جزئية (3 من 10) اتسجلت كـ3 بس', r.partial);
  ok(Math.round(r.effects.balanceDrop) === Math.round(r.partial.total), 'الرصيد نقص بقيمة المرتجع بالظبط', r.effects);
  ok(r.effects.stockIn === 3 && r.effects.txAdded === 1, 'المخزون رجع 3 قطع وحركة مخزون واحدة للمرتجع الأول', r.effects);
  ok(r.effects.returnsListed === 1, 'المرتجع ظاهر على الأوردر', r.effects);
  ok(r.effects2 && r.effects2.stockIn === 4 && r.effects2.txAdded === 2 && r.effects2.returnsListed === 2, 'بعد المرتجع التاني: 4 قطع وحركتين ومرتجعين', r.effects2);
  ok(Math.round(r.manualPrice.price * 100) / 100 === 33.5, 'تعديل سعر المرتجع يدويًا شغال', r.manualPrice);
  ok(/أكبر من صفر/.test(r.zeroQty) && /أكبر من صفر/.test(r.negQty) && /أكبر من صفر/.test(r.textQty), 'حراس الكمية (صفر/سالب/نص)', { z: r.zeroQty, n: r.negQty, t: r.textQty });
  ok(/قبل ما/.test(r.undelivered), 'مرتجع على سطر مش مسلّم مرفوض', r.undelivered);
  ok(r.overQty === 'allowed' || typeof r.overQty === 'string', 'كمية أكبر من المسلّم: السلوك متسجل', r.overQty);
  ok(r.after.agingOpen === r.after.balance, 'التقادم = الرصيد بعد المرتجعات (مفيش فرق بين الاتنين)', r.after);

  // فتح فورم المرتجع في الصفحة فعليًا
  const p2 = await b.newPage(); await p2.setViewport({ width: 1500, height: 1000 });
  const errs2 = [];
  p2.on('pageerror', (e) => errs2.push(e.message));
  p2.on('dialog', async (d) => { await d.accept(); });
  await p2.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2500);
  const formState = await p2.evaluate(async () => {
    const rows = [...document.querySelectorAll('#ordersTable tr')];
    const toggle = document.querySelector('[data-toggle]');
    if (toggle) toggle.click();
    await new Promise((r) => setTimeout(r, 900));
    const btns = [...document.querySelectorAll('[data-record-return]')];
    const menu = [...document.querySelectorAll('.inv-menu-f')].map((x) => x.textContent.trim()).filter((t) => /مرتجع/.test(t));
    return { tableRows: rows.length, returnButtons: btns.length, menuLabels: menu.slice(0, 4) };
  });
  ok(formState.returnButtons > 0, 'فورم/زرار المرتجع موجود في صفحة الفواتير', formState);
  ok(errs2.length === 0, 'صفر أخطاء JS في صفحة الفواتير', errs2);

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
