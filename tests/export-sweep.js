// كل زرار تصدير/سحب في كل صفحة بيتداس ببيانات محمّلة: أي ReferenceError أو خطأ كونسول = فشل.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGES = ['index.html', 'customers.html', 'statement.html', 'checks.html', 'invoices.html', 'inventory.html', 'dealer-stock.html',
  'prices.html', 'promos.html', 'reports.html', 'manager.html', 'targets.html', 'targets-month.html', 'sellout.html', 'sap-accounts.html', 'visit.html', 'backup.html'];

const SEED = `(() => {
  const now = new Date().toISOString();
  const cust = [
    { id: 'c1', name: 'تاجر اختبار', code: '8200100014', payType: 'credit', creditLimit: 50000, openingBalance: 10000, openingBalanceDate: '2026-01-01', category: 'تجارة', discountRate: 0, checkDays: 60, phone: '01000000001', changeLog: [] },
    { id: 'c2', name: 'تاجر تاني', code: '8200100015', payType: 'credit', creditLimit: 20000, openingBalance: 0, category: 'تجارة', discountRate: 3, checkDays: 30, phone: '01000000002', changeLog: [] },
  ];
  const prod = [{ id: 'p1', name: 'بوتاجاز 5 شعلة', sku: 'BGS412234', category: 'MDA | بوتاجازات', unit: 'قطعة', reorderLevel: 5, basePrice: 12999 }];
  const orders = [
    { id: 'o1', customerId: 'c1', date: '2026-11-10', invoiceNo: '1001', orderNumber: '9001', status: 'delivered', discountRate: 5, total: 49396,
      items: [{ productId: 'p1', qty: 4, unitPrice: 12999, status: 'delivered', deliveredAt: '2026-11-12', listPriceAtSale: 12999 }] },
    { id: 'o2', customerId: 'c2', date: '2026-11-20', invoiceNo: '1002', orderNumber: '9002', status: 'delivered', discountRate: 0, total: 25998,
      items: [{ productId: 'p1', qty: 2, unitPrice: 12999, status: 'delivered', deliveredAt: '2026-11-21', listPriceAtSale: 12999 }] },
  ];
  const returns = [{ id: 'r1', orderId: 'o1', customerId: 'c1', date: '2026-11-20', totalValue: 12999, items: [{ productId: 'p1', qty: 1, unitPrice: 12999 }] }];
  const checks = [
    { id: 'k1', customerId: 'c1', amount: 20000, checkNumber: '555', bankName: 'بنك مصر', dueDate: '2026-12-01', status: 'holding', deliveryType: 'office', receivedAt: '2026-11-01' },
    { id: 'k2', customerId: 'c1', amount: 4000, checkNumber: '12345', bankName: 'بنك مصر', dueDate: '2026-12-20', status: 'holding', deliveryType: 'office', receivedAt: '2026-11-05' },
  ];
  const receipts = [{ id: 'd1', customerId: 'c1', amount: 2000, method: 'bank_transfer', date: '2026-11-25' }];
  const sellout = [{ id: 's1', date: '2026-11-15', cc: '8200100014', code: 'BGS412234', qty: 3, promoter: 'أحمد' }];
  localStorage.setItem('erp_customers', JSON.stringify(cust));
  localStorage.setItem('erp_products', JSON.stringify(prod));
  localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
  localStorage.setItem('erp_sales_returns', JSON.stringify(returns));
  localStorage.setItem('erp_checks', JSON.stringify(checks));
  localStorage.setItem('erp_receipts', JSON.stringify(receipts));
  localStorage.setItem('erp_sellout', JSON.stringify(sellout));
  localStorage.setItem('erp_dealer_stock', JSON.stringify([{ customerId: 'c1', productId: 'p1', qty: 4, date: '2026-11-30' }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014', '8200100015'] }));
  return true;
})()`;

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1100 });
  p.on('dialog', (d) => d.accept());
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 180)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 180)); });

  await p.goto(BASE + '/customers.html', { waitUntil: 'networkidle2' });
  await p.evaluate(SEED);

  let totalExports = 0;
  for (const page of PAGES) {
    await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' });
    await sleep(500);
    errs.length = 0;
    if (page === 'statement.html') { await p.evaluate(() => { const a = document.getElementById('stAll'); if (a) a.click(); }); await sleep(300); }
    const buttons = await p.evaluate(() => [...document.querySelectorAll('button')]
      .map((x, i) => ({ i, text: (x.textContent || '').replace(/\s+/g, ' ').trim() }))
      .filter((x) => /excel|xlsx|سحب|نزّل|تنزيل|تصدير|csv|كشف|نسخة/i.test(x.text) && !x.text.includes('النسخة القديمة')));
    if (!buttons.length) { console.log(`   (${page}: مفيش زرار تصدير)`); continue; }
    for (const btn of buttons) {
      const before = errs.length;
      const urlBefore = p.url();
      const res = await p.evaluate(async (idx) => {
        const btns = [...document.querySelectorAll('button')];
        const el = btns[idx];
        if (!el) return { skipped: true };
        let blobs = 0;
        const orig = URL.createObjectURL;
        URL.createObjectURL = (bl) => { blobs++; return orig.call(URL, bl); };
        try { el.click(); } catch (e) { return { threw: String(e).slice(0, 120) }; }
        await new Promise((r) => setTimeout(r, 700));
        URL.createObjectURL = orig;
        return { blobs };
      }, btn.i).catch((e) => ({ evalErr: String(e).slice(0, 120) }));
      // الزرار اللي بينقّل لصفحة تانية (زي «النسخة الاحتياطية») مش تصدير — التنقّل مش خطأ
      if (res.evalErr && /context was destroyed|navigat/i.test(res.evalErr)) { await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' }); await sleep(400); continue; }
      if (p.url() !== urlBefore) { await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' }); await sleep(400); continue; }
      totalExports += (res.blobs || 0);
      const label = `${page} › ${btn.text}`;
      const newErrs = errs.slice(before);
      ok(newErrs.length === 0 && !res.threw && !res.evalErr,
        label + (newErrs.length ? ' → ' + newErrs.join(' | ') : (res.threw ? ' → ' + res.threw : (res.evalErr ? ' → ' + res.evalErr : ''))));
    }
  }
  ok(totalExports > 0, `ملفات اتصدّرت فعلاً: ${totalExports}`);

  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
