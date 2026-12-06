const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1200 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto('http://localhost:8801/history.html'); await sleep(600);
  await p.evaluate(() => {
    localStorage.clear();
    const dm = {};
    // A: full data 2025 + 2026 (Jan..Nov 1000 each), Dec 2026 partial 300
    for (let m = 1; m <= 12; m++) dm['A|2025-' + String(m).padStart(2, '0')] = [10, 1000];
    for (let m = 1; m <= 11; m++) dm['A|2026-' + String(m).padStart(2, '0')] = [10, 1500];
    dm['A|2026-12'] = [3, 300];
    // B: only Dec 2026 (new), C: only 2025
    dm['B|2026-12'] = [1, 500];
    dm['C|2025-05'] = [2, 200];
    const months = [...new Set(Object.keys(dm).map((k) => k.split('|')[1]))].sort();
    const payload = { source: 'fixture', range: ['2025-01-01', '2026-12-06'], months, dealers: { A: 'Alpha', B: 'Beta', C: 'Gamma' }, dealerMonth: dm, modelMonth: {}, dealerModelMonth: {}, importedAt: '2026-12-06T00:00:00Z', counts: {} };
    localStorage.setItem('erp_settings', JSON.stringify({ erp_sales_history: payload }));
  });
  await p.reload(); await sleep(1200);
  const cmp = await p.evaluate(() => document.querySelector('#hCmp').innerText.replace(/\s+/g, ' '));
  console.log('CMP:', cmp.slice(0, 700));
  const fRows = await p.evaluate(() => [...document.querySelectorAll('#fOut tbody tr')].map((tr) => [...tr.children].map((td) => (td.querySelector('input') ? 'in:' + td.querySelector('input').placeholder : td.innerText.trim())).join(' | ')));
  console.log('F_ROWS:', fRows);
  console.log('F_NOTE:', await p.evaluate(() => document.querySelector('#fNote').innerText));
  await b.close();
})();
