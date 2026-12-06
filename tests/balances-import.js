// استيراد أرصدة بلصق السطور + سكرين شوت للصفحة
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1400 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { say('ALERT', d.message()); await d.accept(); });

  await p.goto('http://localhost:8801/balances.html'); await sleep(700);
  await p.evaluate(() => {
    localStorage.clear();
    const base = { createdAt: '2025-01-01T00:00:00Z', openingBalance: 0, openingBalanceDate: null, payType: 'credit', category: 'عام' };
    localStorage.setItem('erp_customers', JSON.stringify([
      { ...base, id: 'cA', name: 'Asma Group', code: '8200100030' },
      { ...base, id: 'cB', name: 'Adel Hassan', code: '8200100018' },
      { ...base, id: 'cC', name: 'Afrash Beitak', code: '8200100629' },
    ]));
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      { id: 'o1', customerId: 'cA', total: 1000, date: '2026-11-15', items: [] },
      { id: 'o2', customerId: 'cA', total: 3000, date: '2026-12-02', items: [] },
      { id: 'o3', customerId: 'cB', total: 2000, date: '2026-12-01', items: [] },
    ]));
    localStorage.setItem('erp_balance_entries', JSON.stringify([
      { id: 'b1', customerId: 'cA', amount: 10000, date: '2026-11-30', source: 'manual', note: 'كشف الساب', createdAt: '2026-12-06T10:00:00Z' },
      { id: 'b2', customerId: 'cA', amount: 12000, date: '2026-12-03', source: 'manual', note: 'تصحيح', createdAt: '2026-12-06T10:05:00Z' },
    ]));
  });
  await p.reload(); await sleep(1000);

  // لصق سطرين: B و C + سطر بكود مش موجود
  await p.evaluate(() => {
    document.querySelector('#bPaste').value = '8200100018\t250000\t2026-11-30\n8200100629\t90000\t30/11/2026\n999999\t1000\t2026-11-30';
    document.querySelector('#bPasteGo').click();
  });
  await sleep(900);
  say('IMPORT_OUT', await p.evaluate(() => document.querySelector('#bImportOut').innerText.replace(/\s+/g, ' ').trim()));
  say('ROWS', await p.evaluate(() => [...document.querySelectorAll('#bTable tbody tr')].map((r) => [...r.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | '))));
  say('KPI', await p.evaluate(() => [...document.querySelectorAll('#bKpis .kpi')].map((k) => k.querySelector('.label').innerText + '=' + k.querySelector('.value').innerText).join(' | ')));
  await p.screenshot({ path: '/tmp/t/bal-1.png' });
  // افتح السجل
  await p.evaluate(() => { document.querySelectorAll('#bTable .b-hist')[1].click(); });
  await sleep(400);
  await p.screenshot({ path: '/tmp/t/bal-2.png' });
  await b.close();
})();
