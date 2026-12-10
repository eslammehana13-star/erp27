// تلات حالات بتكسر الأرقام: سطر من غير سعر (NaN)، إجمالي متخزّن قديم، وحركة في نفس يوم إنشاء الكارت.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1366, height: 768 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  const seed = async (data) => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
    await sleep(500);
    await p.evaluate((d) => { localStorage.clear(); Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }, data);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await sleep(1200);
  };
  const call = (fn, ...args) => p.evaluate(async (f, a) => {
    const m = await import('/erp-data-layer.js');
    return m[f](...a);
  }, fn, args);

  // 1) سطر من غير سعر: القيمة لازم تكون رقم، مش NaN
  await seed({
    erp_customers: [{ id: 'c1', name: 'تاجر أ', code: 'T01', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 1000, category: 'عام' }],
    erp_sales_orders: [{ id: 'o1', customerId: 'c1', total: 0, date: '2026-12-01', items: [{ productId: 'p1', qty: 5, status: 'delivered', deliveredAt: '2026-12-01' }] }],
    erp_settings: { tradeDealers: ['T01'] },
  });
  const lines = await call('getDeliveredLines');
  const kpi = await call('addKpi', { period: '2026-12', name: 'تارجت', metricType: 'total_value', weight: 100, targetValue: 10000 });
  const prog = await call('getKpiProgress', kpi.id);
  ok(lines.length === 1 && Number.isFinite(Number(lines[0].value)), 'سطر من غير سعر: قيمة السطر رقم مش NaN', lines.map((l) => l.value));
  ok(prog && Number.isFinite(Number(prog.percentage)), 'سطر من غير سعر: نسبة التارجت رقم مش فاضية', { pct: prog && prog.percentage });
  const sl = await call('getSalesLines', { basis: 'delivery' });
  ok(sl.length === 1 && Number.isFinite(sl[0].gross) && Number.isFinite(sl[0].net), 'سطر من غير سعر: gross/net في محرك المبيعات رقم مش NaN', sl.map((l) => [String(l.gross), String(l.net)]));

  // 2) إجمالي متخزّن قديم: الرصيد = مجموع السطور
  await seed({
    erp_customers: [{ id: 'c1', name: 'تاجر أ', code: 'T01', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 1000, category: 'عام' }],
    erp_sales_orders: [{ id: 'o1', customerId: 'c1', total: 1000, discountRate: 0, date: '2026-12-01', items: [{ productId: 'p1', qty: 2, unitPrice: 100, status: 'delivered', deliveredAt: '2026-12-01' }] }],
    erp_settings: { tradeDealers: ['T01'] },
  });
  const bal = await call('getCustomerBalance', 'c1');
  const lsum = (await call('getDeliveredLines')).reduce((s, x) => s + (Number(x.value) || 0), 0);
  ok(Math.round(bal) === 200 && Math.round(lsum) === 200, 'رصيد التاجر = مجموع السطور (200) مش الإجمالي القديم (1000)', { bal, lsum });

  // 3) كارت اتعمل النهاردة وفاتورة النهاردة: الرصيد مش صفر
  await seed({
    erp_customers: [{ id: 'c1', name: 'تاجر جديد', code: 'T09', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: new Date().toISOString() }],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 1000, category: 'عام' }],
    erp_sales_orders: [{ id: 'o1', customerId: 'c1', total: 500, discountRate: 0, date: today(), items: [{ productId: 'p1', qty: 5, unitPrice: 100, status: 'delivered', deliveredAt: today() }] }],
    erp_settings: { tradeDealers: ['T09'] },
  });
  const bal2 = await call('getCustomerBalance', 'c1');
  ok(Math.round(bal2) === 500, 'كارت جديد + فاتورة في نفس اليوم: الرصيد 500 مش صفر', bal2);

  // 4) فاتورة بتاريخ أقدم من إنشاء الكارت، ومن غير أي رصيد بداية: لازم تتحسب
  await seed({
    erp_customers: [{ id: 'c1', name: 'تاجر قديم', code: 'T07', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: new Date().toISOString() }],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 1000, category: 'عام' }],
    erp_sales_orders: [{ id: 'o1', customerId: 'c1', total: 1000, discountRate: 0, date: '2026-06-01', items: [{ productId: 'p1', qty: 10, unitPrice: 100, status: 'delivered', deliveredAt: '2026-06-01' }] }],
    erp_settings: { tradeDealers: ['T07'] },
  });
  const bal3 = await call('getCustomerBalance', 'c1');
  ok(Math.round(bal3) === 1000, 'فاتورة 2026-06-01 وكارت اتعمل النهاردة: الرصيد 1000 مش صفر', bal3);

  // 4b) رصيد افتتاحي مكتوب من غير تاريخ: فاتورة أقدم من الكارت ما تتحسبش (منع العدّ المزدوج)
  await seed({
    erp_customers: [{ id: 'c1', name: 'تاجر برصيد', code: 'T08', creditLimit: 0, payType: 'credit', openingBalance: 5000, createdAt: new Date().toISOString() }],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 1000, category: 'عام' }],
    erp_sales_orders: [{ id: 'o1', customerId: 'c1', total: 1000, discountRate: 0, date: '2026-06-01', items: [{ productId: 'p1', qty: 10, unitPrice: 100, status: 'delivered', deliveredAt: '2026-06-01' }] }],
    erp_settings: { tradeDealers: ['T08'] },
  });
  const bal4 = await call('getCustomerBalance', 'c1');
  ok(Math.round(bal4) === 5000, 'رصيد افتتاحي 5000 من غير تاريخ: الرصيد 5000 (الفاتورة القديمة ما اتعدّتش مرتين)', bal4);

  // 5) شهر السيل أوت: تاريخ بصيغة يوم/شهر مايطلعش «undefined»
  const so = await p.evaluate(async () => {
    const m = await import('/sap-sellout.js');
    const mk = (per) => ({ sheets: [{ name: 'Sheet1', rows: [
      ['Customer', 'Customer Text', 'Product', 'Total Quantity', 'Net T/O', 'Period/Year'],
      ['8200100022', 'El Zyady', 'BGS412234', 5, 1000, per],
    ] }] });
    const a = m.parseSellout(mk('13/05/2026'), 't.xlsx');
    const b2 = m.parseSellout(mk('31.12.2026'), 't.xlsx');
    const c2 = m.parseSellout(mk('2026-05'), 't.xlsx');
    return { a: a.period.label, aFrom: a.period.from, b: b2.period.label, bFrom: b2.period.from, c: c2.period.label };
  });
  ok(so.a === 'مايو 2026' && so.aFrom === '2026-05', 'سيل أوت 13/05/2026: مايو 2026 مش undefined', so);
  ok(so.b === 'ديسمبر 2026' && so.bFrom === '2026-12', 'سيل أوت 31.12.2026: ديسمبر 2026', so);
  ok(so.c === 'مايو 2026', 'سيل أوت 2026-05 زي ما كان', so.c);

  // 6) تصدير إكسل: مفيش NaN/Infinity جوّه الخلية
  const xw = await p.evaluate(async () => {
    const w = await import('/xlsx-writer.js');
    const blob = w.buildXlsxMulti([{ name: 't', rows: [['a', 'b'], ['x', NaN], ['y', Infinity], ['z', 5]] }]);
    const txt = new TextDecoder('latin1').decode(new Uint8Array(await blob.arrayBuffer()));
    return { hasNaN: txt.includes('>NaN<'), hasInf: txt.includes('>Infinity<'), has5: txt.includes('>5<') };
  });
  ok(!xw.hasNaN && !xw.hasInf && xw.has5, 'تصدير إكسل: مفيش NaN/Infinity والأرقام السليمة لسه بتتكتب', xw);

  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 2));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
