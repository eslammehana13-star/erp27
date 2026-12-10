// كارت «حاجات محتاجة مراجعة» في الرئيسية: مايظهرش مع داتا نضيفة، ويظهر بالعدد الصح مع داتا غلط،
// وصفوفه بتفتح المستند، وما بيكتبش أي حاجة في التخزين.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const seed = async (p, data) => {
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await p.evaluate((d) => { localStorage.clear(); Object.entries(d).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }, data);
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1400);
};

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => { await d.accept(); });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));

  const good = {
    erp_customers: [{ id: 'c1', name: 'تاجر سليم', code: 'T01', discountRate: 10, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }],
    erp_sales_orders: [{ id: 'o1', invoiceNo: '1001', customerId: 'c1', date: '2026-12-01', total: 500, items: [{ productId: 'p1', qty: 5, unitPrice: 100 }], discountRate: 0 }],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }],
    erp_settings: { tradeDealers: ['T01'] },
  };
  await seed(p, good);
  const clean = await p.evaluate(() => {
    const wrap = document.getElementById('dataWarnWrap');
    return { hidden: !wrap || getComputedStyle(wrap).display === 'none', count: document.querySelectorAll('#dataWarnBody a').length };
  });
  ok(clean.hidden && clean.count === 0, 'داتا نضيفة: الكارت مش ظاهر', clean);

  const bad = {
    erp_customers: [
      { id: 'c1', name: 'تاجر سليم', code: 'T01', discountRate: 10, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر 150', code: 'T02', discountRate: 150, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c3', name: 'تاجر سالب', code: 'T03', discountRate: -5, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    ],
    erp_sales_orders: [
      { id: 'o1', invoiceNo: '1001', customerId: 'c1', date: '2026-12-01', total: 500, items: [{ productId: 'p1', qty: 5, unitPrice: 100 }], discountRate: 0 },
      { id: 'o2', invoiceNo: '1002', customerId: 'c2', date: '2026-12-02', total: -50, items: [{ productId: 'p1', qty: 1, unitPrice: 100 }], discountRate: 150 },
    ],
    erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }],
    erp_settings: { tradeDealers: ['T01', 'T02', 'T03'] },
  };
  await seed(p, bad);
  const before = await p.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
  const card = await p.evaluate(() => {
    const wrap = document.getElementById('dataWarnWrap'), line = document.getElementById('dataWarnLine');
    return { visible: !!wrap && getComputedStyle(wrap).display !== 'none', line: line ? line.textContent.trim() : '' };
  });
  ok(card.visible && /2\s*عميل/.test(card.line) && /1\s*فاتورة/.test(card.line), 'داتا غلط: الكارت ظاهر بعدد 2 عميل و1 فاتورة', card);

  await p.evaluate(() => { const b = document.getElementById('dataWarnBtn'); if (b) b.click(); }); await sleep(300);
  const modal = await p.evaluate(() => {
    const links = [...document.querySelectorAll('#dataWarnBody a')];
    const m = document.getElementById('dataWarnModal');
    return {
      open: !!m && getComputedStyle(m).display !== 'none',
      rows: links.length,
      hrefs: links.map((a) => a.getAttribute('href')),
      texts: links.map((a) => a.innerText.replace(/\s+/g, ' ').trim()),
    };
  });
  ok(modal.open && modal.rows === 3, 'المودال بيفتح وفيه 3 صفوف', { open: modal.open, rows: modal.rows });
  ok(modal.hrefs.filter((h) => h.startsWith('customers.html?c=')).length === 2
    && modal.hrefs.filter((h) => h.startsWith('invoices.html?o=')).length === 1, 'كل صف بيفتح المستند بتاعه', modal.hrefs);
  ok(modal.texts.some((x) => x.includes('150')) && modal.texts.some((x) => x.includes('1002')) && modal.texts.some((x) => x.includes('-50')),
    'الصفوف فيها النسبة والرقم والإجمالي', modal.texts);

  await p.evaluate(() => { const b = document.getElementById('dataWarnClose'); if (b) b.click(); }); await sleep(200);
  const closed = await p.evaluate(() => { const m = document.getElementById('dataWarnModal'); return !m || getComputedStyle(m).display === 'none'; });
  ok(closed, 'الإغلاق بيرجّع الصفحة زي ما كانت', closed);

  // اللينك المباشر للفاتورة بيفتح بنودها فعلاً
  await p.goto(BASE + '/invoices.html?o=o2', { waitUntil: 'domcontentloaded' }); await sleep(1800);
  const deep = await p.evaluate(() => ({
    open: !!document.querySelector('#itemsModalOverlay.open'),
    title: (document.getElementById('itemsModalTitle') || {}).textContent || '',
  }));
  ok(deep.open && /1002/.test(deep.title), 'لينك الفاتورة بيفتح بنودها', deep);

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  const after = await p.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
  ok(before === after, 'التشخيص ما كتبش ولا غيّر أي حاجة في التخزين', { same: before === after });
  ok(errs.length === 0, 'صفر أخطاء JS في الصفحة', errs.slice(0, 2));

  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
