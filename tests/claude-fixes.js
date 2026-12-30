// إصلاحات مراجعة كلود: الصنف المسحوب يتضاف صح، الإضافة على فاتورة محفوظة ما تضيّعش الشغل وما تلمسش المسلَّم،
// التاريخ اللي على الشاشة هو اللي بيتحفظ، وقايمة الأسعار ما تعملش صنفين نشطين بنفس الكود.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 900 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text()); });
  await p.emulateTimezone('Africa/Cairo');
  await p.evaluateOnNewDocument(() => { window.__msgs = []; window.alert = (m) => window.__msgs.push(String(m)); window.confirm = (m) => { window.__msgs.push(String(m)); return true; }; });

  const seed = async (orders) => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
    await p.evaluate((ords) => {
      localStorage.clear();
      localStorage.setItem('erp_products', JSON.stringify([
        { id: 'p1', name: 'صنف نشط أول', sku: 'AAA1', basePrice: 1000, category: 'بوتاجازات' },
        { id: 'p2', name: 'صنف مسحوب', sku: 'ZZZ9', basePrice: 700, category: 'بوتاجازات', discontinued: true },
        { id: 'p3', name: 'صنف تالت', sku: 'CCC3', basePrice: 300, category: 'بوتاجازات' }]));
      localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, creditLimit: 0 }]));
      localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'], workStartDay: '2027-01-01' }));
      localStorage.setItem('erp_sales_orders', JSON.stringify(ords || []));
    }, orders);
  };

  // ١) المسحوب بيتضاف هو نفسه (مش أول صنف) — على الفورم الجديد
  await seed([]);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'load' }); await sleep(2000);
  const disc = await p.evaluate(async () => {
    document.getElementById('btnPickProduct').click();
    await new Promise((r) => setTimeout(r, 300));
    document.getElementById('pkHidden').click();
    await new Promise((r) => setTimeout(r, 200));
    const row = [...document.querySelectorAll('#pkBody tr[data-pick]')].find((r) => r.dataset.pick === 'p2');
    if (!row) return { noRow: true };
    row.click();
    await new Promise((r) => setTimeout(r, 300));
    return { lines: [...document.querySelectorAll('#lineItems .line-item')].map((r) => ({ pid: r.querySelector('.line-product').value, price: r.querySelector('.line-price').value, fresh: r.dataset.fresh })) };
  });
  ok(disc.lines && disc.lines.length === 1 && disc.lines[0].pid === 'p2', 'الصنف المسحوب بيتضاف هو نفسه مش أول صنف في القايمة', disc);
  ok(disc.lines && Number(disc.lines[0].price) === 700, 'وسعره صح (700)', disc);

  // ٢) الحفظ ما بيسجلش سطر من غير صنف
  const saved = await p.evaluate(async () => {
    document.getElementById('s_customer').value = 'c1';
    document.getElementById('saleForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 900));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'))[0];
    return { items: (o && o.items || []).map((i) => ({ p: i.productId, q: i.qty })), date: o && o.date };
  });
  ok(saved.items.length === 1 && saved.items[0].p === 'p2', 'الفاتورة اتحفظت بصنف واحد صح (مفيش سطر فاضي)', saved);

  // ٣) الإضافة على فاتورة محفوظة: تعديلات الشاشة (كمية/خصم) بتتحفظ، والمسلَّم ما بيتغيّرش
  await seed([{ id: 'o1', invoiceNo: '325', customerId: 'c1', date: '2027-01-01T12:00:00', createdAt: '2026-12-30T10:00:00Z', status: 'unconfirmed', discountRate: 0, total: 2000,
    items: [{ productId: 'p1', qty: 1, unitPrice: 1000, status: 'delivered', deliveredAt: '2026-12-30T10:00:00Z' }, { productId: 'p3', qty: 1, unitPrice: 1000, status: 'unconfirmed' }] }]);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'load' }); await sleep(2000);
  const live = await p.evaluate(async () => {
    document.querySelector('[data-toggle]').click();
    await new Promise((r) => setTimeout(r, 500));
    const rows = [...document.querySelectorAll('#itemsModalBody .inv-row')];
    rows[1].querySelector('.edit-item-qty').value = '7';           // تعديل مش متحفظ
    document.getElementById('editDisc-o1').value = '10';            // خصم مش متحفظ
    document.querySelector('[data-inv-pick]').click();
    await new Promise((r) => setTimeout(r, 400));
    const target = [...document.querySelectorAll('#pkBody tr[data-pick]')].find((r) => r.dataset.pick === 'p1'); // نفس صنف السطر المسلَّم
    target.click();
    await new Promise((r) => setTimeout(r, 800));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1');
    return { items: o.items.map((i) => ({ p: i.productId, q: i.qty, st: i.status })), disc: o.discountRate };
  });
  ok(live.items.find((i) => i.p === 'p1' && i.st === 'delivered').q === 1, 'السطر المسلَّم ما اتغيّرش', live);
  ok(live.items.find((i) => i.p === 'p3').q === 7, 'الكمية اللي على الشاشة (7) اتحفظت', live);
  ok(live.disc === 10, 'الخصم اللي على الشاشة (10%) اتحفظ', live);
  ok(live.items.filter((i) => i.p === 'p1').length === 2 && live.items.some((i) => i.p === 'p1' && i.st !== 'delivered'), 'الصنف المسلَّم اتضاف كسطر جديد مش مسلَّم', live);

  // ٤) التاريخ: اللي ظاهر في الخانة هو اللي بيتحفظ
  await seed([]);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'load' }); await sleep(2000);
  const dateSaved = await p.evaluate(async () => {
    document.getElementById('s_customer').value = 'c1';
    const d = document.getElementById('s_date');
    d.value = '2027-01-05';                        // قيمة ظاهرة، من غير event
    document.getElementById('btnPickProduct').click();
    await new Promise((r) => setTimeout(r, 300));
    document.querySelector('#pkBody tr[data-pick]').click();
    document.getElementById('pkClose').click();
    document.getElementById('saleForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 900));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'))[0];
    return { date: o && o.date };
  });
  ok(String(dateSaved.date || '').startsWith('2027-01-05'), 'التاريخ اللي على الشاشة هو اللي اتحفظ', dateSaved);

  // ٥) قايمة الأسعار: مفيش صنفين نشطين بنفس الكود
  const merge = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'a1', name: 'نشط', sku: 'ABC1', basePrice: 500 },
      { id: 'a2', name: 'مسحوب', sku: 'abc1', basePrice: 400, discontinued: true }]));
    const r = m.applyPriceList([{ model: 'abc1', price: 600 }], { listDate: '2027-01-03', source: 'test', mode: 'current' });
    const all = JSON.parse(localStorage.getItem('erp_products'));
    const active = all.filter((x) => !x.discontinued && !x.historicalImport);
    return { restored: r.restored, activeCount: active.length, price: (active[0] || {}).basePrice, id: (active[0] || {}).id };
  });
  ok(merge.activeCount === 1 && merge.id === 'a1' && merge.price === 600, 'قايمة الأسعار بتحدّث الصنف النشط بدل ما تصحّي المكرر', merge);

  ok(errs.length === 0, 'مفيش أخطاء جافاسكريبت', errs);
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
