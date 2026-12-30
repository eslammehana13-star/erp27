// القايمة بتضيف على الفاتورة المفتوحة نفسها (مش على فورم فاتورة جديدة)، وتفضل بعد الإغلاق والريلوود.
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

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'd1', name: 'بوتاجاز 90 ستانلس 5 شعله', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'بوتاجازات' },
      { id: 'd2', name: 'غسالة أطباق 12 فرد', sku: 'SMS46MI01E', basePrice: 22000, category: 'SDA | غسالات أطباق' },
      { id: 'd3', name: 'شفاط 90 سم', sku: 'SHW22A1', basePrice: 4200, category: 'MDA | شفاطات' }]));
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر تجريبي', code: 'T01', payType: 'credit', openingBalance: 0, creditLimit: 0 }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'], workStartDay: '2027-01-01' }));
    localStorage.setItem('erp_sales_orders', JSON.stringify([{
      id: 'o1', invoiceNo: '325', customerId: 'c1', date: '2027-01-01T12:00:00', createdAt: '2026-12-30T10:00:00Z',
      status: 'unconfirmed', discountRate: 0, total: 11400, items: [{ productId: 'd1', qty: 1, unitPrice: 11400, status: 'unconfirmed' }] }]));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'load' }); await sleep(2200);

  // ١) افتح الفاتورة #325 وشوف صنف واحد
  const opened = await p.evaluate(async () => {
    document.querySelector('[data-toggle]').click();
    await new Promise((r) => setTimeout(r, 500));
    return { rows: document.querySelectorAll('#itemsModalBody .inv-row').length, sub: document.getElementById('itemsModalSub').textContent };
  });
  ok(opened.rows === 1 && /01-01-2027/.test(opened.sub), 'فاتورة 2027 بتفتح بأصنافها', opened);

  // ٢) من جوه الفاتورة: «أضف من القايمة» → كليك على صنف → يظهر في الفاتورة
  const added = await p.evaluate(async () => {
    document.querySelector('[data-inv-pick]').click();
    await new Promise((r) => setTimeout(r, 400));
    const rows = [...document.querySelectorAll('#pkBody tr[data-pick]')];
    const before = { title: (document.querySelector('#prodPickBox .pk-title') || {}).textContent, n: rows.length };
    rows[1].click();
    await new Promise((r) => setTimeout(r, 700));
    const inModal = document.querySelectorAll('#itemsModalBody .inv-row').length;
    const inForm = [...document.querySelectorAll('#lineItems .line-item')].filter((r) => r.dataset.fresh !== '1' && r.querySelector('.line-product').value).length;
    return { before, inModal, inForm, added: document.getElementById('pkAdded').textContent };
  });
  ok(added.inModal === 2, 'الصنف اتضاف على الفاتورة المفتوحة نفسها', added);
  ok(added.inForm === 0, 'ما اتحطّش في فورم فاتورة جديدة مستخبية', added);
  ok(/اتضاف/.test(added.added), 'عدّاد الإضافة ظاهر', added);

  // ٣) اقفل القايمة، اقفل الفاتورة، افتحها تاني
  const reopened = await p.evaluate(async () => {
    document.getElementById('pkClose').click();
    await new Promise((r) => setTimeout(r, 200));
    document.querySelector('[data-inv-cancel]').click();
    await new Promise((r) => setTimeout(r, 200));
    document.querySelector('[data-toggle]').click();
    await new Promise((r) => setTimeout(r, 500));
    return { rows: document.querySelectorAll('#itemsModalBody .inv-row').length, count: (document.querySelector('#invCount-o1') || {}).textContent };
  });
  ok(reopened.rows === 2, 'بعد الإغلاق والفتح تاني الصنف موجود', reopened);

  // ٤) وبعد reload الصفحة
  await p.reload({ waitUntil: 'load' }); await sleep(2200);
  const afterReload = await p.evaluate(async () => {
    document.querySelector('[data-toggle]').click();
    await new Promise((r) => setTimeout(r, 500));
    const stored = JSON.parse(localStorage.getItem('erp_sales_orders')).find((o) => o.id === 'o1');
    return { rows: document.querySelectorAll('#itemsModalBody .inv-row').length, storedItems: stored.items.length, total: stored.total };
  });
  ok(afterReload.rows === 2 && afterReload.storedItems === 2, 'وبعد reload الفاتورة فيها الصنفين', afterReload);
  const expected = await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1'); return o.items.reduce((s, it) => s + it.qty * it.unitPrice, 0); });
  ok(afterReload.total === expected, 'الإجمالي اتحدّث صح على مجموع السطور', { total: afterReload.total, expected });

  // ٥) F2 جوه الفاتورة المفتوحة يضيف عليها برضه
  const viaF2 = await p.evaluate(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    const open = document.getElementById('prodPickOverlay').classList.contains('open');
    const title = (document.querySelector('#prodPickBox .pk-title') || {}).textContent;
    const have = new Set(JSON.parse(localStorage.getItem('erp_sales_orders')).find((o) => o.id === 'o1').items.map((i) => i.productId));
    const rows = [...document.querySelectorAll('#pkBody tr[data-pick]')];
    const freshRow = rows.find((r) => !have.has(r.dataset.pick));
    if (freshRow) freshRow.click();
    await new Promise((r) => setTimeout(r, 700));
    return { open, title, rows: document.querySelectorAll('#itemsModalBody .inv-row').length };
  });
  ok(viaF2.open && /#325/.test(viaF2.title), 'F2 جوه الفاتورة بيفتح القايمة مربوطة بالفاتورة', viaF2);
  ok(viaF2.rows === 3, 'والإضافة من F2 بتنزل على نفس الفاتورة', viaF2);

  ok(errs.length === 0, 'مفيش أخطاء جافاسكريبت', errs);
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
