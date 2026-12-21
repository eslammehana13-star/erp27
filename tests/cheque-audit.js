// كل حركة على شيك (تعديل مبلغ، تسليم، تحصيل) لازم تسيب صف في سجل التدقيق،
// والحركة الغلط (تحصيل شيك متحصّل، ارتداد شيك متحصّل) تترفض في طبقة البيانات.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => { try { await d.accept(); } catch (e) {} });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  const r = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const rc = m.recordReceipt({ customerId: 'c1', amount: 5000, method: 'check', date: '2026-12-01', checkDetails: { checkNumber: '777', bankName: 'بنك مصر', dueDate: '2026-12-20' } });
    const ck = m.getAll(m.STORAGE_KEYS.CHECKS)[0];
    const out = { id: ck.id, afterCreate: m.getCheckAuditLog(ck.id).length };
    m.updateCheckDetails(ck.id, { amount: 7000 });
    out.afterEdit = m.getCheckAuditLog(ck.id).length;
    out.receiptAmount = m.getAll(m.STORAGE_KEYS.RECEIPTS)[0].amount;
    m.updateCheckDelivery(ck.id, { status: 'delivered_office' });
    m.markCheckCleared(ck.id);
    out.afterClear = m.getCheckAuditLog(ck.id).length;
    out.actions = m.getCheckAuditLog(ck.id).map((a) => a.action);
    try { m.markCheckCleared(ck.id); out.doubleClear = 'ACCEPTED'; } catch (e) { out.doubleClear = e.message; }
    try { m.markCheckBounced(ck.id); out.bounceCleared = 'ACCEPTED'; } catch (e) { out.bounceCleared = e.message; }
    out.finalStatus = m.getAll(m.STORAGE_KEYS.CHECKS)[0].status;
    out.receiptVoided = !!m.getAll(m.STORAGE_KEYS.RECEIPTS)[0].voided;
    return out;
  });
  ok(r.receiptAmount === 7000, 'تعديل مبلغ الشيك عدّل سند القبض (7000)', r.receiptAmount);
  ok(r.afterEdit === 1, 'تعديل المبلغ ساب صف في سجل التدقيق', { afterEdit: r.afterEdit, actions: r.actions });
  ok(r.afterClear === 3, 'التسليم والتحصيل سابوا صفوف كمان (3 صفوف)', { afterClear: r.afterClear, actions: r.actions });
  ok(r.actions.includes('تعديل شيك') && r.actions.includes('تحصيل شيك'), 'السجل فيه التعديل والتحصيل', r.actions);
  ok(String(r.doubleClear).includes('الشيك حالته'), 'تحصيل شيك متحصّل اترفض', r.doubleClear);
  ok(String(r.bounceCleared).includes('الشيك حالته'), 'تحويل شيك متحصّل لمرتد اترفض', r.bounceCleared);
  ok(r.finalStatus === 'cleared' && r.receiptVoided === false, 'الشيك فضل متحصّل وسند القبض ما اتلغاش', { st: r.finalStatus, voided: r.receiptVoided });
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 3));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
