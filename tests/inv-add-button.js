// زرار «إضافة صنف» جوه الفاتورة: بيضيف اللي مكتوب في خانة البحث بنفس منطق Enter
// (نفس التحقق ونفس الرسائل)، و«لصق من شيت» في مكانه، ومفيش أخطاء JS.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 900 });
  const errs = [], alerts = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { alerts.push(d.message()); await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', createdAt: now, name: 'Elmamlouk', code: '8200100014', payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 5000000, discountRate: 0, checkDays: 60, phone: '', changeLog: [] }]));
    const prods = [['p1', 'لانجة فريزر', 'KDN86AI3E9', 69999], ['p2', 'غسالة', 'WGB2440XEG', 45499], ['p3', 'مكواة', 'BGS412000', 9499]];
    localStorage.setItem('erp_products', JSON.stringify(prods.map(([id, name, sku, basePrice]) => ({ id, createdAt: now, name, sku, basePrice, category: 'MDA | أجهزة', unit: 'قطعة' }))));
    localStorage.setItem('erp_stock_status_log', JSON.stringify(prods.map(([id], i) => ({ id: 'a' + i, createdAt: now, batch: now, productId: id, atp: 50, incoming: 0, orders: 0, remaining: 50, pxxGroup: '', note: '', date: now }))));
    localStorage.setItem('erp_sales_orders', JSON.stringify([{ id: 'o1', createdAt: now, customerId: 'c1', date: '2026-12-01', invoiceNo: '314', orderNumber: '', status: 'confirmed', discountRate: 0, total: 0,
      items: [{ productId: 'p1', qty: 1, unitPrice: 69999, status: 'confirmed' }] }]));
    localStorage.setItem('erp_settings', JSON.stringify({ atpLatestBatch: { id: now, date: now, count: 3 } }));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await sleep(2000);
  await p.evaluate(() => document.querySelector('[data-toggle="o1"]').click());
  await sleep(1000);

  const bar = await p.evaluate(() => {
    const add = document.querySelector('[data-inv-add]');
    const tools = document.querySelector('.inv-tools');
    return {
      exists: !!add,
      text: add ? add.textContent.trim() : '',
      empty: add ? add.classList.contains('is-empty') : null,
      filled: add ? getComputedStyle(add).backgroundColor : '',
      visible: add ? add.getBoundingClientRect().width > 40 && getComputedStyle(add).display !== 'none' : false,
      nextToSearch: add ? add.previousElementSibling.classList.contains('inv-search') : false,
      paste: !!document.querySelector('[data-inv-paste]'),
      oneLine: tools ? Math.round(tools.getBoundingClientRect().height) : 0,
    };
  });
  ok(bar.exists && bar.visible, 'زرار «إضافة صنف» ظاهر في شريط الأدوات', bar);
  ok(/إضافة صنف/.test(bar.text), 'نصه «إضافة صنف»: ' + bar.text, bar.text);
  ok(bar.nextToSearch, 'ملزوق في خانة البحث', bar.nextToSearch);
  ok(bar.empty === true, 'شكله فاضي والخانة فاضية (بس ظاهر)', bar.empty);
  ok(!/rgba\(0, 0, 0, 0\)/.test(bar.filled), 'ليه لون ظاهر مش شفاف: ' + bar.filled, bar.filled);
  ok(bar.paste, '«لصق من شيت» لسه في مكانه', bar.paste);
  ok(bar.oneLine <= 56, 'الشريط لسه سطر واحد (' + bar.oneLine + 'px)', bar.oneLine);

  // كتابة كود جديد = الزرار يفتح، والضغط يضيف صنف جديد
  // كود مش موجود في الفاتورة: الجدول مايفضاش في وشه — سطر واحد بيقول مفيش مطابق
  const hint = await p.evaluate(async () => {
    const s = document.querySelector('.inv-search');
    s.value = 'SMS4EMI60V';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    const h = document.querySelector('.inv-no-match');
    const visibleRows = [...document.querySelectorAll('.inv-row')].filter((r) => r.style.display !== 'none').length;
    return { text: h ? h.textContent.trim() : '', shown: !!h, visibleRows, cls: h ? h.className : '' };
  });
  ok(hint.shown && hint.visibleRows === 0, 'كود مش في الفاتورة: السطور بتختفي (فلتر زي الأول)', hint);
  ok(/مفيش سطر مطابق/.test(hint.text) && /SMS4EMI60V/.test(hint.text), 'وفيه سطر واحد بيقول مفيش مطابق: ' + hint.text, hint.text);
  ok(/إضافة صنف/.test(hint.text), 'والسطر بيقول إن «+ إضافة صنف» هي اللي تضيفه', hint.text);
  ok(/inv-empty/.test(hint.cls), 'بنفس ستايل رسايل البانل التانية', hint.cls);

  const hintGone = await p.evaluate(async () => {
    const s = document.querySelector('.inv-search');
    s.value = '';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    return { hint: !!document.querySelector('.inv-no-match'), rows: [...document.querySelectorAll('.inv-row')].filter((r) => r.style.display !== 'none').length };
  });
  ok(!hintGone.hint && hintGone.rows === 1, 'لما الخانة تتفضّى السطر يختفي والسطور ترجع', hintGone);

  // ضغط الزرار والخانة فاضية = مفيش إضافة، وبيروح لخانة البحث
  const emptyClick = await p.evaluate(async () => {
    const before = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1').items.length;
    document.querySelector('[data-inv-add]').click();
    await new Promise((r) => setTimeout(r, 400));
    const after = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1').items.length;
    return { same: before === after, focused: document.activeElement === document.querySelector('.inv-search') };
  });
  ok(emptyClick.same, 'ضغط الزرار من غير كود مش بيضيف حاجة', emptyClick.same);
  ok(emptyClick.focused, 'وبيروح لخانة البحث', emptyClick.focused);

  const afterAdd = await p.evaluate(async () => {
    const s = document.querySelector('.inv-search');
    s.value = 'WGB2440XEG';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = document.querySelector('[data-inv-add]');
    const enabled = !btn.classList.contains('is-empty');
    btn.click();
    await new Promise((r) => setTimeout(r, 900));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1');
    return { enabled, items: o.items.map((i) => ({ pid: i.productId, qty: i.qty, price: i.unitPrice })), rows: document.querySelectorAll('.inv-row').length };
  });
  ok(afterAdd.enabled, 'الزرار بيفتح لما يتكتب كود', afterAdd.enabled);
  ok(afterAdd.items.length === 2 && afterAdd.items.some((i) => i.pid === 'p2' && i.qty === 1), 'الصنف الجديد اتضاف بكمية 1', afterAdd.items);
  ok(afterAdd.rows === 2, 'السطر ظهر في الفاتورة', afterAdd.rows);

  // كود موجود بالفعل = الكمية تزيد (نفس سلوك Enter)
  const afterInc = await p.evaluate(async () => {
    const s = document.querySelector('.inv-search');
    s.value = 'KDN86AI3E9';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-inv-add]').click();
    await new Promise((r) => setTimeout(r, 900));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1');
    return { items: o.items.map((i) => ({ pid: i.productId, qty: i.qty })), rows: document.querySelectorAll('.inv-row').length };
  });
  ok(afterInc.items.length === 2 && afterInc.items.find((i) => i.pid === 'p1').qty === 2, 'الصنف الموجود كميته زادت لـ2', afterInc.items);
  ok(afterInc.rows === 2, 'مفيش سطر مكرر', afterInc.rows);

  // كود مش موجود = نفس رسالة اليوم (بنقرا الرسالة من alert نفسه)
  const bad = await p.evaluate(async () => {
    const seen = [];
    const orig = window.alert;
    window.alert = (m) => seen.push(String(m));
    const s = document.querySelector('.inv-search');
    s.value = 'ZZZ999';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-inv-add]').click();
    await new Promise((r) => setTimeout(r, 600));
    window.alert = orig;
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1');
    return { items: o.items.length, seen };
  });
  ok(bad.items === 2, 'الكود الغلط مش بيضيف حاجة', bad.items);
  ok(bad.seen.length === 1 && /مفيش صنف بالكود أو الاسم ده: ZZZ999/.test(bad.seen[0] || ''), 'ونفس رسالة الخطأ زي Enter', bad.seen);

  // Enter في الخانة لسه شغال
  const enter = await p.evaluate(async () => {
    const s = document.querySelector('.inv-search');
    s.value = 'BGS412000';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 900));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1');
    return { items: o.items.map((i) => i.productId).sort(), count: o.items.length };
  });
  ok(enter.count === 3 && enter.items.includes('p3'), 'Enter لسه بيضيف زي الأول', enter);

  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\ninv-add-button: ${pass} ok, ${fail} fail`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
