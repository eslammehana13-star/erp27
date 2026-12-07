// صفحة التقارير: فلاتر (فترة/فاميلي/صنف/تاجر)، أساس المحقق، صف إجمالي، CSV، نطاق التجارة، صفر إيموجي
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  FAIL:', m); } };

const SEED = {
  products: [
    { sku: 'C1', name: 'بوتاجاز 60', family: 'بوتاجازات' },
    { sku: 'C2', name: 'بوتاجاز 90', family: 'بوتاجازات' },
    { sku: 'F1', name: 'ثلاجة 16 قدم', family: 'ثلاجات' },
  ],
  customers: [
    { code: 'D1', name: 'تاجر واحد', trade: true },
    { code: 'D2', name: 'تاجر اتنين', trade: true },
    { code: 'D3', name: 'تاجر تلاتة', trade: false },
  ],
  orders: [
    { c: 'D1', sku: 'C1', qty: 10, unitPrice: 1140, date: '2026-02-10' },
    { c: 'D2', sku: 'C2', qty: 4, unitPrice: 1140, date: '2026-11-05' },
    { c: 'D3', sku: 'F1', qty: 5, unitPrice: 2280, date: '2026-03-01' },
  ],
  returns: [{ c: 'D1', sku: 'C1', qty: 2, unitPrice: 1140, date: '2026-04-01' }],
};

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1100 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));

  await p.goto(BASE + '/reports.html', { waitUntil: 'networkidle2' });
  const seeded = await p.evaluate(async (seed) => {
    localStorage.clear();
    const prods = seed.products.map((x, i) => ({ id: 'p' + i, createdAt: new Date().toISOString(), name: x.name, sku: x.sku, unit: 'قطعة', reorderLevel: 0, basePrice: 0, offerPrice: null, category: 'MDA | ' + x.family, description: '' }));
    const bySku = new Map(prods.map((x) => [x.sku, x.id]));
    const custs = seed.customers.map((x, i) => ({ id: 'c' + i, createdAt: new Date().toISOString(), name: x.name, code: x.code, category: 'تجارة', openingBalance: 0, creditLimit: 0, phone: '', discountRate: 0, openingBalanceDate: null, payType: 'credit', checkDays: 0, changeLog: [] }));
    const byCode = new Map(custs.map((c) => [c.code, c.id]));
    const orders = seed.orders.map((o, i) => ({
      id: 'o' + i, createdAt: new Date().toISOString(), customerId: byCode.get(o.c), repId: null,
      items: [{ productId: bySku.get(o.sku), qty: o.qty, unitPrice: o.unitPrice, status: 'delivered', deliveredAt: o.date, listPriceAtSale: o.unitPrice }],
      subtotal: o.qty * o.unitPrice, cashDiscount: false, discountRate: 0, discountAmount: 0, total: o.qty * o.unitPrice,
      date: o.date, invoiceNo: '#' + (i + 1), orderNumber: null, sentByEmail: false, archived: false, status: 'delivered', deliveredAt: o.date,
    }));
    const orderIdOf = (c, sku) => { const idx = seed.orders.findIndex((o) => o.c === c && o.sku === sku); return idx < 0 ? null : 'o' + idx; };
    const returns = seed.returns.map((r, i) => ({ id: 'r' + i, createdAt: new Date().toISOString(), orderId: orderIdOf(r.c, r.sku), customerId: byCode.get(r.c), items: [{ productId: bySku.get(r.sku), qty: r.qty, unitPrice: r.unitPrice }], totalValue: r.qty * r.unitPrice, date: r.date }));
    localStorage.setItem('erp_products', JSON.stringify(prods));
    localStorage.setItem('erp_customers', JSON.stringify(custs));
    localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
    localStorage.setItem('erp_sales_returns', JSON.stringify(returns));
    const m = await import('./erp-data-layer.js?v=fu13');
    m.setTradeDealers(['D1', 'D2']);
    return true;
  }, SEED);
  ok(seeded === true, 'seeding failed');
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 500));

  const setF = async (o) => {
    await p.evaluate((o) => {
      const fire = (id, v) => { const el = document.getElementById(id); if (v !== undefined) { el.value = v; el.dispatchEvent(new Event('change')); } };
      if (o.from !== undefined) fire('fFrom', o.from);
      if (o.to !== undefined) fire('fTo', o.to);
      if (o.fam !== undefined) fire('fFam', o.fam);
      if (o.item !== undefined) fire('fItem', o.item);
      if (o.dealer !== undefined) fire('fDealer', o.dealer);
      if (o.scope) document.querySelector(`[data-scope="${o.scope}"]`).click();
      if (o.group) document.querySelector(`[data-group="${o.group}"]`).click();
    }, o);
    await new Promise((r) => setTimeout(r, 250));
  };
  const read = () => p.evaluate(() => {
    const rows = [...document.querySelectorAll('#out tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim()));
    const foot = document.querySelector('#out tfoot tr');
    const kpis = [...document.querySelectorAll('.kpi')].map((k) => [k.querySelector('.label').textContent, k.querySelector('.value').textContent]);
    return {
      rows, count: rows.length,
      foot: foot ? [...foot.children].map((td) => td.textContent.trim()) : null,
      kpis: Object.fromEntries(kpis),
      out: document.getElementById('out').textContent,
      title: document.getElementById('tblTitle').textContent,
      msg: document.getElementById('msg').textContent,
      basis: document.getElementById('basis').textContent,
    };
  });
  const sumQty = (r) => r.rows.reduce((s, x) => s + Number(String(x[3]).replace(/,/g, '')), 0);
  const sumNet = (r) => r.rows.reduce((s, x) => s + Number(String(x[4]).replace(/,/g, '')), 0);

  // 1) كل الفئات، كل التجار، من أول السنة: 10-2+4+5 = 17 قطعة، صافي 22000
  await setF({ from: '2026-01-01', to: '2026-12-31', fam: '', item: '', dealer: '', scope: 'all', group: 'dealer' });
  let r = await read();
  ok(sumQty(r) === 17, `total qty should be 17, got ${sumQty(r)}`);
  ok(Math.abs(sumNet(r) - 22000) < 0.5, `total net should be 22000, got ${sumNet(r)}`);
  ok(r.count === 3, `three dealers should appear, got ${r.count}`);
  ok(r.foot && r.foot[1] === '17', `footer qty row should be 17, got ${JSON.stringify(r.foot)}`);
  ok(/الإجمالي/.test(r.foot[0]), 'footer label should be الإجمالي');
  ok(r.basis.includes('المحقق'), 'basis note should mention المحقق');

  // 2) بوتاجازات بس: 12 قطعة، صافي 12000
  await setF({ fam: 'بوتاجازات' });
  r = await read();
  ok(sumQty(r) === 12, `cookers qty 12, got ${sumQty(r)}`);
  ok(Math.abs(sumNet(r) - 12000) < 0.5, `cookers net 12000, got ${sumNet(r)}`);
  ok(r.count === 3, `zero dealers still listed under trade/all scope, got ${r.count}`);

  // 3) صنف واحد C1: 8 قطع، صافي 8000 (بعد المرتجع)
  const c1 = await p.evaluate(() => [...document.querySelectorAll('#fItem option')].find((o) => o.textContent.includes('C1')).value);
  await setF({ item: c1 });
  r = await read();
  ok(sumQty(r) === 8, `C1 qty 8, got ${sumQty(r)}`);
  ok(Math.abs(sumNet(r) - 8000) < 0.5, `C1 net 8000, got ${sumNet(r)}`);

  // 4) تاجر واحد D2 (فاميلي بوتاجازات، صنف C1) -> صفر
  const d2 = await p.evaluate(() => [...document.querySelectorAll('#fDealer option')].find((o) => o.textContent.includes('D2')).value);
  await setF({ dealer: d2, item: '' });
  r = await read();
  ok(sumQty(r) === 4, `D2 qty 4, got ${sumQty(r)}`);

  // 5) الفترة الربع الأخير: 4 قطع بس
  await setF({ dealer: '', from: '2026-10-01', to: '2026-12-31', fam: '' });
  r = await read();
  ok(sumQty(r) === 4, `Q4 qty 4, got ${sumQty(r)}`);
  ok(r.count === 3, `Q4 keeps zero rows for the other dealers, got ${r.count}`);

  // 6) إخفاء اللي مفيهمش حركة
  await p.evaluate(() => document.getElementById('bZeros').click());
  await new Promise((r2) => setTimeout(r2, 250));
  r = await read();
  ok(r.count === 1, `with zeros hidden only one dealer, got ${r.count}`);
  await p.evaluate(() => document.getElementById('bZeros').click());
  await new Promise((r2) => setTimeout(r2, 250));

  // 7) نطاق التجارة: D1 و D2 بس (D3 بره) -> إجمالي 12 قطعة في السنة
  await setF({ from: '2026-01-01', to: '2026-12-31', scope: 'trade' });
  r = await read();
  ok(sumQty(r) === 12, `trade scope qty 12, got ${sumQty(r)}`);
  ok(r.count === 2, `trade scope shows 2 dealers, got ${r.count}`);

  // 8) تفصيل بالفاميلي
  await setF({ scope: 'all', group: 'family' });
  r = await read();
  const fams = r.rows.map((x) => x[2]);
  ok(fams.some((f) => f.startsWith('بوتاجازات')) && fams.some((f) => f.startsWith('ثلاجات')), `family rows: ${JSON.stringify(fams)}`);
  ok(r.count === 2, `two families, got ${r.count}`);
  ok(/الفاميلي/.test(r.title), 'title should say الفاميلي');

  // 9) تفصيل بالصنف
  await setF({ group: 'product' });
  r = await read();
  ok(r.count === 3, `three products, got ${r.count}`);
  ok(/الصنف/.test(r.title), 'title should say الصنف');

  // 10) فترة مفيش فيها بيانات
  await setF({ group: 'dealer', from: '2025-01-01', to: '2025-12-31' });
  r = await read();
  ok(r.count === 0 && /مفيش أي حركة/.test(r.out), `empty state should show, got ${r.count} rows`);

  // 11) إكسل: نفس الأرقام + شيت العائلات لكل عميل
  await setF({ from: '2026-01-01', to: '2026-12-31', scope: 'all' });
  const xlRes = await p.evaluate(() => new Promise((res) => {
    const orig = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      blob.arrayBuffer().then((buf) => {
        const head = [...new Uint8Array(buf.slice(0, 2))];
        blob.text().then((txt) => res({ head, txt }));
      });
      return orig(blob);
    };
    document.getElementById('bXlsx').click();
  }));
  const xl = xlRes.txt;
  ok(xlRes.head[0] === 0x50 && xlRes.head[1] === 0x4B, `xlsx starts with PK, got ${JSON.stringify(xlRes.head)}`);
  ok(xl.includes('العائلات لكل عميل'), 'xlsx has the per-dealer family sheet');
  ok(xl.includes('إجمالي العميل'), 'xlsx has a total row per dealer');
  ok(xl.includes('الإجمالي'), 'xlsx has the totals row');
  ok(xl.includes('<v>17</v>'), 'xlsx total qty 17 is a real number');
  ok(xl.includes('بوتاجازات'), 'xlsx carries Arabic family names');

  // 12) مفيش إيموجي ظاهر، وفيه نافيجيشن
  const vis = await p.evaluate(() => {
    const RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\uFE0F]/u;
    const bad = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!RE.test(n.nodeValue || '')) return NodeFilter.FILTER_REJECT;
        const tag = n.parentNode && n.parentNode.nodeName.toUpperCase();
        if (/^(SCRIPT|STYLE|OPTION|TITLE|TEXTAREA)$/.test(tag)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let n; while ((n = tw.nextNode())) bad.push(n.nodeValue.trim().slice(0, 40));
    const nav = document.querySelector('nav');
    return { bad, navLinks: nav ? [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href')) : [], navText: nav ? nav.textContent : '' };
  });
  ok(vis.bad.length === 0, `no emoji should remain: ${JSON.stringify(vis.bad)}`);
  ok(vis.navLinks.includes('index.html'), 'nav should link back to الرئيسية');
  ok(vis.navLinks.includes('reports.html'), 'nav should include reports');
  ok(vis.navText.includes('التقارير'), 'nav should show the التقارير label');

  // 13) مفيش نطاق تجارة متسجل: بيقولها صريحة وبيحسب كل التجار
  await p.evaluate(async () => { const m = await import('./erp-data-layer.js?v=fu13'); m.setTradeDealers([]); });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r2) => setTimeout(r2, 500));
  await setF({ from: '2026-01-01', to: '2026-12-31', scope: 'trade', group: 'dealer' });
  r = await read();
  const note = await p.evaluate(() => document.getElementById('scopeNote').textContent);
  ok(/مفيش نطاق تجارة/.test(note), `empty trade scope note: ${note}`);
  ok(sumQty(r) === 17, `with no trade scope everything counts, got ${sumQty(r)}`);

  ok(errs.length === 0, `no page errors: ${JSON.stringify(errs)}`);

  await b.close();
  console.log(`\nreports page: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
