// مرتجع سطر عرض لازم يتخصم من البرومو زي ما اتخصم من المبيعات،
// وإلا كارت البرومو بيفضل عالي والتفاصيل بتوريه رقم أقل من الحقيقة.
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
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', sku: 'P1', name: 'صنف عرض', basePrice: 100, category: 'عام' },
      { id: 'p2', sku: 'P2', name: 'صنف عادي', basePrice: 200, category: 'عام' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);

  const run = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    // فاتورة فيها سطر عرض (سعر 70 مقابل لست 100) وسطر عادي (200)
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 10, unitPrice: 70 }, { productId: 'p2', qty: 5, unitPrice: 200 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    m.updateOrderItemStatus(o.id, 1, 'delivered', '2026-03-05');
    const before = {
      lines: m.getDeliveredLines().map((l) => ({ p: l.productId, promo: l.promo, value: l.value })),
      promo: m.getKpiProgressFor ? null : null,
    };
    // مرتجع 2 من سطر العرض
    m.recordReturn({ orderId: o.id, items: [{ productId: 'p1', qty: 2, unitPrice: 70, idx: 0 }], date: '2026-03-20' });
    const rets = m.getDeliveredReturns().map((r) => ({ p: r.productId, promo: r.promo, value: r.value }));
    const kpi = (metricType) => {
      const k = m.addKpi({ name: 'x-' + metricType, metricType, period: '2026-03', weight: 100, targetValue: 100000 });
      const prog = m.getKpiProgress(k.id);
      const det = m.getKpiDetailsFor(m.getAll(m.STORAGE_KEYS.KPIS).find((x) => x.id === k.id));
      return { card: Math.round((prog && prog.achieved || 0) * 100) / 100, detailShape: det ? Object.keys(det).join(',') : null, detail: det && det.rows ? Math.round(det.rows.reduce((s, r) => s + r.value, 0) * 100) / 100 : null, qty: det && det.rows ? det.rows.reduce((s, r) => s + r.qty, 0) : null };
    };
    return { before, rets, promo: kpi('promo_value'), nonpromo: kpi('nonpromo_value') };
  });

  ok(run.rets.length === 1, 'المرتجع اتسجل سطر واحد', run.rets);
  ok(run.rets[0] && run.rets[0].promo === true, 'وسطر المرتجع واخد علامة العرض من السطر اللي بيرجّعه', run.rets[0]);
  // الكارت بيقسم على قيمة الضريبة (14% افتراضي): بيع 10×70 = 700، مرتجع 2×70 = 140 → (700 − 140) ÷ 1.14
  ok(Math.abs(run.promo.card - 491.23) < 0.02, 'كارت البرومو = (700 − 140) ÷ 1.14 = 491.23 (المرتجع اتخصم)', run.promo.card);
  ok(run.promo.detailShape !== null && (run.promo.detail === null || Math.abs(run.promo.detail - run.promo.card) < 0.02), 'والتفاصيل موجودة ومطابقة للكارت لو عندها صفوف', { card: run.promo.card, detail: run.promo.detail, shape: run.promo.detailShape });
  ok(Math.abs(run.nonpromo.card - 877.19) < 0.02, 'وغير العرض ما اتأثرش: 1000 ÷ 1.14 = 877.19', run.nonpromo.card);
  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
