// مسارات الاستيراد بتقرا التاريخ بالقارئ الوحيد، والإجمالي المعروض = مجموع الصفوف، ومدى العقد بالأيام.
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

  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر تاني', code: 'T02', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c3', name: 'تاجر تالت', code: 'T03', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c4', name: 'تاجر رابع', code: 'T04', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c6', name: 'تاجر سادس', code: 'T06', payType: 'credit', openingBalance: 0, openingBalanceDate: null, createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', sku: 'BGS-100', name: 'بوتاجاز ٦٠', basePrice: 100, category: 'بوتاجازات' },
      { id: 'p2', sku: 'MDA-1', name: 'غسالة', basePrice: 100, category: 'MDA' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02', 'T03', 'T04', 'T06'] }));
  });

  const out = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    const header = 'كود العميل\tالتاريخ\tنوع الحركة\tالمبلغ\tملاحظة\tرقم المستند\n';
    const run = (dateStr) => {
      localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
      const r = m.importLedgerAdjustments(header + `T01\t${dateStr}\tشيك مرتد\t300\t\tD1\n`);
      const rows = m.getAll(K.LEDGER_ADJUSTMENTS);
      return {
        imported: r.imported, bad: (r.skippedBadDate || []).length,
        storedDate: rows[0] ? rows[0].date : null,
        balance: m.getCustomerBalance('c1'),
        asOf: m.getCustomerBalanceAsOf('c1', '2026-12-31'),
        statementRows: m.getCustomerStatement('c1').filter((x) => x.ref !== 'opening').length,
        marchBalance: m.getCustomerBalanceAsOf('c1', '2026-03-20'),
        febBalance: m.getCustomerBalanceAsOf('c1', '2026-02-28'),
      };
    };
    const iso = run('2026-03-15');
    const slash = run('15/03/2026');
    const dotted = run('15.03.2026');
    const slashUs = run('05/03/2026');
    const impossible = run('31/02/2026');

    // الرصيد الافتتاحي بتاريخ مكتوب «15/03/2026» لازم يعمل قيد بداية متاريخ، والحركة اللي قبله تتشال
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    localStorage.setItem(K.BALANCE_ENTRIES, JSON.stringify([]));
    const obr = m.importOpeningBalances('كود العميل\tالرصيد الافتتاحي\tبتاريخ\nT02\t1000\t15/03/2026\nT03\t500\tمش تاريخ\n');
    const beRows = m.getAll(K.BALANCE_ENTRIES);
    m.importLedgerAdjustments(header + 'T02\t2026-03-01\tإشعار مدين\t400\t\tD2\n' + 'T02\t2026-04-01\tإشعار مدين\t100\t\tD3\n');
    const obTest = {
      updated: obr.updated, badDate: (obr.badDate || []).length,
      balanceDates: beRows.map((x) => x.date),
      bal: m.getCustomerBalance('c2'), // 1000 افتتاحي (مارس) + 100 (أبريل) — حركة 1 مارس قبل الرصيد الافتتاحي
    };

    // الإجمالي المعروض = مجموع صفوف التجار المعروضة بالقرش
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    localStorage.setItem(K.BALANCE_ENTRIES, JSON.stringify([]));
    localStorage.setItem(K.SALES_ORDERS, JSON.stringify([]));
    localStorage.setItem('erp_returns', JSON.stringify([]));
    const mk = (cid, price) => {
      const o = m.recordSale({ customerId: cid, items: [{ productId: 'p2', qty: 1, unitPrice: price }], date: '2026-05-10' });
      m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-05-10');
    };
    ['c1', 'c2', 'c3'].forEach((c) => mk(c, 38.002));
    const ov = m.getSalesOverview({ year: 2026, periodType: 'custom', months: [5] });
    const rows = m.getCustomerAnalysisRows({ year: 2026, periodType: 'custom', months: [5] });
    const rowSum = Math.round(rows.reduce((s, r) => s + r.curValue, 0) * 100) / 100;
    const rounding = { total: ov.current.value, rowSum, rows: rows.map((r) => r.curValue) };

    return { iso, slash, dotted, slashUs, impossible, obTest, rounding };
  });

  ok(out.iso.imported === 1 && out.iso.storedDate === '2026-03-15', 'ISO 2026-03-15 بيتخزّن زي ما هو', out.iso);
  ok(out.slash.imported === 1 && out.slash.storedDate === '2026-03-15', '«15/03/2026» بيتخزّن 2026-03-15 مش خام', out.slash);
  ok(out.dotted.imported === 1 && out.dotted.storedDate === '2026-03-15', '«15.03.2026» بيتخزّن 2026-03-15', out.dotted);
  // قاعدة الفاصل اللي اتحددت من ملفاته: الشرطة المائلة = شهر/يوم، فـ«05/03/2026» = 3 مايو (مش 5 مارس).
  // النقطة = يوم/شهر. القيمة اللي أكبر من 12 هي اللي تحكم في الحالتين.
  ok(out.slashUs.imported === 1 && out.slashUs.storedDate === '2026-05-03', '«05/03/2026» بيتقرا بقاعدة الشرطة المائلة (شهر/يوم) = 2026-05-03', out.slashUs);
  ok(out.impossible.imported === 0 && out.impossible.bad === 1, 'تاريخ مستحيل (31/02/2026) بيتخطّى بتحذير ومش بيتستورد', out.impossible);
  ['iso', 'slash', 'dotted'].forEach((k) => {
    const x = out[k];
    ok(x.balance === 300 && x.asOf === 300 && x.statementRows === 1 && x.marchBalance === 300 && x.febBalance === 0,
      `الحركة (${k}) بانت في الرصيد وفي كشف الحساب وفي تاريخ 20 مارس ومش في فبراير`, x);
  });
  ok(out.slashUs.marchBalance === 0, 'وحركة 2026-05-03 مش بتحسب في مارس (اتحسبت في مايو)', out.slashUs);

  ok(out.obTest.balanceDates.length === 1 && out.obTest.balanceDates[0] === '2026-03-15', 'الرصيد الافتتاحي «15/03/2026» عمل قيد بداية متاريخ 2026-03-15', out.obTest);
  ok(out.obTest.bal === 1100, 'والرصيد = 1000 افتتاحي + 100 أبريل، وحركة 1 مارس (قبل الرصيد الافتتاحي) اتشالت', out.obTest);
  ok(out.obTest.badDate === 1, 'ورصيد بتايخ غير مفهوم بيتحفظ بتحذير من غير تاريخ', out.obTest);

  ok(out.rounding.total === out.rounding.rowSum, 'إجمالي المبيعات المعروض = مجموع صفوف التجار بالقرش', out.rounding);

  // مدى العقد بالأيام: عقد 15–20 مارس مايحسبش مسلَّمات 5 مارس
  await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    const o1 = m.recordSale({ customerId: 'c4', items: [{ productId: 'p1', qty: 10, unitPrice: 100 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o1.id, 0, 'delivered', '2026-03-05');
    const o2 = m.recordSale({ customerId: 'c4', items: [{ productId: 'p1', qty: 3, unitPrice: 100 }], date: '2026-03-18' });
    m.updateOrderItemStatus(o2.id, 0, 'delivered', '2026-03-18');
    // عقد تاني واسع (سنة كاملة) — بيه بيبان العيب القديم: مصفوفة المسلَّم كانت بتتحسب على أوسع مدة في السجل،
    // وبعدين مقارنة الشهر كانت بتدخّل مسلَّمات الشهر كله في عقد 15–20 مارس.
    localStorage.setItem('erp_dealer_contracts', JSON.stringify({
      c4: { from: '2026-03-15', to: '2026-03-20', cookers: 10 },
      c3: { from: '2026-01-01', to: '2026-12-31', cookers: 0 },
    }));
  });
  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const cell = await p.evaluate(() => {
    const tr = document.querySelector('tr[data-cid="c4"]');
    if (!tr) return null;
    const b = tr.querySelector('td.contract b');
    return b ? b.textContent.trim() : null;
  });
  ok(cell !== null && /^3\b/.test(cell), 'عقد 15–20 مارس بيحسب 3 بوتاجازات (18 مارس) مش 13 (5 مارس كمان)', { cell });

  // التراجع عن إغلاق «اتغطّى بإيداع» لشيك من غير سند: السند اللي الإغلاق عمله بيتشال، والشيك يرجع مفتوح بدينه
  const reopen = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    localStorage.setItem(K.CHECKS, JSON.stringify([{ id: 'ck9', customerId: 'c3', checkNumber: 'IMP-9', bankName: 'بنك', amount: 1000, dueDate: '2026-12-20', deliveryType: 'office', status: 'holding' }]));
    localStorage.setItem(K.RECEIPTS, JSON.stringify([]));
    localStorage.setItem(K.SALES_ORDERS, JSON.stringify([]));
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    localStorage.setItem(K.BALANCE_ENTRIES, JSON.stringify([]));
    const o = m.recordSale({ customerId: 'c3', items: [{ productId: 'p2', qty: 1, unitPrice: 1000 }], date: '2026-06-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-06-01');
    const before = m.getCustomerBalance('c3');
    m.closeCheck('ck9', { reason: 'covered_deposit' });
    const closed = { bal: m.getCustomerBalance('c3'), receipts: m.getAll(K.RECEIPTS).length, status: m.getAll(K.CHECKS)[0].status };
    m.reopenCheck('ck9', { note: 'اتغطّى بالغلط' });
    const ck = m.getAll(K.CHECKS)[0];
    const audit = m.getOrderAuditLog('ck9').map((a) => a.details).join(' | ');
    return { before, closed, after: { bal: m.getCustomerBalance('c3'), receipts: m.getAll(K.RECEIPTS).length, status: ck.status, receiptId: ck.receiptId || null }, audit };
  });
  ok(reopen.closed.bal === Math.round((reopen.before - 1000) * 100) / 100 && reopen.closed.receipts === 1, 'إغلاق «اتغطّى بإيداع» لشيك من غير سند بيسجل سند تحويل والرصيد صفر', reopen);
  ok(reopen.after.bal === reopen.before && reopen.after.receipts === 0 && reopen.after.status === 'holding' && !reopen.after.receiptId,
    'والتراجع بيرجّع الرصيد ويشيل سند التحويل اللي الإغلاق عمله (مش يسيبه مسجّل)', reopen);
  ok(/سند التحويل اللي الإغلاق عمله اتشال/.test(reopen.audit), 'وسطر السجل بيقول صريح إن السند اتشال', reopen);

  // الحالة أ: شيك له سند قبض، اتحصّل/اتقفل كـ«اتغطّى بإيداع» مع إلغاء سنده، وفيه سند تغطية (كاش) على نفس الفاتورة.
  // التراجع بيرجّع الشيك لحالته المفتوحة وسنده، ويسيب سند التغطية زي ما هو — الرصيد يبقى سالب (رصيد للتاجر) وده صح.
  const reopenA = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=r9');
    const K = m.STORAGE_KEYS;
    localStorage.setItem(K.SALES_ORDERS, JSON.stringify([]));
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    localStorage.setItem(K.BALANCE_ENTRIES, JSON.stringify([]));
    localStorage.setItem(K.CHECKS, JSON.stringify([]));
    localStorage.setItem(K.RECEIPTS, JSON.stringify([]));
    const o = m.recordSale({ customerId: 'c6', items: [{ productId: 'p2', qty: 1, unitPrice: 1000 }], date: '2026-06-01' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-06-01');
    // شيك بقيمته مع سند قبض بتاعه
    const ck = m.addRecord(K.CHECKS, { customerId: 'c6', checkNumber: 'CH-A', bankName: 'بنك', amount: 1000, dueDate: '2026-12-20', deliveryType: 'office', status: 'delivered_office' });
    const r1 = m.addRecord(K.RECEIPTS, { customerId: 'c6', amount: 1000, method: 'cheque', date: '2026-06-02T12:00:00', note: 'شيك CH-A', checkId: ck.id });
    m.updateRecord(K.CHECKS, ck.id, { receiptId: r1.id });
    // كاش وصل قبل استحقاق الشيك وغطّى الفاتورة القديمة (سند تغطية مستقل)
    const r2 = m.addRecord(K.RECEIPTS, { customerId: 'c6', amount: 1000, method: 'cash', date: '2026-06-03T12:00:00', note: 'كاش تغطية' });
    const before = m.getCustomerBalance('c6');
    m.closeCheck(ck.id, { reason: 'covered_deposit', keepReceipt: false });
    const closed = { bal: m.getCustomerBalance('c6'), r1voided: m.getAll(K.RECEIPTS).find((r) => r.id === r1.id).voided === true, status: m.getAll(K.CHECKS).find((x) => x.id === ck.id).status };
    m.reopenCheck(ck.id, { note: 'الشيك هيتستخدم في أوردر جديد' });
    const afterCk = m.getAll(K.CHECKS).find((x) => x.id === ck.id);
    const rs = m.getAll(K.RECEIPTS);
    const r1After = rs.find((r) => r.id === r1.id), r2After = rs.find((r) => r.id === r2.id);
    const audit = m.getOrderAuditLog(ck.id).map((a) => a.details).join(' | ');
    return {
      before, closed,
      after: { bal: m.getCustomerBalance('c6'), status: afterCk.status, r1voided: !!r1After.voided, r2voided: !!r2After.voided, receiptCount: rs.length },
      audit,
    };
  });
  ok(reopenA.before === -1000 && reopenA.closed.bal === 0 && reopenA.closed.r1voided, 'قبل التراجع: فاتورة 1000 وسندين 1000 = -1000، والإغلاق بإلغاء سند الشيك بيرجّعه صفر', reopenA);
  ok(reopenA.after.status === 'delivered_office', 'التراجع بيرجّع الشيك لحالته المفتوحة اللي كان عليها (تم التسليم للمكتب)', reopenA);
  ok(reopenA.after.r1voided === false, 'وسند قبض الشيك رجع مسجّل', reopenA);
  ok(reopenA.after.r2voided === false && reopenA.after.receiptCount === 2, 'وسند التغطية (الكاش) مااتلمسش وبيتحسب مرة واحدة', reopenA);
  ok(reopenA.after.bal === -1000, 'والرصيد بقى -1000 (رصيد للتاجر) زي حالته الحقيقية', reopenA);
  ok(/رجع مسجّل/.test(reopenA.audit) && /سند تغطية/.test(reopenA.audit), 'وسطر السجل بيقول إن سند الشيك رجع وإن سند التغطية فضل زي ما هو', reopenA);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);

  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
