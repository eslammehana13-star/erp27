// إصلاحات مراجعة حماصة: حارس القايمة الأقدم، وسم النسبة المستنتجة، ومصدر التوقع في التصدير.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1300 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  const client = await p.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl3' });

  // ---------- ١) حارس القايمة الأقدم ----------
  await p.goto('http://localhost:8801/prices.html'); await sleep(700);
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await sleep(700);
  await (await p.$('#files')).uploadFile('/downloads/file-b69304e9.xlsx'); await sleep(3000);
  await p.evaluate(() => document.querySelector('#btnApply').click()); await sleep(2000);
  const guard = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=fu10');
    const out = {};
    try { m.applyPriceList([{ model: 'BGS412234', price: 1234 }], { listDate: '2026-10-01', source: 'test' }); out.older = 'NOT BLOCKED'; }
    catch (e) { out.older = e.message; }
    try { m.applyPriceList([{ model: 'BGS412234', price: 1234 }], { listDate: '2027-01-01', source: 'test' }); out.newer = 'applied'; }
    catch (e) { out.newer = 'BLOCKED: ' + e.message; }
    return out;
  });
  say('DATE_GUARD', JSON.stringify(guard, null, 1));

  // ---------- ٢) وسم النسبة المستنتجة ----------
  await p.goto('http://localhost:8801/sap-orders.html'); await sleep(700);
  await (await p.$('#file')).uploadFile('/downloads/file-eb4101fb.xlsx'); await sleep(3000);
  const sapTxt = await p.evaluate(() => { const c = [...document.querySelectorAll('#out .card')].find((x) => /الخصم المستنتج/.test(x.innerText)); return c ? c.innerText.replace(/\s+/g, ' ').slice(0, 260) : null; });
  say('SAP_LABEL_HAS_TAG', /مستنتجة — ممكن تكون برومو مش خصم/.test(sapTxt || ''));
  say('SAP_TEXT', sapTxt);

  // ---------- ٣) مصدر التوقع في التصدير ----------
  await p.goto('http://localhost:8801/history.html'); await sleep(700);
  await p.evaluate(() => {
    localStorage.clear();
    const dm = {};
    for (let m = 1; m <= 12; m++) dm['A|2025-' + String(m).padStart(2, '0')] = [10, 1000];
    for (let m = 1; m <= 11; m++) dm['A|2026-' + String(m).padStart(2, '0')] = [10, 1500];
    dm['A|2026-12'] = [3, 300];
    dm['D|2026-09'] = [4, 400];
    const months = [...new Set(Object.keys(dm).map((k) => k.split('|')[1]))].sort();
    localStorage.setItem('erp_settings', JSON.stringify({ erp_sales_history: { source: 'fixture', range: ['2025-01-01', '2026-12-06'], months, dealers: { A: 'Alpha', D: 'Delta' }, dealerMonth: dm, modelMonth: {}, dealerModelMonth: {}, importedAt: '2026-12-06T00:00:00Z', counts: {} } }));
  });
  await p.reload(); await sleep(1200);
  await p.evaluate(() => { document.querySelector('[data-htab="hFcPanel"]').click(); const i = document.querySelector('#fMonth'); i.value = '2027-01'; i.dispatchEvent(new Event('change')); });
  await sleep(400);
  await p.evaluate(() => document.querySelector('#fDl').click());
  await sleep(2500);
  await b.close();
})();
