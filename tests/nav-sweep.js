// كل صفحة في البرنامج لازم يبقى فيها قايمة تنقل (nav) وطريق رجوع للرئيسية.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOTS = process.env.SHOTS || '';
let fails = 0;
const ok = (c, label, extra) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };

const PAGES = [
  'index.html', 'invoices.html', 'customers.html', 'balances.html', 'visit.html', 'followups.html',
  'sap-accounts.html', 'dealer-stock.html', 'inventory.html', 'checks.html', 'promos.html', 'prices.html',
  'history.html', 'sap-orders.html', 'statement.html', 'sellout.html', 'backup.html',
  'analysis.html', 'price-protection.html', 'targets.html', 'dealer-targets.html', 'present.html',
  'analytics.html', 'manager.html', 'supply.html', 'dealer360.html',
  'slow-models.html',
];

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1000 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });

  for (const page of PAGES) {
    await p.goto(BASE + '/' + page, { waitUntil: 'domcontentloaded' }); await sleep(900);
    const info = await p.evaluate(() => {
      const nav = document.querySelector('nav');
      const links = nav ? [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href')) : [];
      const home = nav ? nav.querySelector('a[href="index.html"]') : null;
      return { hasNav: !!nav, count: links.length, home: !!home };
    });
    ok(info.hasNav && info.count > 5 && info.home, `${page}: قايمة تنقل (${info.count} لينك) وطريق رجوع`, info);
    if (info.home) {
      await p.evaluate(() => { document.querySelector('nav a[href="index.html"]').click(); });
      await sleep(900);
      const here = await p.evaluate(() => location.pathname.split('/').pop());
      ok(here === 'index.html', `${page}: زرار الرئيسية بيرجّع فعلاً`, here);
    }
  }

  if (SHOTS) {
    for (const page of ['sap-accounts.html', 'sap-orders.html', 'history.html', 'statement.html', 'present.html']) {
      await p.goto(BASE + '/' + page, { waitUntil: 'domcontentloaded' }); await sleep(1100);
      await p.screenshot({ path: `${SHOTS}/${page.replace('.html', '.png')}` });
    }
  }
  await b.close();
  console.log(fails ? 'FAILURES: ' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
