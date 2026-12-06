// التصفير والتراجع بيتعاملوا صح مع أرصدة البداية المتاريخة (مش بيبقوا صامتين).
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1000 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto('http://localhost:8801/balances.html'); await sleep(700);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'cA', name: 'Asma', code: '8200100030', createdAt: '2025-01-01T00:00:00Z', openingBalance: 0, openingBalanceDate: null, payType: 'credit' },
      { id: 'cB', name: 'Adel', code: '8200100018', createdAt: '2025-01-01T00:00:00Z', openingBalance: 5000, openingBalanceDate: '2025-01-01', payType: 'credit' },
    ]));
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      { id: 'o1', customerId: 'cA', total: 3000, date: '2026-12-02', items: [] },
    ]));
    localStorage.setItem('erp_balance_entries', JSON.stringify([
      { id: 'b1', customerId: 'cA', amount: 12000, date: '2026-11-30', source: 'manual', note: 'الساب', createdAt: '2026-12-06T10:00:00Z' },
    ]));
  });
  await p.reload(); await sleep(900);
  const r = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=fu9');
    const before = { A: m.getCustomerBalance('cA'), B: m.getCustomerBalance('cB') };
    const zero = m.zeroCustomerBalances();
    const after = { A: m.getCustomerBalance('cA'), B: m.getCustomerBalance('cB') };
    const undo = m.undoCustomerZero();
    const back = { A: m.getCustomerBalance('cA'), B: m.getCustomerBalance('cB') };
    const entries = JSON.parse(localStorage.getItem('erp_balance_entries') || '[]').map((e) => e.customerId + ' ' + e.amount + ' ' + e.date + ' ' + e.note);
    return { before, zero, after, undo, back, entries };
  });
  say('RESULT', JSON.stringify(r, null, 1));
  await b.close();
})();
