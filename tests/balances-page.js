// أرصدة البداية: صفوف متاريخة لكل تاجر، آخر صف هو نقطة البداية، المبيعات بعد تاريخه، والتاجر التاني ما بيتأثرش.
// التشغيل: سيرفر محلي على 8801 من جذر المشروع ثم node tests/balances-page.js
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1300 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  await p.goto('http://localhost:8801/balances.html'); await sleep(800);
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
      { id: 'o3', customerId: 'cA', total: 2000, date: '2026-12-05', items: [] },
      { id: 'o4', customerId: 'cB', total: 2000, date: '2026-12-01', items: [] },
    ]));
  });
  await p.reload(); await sleep(1000);

  const kpi = () => p.evaluate(() => [...document.querySelectorAll('#bKpis .kpi')].map((k) => k.querySelector('.label').innerText + '=' + k.querySelector('.value').innerText).join(' | '));
  const row = (code) => p.evaluate((cd) => {
    const tr = [...document.querySelectorAll('#bTable tbody tr')].find((r) => [...r.children].some((td) => td.innerText.trim() === cd));
    return tr ? [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ') : null;
  }, code);

  say('KPI_ZERO_ROWS', await kpi());
  say('ROW_A_NO_ENTRY', await row('8200100030'));
  say('ROW_B_NO_ENTRY', await row('8200100018'));

  // ---------- صف رصيد أول لـ A بتاريخ 30-11 ----------
  const add = async (id, amount, date, note) => {
    await p.select('#bDealer', id);
    await p.evaluate((a, d, n) => { document.querySelector('#bAmount').value = a; document.querySelector('#bDate').value = d; document.querySelector('#bNote').value = n || ''; }, String(amount), date, note || '');
    await p.evaluate(() => document.querySelector('#bSave').click());
    await sleep(700);
    return p.evaluate(() => document.querySelector('#bResult').innerText.replace(/\s+/g, ' ').trim());
  };
  say('ADD1_RESULT', await add('cA', 10000, '2026-11-30', 'كشف الساب'));
  say('ROW_A_AFTER_1', await row('8200100030'));
  say('KPI_AFTER_1', await kpi());

  // ---------- صف تاني لـ A بتاريخ 03-12 (بيتغلب على الأول) ----------
  say('ADD2_RESULT', await add('cA', 12000, '2026-12-03', 'تصحيح'));
  say('ROW_A_AFTER_2', await row('8200100030'));
  say('ROW_B_STILL', await row('8200100018'));

  // ---------- السجل ----------
  await p.evaluate(() => { const a = [...document.querySelectorAll('#bTable .b-hist')][0]; a.click(); });
  await sleep(500);
  const hist = await p.evaluate(() => {
    const tr = document.querySelector('#bTable tbody tr.hist');
    return tr ? [...tr.querySelectorAll('tbody tr')].map((r) => [...r.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ')) : null;
  });
  say('HISTORY_A', JSON.stringify(hist, null, 1));
  say('STORED_ENTRIES', JSON.stringify(await p.evaluate(() => JSON.parse(localStorage.getItem('erp_balance_entries') || '[]').map((e) => ({ c: e.customerId, amount: e.amount, date: e.date, source: e.source, note: e.note })))));

  // ---------- الحساب من طبقة البيانات ----------
  const calc = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=fu9');
    return { A: m.getCustomerBalance('cA'), B: m.getCustomerBalance('cB') };
  });
  say('BALANCES', JSON.stringify(calc));

  // ---------- صفحة العملاء بتوري تاريخ الرصيد والمبيعات بعده ----------
  await p.goto('http://localhost:8801/customers.html'); await sleep(1200);
  const custRow = await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#custBody tr')].find((r) => /Asma Group/.test(r.innerText));
    return tr ? [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ') : null;
  });
  say('CUSTOMERS_ROW_A', custRow);

  await p.screenshot({ path: '/tmp/t/bal-page.png' });
  await b.close();
})();
