// الحد الائتماني: المتاح = الحد − الرصيد، وأحمر لما يعدّي الحد أو يفضل أقل من 20%.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOT = process.env.SHOT || '/tmp/t/credit-limit.png';

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1200 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/customers.html'); await sleep(800);
  await p.evaluate(() => {
    localStorage.clear();
    const base = { createdAt: '2025-01-01T00:00:00Z', openingBalance: 0, payType: 'credit', category: 'عام' };
    localStorage.setItem('erp_customers', JSON.stringify([
      { ...base, id: 'cA', name: 'قريب من الحد', code: 'A1', creditLimit: 100000 },
      { ...base, id: 'cB', name: 'متعدي الحد', code: 'B1', creditLimit: 50000 },
      { ...base, id: 'cC', name: 'مرتاح', code: 'C1', creditLimit: 200000 },
      { ...base, id: 'cD', name: 'كاش', code: 'D1', creditLimit: 70000, payType: 'cash' },
    ]));
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      { id: 'o1', customerId: 'cA', total: 95000, date: '2026-12-01', items: [] },
      { id: 'o2', customerId: 'cB', total: 60000, date: '2026-12-01', items: [] },
      { id: 'o3', customerId: 'cC', total: 20000, date: '2026-12-01', items: [] },
    ]));
  });
  await p.reload(); await sleep(1500);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#custBody tr')].map((tr) => {
    const td = tr.children[6];
    const sub = td ? [...td.querySelectorAll('div')].map((d) => d.innerText.replace(/\s+/g, ' ').trim() + ' [' + (d.style.color || '') + ']') : [];
    return { name: tr.children[0].innerText.split('\n')[0], balance: td ? td.innerText.split('\n')[0].trim() : '', subs: sub };
  }));
  say('ROWS', JSON.stringify(rows, null, 1));
  await p.screenshot({ path: SHOT });
  await b.close();
})();
