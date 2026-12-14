// فاتورة سطورها اتسلّمت في شهرين: كل شاشة لازم تحسبها في الشهرين، والكروت المحفوظة والمحقق-بس بنفس الباني.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);

  const out = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const K = m.STORAGE_KEYS;
    localStorage.clear();
    localStorage.setItem(K.CUSTOMERS, JSON.stringify([
      { id: 'c1', name: 'تاجر سطرين', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر تقادم', code: 'T02', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem(K.PRODUCTS, JSON.stringify([
      { id: 'p1', sku: 'M1', name: 'موديل ١', basePrice: 100, category: 'عام' },
      { id: 'p2', sku: 'M2', name: 'موديل ٢', basePrice: 100, category: 'عام' },
    ]));
    localStorage.setItem(K.SETTINGS, JSON.stringify({ tradeDealers: ['T01', 'T02'] }));
    // فاتورة واحدة، سطر اتسلّم 20 مارس وسطر اتسلّم 10 أبريل
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 100 }, { productId: 'p2', qty: 1, unitPrice: 100 }], date: '2026-03-18' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-20');
    m.updateOrderItemStatus(o.id, 1, 'delivered', '2026-04-10');

    // تاجر تاني بنفس الفاتورة بس بتواريخ قريبة من النهارده (سطر قديم 100 يوم وسطر جديد 10 أيام)
    // + تحصيل 50: التقادم لازم يسدّد السطر الأقدم الأول
    const dayBack = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
    const o2 = m.recordSale({ customerId: 'c2', items: [{ productId: 'p1', qty: 1, unitPrice: 100 }, { productId: 'p2', qty: 1, unitPrice: 100 }], date: dayBack(105) });
    m.updateOrderItemStatus(o2.id, 0, 'delivered', dayBack(100));
    m.updateOrderItemStatus(o2.id, 1, 'delivered', dayBack(10));
    m.recordReceipt({ customerId: 'c2', amount: 50, date: dayBack(5), method: 'cash' });
    const march = m.getSalesOverview({ year: 2026, periodType: 'custom', from: '2026-03-01', to: '2026-03-31', customerIds: ['c1'] });
    const april = m.getSalesOverview({ year: 2026, periodType: 'custom', from: '2026-04-01', to: '2026-04-30', customerIds: ['c1'] });
    const stmt = m.getCustomerStatement('c1').filter((r) => r.ref !== 'opening');
    const aging = m.getCustomerAging('c1');
    const marchTotals = m.getDealerTotals({ from: '2026-03-01', to: '2026-03-31' }).totals;

    // كروت KPI: نفس النوع محفوظ ومحقق-بس لنفس الشهر
    m.saveMonthKpis('2026-04', [
      { name: 'Dealers', metricType: 'active_dealers', categories: [], weight: 50, targetValue: 2 },
      { name: 'Promo', metricType: 'promo_value', categories: [], weight: 50, targetValue: 500 },
    ]);
    const saved = m.getMonthlyScorecard('2026-04').kpis.map((k) => ({ name: k.name, achieved: Math.round(k.achieved * 100) / 100, vatRate: k.vatRate, detail: (m.getKpiDetailsFor(k) || {}).byCustomer }));
    const achievedOnly = m.getAchievedOnlyKpis('2026-04').filter((k) => ['Dealers', 'Promo'].includes(k.name)).map((k) => ({ name: k.name, achieved: Math.round(k.achieved * 100) / 100, vatRate: k.vatRate, detail: (m.getKpiDetailsFor(k) || {}).byCustomer }));
    return {
      balance: m.getCustomerBalance('c1'),
      asOf31Mar: m.getCustomerBalanceAsOf('c1', '2026-03-31'),
      statementMarch: stmt.filter((r) => String(r.date).slice(0, 7) === '2026-03').map((r) => r.debit),
      statementApril: stmt.filter((r) => String(r.date).slice(0, 7) === '2026-04').map((r) => r.debit),
      marchSales: march.current.value, aprilSales: april.current.value,
      marchTotals: marchTotals.net,
      aging: aging && aging.buckets ? aging.buckets : aging,
      aging2: m.getCustomerAging('c2').buckets,
      aging2Debits: (m.getCustomerAging('c2').invoices || []).map((i) => ({ date: i.date, amount: i.amount })),
      asOfMid: m.getCustomerBalanceAsOf('c2', dayBack(70)),
      saved, achievedOnly,
    };
  });

  console.log('NUMBERS ' + JSON.stringify(out));

  ok(out.balance === 200, 'الرصيد الكلي 200 (مش بيتغيّر)', out.balance);
  ok(out.asOf31Mar === 100, 'الرصيد في 31 مارس = 100 (سطر مارس بس) — قبل كده كان الفاتورة كلها على آخر تسليم', { asOf31Mar: out.asOf31Mar });
  ok(JSON.stringify(out.statementMarch) === '[100]' && JSON.stringify(out.statementApril) === '[100]', 'كشف الحساب: 100 في مارس و100 في أبريل', { statementMarch: out.statementMarch, statementApril: out.statementApril });
  ok(out.marchSales === 87.72 && out.aprilSales === 87.72 && out.marchTotals === 87.72, 'التحليل: 87.72 صافي مارس و87.72 أبريل (ومجموع التجار في مارس 87.72)', { marchSales: out.marchSales, aprilSales: out.aprilSales, marchTotals: out.marchTotals });

  const savedDealers = out.saved.find((k) => k.name === 'Dealers');
  const achDealers = out.achievedOnly.find((k) => k.name === 'Dealers');
  const savedPromo = out.saved.find((k) => k.name === 'Promo');
  const achPromo = out.achievedOnly.find((k) => k.name === 'Promo');
  ok(savedDealers.achieved === achDealers.achieved && savedDealers.vatRate === achDealers.vatRate, 'كارت عدد التجار: المحفوظ = المحقق-بس (نفس الرقم ونفس أساس الضريبة)', { savedDealers, achDealers });
  ok(savedPromo.achieved === achPromo.achieved && savedPromo.vatRate === achPromo.vatRate, 'وكارت البرومو كذلك', { savedPromo, achPromo });
  ok(JSON.stringify(savedDealers.detail) === JSON.stringify(achDealers.detail), 'وتفاصيل الكارتين متطابقة (نفس الأساس)', { saved: savedDealers.detail, ach: achDealers.detail });

  ok(out.asOfMid === 100, 'رصيد التاجر التاني بعد السطر القديم وقبل الجديد = 100 (الرصيد-بتاريخ بيقرأ بالسطر)', out.asOfMid);
  ok(out.aging2.d90plus === 50 && out.aging2.d0_30 === 100, 'التقادم: التحصيل سدّد السطر القديم (90+ = 50) والسطر الجديد لسه (0-30 = 100)', out.aging2);
  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
