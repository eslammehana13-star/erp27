// تقرير البرومو: مصدر السعر لكل موديل، أسماء شيتات مضمونة، وزرار «اعرض الباقي» مش بيغيّر الإجماليات ولا اللي بيتنزّل.
// التشغيل: سيرفر محلي على 8801 من جذر المشروع ثم node tests/promo-report-2.js
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1400 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { say('ALERT', d.message().replace(/\n/g, ' / ')); await d.accept(); });
  const client = await p.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl' });

  await p.goto('http://localhost:8801/promos.html'); await sleep(800);
  const inp = await p.$('#prFile');
  await inp.uploadFile('/downloads/file-eb4101fb.xlsx');
  await sleep(2500);

  let picked = '';
  for (const ym of ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08']) {
    await p.evaluate((v) => { const i = document.querySelector('#prMonth'); i.value = v; i.dispatchEvent(new Event('change')); }, ym);
    await sleep(500);
    const n = await p.evaluate(() => document.querySelectorAll('#prOut tbody tr').length);
    if (n > 0) { picked = ym; break; }
  }
  say('MONTH', picked);
  const kpi = () => p.evaluate(() => [...document.querySelectorAll('#prOut .kpi')].map((k) => k.querySelector('.label').innerText + '=' + k.querySelector('.value').innerText).join(' | '));
  say('KPI_TRADE_ONLY', await kpi());
  const rowCount = await p.evaluate(() => document.querySelectorAll('#prOut tbody tr').length);
  say('ROWS_TRADE_ONLY', rowCount);
  const tg = await p.$('#prToggle');
  if (tg) { await tg.click(); await sleep(600); }
  say('KPI_SHOW_ALL', await kpi());
  say('ROWS_SHOW_ALL', await p.evaluate(() => document.querySelectorAll('#prOut tbody tr').length));
  await p.screenshot({ path: '/tmp/t/r2-promo.png' });

  await p.evaluate(() => document.querySelector('#prDl').click());
  await sleep(2500);
  await b.close();
})();
