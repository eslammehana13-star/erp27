// تسوية «مطابقة الساب» (SOA-OPEN): لازم تتحسب لو اتعملت بعد صف رصيد البداية (الصف مش شايلها)،
// والكشف الجديد لنفس التاجر ونفس تاريخ المقارنة بيصحّح التسوية بدل ما يتخطّاها.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(800);

  const run = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const K = m.STORAGE_KEYS;
    const seedOpen = (amount, date, createdAt) => {
      localStorage.setItem(K.BALANCE_ENTRIES, JSON.stringify([{ id: 'be1', customerId: 'c1', amount, date, source: 'import', note: '', createdAt }]));
    };
    const seedPlug = (amount, date, createdAt) => {
      localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([{ id: 'a1', customerId: 'c1', date, docType: 'تسوية رصيد افتتاحي مع كشف الساب', amount, note: '', docNumber: `SOA-OPEN-c1-2026-01-02`, soaImport: true, createdAt }]));
    };
    const readAll = () => ({
      balance: Math.round(m.getCustomerBalance('c1') * 100) / 100,
      statement: Math.round(m.getCustomerStatementDetailed('c1', {}).closing * 100) / 100,
      asOf: Math.round(m.getCustomerBalanceAsOf('c1', '2026-06-30') * 100) / 100,
      aging: Math.round(Object.values(m.getCustomerAging('c1').buckets).reduce((s, x) => s + x, 0) * 100) / 100,
    });
    const out = {};

    // 1) رصيد بداية 1500 في 2026-01-01، وتسوية +200 بتاريخ 2025-12-31 اتعملت بعده → الرصيد لازم 1700
    seedOpen(1500, '2026-01-01', '2026-01-02T09:00:00.000Z');
    seedPlug(200, '2025-12-31', '2026-01-03T09:00:00.000Z');
    out.afterPlug = readAll();

    // 2) لو الاتنين اتكتبوا في نفس الملّي ثانية بالظبط: بتتحسب (مش بتتجاهل)
    seedPlug(200, '2025-12-31', '2026-01-02T09:00:00.000Z');
    out.sameMs = readAll();

    // 3) نفس التسوية لو كانت اتعملت قبل صف الرصيد: الصف شايلها، ما تتعدّدش → 1500
    seedPlug(200, '2025-12-31', '2026-01-01T09:00:00.000Z');
    out.plugBeforeRow = readAll();

    // 3) من الكشف: رصيد بداية 1500، والساب 1700 → المعاينة تقترح تسوية 200، والتطبيق يوصّل الرصيد 1700
    localStorage.setItem(K.LEDGER_ADJUSTMENTS, JSON.stringify([]));
    seedOpen(1500, '2026-01-01', '2026-01-02T09:00:00.000Z');
    const sheet = (sapBalance) => ({ sheets: [{ sheet: 'T01', account: 'T01', name: 'تاجر أول', summary: { code: 'T01', balance: sapBalance }, rows: [{ kind: 'opening', date: '2026-01-01', amount: sapBalance }] }] });
    const pv1 = m.previewSoaSync(sheet(1700), { from: '2026-01-01' });
    const c1 = pv1.customers[0];
    out.preview1 = { openDiff: c1 && c1.opening ? c1.opening.diff : null, adjust: c1 && c1.opening && c1.opening.adjust ? c1.opening.adjust.amount : null, from: c1 && c1.from };
    out.apply1 = m.applySoaSync([{ kind: 'opening_adjust', customerId: 'c1', amount: c1.opening.adjust.amount, date: c1.opening.adjust.date, from: c1.opening.adjust.from }]);
    out.afterApply1 = readAll();
    const pv2 = m.previewSoaSync(sheet(1700), { from: '2026-01-01' });
    const c2 = pv2.customers[0];
    out.preview2 = { openDiff: c2 && c2.opening ? c2.opening.diff : null, closeDiff: c2 ? c2.closeDiff : null, hasDiff: c2 ? c2.hasDiff : null };

    // 4) كشف مصحّح: الساب 1800 → المعاينة تقترح 100، والتطبيق يعدّل نفس التسوية لـ300 والرصيد 1800
    const pv3 = m.previewSoaSync(sheet(1800), { from: '2026-01-01' });
    const c3 = pv3.customers[0];
    out.preview3 = { openDiff: c3 && c3.opening ? c3.opening.diff : null };
    out.apply3 = m.applySoaSync([{ kind: 'opening_adjust', customerId: 'c1', amount: c3.opening.adjust.amount, date: c3.opening.adjust.date, from: c3.opening.adjust.from }]);
    out.afterApply3 = readAll();
    out.plugRows = m.getAll(K.LEDGER_ADJUSTMENTS).filter((x) => String(x.docNumber || '').startsWith('SOA-OPEN-c1')).map((x) => x.amount);
    const pv4 = m.previewSoaSync(sheet(1800), { from: '2026-01-01' });
    const c4 = pv4.customers[0];
    out.preview4 = { openDiff: c4 && c4.opening ? c4.opening.diff : null, closeDiff: c4 ? c4.closeDiff : null };
    out.audit = m.getAll(K.AUDIT_LOG).filter((x) => /تسوية رصيد افتتاحي/.test(x.action || '')).map((x) => x.action);
    return out;
  });

  ok(run.afterPlug.balance === 1700, 'تسوية +200 بعد صف الرصيد بتتحسب: الرصيد 1700 مش 1500', run.afterPlug);
  ok(run.afterPlug.statement === 1700 && run.afterPlug.asOf === 1700 && run.afterPlug.aging === 1700, 'والكشف والتقادم والرصيد في تاريخ كلهم 1700', run.afterPlug);
  ok(run.sameMs.balance === 1700, 'ولو التسوية وصف الرصيد اتكتبوا في نفس الملّي ثانية بتتحسب برضه: 1700', run.sameMs);
  ok(run.plugBeforeRow.balance === 1500, 'ولو التسوية اتعملت قبل صف الرصيد ما بتتعدّدش: 1500', run.plugBeforeRow);
  ok(run.preview1.openDiff === 200 && run.preview1.adjust === 200, 'المعاينة بتشوف فرق 200 وتقترح تسوية 200', run.preview1);
  ok(run.apply1.openingAdjusted === 1 && run.afterApply1.balance === 1700, 'التطبيق وصّل الرصيد 1700', { apply: run.apply1, after: run.afterApply1 });
  ok(run.preview2.openDiff === 0 && run.preview2.closeDiff === 0, 'والمعاينة اللي بعدها فرقها صفر (قبل وبعد)', run.preview2);
  ok(run.preview3.openDiff === 100 && run.apply3.openingAdjusted === 1 && run.apply3.openingCorrected === 1, 'كشف مصحّح: فرق 100 بيتعمل عليه تصحيح للتسوية', run.apply3);
  ok(run.plugRows.length === 1 && run.plugRows[0] === 300, 'وفضلت تسوية واحدة بقيمة 300 (اتصحّحت مش اتكررت)', run.plugRows);
  ok(run.afterApply3.balance === 1800, 'والرصيد بقى 1800', run.afterApply3);
  ok(run.preview4.openDiff === 0 && run.preview4.closeDiff === 0, 'والمعاينة بعد التصحيح فرقها صفر', run.preview4);
  ok((run.audit || []).includes('تصحيح تسوية رصيد افتتاحي'), 'والتصحيح متسجل في سجل التدقيق', run.audit);
  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
