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
    const m = await import('/erp-data-layer.js?v=r9');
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

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
