// شيك قديم مالوش سند بيتقفل «اتغطّى بإيداع»: لو الإيداع مسجّل أصلاً بيتـربط بيه (مفيش سند تاني)،
// ولو مفيش إيداع بيسجّل واحد. والتراجع بيرجّع الرصيد وقايمة السندات زي ما كانت بالظبط.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);

  const out = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    const setup = ({ withDeposit = true } = {}) => {
      localStorage.clear();
      localStorage.setItem(K.CUSTOMERS, JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
      localStorage.setItem(K.PRODUCTS, JSON.stringify([{ id: 'p1', sku: 'M1', name: 'موديل', basePrice: 100, category: 'عام' }]));
      localStorage.setItem(K.SETTINGS, JSON.stringify({ tradeDealers: ['T01'] }));
      const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 80, unitPrice: 100 }], date: '2026-11-01' });
      m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-11-02'); // مديونية 8,000
      if (withDeposit) m.recordReceipt({ customerId: 'c1', amount: 3000, date: '2026-12-01', method: 'bank_transfer', note: 'إيداع البنك' }); // 5,000
      // شيك مستورد قديم: مالوش سند قبض
      m.addRecord(K.CHECKS, { id: 'k1', customerId: 'c1', receiptId: null, amount: 3000, checkNumber: '9001', bankName: 'بنك', dueDate: '2026-11-20', deliveryType: 'bank', status: 'deposited_bank', receivedDate: '2026-11-10' });
    };
    const snap = () => ({ bal: m.getCustomerBalance('c1'), receipts: m.getAll(K.RECEIPTS).map((r) => ({ id: r.id, amount: r.amount, voided: !!r.voided, fromClose: r.fromCheckClose || null })) });

    // ---- 1) الحالة القديمة: إيداع مسجّل أصلاً ----
    setup();
    const before = snap();
    const pv = m.previewCloseCheck('k1', { reason: 'covered_deposit', keepReceipt: true });
    const closed = m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true, note: '' });
    const afterClose = snap();
    const ck1 = m.getAll(K.CHECKS).find((c) => c.id === 'k1');
    const audit1 = m.getAll(K.AUDIT_LOG).filter((a) => a.orderId === 'k1').slice(-1)[0];
    const re = m.reopenCheck('k1', { note: 'تراجع' });
    const afterUndo = snap();
    const ck1b = m.getAll(K.CHECKS).find((c) => c.id === 'k1');

    // ---- 2) شيك مالوش إيداع مسجّل: بيسجّل واحد ----
    setup({ withDeposit: false });
    m.addRecord(K.CHECKS, { id: 'k2', customerId: 'c1', receiptId: null, amount: 2000, checkNumber: '9002', bankName: 'بنك', dueDate: '2026-11-25', deliveryType: 'bank', status: 'holding', receivedDate: '2026-11-10' });
    const b2 = snap();
    m.closeCheck('k2', { reason: 'covered_deposit', keepReceipt: true, note: '' });
    const a2 = snap();
    const audit2 = m.getAll(K.AUDIT_LOG).filter((a) => a.orderId === 'k2').slice(-1)[0];
    m.reopenCheck('k2', { note: 'تراجع' });
    const u2 = snap();

    // ---- 3) أكتر من إيداع: بيطلب اختيار، وبيربط اللي يختاره ----
    setup();
    m.recordReceipt({ customerId: 'c1', amount: 3000, date: '2026-12-03', method: 'bank_transfer', note: 'إيداع تاني' });
    const bal3Before = m.getCustomerBalance('c1');
    const pv3 = m.previewCloseCheck('k1', { reason: 'covered_deposit', keepReceipt: true });
    let err3 = '';
    try { m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true }); } catch (e) { err3 = e.message; }
    const pick = pv3.deposits[pv3.deposits.length - 1];
    m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true, linkReceiptId: pick.id });
    const ck3 = m.getAll(K.CHECKS).find((c) => c.id === 'k1');
    const bal3 = m.getCustomerBalance('c1');

    return { bal3Before, before, pvDeposits: pv.deposits, closed, afterClose, ck1: { status: ck1.status, receiptId: ck1.receiptId, linked: !!ck1.linkedExistingReceipt }, audit1: audit1 && audit1.details, re: re && re.status, afterUndo, ck1b: { status: ck1b.status, receiptId: ck1b.receiptId }, b2, a2, audit2: audit2 && audit2.details, u2, pv3: pv3.deposits, err3, ck3: { receiptId: ck3.receiptId, linked: !!ck3.linkedExistingReceipt }, bal3 };
  });

  console.log('NUMBERS ' + JSON.stringify(out));

  ok(out.pvDeposits.length === 1 && out.pvDeposits[0].amount === 3000 && out.pvDeposits[0].date === '2026-12-01', 'المعاينة بتلاقي الإيداع المسجّل (3,000 — 2026-12-01)', out.pvDeposits);
  ok(out.afterClose.bal === 5000, 'الإغلاق مايزوّدش فلوس: الرصيد فضل 5,000 مش 2,000', { before: out.before.bal, after: out.afterClose.bal });
  ok(out.afterClose.receipts.length === out.before.receipts.length, 'مفيش سند جديد اتسجل (نفس عدد السندات)', { before: out.before.receipts.length, after: out.afterClose.receipts.length });
  ok(out.ck1.status === 'covered_deposit' && out.ck1.receiptId === out.before.receipts[0].id && out.ck1.linked, 'الشيك اتقفل «اتغطّى بإيداع» ومربوط بالإيداع الموجود', out.ck1);
  ok(/ربط سند مسجّل: تحويل بنكي/.test(String(out.audit1)) && !/سجّل سند تحويل جديد/.test(String(out.audit1)), 'سجل التدقيق بيقول إنه ربط سند مسجّل وبيسمّي طريقته', out.audit1);

  ok(out.afterUndo.bal === 5000 && out.afterUndo.receipts.length === out.before.receipts.length && out.afterUndo.receipts.every((r) => !r.voided), 'التراجع: الرصيد 5,000 والإيداع المسجّل زي ما هو (مش ملغي)', out.afterUndo);
  ok(out.ck1b.status === 'deposited_bank' && !out.ck1b.receiptId, 'والشيك رجع حالته (مودع بالبنك) من غير سند', out.ck1b);

  ok(out.a2.bal === 6000 && out.a2.receipts.length === out.b2.receipts.length + 1, 'شيك مالوش إيداع: الإغلاق سجّل سند واحد (الرصيد 8,000 → 6,000)', { before: out.b2.bal, after: out.a2.bal, n: out.a2.receipts.length });
  ok(/سجّل سند تحويل جديد/.test(String(out.audit2)), 'وسجل التدقيق بيقول إنه سجّل سند جديد', out.audit2);
  ok(out.u2.bal === 8000 && out.u2.receipts.length === out.b2.receipts.length, 'التراجع من المسار التاني شال السند اللي الإغلاق عمله ورجّع الرصيد 8,000', { bal: out.u2.bal, n: out.u2.receipts.length });

  ok(out.pv3.length === 2 && /اختار أنهي واحد/.test(out.err3), 'أكتر من إيداع: الإغلاق بيطلب اختيار ويسمّي المبلغ والتاريخ', { pv3: out.pv3, err3: out.err3 });
  ok(out.ck3.receiptId === out.pv3[out.pv3.length - 1].id && out.bal3 === out.bal3Before, 'وبيربط الإيداع اللي اتختار من غير ما يزوّد فلوس', { ck3: out.ck3, before: out.bal3Before, after: out.bal3 });

  // ---------- 4) سند كاش مسجّل: مرشّح برضه، ومفيش سند جديد ----------
  const cashCase = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    localStorage.clear();
    localStorage.setItem(K.CUSTOMERS, JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem(K.PRODUCTS, JSON.stringify([{ id: 'p1', sku: 'M1', name: 'موديل', basePrice: 100, category: 'عام' }]));
    localStorage.setItem(K.SETTINGS, JSON.stringify({ tradeDealers: ['T01'] }));
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 80, unitPrice: 100 }], date: '2026-11-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-11-02');
    m.recordReceipt({ customerId: 'c1', amount: 3000, date: '2026-12-02', method: 'cash', note: 'دفع كاش قبل الميعاد' }); // 5,000
    m.addRecord(K.CHECKS, { id: 'k1', customerId: 'c1', receiptId: null, amount: 3000, checkNumber: '9001', bankName: 'بنك', dueDate: '2026-11-20', deliveryType: 'bank', status: 'deposited_bank', receivedDate: '2026-11-10' });
    const before = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length };
    const pv = m.previewCloseCheck('k1', { reason: 'covered_deposit', keepReceipt: true });
    m.closeCheck('k1', { reason: 'covered_deposit', keepReceipt: true });
    const after = { bal: m.getCustomerBalance('c1'), n: m.getAll(K.RECEIPTS).length };
    const ck = m.getAll(K.CHECKS).find((c) => c.id === 'k1');
    const rec = m.getAll(K.RECEIPTS).find((r) => r.id === ck.receiptId) || {};
    const audit = m.getAll(K.AUDIT_LOG).slice(-1)[0];
    return { before, after, pv: pv.deposits, ck: { status: ck.status, receiptId: ck.receiptId, linked: !!ck.linkedExistingReceipt }, rec: { method: rec.method, settledBy: rec.settledBy, voided: !!rec.voided }, audit: audit && audit.details };
  });
  ok(cashCase.pv.length === 1 && cashCase.pv[0].method === 'cash' && cashCase.pv[0].methodLabel === 'نقدي', 'سند الكاش بقى مرشّح وطريقته ظاهرة (نقدي)', cashCase.pv);
  ok(cashCase.after.bal === cashCase.before.bal && cashCase.after.n === cashCase.before.n, 'قفل الشيك على سند كاش مسجّل: مفيش سند جديد والرصيد مااتغيّرش', { before: cashCase.before, after: cashCase.after });
  ok(cashCase.ck.linked && cashCase.rec.settledBy === 'deposit' && !cashCase.rec.voided, 'السند اتعلّم عليه settledBy=deposit زي مسار سند الشيك', cashCase.rec);
  ok(/ربط سند مسجّل: نقدي/.test(String(cashCase.audit)), 'وسجل التدقيق بيسمّي السند وطريقته', cashCase.audit);

  // ---------- 5) الاختيار مايتلغيش عند إعادة الرسم، واللي بيتختار هو اللي بيتربط ----------
  await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    localStorage.clear();
    localStorage.setItem(K.CUSTOMERS, JSON.stringify([{ id: 'c1', name: 'تاجر الاختيار', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem(K.PRODUCTS, JSON.stringify([{ id: 'p1', sku: 'M1', name: 'موديل', basePrice: 100, category: 'عام' }]));
    localStorage.setItem(K.SETTINGS, JSON.stringify({ tradeDealers: ['T01'] }));
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 80, unitPrice: 100 }], date: '2026-11-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-11-02');
    m.recordReceipt({ customerId: 'c1', amount: 3000, date: '2026-12-01', method: 'cash', note: 'كاش' });
    m.recordReceipt({ customerId: 'c1', amount: 5000, date: '2026-12-03', method: 'bank_transfer', note: 'تحويل' });
    m.addRecord(K.CHECKS, { id: 'k1', customerId: 'c1', receiptId: null, amount: 3000, checkNumber: '9001', bankName: 'بنك', dueDate: '2026-11-20', deliveryType: 'bank', status: 'deposited_bank', receivedDate: '2026-11-10' });
  });
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/checks.html', { waitUntil: 'domcontentloaded' }); await sleep(1100);
  await p.evaluate(() => { const b = document.querySelector('button[data-ck="close"]'); if (b) b.click(); });
  await sleep(500);
  const dom = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const row = document.querySelector('tr[data-id]');
    const sel = row.querySelector('.c-reason'); sel.value = 'covered_deposit'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    const link = row.querySelector('.c-link');
    const opts = [...link.options].map((o) => ({ v: o.value, t: o.textContent }));
    const target = opts.find((o) => o.t.includes('5,000')) || opts[opts.length - 1];
    link.value = target.v;
    link.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 250));
    const afterChange = row.querySelector('.c-link').value;
    row.querySelector('button[data-close-save]').click();
    await new Promise((r) => setTimeout(r, 400));
    const ck = m.getAll(m.STORAGE_KEYS.CHECKS).find((c) => c.id === 'k1');
    return { opts, target: target.v, afterChange, receiptId: ck.receiptId, status: ck.status, n: m.getAll(m.STORAGE_KEYS.RECEIPTS).length };
  });
  ok(dom.opts.length === 2 && dom.opts.some((o) => o.t.includes('نقدي')) && dom.opts.some((o) => o.t.includes('تحويل بنكي')), 'الاختيار بيعرض الطريقتين بالمبلغ والتاريخ', dom.opts);
  ok(dom.afterChange === dom.target, 'الاختيار فضل زي ما هو بعد إعادة الرسم', { picked: dom.target, after: dom.afterChange });
  ok(dom.receiptId === dom.target && dom.status === 'covered_deposit' && dom.n === 2, 'والإغلاق ربط السند اللي اتختار (5,000) من غير سند جديد', { receiptId: dom.receiptId, target: dom.target, n: dom.n });

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
