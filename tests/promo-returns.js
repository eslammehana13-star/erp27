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
    const m = await import('/erp-data-layer.js?v=rz1');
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
      const rows = det ? (det.rows || det.byCustomer || []) : [];
      return {
        card: Math.round((prog && prog.achieved || 0) * 100) / 100,
        kind: det ? det.kind : null,
        detail: Math.round(rows.reduce((s, r) => s + r.value, 0) * 100) / 100,
        qty: rows.reduce((s, r) => s + r.qty, 0),
        rows: rows.map((r) => ({ name: r.name, value: r.value, qty: r.qty })),
        products: det && det.byProduct ? det.byProduct.map((r) => r.name) : null,
      };
    };
    const tot = kpi('total_value');
    return { before, rets, promo: kpi('promo_value'), nonpromo: kpi('nonpromo_value'), total: tot };
  });

  ok(run.rets.length === 1, 'المرتجع اتسجل سطر واحد', run.rets);
  ok(run.rets[0] && run.rets[0].promo === true, 'وسطر المرتجع واخد علامة العرض من السطر اللي بيرجّعه', run.rets[0]);
  // الكارت بيقسم على قيمة الضريبة (14% افتراضي): بيع 10×70 = 700، مرتجع 2×70 = 140 → (700 − 140) ÷ 1.14
  ok(Math.abs(run.promo.card - 491.23) < 0.02, 'كارت البرومو = (700 − 140) ÷ 1.14 = 491.23 (المرتجع اتخصم)', run.promo.card);
  ok(run.promo.kind === 'lines' && run.promo.rows.length === 1, 'تفاصيل البرومو فيها صف التاجر (مش فاضية)', { kind: run.promo.kind, rows: run.promo.rows });
  ok(Math.abs(run.promo.detail - run.promo.card) < 0.02, 'وإجمالي تفاصيل البرومو = الكارت', { card: run.promo.card, detail: run.promo.detail });
  ok(run.promo.qty === 8, 'والقطع في التفاصيل 8 (10 − 2 مرتجع)', run.promo.qty);
  ok((run.promo.products || []).length === 1 && /عرض/.test(run.promo.products[0]), 'وتفاصيل الأصناف فيها الصنف اللي عليه العرض', run.promo.products);
  ok(run.nonpromo.kind === 'lines' && Math.abs(run.nonpromo.detail - run.nonpromo.card) < 0.02, 'ونفس الحكاية لغير العرض: التفاصيل = الكارت', { card: run.nonpromo.card, detail: run.nonpromo.detail });
  ok(Math.abs(run.nonpromo.card - 877.19) < 0.02, 'وغير العرض ما اتأثرش: 1000 ÷ 1.14 = 877.19', run.nonpromo.card);
  ok(run.total.kind === 'lines' && Math.abs(run.total.detail - run.total.card) < 0.02, 'وتفاصيل Total Value = الكارت كمان', { card: run.total.card, detail: run.total.detail });

  // الشاشة اللي بيفتحها بنفسه: كارت البرومو على اللوحة، نفتح «التفاصيل» ونقرا اللي مكتوب
  await p.goto(BASE + '/targets-month.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const screen = await p.evaluate(() => {
    const el = document.getElementById('dash_period');
    el.value = '2026-03'; el.dispatchEvent(new Event('change'));
    return null;
  });
  await sleep(600);
  const scr = await p.evaluate(() => {
    const box = document.getElementById('dashDetails');
    if (!box) return { found: false };
    const blocks = [...box.querySelectorAll('details')].map((d) => { d.open = true; return d.textContent.replace(/\s+/g, ' ').trim(); });
    return { found: true, count: blocks.length, blocks };
  });
  const promoBlock = (scr.blocks || []).find((b) => b.includes('x-promo_value')) || '';
  ok(scr.found && !!promoBlock, 'كارت البرومو على اللوحة بيفتح «التفاصيل»', scr.blocks && scr.blocks.map((b) => b.slice(0, 40)));
  ok(/تاجر أول/.test(promoBlock), 'والتفاصيل بتكتب اسم التاجر', promoBlock.slice(0, 200));
  ok(/491/.test(promoBlock) && /8 قطعة/.test(promoBlock), 'وبالرقم الصافي 491 و8 قطع (المرتجع متخصم على الشاشة)', promoBlock.slice(0, 300));
  ok(/صنف عرض/.test(promoBlock), 'و«أعلى منتجات» فيها الصنف اللي عليه العرض', promoBlock.slice(0, 300));
  const nonBlock = (scr.blocks || []).find((b) => b.includes('x-nonpromo_value')) || '';
  ok(/877/.test(nonBlock), 'وكارت غير العرض على الشاشة بيقول 877', nonBlock.slice(0, 200));
  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
