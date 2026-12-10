// صفحة واحدة = نسخة واحدة من erp-data-layer.js: مفيش تحميل مزدوج بمشيئة نسختين.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => { try { await d.accept(); } catch (e) {} });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });

  for (const page of ['invoices.html', 'checks.html', 'index.html', 'manager.html']) {
    await p.goto(BASE + '/' + page, { waitUntil: 'domcontentloaded' }); await sleep(2500);
    const r = await p.evaluate(() => {
      const urls = performance.getEntriesByType('resource')
        .map((e) => e.name)
        .filter((n) => /erp-data-layer\.js/.test(n));
      const distinct = [...new Set(urls)];
      const versions = [...new Set(distinct.map((u) => (u.match(/[?&]v=([^&]+)/) || [])[1] || '(بدون)'))];
      return { distinct, versions, installs: window.__tabSyncInstalls || 0 };
    });
    ok(r.distinct.length === 1 && r.versions.length === 1, `${page}: نسخة واحدة بس من erp-data-layer.js`, r);
    ok(r.installs <= 1, `${page}: المزامنة اتركّبت مرة واحدة (${r.installs})`, r.installs);
  }
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 3));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
