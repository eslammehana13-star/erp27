// قايمة «أضف صنف» في شاشة الفاتورة: بتفتح بالكليك من غير كتابة، كل الأصناف ظاهرة بالفاميلي،
// كليك يضيف وكليك تاني يزوّد، الأسهم + Enter، والبحث بيلاقي الكود مهما كانت حالة حروفه، والمسحوب ظاهر ومعلَّم.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const SHOT = process.env.SHOT || '';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console:' + m.text()); });
  await p.emulateTimezone('Africa/Cairo');
  await p.evaluateOnNewDocument(() => {
    window.__msgs = [];
    window.alert = (m) => { window.__msgs.push(String(m)); };
    window.confirm = (m) => { window.__msgs.push(String(m)); return true; };
  });

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    const prods = [];
    for (let i = 1; i <= 60; i++) prods.push({ id: 'w' + i, name: 'غسالة أطباق ' + i, sku: 'SMS' + String(i).padStart(3, '0'), basePrice: 1000 + i, category: 'SDA | غسالات أطباق' });
    prods.push({ id: 'c1', name: 'بوتاجاز 5 شعله ستانلس', sku: 'HIZ5G7W51S', basePrice: 9000, category: 'بوتاجازات' });
    prods.push({ id: 'c2', name: 'ثلاجة نوفروست 400 لتر', sku: 'KGN56LB31U', basePrice: 22000, category: 'MDA | ثلاجات' });
    // صنف مسحوب (مش في القايمة الحالية) — لازم يظهر معلَّم لما نطلب المسحوب
    prods.push({ id: 'old1', name: 'غسالة ملابس قديمة', sku: 'WAJ2016SME', basePrice: 6000, category: 'SDA | غسالات ملابس', discontinued: true });
    // كود بحروف صغيرة ومسافة — البحث لازم يلاقيه
    prods.push({ id: 'l1', name: 'مكنسة برميل', sku: 'bgl 8 si232', basePrice: 3000, category: 'MDA | مكانس' });
    localStorage.setItem('erp_products', JSON.stringify(prods));
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'cu1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, creditLimit: 0 }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });

  await p.goto(BASE + '/invoices.html', { waitUntil: 'load' }); await sleep(2200);

  // ١) الزرار بيفتح القايمة كاملة من غير كتابة
  const opened = await p.evaluate(() => {
    document.getElementById('btnPickProduct').click();
    return { open: document.getElementById('prodPickOverlay').classList.contains('open'), rows: document.querySelectorAll('#pkBody tr[data-pick]').length, fams: document.querySelectorAll('#pkFams .pk-fam').length, label: document.getElementById('btnPickProduct').textContent.trim() };
  });
  ok(opened.open, 'زرار «أضف صنف» بيفتح القايمة', opened);
  ok(opened.rows >= 60, 'القايمة بتفتح بأصناف ظاهرة من غير أي كتابة', opened);
  ok(opened.fams >= 4, 'في شيب لكل فاميلي + «الكل»', opened);
  ok(/أضف صنف/.test(opened.label), 'اسم الزرار «أضف صنف»', opened);

  // ٢) كليك يضيف، وكليك تاني يزوّد الكمية
  const clicked = await p.evaluate(() => {
    const row = document.querySelector('#pkBody tr[data-pick]');
    row.click();
    const afterOne = [...document.querySelectorAll('#lineItems .line-item')].map((r) => ({ pid: r.querySelector('.line-product').value, qty: r.querySelector('.line-qty').value })).filter((x) => x.pid);
    row.click();
    const afterTwo = [...document.querySelectorAll('#lineItems .line-item')].map((r) => ({ pid: r.querySelector('.line-product').value, qty: r.querySelector('.line-qty').value })).filter((x) => x.pid);
    return { afterOne, afterTwo, added: document.getElementById('pkAdded').textContent };
  });
  ok(clicked.afterOne.length === 1 && clicked.afterOne[0].qty === '1', 'كليك واحد = سطر واحد بكمية 1', clicked);
  ok(clicked.afterTwo.length === 1 && clicked.afterTwo[0].qty === '2', 'كليك تاني على نفس الصنف = الكمية 2', clicked);
  ok(/اتضاف/.test(clicked.added), 'عدّاد الإضافة ظاهر', clicked);

  // ٣) الأسهم + Enter
  const kb = await p.evaluate(async () => {
    const before = [...document.querySelectorAll('#lineItems .line-item')].filter((r) => r.querySelector('.line-product').value).length;
    document.querySelector('.pk-wrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    document.querySelector('.pk-wrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    const sel = document.querySelector('#pkBody tr.sel');
    document.querySelector('.pk-wrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 200));
    const after = [...document.querySelectorAll('#lineItems .line-item')].filter((r) => r.querySelector('.line-product').value).length;
    return { before, after, selPid: sel && sel.dataset.pick };
  });
  ok(kb.after > kb.before, 'الأسهم بتنقّل التحديد وEnter بيضيف', kb);

  // ٤) البحث بيلاقي الكود مهما كانت حالة الحروف أو المسافات
  const search = await p.evaluate(() => {
    const s = document.getElementById('pkSearch');
    s.value = 'BGL8SI232';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    const rows = [...document.querySelectorAll('#pkBody tr[data-pick]')];
    const byCode = rows.map((r) => r.querySelector('.pk-code').textContent.trim());
    s.value = 'مكنسة';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    const byName = [...document.querySelectorAll('#pkBody tr[data-pick]')].length;
    s.value = 'HIZ5G7W51S';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    const exact = [...document.querySelectorAll('#pkBody tr[data-pick]')].map((r) => r.querySelector('.pk-code').textContent.trim());
    return { byCode, byName, exact };
  });
  ok(search.byCode.includes('bgl 8 si232'), 'البحث بيلاقي الكود من غير مسافات وحروف كبيرة', search);
  ok(search.byName === 1, 'البحث بالاسم العربي بيلاقي الصنف', search);
  ok(search.exact.includes('HIZ5G7W51S'), 'البحث بالكود بالظبط بيلاقيه', search);

  // ٥) المسحوب: مستخبّي في الأول، وبيظهر معلَّم بالزرار
  const hidden = await p.evaluate(() => {
    const s = document.getElementById('pkSearch');
    s.value = 'WAJ2016SME'; s.dispatchEvent(new Event('input', { bubbles: true }));
    const before = document.querySelectorAll('#pkBody tr[data-pick]').length;
    document.getElementById('pkHidden').click();
    s.value = 'WAJ2016SME'; s.dispatchEvent(new Event('input', { bubbles: true }));
    const after = document.querySelectorAll('#pkBody tr[data-pick]').length;
    const tag = (document.querySelector('#pkBody tr[data-pick] .pk-name') || {}).textContent || '';
    return { before, after, tag };
  });
  ok(hidden.before === 0, 'الصنف المسحوب مستخبّي في البحث العادي', hidden);
  ok(hidden.after === 1 && /مسحوب/.test(hidden.tag), 'زرار «ورّيني المسحوب» بيظهره معلَّم', hidden);

  // ٦) «شوف الكل» بيعرض اللي بعد أول 200
  const big = await p.evaluate(() => {
    const prods = [];
    for (let i = 0; i < 320; i++) prods.push({ id: 'x' + i, name: 'صنف اختبار ' + i, sku: 'T' + String(i).padStart(4, '0'), basePrice: 100, category: 'MDA | تجربة' });
    localStorage.setItem('erp_products', JSON.stringify(prods));
    return prods.length;
  });
  await p.reload({ waitUntil: 'load' }); await sleep(2000);
  const cap = await p.evaluate(() => {
    document.getElementById('btnPickProduct').click();
    const first = document.querySelectorAll('#pkBody tr[data-pick]').length;
    const btn = document.getElementById('pkAll');
    const shown = btn.style.display !== 'none';
    btn.click();
    const all = document.querySelectorAll('#pkBody tr[data-pick]').length;
    return { first, shown, all };
  });
  ok(cap.first <= 200 && cap.first > 0, 'بتعرض أول 200 صنف بس (سرعة)', cap);
  ok(cap.shown === true, 'زرار «شوف الكل» ظاهر لما فيه أكتر', cap);
  ok(cap.all === big, '«شوف الكل» بيعرض الكتالوج كله', cap);

  // ٧) قايمة الأسعار بترجّع الصنف اللي رجع في القايمة الحالية من «مسحوب»
  const restore = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    m.initStorage();
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'z1', name: 'صنف رجع', sku: 'ABC123', basePrice: 500, discontinued: true }]));
    const r = m.applyPriceList([{ model: 'ABC123', price: 550 }], { listDate: '2027-01-01', source: 'test', mode: 'current' });
    const p1 = JSON.parse(localStorage.getItem('erp_products')).find((x) => x.sku === 'ABC123');
    // ونفس الكود بحالة حروف مختلفة ما يعملش صنف مكرر (بيحدّث الموجود)
    const r2 = m.applyPriceList([{ model: 'abc123', price: 700 }], { listDate: '2027-01-02', source: 'test', mode: 'current' });
    const all = JSON.parse(localStorage.getItem('erp_products')).filter((x) => String(x.sku || '').toLowerCase() === 'abc123');
    return { restored: r.restored, hidden: m.isProductHidden(p1), price: p1.basePrice, sameProduct: all.length === 1 && all[0].basePrice === 700, count: all.length };
  });
  ok(restore.restored === 1 && restore.hidden === false, 'الصنف اللي رجع في القايمة الحالية بيتشال عنه وسم «مسحوب»', restore);
  ok(restore.sameProduct, 'مطابقة الكود مش حساسة لحالة الحروف (مفيش صنف مكرر)', restore);

  if (SHOT) {
    await p.goto(BASE + '/invoices.html', { waitUntil: 'load' }); await sleep(1500);
    await p.evaluate(() => { document.getElementById('btnPickProduct').click(); });
    await sleep(400);
    await p.screenshot({ path: SHOT });
  }

  ok(errs.length === 0, 'مفيش أخطاء جافاسكريبت', errs);
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
