// سكرين شوت من الموقع اللايف: فلتر التجارة 3 من 51 على ملف ديسمبر الحقيقي.
const fs = require('fs');
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);
const BASE = 'https://eslammehana13-star.github.io/erp27';

(async () => {
  const hist = JSON.parse(fs.readFileSync('/downloads/history-2025-26-208a4e1d.json', 'utf8'));
  const codes = Object.keys(hist.dealers || {});
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1250 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto(BASE + '/prices.html'); await sleep(1500);
  await p.evaluate((codes) => {
    localStorage.clear();
    const skus = ['BGS412234', 'BCS711XXL', 'BGL38GOLD', 'BGS21WPOW', 'BGD420HYG', 'MAG471BO', 'MUM58258', 'PPM94640', 'TAT4M223', 'TPE40307', 'BGS412000'];
    const promos = skus.map((sku, i) => ({ id: 'p' + i, sku, rrp: 0, promo: 1000 + i * 100, from: '2026-12-01', to: '2026-12-31', label: 'عرض ديسمبر' }));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: codes, promos }));
  }, codes);
  await p.reload(); await sleep(1500);
  await (await p.$('#files')).uploadFile('/downloads/file-b69304e9.xlsx'); await sleep(3500);
  await p.evaluate(() => document.querySelector('#btnApply').click()); await sleep(2500);

  await p.goto(BASE + '/promos.html'); await sleep(1800);
  await p.evaluate(() => { document.querySelector('[data-tab="t_promo"]').click(); const i = document.querySelector('#prMonth'); i.value = '2026-12'; i.dispatchEvent(new Event('change')); });
  await sleep(400);
  await (await p.$('#prFile')).uploadFile('/downloads/file-eb4101fb.xlsx');
  await sleep(4000);
  const st = await p.evaluate(() => {
    const line = [...document.querySelectorAll('#prOut p.muted')].map((x) => x.innerText.replace(/\s+/g, ' ')).find((t) => /تاجر ظاهرين|بيعرض كل التجار/.test(t)) || '';
    return { line, rows: document.querySelectorAll('#prOut > table tbody tr[data-i]').length, kpis: [...document.querySelectorAll('#prOut .kpi')].map((k) => k.querySelector('.label').innerText + '=' + k.querySelector('.value').innerText).join(' | ') };
  });
  say('LIVE_STATE', JSON.stringify(st, null, 1));
  await p.evaluate(() => { document.querySelector('#prOut > table tbody tr[data-i]').click(); });
  await sleep(600);
  await p.screenshot({ path: '/tmp/t/pr-live.png' });
  await b.close();
})();
