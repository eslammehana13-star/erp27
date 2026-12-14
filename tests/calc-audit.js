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
    // تاريخ المبيعات بيتخزن جوّه الإعدادات نفسها (getSetting بيقرا من erp_settings)
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02'], erp_sales_history: { dealerMonth: {}, dealerModelMonth: { 'T01|M1|2026-01': [7, 700] } } }));
  }, old);
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(800);
  const out = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const late = m.getChecksOverdue();
    const byId = new Map(late.map((x) => [x.id, x]));
    // من غير مدى تواريخ: الشهور بتيجي من الحركات + ملف التاريخ (monthsBetween بترجع فاضي هنا)
    const tot = m.getDealerTotals({});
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
  ok(out.jan && out.jan.qty === 7 && out.jan.gross === 700, 'شهر من الملف التاريخي بس (2026-01) داخل في الإجماليات', out.jan);
  ok(out.totals && out.totals.qty === 7, 'وإجمالي القطع 7 مش صفر', out.totals);

  // حدود التاريخ في صفحة العقود: بتتحسب من النهاردة مش سنة مثبّتة
  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  const dts = await p.evaluate(() => {
    const el = document.querySelector('input[type="date"][data-k="to"]') || document.querySelector('input[type="date"]');
    return { min: el && el.getAttribute('min'), max: el && el.getAttribute('max'), now: new Date().toISOString().slice(0, 10) };
  });
  const y = (s) => Number(String(s || '').slice(0, 4));
  ok(dts.max && y(dts.max) >= y(dts.now) + 14, 'أقصى تاريخ مسموح بعيد 15 سنة من النهاردة مش 2035 مثبّتة', dts);
  ok(dts.min && y(dts.min) <= y(dts.now) - 5, 'وأقل تاريخ برضه محسوب من النهاردة', dts);

  // عائلات المصفوفة: صنف اتشال من المنتجات بعد ما اتباع لازم عائلته تفضل في المصفوفة والإجمالي يطابق التحليل
  const fam = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c9', name: 'تاجر تالت', code: 'T09', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p9', sku: 'M9', name: 'موديل ٩', basePrice: 100, category: 'قسم قديم' }]));
    const o = m.recordSale({ customerId: 'c9', items: [{ productId: 'p9', qty: 4, unitPrice: 250 }], date: '2026-05-04' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-05-04');
    const sum = (mx) => Math.round(mx.rows.reduce((s, r) => s + r.totalValue, 0) * 100) / 100;
    const b = { matrix: sum(m.getCustomerFamilyMatrix({ year: 2026, periodType: 'custom', months: [5] })), totals: m.getDealerTotals({ from: '2026-05-01', to: '2026-05-31' }).totals.net };
    localStorage.setItem('erp_products', JSON.stringify([])); // الصنف اتشال بعد البيع
    const a = { matrix: sum(m.getCustomerFamilyMatrix({ year: 2026, periodType: 'custom', months: [5] })), totals: m.getDealerTotals({ from: '2026-05-01', to: '2026-05-31' }).totals.net };
    return { beforeMatrix: b.matrix, beforeTotals: b.totals, afterMatrix: a.matrix, afterTotals: a.totals };
  });
  ok(fam.afterMatrix > 0 && Math.abs(fam.afterMatrix - fam.afterTotals) < 0.02, 'إجمالي المصفوفة = صافي التحليل حتى لو الصنف اتشال من المنتجات', fam);
  ok(Math.abs(fam.beforeMatrix - fam.beforeTotals) < 0.02, 'ووضعها الطبيعي: المصفوفة = التحليل', fam);

  // تاريخ تسليم مستحيل (31 فبراير) ما يتخزّنش، وتاريخ قديم مستحيل ما يتحسبش كتاريخ تسليم
  const dts2 = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const K = m.STORAGE_KEYS;
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c8', name: 'تاجر رابع', code: 'T08', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p8', sku: 'M8', name: 'موديل ٨', basePrice: 100, category: 'عام' }]));
    const o = m.recordSale({ customerId: 'c8', items: [{ productId: 'p8', qty: 2, unitPrice: 100 }], date: '2026-04-10' });
    let err = '';
    try { m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-02-31'); } catch (e) { err = e.message; }
    const it0 = m.getAll(K.SALES_ORDERS).find((x) => x.id === o.id).items[0];
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-04-10');
    const ords = m.getAll(K.SALES_ORDERS); const oo = ords.find((x) => x.id === o.id);
    oo.items[0].deliveredAt = '2026-02-31'; localStorage.setItem(K.SALES_ORDERS, JSON.stringify(ords)); // تاريخ مستحيل قديم
    const line = m.getDeliveredLines().find((l) => l.orderId === o.id);
    let err2 = '';
    try { m.setOrderItemDeliveredAt(o.id, 0, '2026-13-01'); } catch (e) { err2 = e.message; }
    return { err, storedStatus: it0.status, storedAt: it0.deliveredAt || null, lineDate: line && line.date, err2 };
  });
  ok(/غير صحيح/.test(dts2.err) && dts2.storedStatus !== 'delivered' && !dts2.storedAt, 'تاريخ مستحيل (31 فبراير) بيترفض ومفيش حاجة اتخزنت', dts2);
  ok(dts2.lineDate === '2026-04-10', 'وتاريخ تسليم قديم مستحيل ما يتحسبش كتاريخ تسليم — بيرجع لتاريخ الطلبية', dts2);
  ok(/غير صحيح/.test(dts2.err2), 'وتعديل التاريخ بيطلّع رسالة واضحة', dts2);

  // كارت عدد التجار في «المحقق بس»: تفاصيله بنفس أساس الكروت (صافي) مش قبل الضريبة
  const basis = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف عرض', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 8, unitPrice: 70 }], date: '2026-06-03' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-06-03');
    const dealers = m.getAchievedOnlyKpis('2026-06').find((k) => k.name === 'Dealers');
    const promo = m.getAchievedOnlyKpis('2026-06').find((k) => k.name === 'Promo');
    const det = m.getKpiDetailsFor(dealers);
    return { dealersCard: dealers.achieved, promoCard: promo.achieved, detailRows: det.byCustomer.map((r) => r.value) };
  });
  ok(Math.abs(basis.detailRows[0] - basis.promoCard) < 0.02 && Math.abs(basis.promoCard - 491.23) < 0.02, 'تفاصيل كارت عدد التجار بنفس أساس كارت البرومو (491.23 مش 560)', basis);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
