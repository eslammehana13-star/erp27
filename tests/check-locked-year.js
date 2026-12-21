// شيك سنة مقفولة: التحصيل والارتداد في السنة الجديدة مسموحين، وتعديل المبلغ/التاريخ مرفوض.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2026-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_checks', JSON.stringify([
      { id: 'k1', customerId: 'c1', checkNumber: '1001', bankName: 'بنك', amount: 5000, dueDate: '2026-12-20', receivedDate: '2026-12-20', status: 'holding', receiptId: 'r1' },
      { id: 'k2', customerId: 'c1', checkNumber: '1002', bankName: 'بنك', amount: 3000, dueDate: '2026-12-25', receivedDate: '2026-12-22', status: 'deposited_bank', receiptId: 'r2' },
    ]));
    localStorage.setItem('erp_receipts', JSON.stringify([
      { id: 'r1', customerId: 'c1', amount: 5000, method: 'check', date: '2026-12-20' },
      { id: 'r2', customerId: 'c1', amount: 3000, method: 'check', date: '2026-12-22' },
    ]));
    localStorage.setItem('erp_year_lock', JSON.stringify({ '2026': { locked: true, early: true, lockedAt: '2026-12-21T10:00:00Z', totals: { customers: 1, closing: 0, movements: 2 }, snapshot: [{ id: 'c1', code: 'T01', name: 'تاجر أول', closing: 0, movements: 2 }] } }));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);

  // ١) تحصيل شيك 2026 بعد القفل
  const cleared = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    let err = '';
    try { m.markCheckCleared('k1'); } catch (e) { err = e.message; }
    const ck = JSON.parse(localStorage.getItem('erp_checks')).find((c) => c.id === 'k1');
    return { err, status: ck.status, clearedDate: !!ck.clearedDate, balance: m.getCustomerBalance('c1') };
  });
  ok(!cleared.err, 'تحصيل شيك 2026 بعد قفل السنة بينجح', cleared);
  ok(cleared.status === 'cleared' && cleared.clearedDate, 'حالة الشيك بقت cleared واتسجل تاريخ التحصيل', cleared);

  // ٢) ارتداد شيك 2026 بعد القفل: الحالة + إلغاء سند القبض + الرصيد
  const bounced = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    const before = m.getCustomerBalance('c1');
    let err = '';
    try { m.markCheckBounced('k2'); } catch (e) { err = e.message; }
    const ck = JSON.parse(localStorage.getItem('erp_checks')).find((c) => c.id === 'k2');
    const rc = JSON.parse(localStorage.getItem('erp_receipts')).find((r) => r.id === 'r2');
    return { err, status: ck.status, bouncedDate: !!ck.bouncedDate, receiptVoided: !!rc.voided, before, after: m.getCustomerBalance('c1') };
  });
  ok(!bounced.err, 'ارتداد شيك 2026 بعد قفل السنة بينجح', bounced);
  ok(bounced.status === 'bounced' && bounced.bouncedDate, 'حالة الشيك بقت bounced', bounced);
  ok(bounced.receiptVoided === true, 'سند القبض المرتبط بالشيك المرتد اتلغى', bounced);
  ok(Math.abs((bounced.after - bounced.before) - 3000) < 0.01, 'المديونية رجعت بمبلغ الشيك', bounced);

  // ٣) المبلغ وتاريخ الاستحقاق في سنة مقفولة لسه مرفوضين
  const blocked = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    let eAmount = '', eDue = '', eNumber = '';
    try { m.updateCheckDetails('k1', { amount: 4000 }); } catch (e) { eAmount = e.message; }
    try { m.updateCheckDetails('k1', { dueDate: '2026-12-28' }); } catch (e) { eDue = e.message; }
    const ck = JSON.parse(localStorage.getItem('erp_checks')).find((c) => c.id === 'k1');
    const rc = JSON.parse(localStorage.getItem('erp_receipts')).find((r) => r.id === 'r1');
    return { eAmount, eDue, amount: ck.amount, dueDate: ck.dueDate, receiptAmount: rc.amount };
  });
  ok(/مقفولة|مرفوض/.test(blocked.eAmount) && blocked.amount === 5000 && blocked.receiptAmount === 5000, 'تعديل مبلغ شيك في سنة مقفولة مرفوض والمبلغ زي ما هو', blocked);
  ok(/مقفولة|مرفوض/.test(blocked.eDue) && blocked.dueDate === '2026-12-20', 'تعديل تاريخ الاستحقاق في سنة مقفولة مرفوض', blocked);

  // ٤) تعديل حقول الحالة (ملاحظات) مسموح، وحركة جديدة في 2026 لسه ممنوعة
  const misc = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    let eNote = '';
    try { m.updateCheckDetails('k1', { notes: 'ملاحظة بعد القفل' }); } catch (e) { eNote = e.message; }
    const newRec = m.addRecord('erp_receipts', { customerId: 'c1', amount: 100, method: 'cash', date: '2026-12-23' });
    const rec2026 = m.addRecord('erp_receipts', { customerId: 'c1', amount: 100, method: 'cash', date: '2026-12-24' });
    const ck = JSON.parse(localStorage.getItem('erp_checks')).find((c) => c.id === 'k1');
    return { eNote, note: ck.notes, newRec: !!newRec, rec2026: !!rec2026, count: JSON.parse(localStorage.getItem('erp_receipts')).length };
  });
  ok(!misc.eNote && misc.note === 'ملاحظة بعد القفل', 'تعديل ملاحظات الشيك مسموح في سنة مقفولة', misc);
  ok(misc.rec2026 === false && misc.count === 2, 'إضافة سند قبض بتاريخ 2026 لسه ممنوعة بعد القفل', misc);

  // ٥) السجل فيه الحركتين + تسجيل الاستثناء
  const audit = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    const log = m.getAll('erp_audit_log').map((a) => a.action);
    return { hasClear: log.includes('تحصيل شيك'), hasBounce: log.includes('شيك مرتد'), hasLockNote: log.includes('تعديل على سنة مقفولة'), count: log.length };
  });
  ok(audit.hasClear && audit.hasBounce, 'السجل فيه التحصيل والارتداد', audit);
  ok(audit.hasLockNote, 'السجل بيسجّل إن التغيير حصل على سنة مقفولة', audit);

  const banner = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    m.addRecord('erp_receipts', { customerId: 'c1', amount: 100, method: 'cash', date: '2026-12-26' });
    const el = document.getElementById('yearLockBanner');
    return { txt: el ? el.innerText.replace(/\s+/g, ' ').trim() : '', href: el ? (el.querySelector('a') || {}).getAttribute && el.querySelector('a').getAttribute('href') : '' };
  });
  ok(/مقفولة/.test(banner.txt) && /فك القفل/.test(banner.txt) && /أرصدة البداية/.test(banner.txt), 'رسالة الرفض ظاهرة فوق الصفحة وبتقول السنة مقفولة وإن فك القفل من كارت بداية سنة جديدة', banner);
  ok(banner.href === 'sap-accounts.html#yearStartCard', 'الرسالة فيها لينك مباشر لكارت بداية سنة جديدة', banner);

  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\n${fail ? 'FAILURES' : 'ALL PASS'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
