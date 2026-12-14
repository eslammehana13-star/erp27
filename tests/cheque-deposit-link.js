// شيك قديم/مستورد مالوش سند بيتقفل «اتغطّى بإيداع»:
// - الاختيار بيظهر دايمًا (حتى لو سند واحد) وفيه «سجّل سند جديد بدل ده»
// - ممكن أكتر من سند يغطّوا الشيك، والمجموع الناقص بيترفض بالكام الناقص
// - مفيش سند جديد لما نربط سندات مسجّلة، والتراجع بيرجّع كل حاجة زي ما كانت
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SEED = `(async () => {
  const m = await import('/erp-data-layer.js?v=rz1');
  const K = m.STORAGE_KEYS;
  localStorage.clear();
  localStorage.setItem(K.CUSTOMERS, JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
  localStorage.setItem(K.PRODUCTS, JSON.stringify([{ id: 'p1', sku: 'M1', name: 'موديل', basePrice: 100, category: 'عام' }]));
  localStorage.setItem(K.SETTINGS, JSON.stringify({ tradeDealers: ['T01'] }));
  return m;
})()`;

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);

  const run = (fn) => p.evaluate(async (seedSrc, bodySrc) => {
    const m = await (0, eval)(seedSrc);
    const K = m.STORAGE_KEYS;
    const body = new Function('m', 'K', 'return (' + bodySrc + ')()');
    return await body(m, K);
  }, SEED, fn.toString());

  // ---------- 1) سند واحد مسجّل: بيظهر كاختيار، وينفع أرفضه وأسجّل سند جديد ----------
  const one = await run(async function () {
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 80, unitPrice: 100 }], date: '2026-11-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-11-02');
    m.recordReceipt({ customerId: 'c1', amount: 3000, date: '2026-12-02', method: 'cash', note: 'كاش' });
    m.addRecord(K.CHECKS, { id: 'k1', customerId: 'c1', receiptId: null, amount: 3000, checkNumber: '9001', bankName: 'بنك', dueDate: '2026-11-20', deliveryType: 'bank', status: 'deposited_bank', receivedDate: '2026-11-10' });
    const pv = m.previewCloseCheck('k1', { reason: 'covered_deposit', keepReceipt: true });
    let noChoice = '';
    try { m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true }); } catch (e) { noChoice = e.message; }
    const beforeLink = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length };
    m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true, linkReceiptIds: [pv.deposits[0].id] });
    const linked = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length };
    const auditLink = m.getAll(K.AUDIT_LOG).slice(-1)[0].details;
    m.reopenCheck('k1');
    const undone = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length, voided: m.getAll(K.RECEIPTS).some((r) => r.voided), settledBy: m.getAll(K.RECEIPTS)[0].settledBy || null };
    // نفس الحالة بس باختيار «سجّل سند جديد»
    m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true, recordNewReceipt: true });
    const fresh = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length, audit: m.getAll(K.AUDIT_LOG).slice(-1)[0].details };
    return { pv: pv.deposits, noChoice, beforeLink, linked, auditLink, undone, fresh };
  });
  ok(one.pv.length === 1 && one.pv[0].methodLabel === 'نقدي' && one.pv[0].date === '2026-12-02', 'السند الوحيد بيظهر كاختيار (نقدي 3,000 — 2026-12-02)', one.pv);
  ok(/اختار السند/.test(one.noChoice), 'الإغلاق من غير قرار بيرفض ويطلب اختيار (مفيش ربط صامت)', one.noChoice);
  ok(one.linked.bal === one.beforeLink.bal && one.linked.n === one.beforeLink.n, 'الربط: الرصيد مااتغيّرش ومفيش سند جديد', { before: one.beforeLink, after: one.linked });
  ok(/ربط سند مسجّل: نقدي 3,000.00/.test(String(one.auditLink)), 'وسجل التدقيق بيسمّي السند وطريقته', one.auditLink);
  ok(one.undone.bal === one.beforeLink.bal && one.undone.n === one.beforeLink.n && !one.undone.voided && one.undone.settledBy === null, 'التراجع: السند زي ما كان (مش ملغي، وعلامته رجعت)', one.undone);
  ok(one.fresh.n === one.beforeLink.n + 1 && one.fresh.bal === one.beforeLink.bal - 3000 && /سجّل سند تحويل جديد/.test(String(one.fresh.audit)), 'رفض السند واختيار «سند جديد»: سند واحد اتسجّل والرصيد نزل 3,000', one.fresh);

  // ---------- 2) سندين مجموعهم 3,000 ----------
  const two = await run(async function () {
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 80, unitPrice: 100 }], date: '2026-11-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-11-02');
    m.recordReceipt({ customerId: 'c1', amount: 2000, date: '2026-12-01', method: 'cash', note: 'كاش أول' });
    m.recordReceipt({ customerId: 'c1', amount: 1000, date: '2026-12-04', method: 'cash', note: 'كاش تاني' });
    m.addRecord(K.CHECKS, { id: 'k1', customerId: 'c1', receiptId: null, amount: 3000, checkNumber: '9001', bankName: 'بنك', dueDate: '2026-11-20', deliveryType: 'bank', status: 'deposited_bank', receivedDate: '2026-11-10' });
    const pv = m.previewCloseCheck('k1', { reason: 'covered_deposit', keepReceipt: true });
    const before = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length };
    let short = '';
    try { m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true, linkReceiptIds: [pv.deposits.find((d) => d.amount === 2000).id] }); } catch (e) { short = e.message; }
    const stillOpen = m.getAll(K.CHECKS).find((c) => c.id === 'k1').status;
    const nAfterShort = m.getAll(K.RECEIPTS).length;
    const res = m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true, linkReceiptIds: pv.deposits.map((d) => d.id) });
    const after = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length };
    const ck = m.getAll(K.CHECKS).find((c) => c.id === 'k1');
    const audit = m.getAll(K.AUDIT_LOG).slice(-1)[0].details;
    const settled = m.getAll(K.RECEIPTS).filter((r) => r.settledBy === 'deposit').length;
    m.reopenCheck('k1');
    const undone = { bal: m.getCustomerBalance('c1'), settled: m.getAll(K.RECEIPTS).filter((r) => r.settledBy === 'deposit').length, n: m.getAll(K.RECEIPTS).length };
    return { pv: pv.deposits.map((d) => ({ a: d.amount, l: d.methodLabel, d: d.date })), before, short, stillOpen, nAfterShort, res, after, ck: { status: ck.status, ids: ck.linkedReceiptIds, receiptId: ck.receiptId }, audit, settled, undone };
  });
  ok(two.pv.length === 2, 'السندين الاتنين مرشحين (2,000 و1,000) رغم إن كل واحد لوحده أقل من الشيك', two.pv);
  ok(/ناقص 1,000.00/.test(String(two.short)) && two.stillOpen === 'deposited_bank' && two.nAfterShort === two.before.n, 'المجموع الناقص بيترفض وبينطق الناقص (1,000.00) والشيك بيفضل مفتوح', { short: two.short, status: two.stillOpen });
  ok(two.after.bal === two.before.bal && two.after.n === two.before.n, 'ربط السندين: الرصيد مااتغيّرش (5,000) ومفيش سند جديد', { before: two.before, after: two.after });
  ok(two.ck.status === 'covered_deposit' && two.ck.ids.length === 2 && two.settled === 2, 'الشيك مربوط بالسندين والاتنين متعلّم عليهم settledBy', { ck: two.ck, settled: two.settled });
  ok(/ربط 2 سندات مسجّلة: نقدي 1,000.00/.test(String(two.audit)) && /\+ نقدي 2,000.00/.test(String(two.audit)) && /المجموع 3,000.00/.test(String(two.audit)), 'وسجل التدقيق بيسمّي السندين والمجموع', two.audit);
  ok(two.undone.bal === two.before.bal && two.undone.settled === 0 && two.undone.n === two.before.n, 'التراجع فكّ الربط ورجّع السندين زي ما كانوا', two.undone);

  // ---------- 3) الشاشة: قايمة اختيار + مجموع بيتحرّك + «سند جديد» ----------
  await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const K = m.STORAGE_KEYS;
    localStorage.clear();
    localStorage.setItem(K.CUSTOMERS, JSON.stringify([{ id: 'c1', name: 'تاجر الاختيار', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem(K.PRODUCTS, JSON.stringify([{ id: 'p1', sku: 'M1', name: 'موديل', basePrice: 100, category: 'عام' }]));
    localStorage.setItem(K.SETTINGS, JSON.stringify({ tradeDealers: ['T01'] }));
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 80, unitPrice: 100 }], date: '2026-11-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-11-02');
    m.recordReceipt({ customerId: 'c1', amount: 2000, date: '2026-12-01', method: 'cash', note: 'كاش أول' });
    m.recordReceipt({ customerId: 'c1', amount: 1000, date: '2026-12-04', method: 'cash', note: 'كاش تاني' });
    m.addRecord(K.CHECKS, { id: 'k1', customerId: 'c1', receiptId: null, amount: 3000, checkNumber: '9001', bankName: 'بنك', dueDate: '2026-11-20', deliveryType: 'bank', status: 'deposited_bank', receivedDate: '2026-11-10' });
  });
  await p.goto(BASE + '/checks.html', { waitUntil: 'domcontentloaded' }); await sleep(1100);
  await p.evaluate(() => { const btn = document.querySelector('button[data-ck="close"]'); if (btn) btn.click(); });
  await sleep(500);
  const dom = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const row = document.querySelector('tr[data-id]');
    const sel = row.querySelector('.c-reason'); sel.value = 'covered_deposit'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 300));
    const picks = [...row.querySelectorAll('.c-pick')];
    const labels = picks.map((i) => i.parentElement.textContent.trim());
    const total0 = row.querySelector('.c-total').textContent.trim();
    picks.forEach((i) => { i.checked = true; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 250));
    const totalAll = row.querySelector('.c-total').textContent.trim();
    const stillChecked = row.querySelectorAll('.c-pick:checked').length;
    row.querySelector('button[data-close-save]').click();
    await new Promise((r) => setTimeout(r, 400));
    const ck = m.getAll(m.STORAGE_KEYS.CHECKS).find((c) => c.id === 'k1');
    return { n: picks.length, labels, total0, totalAll, stillChecked, status: ck.status, ids: (ck.linkedReceiptIds || []).length, receipts: m.getAll(m.STORAGE_KEYS.RECEIPTS).length, hasNew: !!row.querySelector('.c-new') };
  });
  ok(dom.n === 2 && dom.labels.every((l) => /نقدي/.test(l) && /—/.test(l)), 'الشاشة بتعرض كل سند بطريقته ومبلغه وتاريخه', dom.labels);
  ok(dom.hasNew, 'وفي اختيار صريح «سجّل سند تحويل جديد بدل ده»', dom.hasNew);
  ok(/المجموع المختار: 0/.test(dom.total0) && /مغطّي/.test(dom.totalAll) && dom.stillChecked === 2, 'المجموع بيتحدّث مع الاختيار والاختيارات مابتضيعش', { total0: dom.total0, totalAll: dom.totalAll, stillChecked: dom.stillChecked });
  ok(dom.status === 'covered_deposit' && dom.ids === 2 && dom.receipts === 2, 'والحفظ ربط السندين من غير سند جديد', dom);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
