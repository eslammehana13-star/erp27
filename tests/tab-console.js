// كل تاب في كل صفحة، ببيانات محمَّلة، والكونسول مفتوح: أي ReferenceError أو console.error في أي تاب = فشل.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = ['index.html', 'customers.html', 'dealer-stock.html', 'prices.html', 'reports.html', 'manager.html', 'targets.html', 'targets-month.html', 'inventory.html', 'promos.html', 'sap-accounts.html', 'sellout.html', 'visit.html', 'contracts.html', 'backup.html'];

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1100 });

  // 1) تحميل بيانات واقعية الشكل مرة واحدة
  await p.goto(BASE + '/customers.html', { waitUntil: 'networkidle2' });
  await p.evaluate(async () => {
    const now = new Date().toISOString();
    localStorage.clear();
    const m = await import('./erp-data-layer.js?v=fu13');
    m.initStorage();
    const prods = [
      ['C1', 'بوتاجاز 60', 'MDA | بوتاجازات'], ['C2', 'بوتاجاز 90', 'MDA | بوتاجازات'], ['F1', 'ثلاجة 16 قدم', 'MDA | ثلاجات'],
    ].map(([sku, name, category], i) => ({ id: 'p' + i, createdAt: now, name, sku, unit: 'قطعة', reorderLevel: 5, basePrice: 1140, offerPrice: null, category, description: '' }));
    const custs = [
      ['D1', 'تاجر واحد', true], ['D2', 'تاجر اتنين', true], ['D3', 'تاجر تلاتة', true], ['D4', 'تاجر بره القايمة', false],
    ].map(([code, name, trade], i) => ({ id: 'c' + i, createdAt: now, name, code, category: trade ? 'تجارة' : 'جملة', openingBalance: trade ? 10000 : 0, creditLimit: 50000, phone: '0100000000' + i, discountRate: i === 1 ? 3 : 0, openingBalanceDate: '2026-01-01', payType: 'credit', checkDays: 60, changeLog: [] }));
    const bySku = new Map(prods.map((x) => [x.sku, x.id]));
    const byCode = new Map(custs.map((c) => [c.code, c.id]));
    const mkOrder = (id, code, sku, qty, price, date, status) => ({
      id, createdAt: now, customerId: byCode.get(code), repId: null,
      items: [{ productId: bySku.get(sku), qty, unitPrice: price, status, deliveredAt: status === 'delivered' ? date : null, listPriceAtSale: price }],
      subtotal: qty * price, cashDiscount: false, discountRate: 0, discountAmount: 0, total: qty * price,
      date, invoiceNo: '#' + id.slice(1), orderNumber: null, sentByEmail: false, archived: false, status, deliveredAt: status === 'delivered' ? date : null,
    });
    const orders = [
      mkOrder('o0', 'D1', 'C1', 10, 1140, '2026-02-10', 'delivered'),
      mkOrder('o1', 'D2', 'C2', 4, 1140, '2026-11-05', 'delivered'),
      mkOrder('o2', 'D3', 'F1', 5, 2280, '2026-03-01', 'delivered'),
      mkOrder('o3', 'D1', 'F1', 3, 2280, '2026-12-02', 'confirmed'),
      mkOrder('o4', 'D4', 'C1', 2, 1140, '2026-12-03', 'open'),
    ];
    const returns = [{ id: 'r0', createdAt: now, orderId: 'o0', customerId: byCode.get('D1'), items: [{ productId: bySku.get('C1'), qty: 2, unitPrice: 1140 }], totalValue: 2280, date: '2026-04-01' }];
    const checks = [{ id: 'k0', customerId: byCode.get('D1'), amount: 3000, dueDate: '2026-12-20', status: 'pending', receivedAt: '2026-11-20' }];
    const receipts = [{ id: 'd0', customerId: byCode.get('D1'), amount: 2000, method: 'bank_transfer', date: '2026-11-25' }];
    localStorage.setItem('erp_products', JSON.stringify(prods));
    localStorage.setItem('erp_customers', JSON.stringify(custs));
    localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
    localStorage.setItem('erp_sales_returns', JSON.stringify(returns));
    localStorage.setItem('erp_checks', JSON.stringify(checks));
    localStorage.setItem('erp_receipts', JSON.stringify(receipts));
    localStorage.setItem('erp_dealer_stock', JSON.stringify([{ customerId: byCode.get('D1'), productId: bySku.get('C1'), qty: 4, date: '2026-11-30' }]));
    m.setTradeDealers(['D1', 'D2', 'D3']);
  });
  ok(true, 'seeding');

  for (const page of PAGES) {
    const errs = [];
    const onErr = (e) => errs.push('pageerror: ' + String(e).slice(0, 160));
    const onCon = (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 160)); };
    p.removeAllListeners('pageerror');
    p.removeAllListeners('console');
    p.on('pageerror', onErr);
    p.on('console', onCon);
    await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' });
    await sleep(400);
    ok(errs.length === 0, page + ': تحميل نضيف' + (errs.length ? ' → ' + errs.join(' | ') : ''));

    // كل زرار تاب في أي مجموعة
    const groups = await p.evaluate(() => {
      const out = [];
      const seen = new Set();
      document.querySelectorAll('[data-tab],[data-htab],[data-ov],.page-tab,#tabCust,#tabTotal').forEach((btn) => {
        const bar = btn.closest('#tabs, #tabs_m, #sm_tabs, #hTabs, #ovTabs, .page-tabs, .tabs');
        if (!bar || seen.has(bar)) return;
        seen.add(bar);
        out.push([...bar.querySelectorAll('button')].map((x, i) => ({ i, text: (x.textContent || '').trim().slice(0, 24) })));
      });
      return out;
    });
    let n = 0;
    for (const g of groups) {
      for (const btn of g) {
        const before = errs.length;
        const done = await p.evaluate(({ gi, bi }) => {
          const all = [];
          const seen = new Set();
          document.querySelectorAll('[data-tab],[data-htab],[data-ov],.page-tab,#tabCust,#tabTotal').forEach((b2) => {
            const bar = b2.closest('#tabs, #tabs_m, #sm_tabs, #hTabs, #ovTabs, .page-tabs, .tabs');
            if (!bar || seen.has(bar)) return;
            seen.add(bar); all.push(bar);
          });
          const btns = all[gi] ? [...all[gi].querySelectorAll('button')] : [];
          if (!btns[bi]) return 'missing';
          btns[bi].click();
          return 'clicked';
        }, { gi: groups.indexOf(g), bi: btn.i });
        n++;
        await sleep(180);
        ok(errs.length === before, page + ' › ' + btn.text + ' (' + done + ')' + (errs.length > before ? ' → ' + errs.slice(before).join(' | ') : ''));
      }
    }
    if (n === 0) ok(true, page + ': مفيش تابات');
  }

  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
