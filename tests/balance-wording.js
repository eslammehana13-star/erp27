// الرصيد السالب بيتسمّى سلفة، وتحذير الاستيراد بيوصل للشاشة فعلاً (توست)، والإشعار بيظهر على تحميل جديد.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1366, height: 900 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(async () => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', name: 'تاجر سلفة', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر عادي', code: 'T02', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02'] }));
    const m = await import('/erp-data-layer.js?v=rz2');
    const K = m.STORAGE_KEYS;
    // تاجر عنده فاتورة 1000 وسندين 1000 → رصيد -1000 (سلفة)
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 1000 }], date: '2026-06-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-06-01');
    m.addRecord(K.RECEIPTS, { customerId: 'c1', amount: 1000, method: 'cash', date: '2026-06-02T12:00:00', note: 'دفعة ١' });
    m.addRecord(K.RECEIPTS, { customerId: 'c1', amount: 1000, method: 'cash', date: '2026-06-03T12:00:00', note: 'دفعة ٢' });
    const o2 = m.recordSale({ customerId: 'c2', items: [{ productId: 'p1', qty: 1, unitPrice: 500 }], date: '2026-06-01' });
    m.updateOrderItemStatus(o2.id, 0, 'delivered', '2026-06-01');
  });

  await p.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(1000);
  const rows = await p.evaluate(() => {
    const get = (id) => { const tr = document.querySelector(`tr[data-id="${id}"]`); return tr ? tr.textContent.replace(/\s+/g, ' ') : null; };
    return { neg: get('c1'), pos: get('c2') };
  });
  ok(rows.neg && /سلفة للتاجر\s*1,000/.test(rows.neg) && !/ماشي تمام/.test(rows.neg), 'صف التاجر اللي رصيده سالب بيقول «سلفة للتاجر 1,000» مش «ماشي تمام»', rows.neg);
  ok(rows.pos && !/سلفة للتاجر/.test(rows.pos) && /500\.00/.test(rows.pos), 'والتاجر اللي رصيده موجب مالوش شارة سلفة', rows.pos);

  await p.goto(BASE + '/statement.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const st = await p.evaluate(async () => {
    // نفتح معاينة كشف التاجر صاحب الرصيد السالب من الشاشة نفسها
    const pick = document.querySelector('#stPick input[data-pick="c1"]');
    if (pick) { pick.checked = true; pick.dispatchEvent(new Event('change', { bubbles: true })); }
    document.getElementById('stPreview').click();
    await new Promise((r) => setTimeout(r, 500));
    return document.getElementById('stPrevSum') ? document.getElementById('stPrevSum').textContent.replace(/\s+/g, ' ') : null;
  });
  ok(st && /سلفة للتاجر/.test(st) && /عند التاجر/.test(st), 'وفوتر كشف الحساب بيقول إن الرصيد عند التاجر (سلفة)', st);

  // تحذير الاستيراد: حركة بتاريخ الرصيد الافتتاحي نفسه
  const imp = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const K = m.STORAGE_KEYS;
    localStorage.setItem(K.CUSTOMERS, JSON.stringify([
      { id: 'c3', name: 'تاجر ثالث', code: 'T03', payType: 'credit', openingBalance: 1000, openingBalanceDate: '2026-03-15', createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    const header = 'كود العميل\tالتاريخ\tنوع الحركة\tالمبلغ\tملاحظة\tرقم المستند\n';
    const r = m.importLedgerAdjustments(header + 'T03\t15/03/2026\tإشعار مدين\t400\t\tD1\n' + 'T03\t2026-04-01\tإشعار مدين\t100\t\tD2\n');
    return { imported: r.imported, onOpeningDate: r.onOpeningDate, bal: m.getCustomerBalance('c3') };
  });
  ok(!!imp.onOpeningDate && imp.onOpeningDate.count === 1 && imp.onOpeningDate.total === 400, 'طبقة البيانات بتحسب الحركة اللي بتاريخ الرصيد الافتتاحي (عدد + إجمالي)', imp);
  ok(imp.bal === 1100, 'والرصيد = 1000 افتتاحي + 100 أبريل بس (حركة يوم الرصيد مش محسوبة)', imp);

  // التحذير لازم يوصل للشاشة فعلاً (توست على صفحة الفواتير)
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const K = m.STORAGE_KEYS;
    localStorage.setItem(K.CUSTOMERS, JSON.stringify([
      { id: 'c3', name: 'تاجر ثالث', code: 'T03', payType: 'credit', openingBalance: 1000, openingBalanceDate: '2026-03-15', createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    const box = document.getElementById('histLedger');
    box.value = 'كود العميل\tالتاريخ\tنوع الحركة\tالمبلغ\tملاحظة\tرقم المستند\nT03\t15/03/2026\tإشعار مدين\t400\t\tD1\n';
    document.getElementById('btnImportLedger').click();
  });
  await sleep(600);
  const toastText = await p.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent.replace(/\s+/g, ' ')).join(' || '));
  ok(/بتاريخ الرصيد الافتتاحي/.test(toastText) && /400/.test(toastText), 'التحذير ظهر على الشاشة في توست فعلاً', toastText);
  const kind = await p.evaluate(() => { const t = [...document.querySelectorAll('.toast')].pop(); return t ? t.className : ''; });
  ok(/\bwarn\b/.test(kind), 'والتوست خد لون التحذير مش لون النجاح (فيه سطر تحذير جوّاه)', kind);
  const shot = process.env.SHOT_TOAST || '';
  if (shot) { const el = await p.$('.toast'); if (el) await el.screenshot({ path: shot }); }

  // باقي التوستات زي ما هي: نجاح من غير تحذير = أخضر، ورسالة عادية = info
  const kinds = await p.evaluate(async () => {
    const grab = async (msg) => { window.alert(msg); await new Promise((r) => setTimeout(r, 120)); const t = [...document.querySelectorAll('.toast')].pop(); return t ? t.className : ''; };
    const ok1 = await grab('تم حفظ الفاتورة');
    const info1 = await grab('النسخة الاحتياطية نزلت في مجلد التنزيلات');
    const warn1 = await grab('تم استيراد 3 حركة <i class="ic" data-ic="warn"></i> 1 حركة تاريخها غلط');
    return { ok1, info1, warn1 };
  });
  ok(/\bok\b/.test(kinds.ok1) && /\binfo\b/.test(kinds.info1) && /\bwarn\b/.test(kinds.warn1), 'النجاح العادي أخضر، والرسالة العادية info، واللي فيها تحذير warn', kinds);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
