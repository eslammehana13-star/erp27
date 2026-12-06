// كشف الحساب والتقادم بيمشوا على نقطة البداية الجديدة (رصيد البداية المتاريخ)، مش على رصيد الكارت القديم.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1200 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto('http://localhost:8801/customers.html'); await sleep(700);
  await p.evaluate(() => {
    localStorage.clear();
    const base = { createdAt: '2025-01-01T00:00:00Z', openingBalance: 999999, openingBalanceDate: '2025-01-01', payType: 'credit', category: 'عام' };
    localStorage.setItem('erp_customers', JSON.stringify([{ ...base, id: 'cA', name: 'Asma Group', code: '8200100030' }]));
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      { id: 'o1', customerId: 'cA', total: 1000, date: '2026-11-15', items: [] },
      { id: 'o2', customerId: 'cA', total: 3000, date: '2026-12-02', items: [] },
    ]));
    localStorage.setItem('erp_balance_entries', JSON.stringify([
      { id: 'b1', customerId: 'cA', amount: 12000, date: '2026-11-30', source: 'manual', note: 'الساب', createdAt: '2026-12-06T10:00:00Z' },
    ]));
  });
  await p.reload(); await sleep(1200);
  say('CUST_ROW', await p.evaluate(() => { const tr = document.querySelector('#custBody tr'); return tr ? [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ') : null; }));
  await p.evaluate(() => document.querySelector('[data-stmt]').click());
  await sleep(1500);
  const st = await p.evaluate(() => {
    const s = document.querySelector('#stPrevSum');
    const body = document.querySelector('#stPrevBody');
    return { sum: s ? s.innerText.replace(/\s+/g, ' ').trim() : null, firstRow: body ? (body.querySelector('tr') || {}).innerText : null };
  });
  say('STATEMENT', JSON.stringify(st));
  const calc = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=fu9');
    return { balance: m.getCustomerBalance('cA'), asOf_2026_12_01: m.getCustomerBalanceAsOf('cA', '2026-12-01'), opening: m.openingAmountOf(m.getAll(m.STORAGE_KEYS.CUSTOMERS)[0]) };
  });
  say('CALC', JSON.stringify(calc));
  await p.screenshot({ path: '/tmp/t/bal-cust.png' });
  await b.close();
})();
