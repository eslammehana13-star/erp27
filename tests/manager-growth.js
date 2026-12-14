// manager.html: النمو كائن {pct,label} مش رقم — لازم النسبة تظهر والعائلة تتحسب «نازلة».
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1000 });
  p.on('dialog', async (d) => { try { await d.accept(); } catch (e) {} });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أ', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  const seeded = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const mk = (day, price) => {
      const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: price }], date: day });
      m.updateOrderItemStatus(o.id, 0, 'delivered', day);
    };
    mk('2025-06-01', 76930);
    mk('2026-06-01', 38509);
    return true;
  });
  await p.goto(BASE + '/manager.html', { waitUntil: 'domcontentloaded' }); await sleep(3000);
  const r = await p.evaluate(() => {
    const famRows = [...document.querySelectorAll('#famsWrap tbody tr')];
    const first = famRows[0];
    const cells = first ? [...first.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()) : [];
    const tile = [...document.querySelectorAll('.li')].find((x) => /عائلات نازلة/.test(x.innerText));
    const dealersTxt = (document.getElementById('dealersWrap') || {}).innerText || '';
    const prodRows = [...document.querySelectorAll('#famBody tbody tr, #famBody tr')].map((x) => x.innerText.replace(/\s+/g, ' '));
    return {
      famCount: famRows.length, cls: first ? first.className : '', cells,
      tile: tile ? tile.innerText.replace(/\s+/g, ' ').trim() : '', dealersTxt: dealersTxt.replace(/\s+/g, ' ').slice(0, 120),
      tabFam: prodRows.slice(0, 2),
    };
  });
  ok(r.famCount >= 1, 'العائلة ظاهرة في تبويب العائلات', r);
  const growthCell = r.cells.find((c) => /%/.test(c)) || '';
  ok(growthCell !== '' && !/^—$/.test(growthCell), 'عمود النمو بيوري نسبة مش «—»', r.cells);
  ok(/weak/.test(r.cls), 'العائلة النازلة واخدة كلاس weak', r.cls);
  ok(!/مفيش تاجر محتاج تدخّل/.test(r.dealersTxt), 'قائمة التجار فيها تاجر محتاج تدخّل (مش فاضية)', r.dealersTxt);
  ok(/عائلات نازلة عن السنة اللي فاتت\s*1/.test(r.tile), 'الكارت السريع: عائلة واحدة نازلة', r.tile);
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 3));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
