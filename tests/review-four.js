// أربع ملاحظات من مراجعة Claude: إشعار «قبل» بالصيغة القديمة، نص التلميح، تطبيع التواريخ الخام + تكرار الاستيراد،
// وحالة الشيك قبل الإغلاق من سجل التدقيق.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const seedContracts = async (p, contractsJson) => p.evaluate(async (cj) => {
  localStorage.clear();
  localStorage.setItem('erp_customers', JSON.stringify([
    { id: 'c4', name: 'تاجر رابع', code: 'T04', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'c3', name: 'تاجر تالت', code: 'T03', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
  ]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'BGS-100', name: 'بوتاجاز', basePrice: 100, category: 'بوتاجازات' }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T04', 'T03'] }));
  const m = await import('/erp-data-layer.js?v=rz1');
  const mk = (date, qty) => { const o = m.recordSale({ customerId: 'c4', items: [{ productId: 'p1', qty, unitPrice: 100 }], date }); m.updateOrderItemStatus(o.id, 0, 'delivered', date); };
  mk('2026-03-05', 10); // برّه مدة العقد
  mk('2026-03-18', 3);  // جوّه المدة
  localStorage.setItem('erp_dealer_contracts', JSON.stringify(cj));
}, contractsJson);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1000 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);

  // ---------- 1) الإشعار: «قبل» بنفس الصيغة القديمة (مقصوصة على أوسع مدة في السجل) ----------
  await seedContracts(p, { c4: { from: '2026-03-15', to: '2026-03-20', cookers: 10 }, c3: { from: '2026-01-01', to: '2026-12-31', cookers: 0 } });
  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const wide = await p.evaluate(() => {
    const card = document.getElementById('ckRangeCard');
    if (!card) return null;
    const tr = [...card.querySelectorAll('tbody tr')].find((r) => r.textContent.includes('T04'));
    return tr ? [...tr.children].map((c) => c.textContent.trim()).join(' | ') : null;
  });
  ok(wide && /13 \(130%\)/.test(wide) && /3 \(30%\)/.test(wide), 'مع عقد بيغطي السنة: قبل 13 بعد 3 (الرقم القديم اللي كان على الشاشة)', wide);

  // كل العقود 15–20 مارس: الرقم القديم على الشاشة كان 3 والجديد 3 → مفيش إشعار
  await seedContracts(p, { c4: { from: '2026-03-15', to: '2026-03-20', cookers: 10 } });
  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const narrow = await p.evaluate(() => {
    const card = document.getElementById('ckRangeCard');
    return { card: !!card, cell: (document.querySelector('tr[data-cid="c4"] td.contract b') || {}).textContent };
  });
  ok(!narrow.card && /^3\b/.test(String(narrow.cell || '').trim()), 'كل العقود 15–20 مارس: الرقم مااتغيّرش على الشاشة (3) فمفيش إشعار خالص', narrow);

  // ---------- 2) تطبيع التواريخ الخام + تكرار الاستيراد ----------
  const mig = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
    // صف قديم متخزّن بتاريخ خام + صف بتاريخ مستحيل
    localStorage.setItem('erp_ledger_adjustments', JSON.stringify([
      { id: 'a1', customerId: 'c1', date: '15/03/2026', docType: 'إشعار مدين', amount: 500, note: '', docNumber: 'D1', historicalImport: true },
      { id: 'a2', customerId: 'c1', date: '32/13/2026', docType: 'إشعار مدين', amount: 0, note: '', docNumber: 'D2', historicalImport: true },
    ]));
    const before = { balance: m.getCustomerBalance('c1'), dates: m.getAll(m.STORAGE_KEYS.LEDGER_ADJUSTMENTS).map((a) => a.date) };
    const run = m.normaliseStoredDatesOnce();
    const after = { balance: m.getCustomerBalance('c1'), dates: m.getAll(m.STORAGE_KEYS.LEDGER_ADJUSTMENTS).map((a) => a.date), report: m.getSetting('storedDatesNormalisedReport') };
    // نفس الحركة تاني من الشيت (بنفس الشكل الخام)
    const imp = m.importLedgerAdjustments('كود العميل\tالتاريخ\tنوع الحركة\tالمبلغ\tملاحظة\tرقم المستند\nT01\t15/03/2026\tإشعار مدين\t500\t\tD1\n');
    return { before, run, after, imp, rows: m.getAll(m.STORAGE_KEYS.LEDGER_ADJUSTMENTS).length, balanceEnd: m.getCustomerBalance('c1') };
  });
  ok(mig.after.dates[0] === '2026-03-15', 'التاريخ الخام «15/03/2026» اتطبّع لـ 2026-03-15 (شرطة مائلة = شهر/يوم)', mig.after.dates);
  ok(mig.after.dates[1] === '32/13/2026', 'التاريخ المستحيل اتساب زي ما هو (مفيش تخمين)', mig.after.dates);
  ok(mig.run.changed === 1 && mig.run.unreadable === 1, 'التقرير: تاريخ واحد اتطبّع وواحد مش مقروء', mig.run);
  ok(mig.imp.imported === 0 && mig.imp.skippedDuplicate === 1, 'الاستيراد التاني لنفس الحركة اتقري تكرار مش صف جديد', mig.imp);
  ok(mig.rows === 2 && mig.balanceEnd === 500, 'الرصيد فضل 500 ومفيش صف زاد (كان هيبقى 1000 من غير التطبيع)', { rows: mig.rows, balance: mig.balanceEnd });

  // نفس التطبيع على تحميل جديد: البيانات موجودة قبل ما الموديول يتحمّل (زي فتح البرنامج بعد التحديث)
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
    localStorage.setItem('erp_ledger_adjustments', JSON.stringify([{ id: 'a1', customerId: 'c1', date: '15/03/2026', docType: 'إشعار مدين', amount: 500, note: '', docNumber: 'D1', historicalImport: true }]));
  });
  await p.goto(BASE + '/statement.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  const fresh = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    return { balance: m.getCustomerBalance('c1'), date: m.getAll(m.STORAGE_KEYS.LEDGER_ADJUSTMENTS)[0].date, report: m.getSetting('storedDatesNormalisedReport') };
  });
  ok(fresh.date === '2026-03-15' && fresh.balance === 500, 'على تحميل جديد: الحركة القديمة اتطبّعت وبقت داخلة في الرصيد (500)', fresh);
  ok(fresh.report && fresh.report.changed === 1, 'والتقرير بيقول تاريخ واحد اتغيّر', fresh.report);

  // ---------- 3) الشيك: الحالة اللي كان عليها قبل الإغلاق من سجل التدقيق ----------
  const ck = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_checks', JSON.stringify([{
      id: 'k1', customerId: 'c1', receiptId: 'r1', amount: 4000, checkNumber: '12345', bankName: 'بنك',
      dueDate: '2026-12-20', deliveryType: 'bank', status: 'covered_deposit', closedReason: 'covered_deposit',
      closedAt: '2026-12-10T10:00:00Z', closedDate: '2026-12-10', receiptKept: true, receiptVoided: false, // closedFrom مش موجود (شيك قديم)
    }]));
    localStorage.setItem('erp_receipts', JSON.stringify([{ id: 'r1', customerId: 'c1', amount: 4000, method: 'check', date: '2026-12-01T10:00:00Z', settledBy: 'deposit' }]));
    // سجل تدقيق قديم: الشيك ده كان اتفتح قبل كده ورجع «تم الإيداع بالبنك»
    localStorage.setItem('erp_audit_log', JSON.stringify([
      { id: 'l1', orderId: 'k1', action: 'إغلاق شيك', date: '2026-11-01T10:00:00Z', details: 'شيك 12345 بمبلغ 4000 — اتغطّى بإيداع' },
      { id: 'l2', orderId: 'k1', action: 'تراجع عن إغلاق شيك', date: '2026-11-05T10:00:00Z', details: 'شيك 12345 رجع مفتوح (كان: اتغطّى بإيداع، رجع تم الإيداع بالبنك)' },
    ]));
    const before = m.getAll(m.STORAGE_KEYS.CHECKS)[0];
    const res = m.reopenCheck('k1', { note: 'تجربة' });
    return { hadClosedFrom: !!before.closedFrom, status: res.status };
  });
  ok(!ck.hadClosedFrom, 'الشيك القديم فعلاً مالوش closedFrom', ck);
  ok(ck.status === 'deposited_bank', 'التراجع رجّعه «تم الإيداع بالبنك» من سجل التدقيق، مش «في الحيازة»', ck);

  // ---------- 4) نص التلميح والتعليق ----------
  const txt = await p.evaluate(async () => (await fetch('/contracts.html?x=' + Math.random())).text());
  ok(!txt.includes('أوسع مدة في سجل العقود'), 'نص «أوسع مدة في سجل العقود» اتشال من الصفحة', null);
  ok(/المسلَّم في مدة العقد نفسها \(بالأيام\)/.test(txt), 'التلميح بيقول المسلَّم في مدة العقد نفسها بالأيام', null);

  // ---------- 5) التوست الجديد بيستبدل اللي قبله ----------
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(700);
  const tst = await p.evaluate(async () => {
    window.toast('تم استيراد ٣ حركات', 'warn');
    await new Promise((r) => setTimeout(r, 60));
    window.toast('تم استيراد ٣ حركات', 'ok');
    await new Promise((r) => setTimeout(r, 60));
    const box = document.getElementById('toastBox');
    const all = [...box.querySelectorAll('.toast')];
    return { count: all.length, classes: all.map((x) => x.className), text: all.map((x) => x.textContent.trim()) };
  });
  ok(tst.count === 1 && /ok/.test(tst.classes[0]), 'توست جديد بيستبدل اللي قبله (واحد بس، وبلون الرسالة الجديدة)', tst);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
