// حركة الشيك من المكتب للبنك، ومسار رجوع لشيك اتحصّل بالغلط — من الشاشة ومن طبقة البيانات.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));

  const seed = async (checks) => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
    await p.evaluate((checks) => {
      localStorage.clear();
      localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
      localStorage.setItem('erp_checks', JSON.stringify(checks));
      localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
    }, checks);
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(800);
  };

  const openPage = async (status) => {
    await p.goto(BASE + '/checks.html', { waitUntil: 'domcontentloaded' }); await sleep(1400);
    await p.evaluate((s) => { const f = document.getElementById('f_status'); f.value = s; f.dispatchEvent(new Event('change', { bubbles: true })); }, status);
    await sleep(600);
  };

  const hook = () => p.evaluate(() => {
    window.__alerts = []; window.__confirms = [];
    window.alert = (m) => { window.__alerts.push(String(m)); };
    window.confirm = (m) => { window.__confirms.push(String(m)); return true; };
  });

  const ck = (id, status, extra) => ({ id, customerId: 'c1', checkNumber: 'CH-' + id, bankName: 'بنك', amount: 2500, dueDate: '2026-12-20', deliveryType: 'office', status, ...extra });

  // ---------- 1) شيك في المكتب: زرار الإيداع بالبنك موجود وشغال ----------
  await seed([ck('k1', 'delivered_office')]);
  await openPage('delivered_office');
  const btn1 = await p.evaluate(() => {
    const b = document.querySelector('[data-ck="bank"]');
    return { has: !!b, label: b ? b.textContent.trim() : '' };
  });
  ok(btn1.has, 'شيك «تم التسليم للمكتب» عنده زرار إيداع بالبنك', btn1);
  await hook();
  await p.evaluate(() => { const b = document.querySelector('[data-ck="bank"]'); if (b) b.click(); });
  await sleep(900);
  const st1 = await p.evaluate(() => JSON.parse(localStorage.getItem('erp_checks') || '[]')[0].status);
  ok(st1 === 'deposited_bank', 'والضغط عليه بينقله «تم الإيداع بالبنك»', st1);

  // ---------- 2) شيك اتحصّل: مفيش تحصيل تاني، وفيه تراجع ----------
  await seed([ck('k2', 'cleared', { clearedFrom: 'deposited_bank', clearedDate: '2026-12-01T10:00:00.000Z' })]);
  await openPage('cleared');
  const btns = await p.evaluate(() => ({
    clear: !!document.querySelector('[data-ck="clear"]'),
    unclear: !!document.querySelector('[data-ck="unclear"]'),
    label: (document.querySelector('[data-ck="unclear"]') || {}).textContent || '',
  }));
  ok(!btns.clear, 'الشيك المتحصّل مالوش زرار تحصيل تاني', btns);
  ok(btns.unclear, 'وفيه زرار «تراجع عن التحصيل»', btns);

  await hook();
  await p.evaluate(() => { const b = document.querySelector('[data-ck="unclear"]'); if (b) b.click(); });
  await sleep(1000);
  const after = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const c = JSON.parse(localStorage.getItem('erp_checks') || '[]')[0];
    const log = m.getCheckAuditLog ? m.getCheckAuditLog('k2') : [];
    return { status: c.status, clearedDate: c.clearedDate || null, log: (log || []).map((x) => x.action) };
  });
  ok(after.status === 'deposited_bank', 'التراجع رجّع الشيك للحالة اللي كان عليها (مش للحيازة)', after.status);
  ok(after.clearedDate === null, 'وتاريخ التحصيل اتشال', after.clearedDate);
  ok(after.log.some((a) => /تراجع عن تحصيل/.test(a)), 'والحركة متسجلة في سجل التدقيق', after.log);

  // ---------- 3) طبقة البيانات: التحصيل بيسجّل الحالة السابقة، والتراجع بيرفض غير المتحصّل ----------
  await seed([ck('k3', 'deposited_bank')]);
  const dl = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    m.markCheckCleared('k3');
    const c1 = m.getAll(m.STORAGE_KEYS.CHECKS).find((x) => x.id === 'k3');
    let err = '';
    try { m.revertCheckClearance('k3'); m.revertCheckClearance('k3'); } catch (e) { err = e.message; }
    const c2 = m.getAll(m.STORAGE_KEYS.CHECKS).find((x) => x.id === 'k3');
    return { clearedFrom: c1.clearedFrom, afterRevert: c2.status, err };
  });
  ok(dl.clearedFrom === 'deposited_bank', 'التحصيل بيسجّل إن الشيك كان مودَع في البنك', dl.clearedFrom);
  ok(dl.afterRevert === 'deposited_bank', 'والتراجع بيرجّعه لنفس الحالة', dl.afterRevert);
  ok(/التراجع ده للشيكات المتحصّلة بس/.test(dl.err), 'والتراجع التاني مرفوض برسالة واضحة', dl.err);

  // ---------- 4) الفلوس: الرصيد والمتاح من حد الائتمان قبل التحصيل وبعد التراجع ----------
  const money = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const snap = (id) => {
      const c = m.getAll(m.STORAGE_KEYS.CUSTOMERS).find((x) => x.id === id);
      const bal = Math.round(m.getCustomerBalance(id) * 100) / 100;
      return { balance: bal, available: Math.round(((Number(c.creditLimit) || 0) - bal) * 100) / 100, over: m.getOverCreditLimitCustomers().some((x) => x.id === id) };
    };
    const fresh = (id, limit, opening) => {
      m.saveTable(m.STORAGE_KEYS.CUSTOMERS, [{ id, name: 'تاجر ' + id, code: 'C-' + id, payType: 'credit', creditLimit: limit, openingBalance: opening, openingBalanceDate: '2026-01-01', createdAt: '2025-01-01T00:00:00Z' }]);
      m.saveTable(m.STORAGE_KEYS.RECEIPTS, []);
      m.saveTable(m.STORAGE_KEYS.CHECKS, []);
      m.saveTable(m.STORAGE_KEYS.LEDGER_ADJUSTMENTS, []);
    };
    const out = {};

    // أ) شيك اتسجل كتحصيل (سند قبض) واتحصّل بعد التسليم للمكتب
    fresh('ca', 10000, 5000);
    out.a = { before: snap('ca') };
    const r1 = m.recordReceipt({ customerId: 'ca', amount: 2500, method: 'check', date: '2026-12-01', checkDetails: { checkNumber: 'P1', bankName: 'بنك', dueDate: '2026-12-20', deliveryType: 'office' } });
    const ck1 = m.getAll(m.STORAGE_KEYS.CHECKS)[0];
    out.a.afterReceipt = snap('ca');
    m.updateCheckDelivery(ck1.id, { status: 'delivered_office' });
    m.updateCheckDelivery(ck1.id, { status: 'deposited_bank' });
    m.markCheckCleared(ck1.id);
    out.a.afterClear = snap('ca');
    m.revertCheckClearance(ck1.id);
    out.a.afterRevert = snap('ca');
    out.a.receiptLive = !m.getAll(m.STORAGE_KEYS.RECEIPTS).find((x) => x.id === r1.id).voided;

    // ب) شيك وصل بإيداع بنكي (deliveryType bank) واتحصّل من البنك
    fresh('cb', 10000, 5000);
    out.b = { before: snap('cb') };
    m.recordReceipt({ customerId: 'cb', amount: 3000, method: 'check', date: '2026-12-01', checkDetails: { checkNumber: 'P2', bankName: 'بنك', dueDate: '2026-12-20', deliveryType: 'bank' } });
    const ck2 = m.getAll(m.STORAGE_KEYS.CHECKS)[0];
    out.b.afterReceipt = snap('cb');
    m.updateCheckDelivery(ck2.id, { status: 'deposited_bank' });
    m.markCheckCleared(ck2.id);
    out.b.afterClear = snap('cb');
    m.revertCheckClearance(ck2.id);
    out.b.afterRevert = snap('cb');

    // ج) شيك اتغطّى بإيداع (اتقفل بالسبب) — التراجع عن التحصيل لازم يرفضه ومايحركش فلوس
    fresh('cc', 10000, 5000);
    out.c = { before: snap('cc') };
    m.recordReceipt({ customerId: 'cc', amount: 4000, method: 'check', date: '2026-12-01', checkDetails: { checkNumber: 'P3', bankName: 'بنك', dueDate: '2026-12-20', deliveryType: 'office' } });
    const ck3 = m.getAll(m.STORAGE_KEYS.CHECKS)[0];
    m.closeCheck(ck3.id, { reason: 'covered_deposit', keepReceipt: false });
    out.c.afterCover = snap('cc');
    let cerr = '';
    try { m.revertCheckClearance(ck3.id); } catch (e) { cerr = e.message; }
    out.c.afterRefused = snap('cc');
    out.c.err = cerr;
    return out;
  });
  const eq = (x, y) => x.balance === y.balance && x.available === y.available;
  ok(eq(money.a.before, { balance: 5000, available: 5000 }), 'أ) تاجر عليه 5000 وحد 10000: متاح 5000 قبل أي شيك', money.a.before);
  ok(eq(money.a.afterReceipt, { balance: 2500, available: 7500 }), 'أ) سند الشيك 2500 نقل الرصيد لـ2500 والمتاح لـ7500', money.a.afterReceipt);
  ok(eq(money.a.afterClear, money.a.afterReceipt), 'أ) التحصيل ما حرّكش الرصيد ولا المتاح', { clear: money.a.afterClear, receipt: money.a.afterReceipt });
  ok(eq(money.a.afterRevert, money.a.afterClear), 'أ) والتراجع عن التحصيل ما حرّكش ولا رقم', { revert: money.a.afterRevert, clear: money.a.afterClear });
  ok(money.a.receiptLive, 'أ) وسند القبض فضل ساري بعد التراجع', money.a.receiptLive);

  ok(eq(money.b.afterReceipt, { balance: 2000, available: 8000 }), 'ب) شيك الإيداع 3000: الرصيد 2000 والمتاح 8000', money.b.afterReceipt);
  ok(eq(money.b.afterClear, money.b.afterReceipt) && eq(money.b.afterRevert, money.b.afterClear), 'ب) التحصيل والتراجع ما غيّروش أي رقم في حالة الإيداع', { clear: money.b.afterClear, revert: money.b.afterRevert });

  ok(money.c.afterCover.balance === 5000, 'ج) شيك «اتغطّى بإيداع» رجّع الرصيد 5000 (السند اتلغى)', money.c.afterCover);
  ok(/للشيكات المتحصّلة بس/.test(money.c.err), 'ج) والتراجع عن التحصيل بيرفض شيك مقفول بسبب', money.c.err);
  ok(eq(money.c.afterRefused, money.c.afterCover), 'ج) والرفض ما حرّكش أي رقم', { after: money.c.afterRefused, cover: money.c.afterCover });

  // ---------- د) شيك اتحصّل: لازم يوصله من الشاشة زي ما بتفتح، من غير ما يدوّر في فلتر الحالة ----------
  await seed([ck('k9', 'cleared', { clearedDate: '2026-12-05', clearedFrom: 'deposited_bank' }), ck('k8', 'deposited_bank')]);
  await p.goto(BASE + '/checks.html', { waitUntil: 'domcontentloaded' }); await sleep(1400);
  await hook();
  const d0 = await p.evaluate(() => {
    const chip = document.getElementById('btnCleared');
    const rows = [...document.querySelectorAll('tbody tr')].map((r) => r.textContent);
    return { hasChip: !!chip, label: chip ? chip.textContent.replace(/\s+/g, ' ').trim() : '', disabled: chip ? chip.disabled : null,
      filter: document.getElementById('f_status').value, visibleCleared: rows.some((r) => r.includes('CH-k9')), unclearBtn: !!document.querySelector('[data-ck="unclear"]') };
  });
  ok(d0.hasChip && d0.label === 'متحصّل (1)' && d0.disabled === false, 'زرار «متحصّل (1)» جنب فلتر الحالة على الشاشة زي ما بتفتح', d0);
  ok(d0.filter === 'open' && !d0.visibleCleared && !d0.unclearBtn, 'والشيك المتحصّل مش ظاهر في «المفتوحة» (المشكلة اللي اتقاست)', d0);

  await p.evaluate(() => document.getElementById('btnCleared').click()); await sleep(500);
  const d1 = await p.evaluate(() => ({ filter: document.getElementById('f_status').value, rows: [...document.querySelectorAll('tbody tr')].map((r) => r.textContent), unclear: !!document.querySelector('[data-ck="unclear"]'), on: document.getElementById('btnCleared').classList.contains('on') }));
  ok(d1.filter === 'cleared' && d1.unclear && d1.rows.some((r) => r.includes('CH-k9')), 'نقرة واحدة على الزرار: القائمة بقت المتحصّل وفيه زرار «تراجع عن التحصيل»', d1);

  await p.evaluate(() => document.querySelector('[data-ck="unclear"]').click()); await sleep(700);
  const d2 = await p.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('erp_checks') || '[]').find((c) => c.id === 'k9');
    return { status: st && st.status, alerts: window.__alerts.slice(-1), chip: document.getElementById('clearedN').textContent, disabled: document.getElementById('btnCleared').disabled };
  });
  ok(d2.status === 'deposited_bank', 'نقرة تانية على «تراجع عن التحصيل»: الشيك رجع «تم الإيداع بالبنك»', d2);
  ok(d2.chip === '0' && d2.disabled === true, 'والزرار بقى متحصّل (0) ومقفول', d2);
  ok(d2.alerts.length === 1 && /الشيك رجع/.test(d2.alerts[0]), 'وبيقول له إن الشيك رجع لحالته', d2.alerts);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
