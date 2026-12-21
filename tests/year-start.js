// «ابدأ سنة جديدة»: فحص + معاينة + قفل 2025 للقراءة + تراجع لحد أول مستند 2026.
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

// بيانات تجريبية: ٣ تجار، أوردرات 2025 (واحد مسلَّم وواحد مفتوح)، ومستند 2026 اختياري
const seed = ({ openOrder = true } = {}) => {
  localStorage.clear();
  const now = new Date().toISOString();
  localStorage.setItem('erp_customers', JSON.stringify([
    { id: 'c1', name: 'تاجر أ', code: '8200100014', createdAt: '2025-01-01T00:00:00.000Z', category: 'تجارة', payType: 'credit', discountRate: 0, openingBalance: 1000, openingDate: '2025-01-01', changeLog: [] },
    { id: 'c2', name: 'تاجر ب', code: '8200100015', createdAt: '2025-01-01T00:00:00.000Z', category: 'تجارة', payType: 'credit', discountRate: 0, changeLog: [] },
    { id: 'c3', name: 'تاجر ج', code: '8200100016', createdAt: '2025-01-01T00:00:00.000Z', category: 'تجارة', payType: 'credit', discountRate: 0, changeLog: [] },
  ]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: now, name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'MDA | بوتاجازات' }]));
  const o = (id, cid, date, delivered) => ({ id, createdAt: now, customerId: cid, date, invoiceNo: id, orderNumber: '', status: delivered ? 'delivered' : 'confirmed', discountRate: 0, total: 11400, items: [{ productId: 'p1', qty: 1, unitPrice: 11400, status: delivered ? 'delivered' : 'confirmed', ...(delivered ? { deliveredAt: date } : {}) }] });
  const orders = [o('o1', 'c1', '2025-03-10', true), o('o2', 'c2', '2025-05-05', true)];
  if (openOrder) orders.push(o('o3', 'c3', '2025-11-20', false));
  localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
  localStorage.setItem('erp_receipts', JSON.stringify([{ id: 'r1', createdAt: now, customerId: 'c1', amount: 4000, method: 'cash', date: '2025-04-01' }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014', '8200100015', '8200100016'] }));
  localStorage.setItem('erp_monthly_kpis', JSON.stringify([{ id: 'k1', period: '2025-12', name: 'Total Value', metricType: 'total_value', category: null, weight: 100, targetValue: 40000, deductionPercent: 0, onlyDelivered: true, minFamilies: 4, vatRate: 14, manualPercent: null }]));
};

(async () => {
  const b = await pp.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => await d.accept());
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(seed, { openOrder: true });
  await p.goto(BASE + '/balances.html', { waitUntil: 'networkidle2' });

  // ١) الفحص بيوقف على أوردر مفتوح
  const blocked = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const pre = m.yearStartPrecheck({ year: 2025 });
    return { ok: pre.ok, codes: pre.blocking.map((x) => x.code), openCount: (pre.blocking.find((x) => x.code === 'open_orders') || {}).items?.length || 0 };
  });
  ok(blocked.ok === false && blocked.codes.includes('open_orders') && blocked.openCount === 1, 'الفحص بيوقف على أوردر 2025 لسه مفتوح', blocked);

  // ٢) التنفيذ مرفوض قبل كده، وبيرفض تأكيد غلط
  const refused = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    let e1 = '', e2 = '';
    try { m.startNewYear({ year: 2025, confirm: 'سنة جديدة' }); } catch (e) { e1 = e.message; }
    try { m.startNewYear({ year: 2025, confirm: 'تم' }); } catch (e) { e2 = e.message; }
    return { e1, e2, locked: m.isYearLocked(2025) };
  });
  ok(/متوقفة/.test(refused.e1) && refused.locked === false, 'التنفيذ متوقف والفحص بيقول السبب', refused);
  ok(/سنة جديدة/.test(refused.e2), 'التأكيد لازم يكون بكتابة «سنة جديدة»', refused);

  // ٣) سلّم الأوردر المفتوح → الفحص يعدّي
  const afterDeliver = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const target = o.find((x) => x.id === 'o3');
    target.status = 'delivered';
    target.items = target.items.map((it) => ({ ...it, status: 'delivered', deliveredAt: '2025-11-20' }));
    localStorage.setItem('erp_sales_orders', JSON.stringify(o));
    const pre = m.yearStartPrecheck({ year: 2025 });
    return { ok: pre.ok, codes: pre.blocking.map((x) => x.code) };
  });
  ok(afterDeliver.ok === true, 'الفحص بيعدّي لما كل أوردرات السنة تتسلّم', afterDeliver);

  // ٤) المعاينة = أرصدة كشف الحساب آخر السنة
  const preview = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const pv = m.yearStartPreview({ year: 2025 });
    const diffs = pv.rows.map((r) => Math.round((r.closing - m.getCustomerBalanceAsOf(r.id, '2025-12-31')) * 100) / 100);
    return { rows: pv.rows.length, totals: pv.totals, diffs, c1: pv.rows.find((r) => r.id === 'c1') };
  });
  ok(preview.rows === 3 && preview.diffs.every((d) => d === 0), 'المعاينة = نفس أرقام كشف الحساب لكل تاجر', preview);
  ok(preview.c1 && preview.c1.movements > 0, 'المعاينة بتعدّ حركات كل تاجر', preview.c1);

  // ٥) التنفيذ: قفل + لقطة + سجل تدقيق، ومفيش أي صف افتتاحي 2026
  const run = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const before = { opening: (JSON.parse(localStorage.getItem('erp_balance_entries') || '[]')).length, orders: (JSON.parse(localStorage.getItem('erp_sales_orders') || '[]')).length };
    const res = m.startNewYear({ year: 2025, confirm: 'سنة جديدة' });
    const lock = m.yearLockOf(2025);
    const audit = JSON.parse(localStorage.getItem('erp_audit_log') || '[]');
    return {
      year: res.year, nextYear: res.nextYear, locked: m.isYearLocked(2025), lockedYears: m.lockedYears(),
      snapRows: lock.snapshot.length, snapTotals: lock.totals,
      after: { opening: (JSON.parse(localStorage.getItem('erp_balance_entries') || '[]')).length, orders: (JSON.parse(localStorage.getItem('erp_sales_orders') || '[]')).length },
      before, audit: audit.filter((a) => /بدء سنة جديدة/.test(a.action)).length,
    };
  });
  ok(run.locked === true && run.year === 2025 && run.nextYear === 2026, 'السنة اتقفلت', run);
  ok(run.snapRows === 3 && run.snapTotals.customers === 3, 'لقطة الأرصدة الختامية محفوظة لكل تاجر', run);
  ok(run.after.opening === run.before.opening && run.after.orders === run.before.orders, 'مفيش أي صف جديد اتكتب على البيانات (لا افتتاحي ولا غيره)', run);
  ok(run.audit === 1, 'العملية متسجلة في سجل التدقيق', run);

  // ٦) القفل بيمنع الكتابة على 2025 وبيسمح بـ2026
  const writes = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    m.clearYearLockBlock();
    const bad = m.addRecord('erp_sales_orders', { customerId: 'c1', date: '2025-06-01', invoiceNo: 'x1', status: 'confirmed', total: 100, items: [] });
    const badBlock = m.getYearLockBlock();
    const good = m.addRecord('erp_sales_orders', { customerId: 'c1', date: '2026-01-02', invoiceNo: 'x2', status: 'confirmed', total: 100, items: [] });
    // تعديل وحذف صف 2025 مرفوضين كمان
    const upd = m.updateRecord('erp_sales_orders', 'o1', { total: 999 });
    const del = m.deleteRecord('erp_sales_orders', 'o1');
    // مرتجع 2025 مرفوض، و2026 مسموح
    const ret26 = m.addRecord('erp_sales_returns', { customerId: 'c1', date: '2025-12-30', value: 10, qty: 1, productId: 'p1' });
    const ret27 = m.addRecord('erp_sales_returns', { customerId: 'c1', date: '2026-01-03', value: 10, qty: 1, productId: 'p1' });
    // شهر KPI 2025 مقفول، و2026 مفتوح
    const kpi26 = m.addRecord('erp_monthly_kpis', { period: '2025-12', name: 'x', weight: 0, targetValue: 1 });
    const kpi27 = m.addRecord('erp_monthly_kpis', { period: '2026-01', name: 'y', weight: 0, targetValue: 1 });
    return { bad: !!bad, badBlock, good: !!good, upd: !!upd, del, ret26: !!ret26, ret27: !!ret27, kpi26: !!kpi26, kpi27: !!kpi27 };
  });
  ok(writes.bad === false && writes.badBlock && writes.badBlock.year === 2025, 'إضافة أوردر بتاريخ 2025 مرفوضة وبترجّع سبب واضح', writes);
  ok(writes.good === true, 'أوردر 2026 بيتسجل عادي', writes);
  ok(writes.upd === false && writes.del === false, 'تعديل وحذف أوردر 2025 مرفوضين', writes);
  ok(writes.ret26 === false && writes.ret27 === true, 'مرتجع 2025 مرفوض ومرتجع 2026 مسموح', writes);
  ok(writes.kpi26 === false && writes.kpi27 === true, 'KPI 2025 مقفول وKPI 2026 مفتوح', writes);

  // ٧) التراجع: مرفوض بعد وجود مستند 2026 (اللي اتكتب فوق ده)، ومقبول لما يتشال
  const undo = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    let blockedMsg = '';
    try { m.undoNewYear({ year: 2025 }); } catch (e) { blockedMsg = e.message; }
    // شيل مستندات 2026 التجريبية اللي كتبناها
    const strip = (k) => { const a = JSON.parse(localStorage.getItem(k) || '[]').filter((r) => !/^2026/.test(String(r.date || r.period || ''))); localStorage.setItem(k, JSON.stringify(a)); };
    ['erp_sales_orders', 'erp_sales_returns', 'erp_monthly_kpis'].forEach(strip);
    const first = m.firstDocumentInYear(2026);
    let done = null;
    try { done = m.undoNewYear({ year: 2025 }); } catch (e) { done = { err: e.message }; }
    return { blockedMsg, first, done, locked: m.isYearLocked(2025) };
  });
  ok(/مش هينفع ترجع/.test(undo.blockedMsg), 'التراجع مرفوض بعد أول مستند 2026', undo);
  ok(undo.done && undo.done.undone === true && undo.locked === false, 'التراجع بيرجّع السنة مفتوحة لما مفيش مستندات 2026', undo);

  // ٨) تشغيل مرتين: التاني مرفوض
  const twice = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    m.startNewYear({ year: 2025, confirm: 'سنة جديدة' });
    let msg = '';
    try { m.startNewYear({ year: 2025, confirm: 'سنة جديدة' }); } catch (e) { msg = e.message; }
    return { msg, locked: m.isYearLocked(2025) };
  });
  ok(/مقفولة بالفعل/.test(twice.msg), 'التشغيل مرتين مرفوض', twice);

  // ٨ب) السنة الحالية لسه ما خلصتش: الزرار بيمتنع
  const notDone = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const cur = new Date().getFullYear();
    const pre = m.yearStartPrecheck({ year: cur });
    let msg = '';
    try { m.startNewYear({ year: cur, confirm: 'سنة جديدة' }); } catch (e) { msg = e.message; }
    return { year: cur, warnCodes: pre.warnings.map((x) => x.code), blockCodes: pre.blocking.map((x) => x.code), msg };
  });
  ok(notDone.warnCodes.includes('year_not_finished') && !notDone.blockCodes.includes('year_not_finished'), 'السنة اللي لسه ما خلصتش تحذير مش منع', notDone);
  ok(/تأكيد زيادة/.test(notDone.msg), 'من غير تأكيد زيادة، القفل المبكر مرفوض', notDone);

  // ٨ج) تغيير تاريخ صف من سنة مقفولة لسنة مفتوحة مرفوض (مايهربش الصف من القفل)
  const escape = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const okLocked = m.isYearLocked(2025);
    const moved = m.updateRecord('erp_sales_orders', 'o1', { date: '2026-03-01' });
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const o1 = all.find((x) => x.id === 'o1');
    return { okLocked, moved: !!moved, dateNow: o1 && o1.date };
  });
  ok(escape.moved === false && escape.dateNow !== '2026-03-01', 'تغيير تاريخ صف من سنة مقفولة لسنة مفتوحة مرفوض', escape);

  // ٨د) الإصلاح التلقائي لتواريخ التسليم ما بيكتبش في سنة مقفولة وما بيسجّلش تدقيق كاذب
  const repair = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const rows = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const before = rows.map((o) => JSON.stringify(o));
    const r = m.repairDeliveredDates();
    const after = JSON.parse(localStorage.getItem('erp_sales_orders')).map((o) => JSON.stringify(o));
    return { res: r, same: JSON.stringify(before) === JSON.stringify(after) };
  });
  ok(repair.res && (repair.res.changed === 0 || repair.res.skipped), 'الإصلاح التلقائي بيتخطى السنة المقفولة', repair.res);
  ok(repair.same === true, 'الإصلاح التلقائي ما كتبش حاجة في سنة مقفولة', { same: repair.same });

  // ٩) الواجهة: الكارت في صفحة أرصدة البداية
  await p.evaluate(seed, { openOrder: true });
  await p.goto(BASE + '/sap-accounts.html#balancesSection', { waitUntil: 'networkidle2' });
  await p.evaluate(() => { window.__alerts = []; window.alert = (m) => window.__alerts.push(String(m)); });
  await new Promise((r) => setTimeout(r, 600));
  const ui1 = await p.evaluate(() => {
    const b = document.getElementById('ysBody');
    const run = document.getElementById('ysRun');
    const inp = document.getElementById('ysConfirm');
    return { has: !!b, text: b ? b.innerText.replace(/\s+/g, ' ') : '', runDisabled: run ? run.disabled : null, inpDisabled: inp ? inp.disabled : null, rows: b ? b.querySelectorAll('tbody tr').length : 0 };
  });
  ok(ui1.has && /معاينة الأرصدة الختامية/.test(ui1.text), 'الكارت ظاهر في قسم أرصدة البداية', { rows: ui1.rows, text: (ui1.text || '').slice(0, 200) });
  ok(ui1.runDisabled === true && ui1.inpDisabled === true, 'الزرار مقفول طول ما فيه أوردر 2025 مفتوح', ui1);
  ok(/أوردر لسه مفتوح/.test(ui1.text) && /o3/.test(ui1.text), 'الأوردر المفتوح بيتسرد بالاسم', { text: ui1.text.slice(0, 300) });

  // ١٠) سلّم الأوردر → الزرار يفتح، وبعد الكتابة والضغط السنة تتقفل من الواجهة
  await p.evaluate(async () => {
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const t = o.find((x) => x.id === 'o3');
    t.status = 'delivered'; t.items = t.items.map((it) => ({ ...it, status: 'delivered', deliveredAt: '2025-11-20' }));
    localStorage.setItem('erp_sales_orders', JSON.stringify(o));
  });
  await p.reload({ waitUntil: 'networkidle2' });
  await p.evaluate(() => { window.__alerts = []; window.alert = (m) => window.__alerts.push(String(m)); window.confirm = () => true; });
  await new Promise((r) => setTimeout(r, 600));
  const ui2 = await p.evaluate(() => { const run = document.getElementById('ysRun'); return { disabled: run ? run.disabled : null }; });
  ok(ui2.disabled === false, 'الزرار بيفتح لما كل أوردرات السنة تتقفل', ui2);
  const ui3 = await p.evaluate(async () => {
    const inp = document.getElementById('ysConfirm');
    if (!inp) return { missing: true, body: document.getElementById('ysBody').innerText.replace(/\s+/g, ' ').slice(0, 300) };
    inp.value = 'سنة جديدة';
    document.getElementById('ysRun').click();
    await new Promise((r) => setTimeout(r, 800));
    const m = await import('./erp-data-layer.js');
    return { locked: m.isYearLocked(2025), alerts: window.__alerts.slice(-2), body: document.getElementById('ysBody').innerText.replace(/\s+/g, ' ').slice(0, 200) };
  });
  ok(ui3.locked === true && /مقفولة للقراءة/.test(ui3.body), 'الضغط من الواجهة بيقفل السنة ويورّي حالتها', ui3);

  // ٨هـ) قايمة السنوات: مستندات 2025 و2026 من غير قفل → القايمة فيها 2025 و2026، والافتراضي 2025
  const yearList = await p.evaluate(async () => {
    localStorage.removeItem('erp_year_lock');
    const rows = JSON.parse(localStorage.getItem('erp_sales_orders'));
    rows.push({ id: 'o24', createdAt: new Date().toISOString(), customerId: 'c1', date: '2024-05-05', invoiceNo: 'o24', status: 'delivered', total: 100, items: [{ productId: 'p1', qty: 1, unitPrice: 100, status: 'delivered', deliveredAt: '2024-05-05' }] });
    localStorage.setItem('erp_sales_orders', JSON.stringify(rows));
    return true;
  });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 700));
  const list = await p.evaluate(() => {
    const sel = document.getElementById('ysYear');
    const opts = sel ? [...sel.options].map((o) => o.value) : [];
    return { opts, chosen: sel ? sel.value : null, runText: (document.getElementById('ysRun') || {}).textContent || '' };
  });
  ok(yearList && list.opts.includes('2025') && list.opts.includes('2024') && list.chosen === '2025', 'القايمة فيها كل سنة فيها حركة، والافتراضي أحدث سنة مفتوحة', list);

  // ١١) فشل حفظ القفل ما يفتحش السنة في الذاكرة (الكاش)
  const cacheTest = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    // نقفل 2025 مباشرة (من غير ما نعتمد على حالة الخطوات اللي فاتت)
    localStorage.setItem('erp_year_lock', JSON.stringify({ 2025: { locked: true, lockedAt: new Date().toISOString(), totals: {}, snapshot: [] } }));
    const before = m.isYearLocked(2025);
    const realSet = localStorage.setItem.bind(localStorage);
    let thrown = '';
    try {
      localStorage.setItem = (k, v) => { if (k === 'erp_year_lock') throw new Error('quota'); return realSet(k, v); };
      try { m.undoNewYear({ year: 2025 }); } catch (e) { thrown = e.message; }
    } finally { localStorage.setItem = realSet; }
    return { before, thrown, after: m.isYearLocked(2025), stored: !!JSON.parse(localStorage.getItem('erp_year_lock') || '{}')['2025'] };
  });
  ok(cacheTest.before === true && /تعذّر/.test(cacheTest.thrown) && cacheTest.after === true && cacheTest.stored === true, 'لو حفظ التراجع فشل، السنة تفضل مقفولة في الذاكرة والتخزين', cacheTest);

  // ١٢) مفتاح القفل التالف: أول كتابة على سنة مقفولة بتترفض من أول مرة
  const corruptLock = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    localStorage.setItem('erp_year_lock', JSON.stringify({ 2025: { locked: true, lockedAt: new Date().toISOString(), totals: {}, snapshot: [] } }));
    m.addRecord('erp_sales_orders', { customerId: 'c1', date: '2026-07-01', invoiceNo: 'ok27', status: 'confirmed', total: 1, items: [] }); // كتابة عادية الأول
    localStorage.setItem('erp_year_lock', '{تالف');
    m.clearYearLockBlock();
    const res = m.addRecord('erp_sales_orders', { customerId: 'c1', date: '2025-07-01', invoiceNo: 'bad25', status: 'confirmed', total: 1, items: [] });
    const block = m.getYearLockBlock();
    return { res: !!res, corrupt: !!(block && block.corruptLock) };
  });
  ok(corruptLock.res === false && corruptLock.corrupt === true, 'مفتاح القفل التالف بيمنع الكتابة من أول محاولة', corruptLock);

  // ١٣) استعادة نسخة فيها أقفال أقل: مرفوضة إلا بتأكيد
  const restoreLocks = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    localStorage.setItem('erp_year_lock', JSON.stringify({ 2025: { locked: true, lockedAt: new Date().toISOString(), totals: {}, snapshot: [] } }));
    const backup = m.exportAllData({ allowCorrupt: true });
    delete backup.erp_year_lock;
    let msg = '';
    try { m.importBackup(backup); } catch (e) { msg = e.message; }
    return { msg, lockedStill: m.isYearLocked(2025) };
  });
  ok(/هتفتح سنة مقفولة/.test(restoreLocks.msg) && restoreLocks.lockedStill === true, 'استعادة نسخة بأقفال أقل مرفوضة من غير تأكيد', restoreLocks);

  // ١٤) القفل المبكر: بيعدّي بتأكيد زيادة
  await p.evaluate(() => { localStorage.setItem('__corrupt__registry', '[]'); localStorage.removeItem('erp_year_lock'); });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 500));
  const early = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    localStorage.removeItem('erp_year_lock');
    const cur = new Date().getFullYear();
    const rows = JSON.parse(localStorage.getItem('erp_sales_orders')).filter((o) => String(o.date).startsWith(String(cur)));
    localStorage.setItem('erp_sales_orders', JSON.stringify(rows.map((o) => ({ ...o, status: 'delivered', items: (o.items || []).map((it) => ({ ...it, status: 'delivered', deliveredAt: it.deliveredAt || o.date })) }))));
    let r = null, err = '';
    try { r = m.startNewYear({ year: cur, confirm: 'سنة جديدة', allowUnfinished: true }); } catch (e) { err = e.message; }
    const lk = m.yearLockOf(cur) || {};
    return { err, locked: m.isYearLocked(cur), year: r && r.year, early: lk.early, daysLeft: lk.daysLeft };
  });
  ok(early.locked === true && early.err === '', 'القفل المبكر بيشتغل بتأكيد زيادة', early);
  ok(early.early === true && early.daysLeft > 0, 'القفل المبكر متسجل في السجل بعدد الأيام اللي كانت فاضلة', early);

  ok(!errs.length, 'مفيش أخطاء JS', errs);
  await b.close();
  console.log((fail ? 'FAILURES' : 'ALL PASS') + ` — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
