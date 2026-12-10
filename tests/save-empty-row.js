// بعد حفظ فاتورة: البنود بتتفضّى، ولازم يفضل سطر واحد فاضي جاهز (مش جدول فاضي خالص).
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => { await d.accept(); });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1800);

  const rowVals = () => p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')]
    .map((r) => [...r.querySelectorAll('select,input')].map((x) => String(x.value)).join('/')));
  const initial = await rowVals();
  ok(initial.length === 1, 'قبل أي حفظ: سطر واحد جاهز', initial);

  await p.evaluate(() => {
    const sel = document.getElementById('s_customer');
    sel.value = 'c1'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('bulkPaste').value = 'P1 3';
    document.getElementById('btnBulkImport').click();
  });
  await sleep(400);
  await p.evaluate(() => { const btn = document.querySelector('button[type="submit"]'); if (btn) btn.click(); });
  await sleep(1500);

  const after = await rowVals();
  const orders = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const list = m.getAll(m.STORAGE_KEYS.SALES_ORDERS);
    return { count: list.length, total: list[0] ? list[0].total : null, qty: list[0] ? list[0].items.reduce((s, i) => s + i.qty, 0) : null };
  });
  ok(after.length === 1, 'بعد الحفظ: سطر واحد فاضي جاهز (مش جدول فاضي)', { rows: after.length, values: after });
  ok(JSON.stringify(after) === JSON.stringify(initial), 'السطر الجديد زي سطر البداية بالظبط', { initial, after });
  // السطر الجاهز كان فيه قطعة واحدة + 3 من الاستيراد = 4 قطع × 100 = 400
  ok(orders.count === 1 && orders.total === 400 && orders.qty === 4, 'الفاتورة اتسجلت صح (4 قطع × 100 = 400)', orders);
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 2));

  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
