// تصفية التجارة على صفحة مراجعة البرومو: لازم نفس فلتر تقرير البرومو (23 كود) — والهيدر يعد اللي ظاهر فعلاً.
const fs = require('fs');
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const hist = JSON.parse(fs.readFileSync('/downloads/history-2025-26-208a4e1d.json', 'utf8'));
  const codes = Object.keys(hist.dealers || {});
  say('TRADE_CODES', codes.length);

  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1400 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto('http://localhost:8801/prices.html'); await sleep(700);
  await p.evaluate((codes) => {
    localStorage.clear();
    const skus = ['BGS412234', 'BCS711XXL', 'BGL38GOLD', 'BGS21WPOW', 'BGD420HYG', 'MAG471BO', 'MUM58258', 'PPM94640', 'TAT4M223', 'TPE40307', 'BGS412000', 'BCS711XXL'];
    const promos = [...new Set(skus)].map((sku, i) => ({ id: 'p' + i, sku, rrp: 0, promo: 1000 + i * 100, from: '2026-12-01', to: '2026-12-31', label: 'عرض ديسمبر' }));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: codes, promos }));
  }, codes);
  await p.reload(); await sleep(700);
  await (await p.$('#files')).uploadFile('/downloads/file-b69304e9.xlsx'); await sleep(3000);
  say('PL_PREVIEW_HAS_DATE_WARN', await p.evaluate(() => /أقدم|حد الحماية/.test(document.querySelector('#preview').innerText)));
  await p.evaluate(() => document.querySelector('#btnApply').click()); await sleep(2000);

  await p.goto('http://localhost:8801/promos.html'); await sleep(800);
  await p.evaluate(() => { document.querySelector('[data-tab="t_promo"]').click(); const i = document.querySelector('#prMonth'); i.value = '2026-12'; i.dispatchEvent(new Event('change')); });
  await sleep(300);
  await (await p.$('#prFile')).uploadFile('/downloads/file-eb4101fb.xlsx');
  await sleep(3500);

  const state = () => p.evaluate(() => {
    const line = [...document.querySelectorAll('#prOut p.muted')].map((x) => x.innerText.replace(/\s+/g, ' ')).find((t) => /تاجر ظاهرين|بيعرض كل التجار/.test(t)) || '';
    const rows = [...document.querySelectorAll('#prOut > table tbody tr[data-i]')];
    const kpis = [...document.querySelectorAll('#prOut .kpi')].map((k) => k.querySelector('.label').innerText + '=' + k.querySelector('.value').innerText).join(' | ');
    return { line, rowCount: rows.length, firstRows: rows.slice(0, 4).map((r) => [...r.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ')), kpis, toggle: (document.querySelector('#prToggle') || {}).innerText || '' };
  });
  say('TRADE_ONLY', JSON.stringify(await state(), null, 1));
  await p.screenshot({ path: '/tmp/t/pr-review-trade.png' });

  await p.evaluate(() => { const t = document.querySelector('#prToggle'); if (t) t.click(); });
  await sleep(600);
  say('SHOW_ALL', JSON.stringify(await state(), null, 1));
  await b.close();
})();
