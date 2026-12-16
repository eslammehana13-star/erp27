// كل عنصر في القايمة لازم أيقونة SVG حقيقية — مفيش مربع فاضي ولا إيموجي معتمد على خط الجهاز.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOTS = process.env.SHOTS || '';
let fails = 0;
const ok = (c, label, extra) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };
const PAGES = ['index.html', 'customers.html', 'checks.html', 'sap-accounts.html', 'sap-orders.html', 'history.html',
  'statement.html', 'present.html', 'inventory.html', 'prices.html', 'targets.html', 'targets-month.html', 'sellout.html'];

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 2 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });

  for (const page of PAGES) {
    await p.goto(BASE + '/' + page, { waitUntil: 'domcontentloaded' }); await sleep(900);
    const r = await p.evaluate(() => {
      const links = [...document.querySelectorAll('nav > a')];
      const rows = links.map((a) => {
        const ic = a.querySelector('.nav-icon');
        const svg = ic ? ic.querySelector('svg') : null;
        const box = svg ? svg.getBoundingClientRect() : null;
        return { href: a.getAttribute('href'), hasSvg: !!svg, glyphText: ic ? ic.textContent.trim() : '(no icon)', w: box ? Math.round(box.width) : 0, h: box ? Math.round(box.height) : 0 };
      });
      const tools = [...document.querySelectorAll('.nav-tool .tool-icon')].map((x) => {
        const svg = x.querySelector('svg');
        return { hasSvg: !!svg, glyph: x.textContent.trim(), w: svg ? Math.round(svg.getBoundingClientRect().width) : 0 };
      });
      return { count: rows.length, bad: rows.filter((x) => !x.hasSvg || x.glyphText || x.w < 10 || x.h < 10), tools, toolsBad: tools.filter((t) => !t.hasSvg || t.glyph || t.w < 8) };
    });
    ok(r.count >= 15 && r.bad.length === 0, `${page}: ${r.count} عنصر قايمة كلهم أيقونات SVG`, r.bad);
    ok(r.toolsBad.length === 0, `${page}: أيقونات أدوات القايمة (${r.tools.length}) SVG`, r.toolsBad);
  }

  if (SHOTS) {
    for (const page of ['index.html', 'customers.html', 'sap-accounts.html']) {
      await p.goto(BASE + '/' + page, { waitUntil: 'domcontentloaded' }); await sleep(1200);
      await p.screenshot({ path: `${SHOTS}/icons-${page.replace('.html', '')}.png` });
    }
    await p.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
    await p.evaluate(() => document.querySelector('.nav-collapse-btn').click()); await sleep(500);
    await p.screenshot({ path: `${SHOTS}/icons-collapsed.png` });
  }
  await b.close();
  console.log(fails ? 'FAILURES: ' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
