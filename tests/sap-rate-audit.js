// مطابقة الساب: جدول الخصم المستنتج بيوري الثقة وعدد السطور المحسوبة، وكليك «استخدم النسبة» بيتسجل في سجل التغييرات.
// التشغيل: سيرفر محلي على 8801 من جذر المشروع ثم node tests/sap-rate-audit.js
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 1400 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  await p.goto('http://localhost:8801/prices.html'); await sleep(700);
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await sleep(800);
  await (await p.$('#files')).uploadFile('/downloads/file-b69304e9.xlsx');
  await sleep(3000);
  await p.evaluate(() => document.querySelector('#btnApply').click()); await sleep(2000);
  if (await p.$('#btnApplyDisc')) { await p.evaluate(() => document.querySelector('#btnApplyDisc').click()); await sleep(2000); }
  say('DISC_ALERT', (dialogs[dialogs.length - 1] || '').replace(/\n/g, ' / ').slice(0, 160));
  say('PRICE_MODELS', await p.evaluate(() => { const h = JSON.parse(localStorage.getItem('erp_settings')).erp_price_history; return h && h.models ? Object.keys(h.models).length : 0; }));

  // عميلين في البرنامج بأكواد الساب، بنسبة خصم مختلفة عن المستنتجة
  await p.evaluate(() => {
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', code: '8200100030', name: 'Asma Group For Import & Export', discountRate: 5, payType: 'credit' },
      { id: 'c2', code: '8200100018', name: 'Adel Hassan Mohamed ghazawy', discountRate: 12, payType: 'credit' },
    ]));
  });

  await p.goto('http://localhost:8801/sap-orders.html'); await sleep(700);
  await (await p.$('#file')).uploadFile('/downloads/file-eb4101fb.xlsx');
  await sleep(3500);
  const rates = await p.evaluate(() => {
    const card = [...document.querySelectorAll('#out .card')].find((c) => /الخصم المستنتج/.test(c.innerText));
    if (!card) return { found: false };
    return {
      found: true,
      head: [...card.querySelectorAll('thead th')].map((t) => t.innerText.trim()),
      rows: [...card.querySelectorAll('tbody tr')].slice(0, 4).map((tr) => [...tr.children].map((td) => td.innerText.trim())),
      buttons: card.querySelectorAll('.use-rate').length,
    };
  });
  say('RATES', JSON.stringify(rates, null, 1));
  if (rates.buttons) {
    await p.evaluate(() => { const card = [...document.querySelectorAll('#out .card')].find((c) => /الخصم المستنتج/.test(c.innerText)); card.querySelector('.use-rate').click(); });
    await sleep(1000);
    say('CLICK_ALERT', (dialogs[dialogs.length - 1] || '').replace(/\n/g, ' / ').slice(0, 200));
    say('AUDIT_LAST', JSON.stringify(await p.evaluate(() => { const a = JSON.parse(localStorage.getItem('erp_audit_log') || '[]'); const l = a[a.length - 1]; return l ? { action: l.action, details: l.details } : null; })));
    say('CUSTOMER_NOW', JSON.stringify(await p.evaluate(() => JSON.parse(localStorage.getItem('erp_customers')).map((c) => c.code + '=' + c.discountRate + '%'))));
  }
  await p.screenshot({ path: '/tmp/t/r2-sap-rates.png' });
  await b.close();
})();
